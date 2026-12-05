"""The current user's account: profile, avatar, credentials, sessions, stats, export, deletion."""

import datetime as dt
from calendar import monthrange
from collections import Counter, defaultdict
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import avatars, config, models, schemas
from app.auth import CurrentAuth, CurrentUser, as_aware, clear_session_cookie, revoke_other_sessions
from app.convert import (
    as_utc,
    compute_total_points,
    habit_record,
    load_habits,
    local_date,
    user_out,
    user_today,
    user_tz,
)
from app.db import get_db
from app.security import hash_password, verify_password
from app.services.points import perfect_days, points_for
from app.services.streaks import best_streak

router = APIRouter(prefix="/me", tags=["me"])

DbSession = Annotated[Session, Depends(get_db)]

WRONG_PASSWORD = "Current password is incorrect"
ACTIVITY_DAYS = 365


NO_PASSWORD = "Your account has no password yet. Set one in Settings first."


def check_password(user: models.User, password: str) -> None:
    # 400, not 401: the session is valid, only the confirmation failed.
    if user.password_hash is None:
        raise HTTPException(status_code=400, detail=NO_PASSWORD)
    if not verify_password(password, user.password_hash):
        raise HTTPException(status_code=400, detail=WRONG_PASSWORD)


# ---------- Profile ----------


@router.get("", response_model=schemas.UserOut)
def get_me(user: CurrentUser):
    return user_out(user)


@router.patch("", response_model=schemas.UserOut)
def update_me(payload: schemas.UserUpdate, user: CurrentUser, db: DbSession):
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("username") is not None:
        taken = db.scalar(
            select(models.User.id).where(models.User.username == changes["username"], models.User.id != user.id)
        )
        if taken is not None:
            raise HTTPException(status_code=409, detail="That username is taken")
    for field, value in changes.items():
        setattr(user, field, value)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That username is taken")
    db.refresh(user)
    return user_out(user)


@router.post("/onboarding", response_model=schemas.UserOut)
def complete_onboarding(payload: schemas.OnboardingIn, user: CurrentUser, db: DbSession):
    """Save the welcome form, create the chosen starter habits and mark the user onboarded.

    Only once: a second call answers 409 so a double submit cannot duplicate habits.
    Afterwards the same fields are edited with PATCH /me.
    """
    if user.onboarded_at is not None:
        raise HTTPException(status_code=409, detail="Onboarding is already complete")
    user.display_name = payload.display_name
    user.country = payload.country
    user.language = payload.language
    user.timezone = payload.timezone
    user.goals = payload.goals
    if payload.week_starts_on is not None:
        user.week_starts_on = payload.week_starts_on
    for habit in payload.starter_habits:
        db.add(
            models.Habit(user_id=user.id, name=habit.name, weekdays=habit.weekdays, difficulty=habit.difficulty)
        )
    user.onboarded_at = models.utcnow()
    db.commit()
    db.refresh(user)
    return user_out(user)


# ---------- Avatar ----------


@router.put("/avatar", response_model=schemas.UserOut)
def upload_avatar(user: CurrentUser, db: DbSession, file: Annotated[UploadFile, File()]):
    data = file.file.read(config.AVATAR_MAX_BYTES + 1)
    if len(data) > config.AVATAR_MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image is too large (max 2 MB)")
    ext = avatars.sniff_image_type(data)
    if ext is None:
        raise HTTPException(status_code=415, detail="Use a PNG, JPEG or WebP image")
    old = user.avatar_path
    user.avatar_path = avatars.save_avatar(data, ext)
    db.commit()
    avatars.delete_avatar(old)
    return user_out(user)


@router.delete("/avatar", response_model=schemas.UserOut)
def remove_avatar(user: CurrentUser, db: DbSession):
    old = user.avatar_path
    user.avatar_path = None
    db.commit()
    avatars.delete_avatar(old)
    return user_out(user)


# ---------- Credentials ----------


@router.post("/email", response_model=schemas.UserOut)
def change_email(payload: schemas.EmailChange, user: CurrentUser, db: DbSession):
    check_password(user, payload.current_password)
    if payload.new_email != user.email:
        taken = db.scalar(select(models.User.id).where(models.User.email == payload.new_email))
        if taken is not None:
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        user.email = payload.new_email
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="An account with this email already exists")
    return user_out(user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(payload: schemas.PasswordChange, auth: CurrentAuth, db: DbSession) -> None:
    """Change (or, for social-only accounts, set) the password; signs out every other session."""
    if auth.user.password_hash is not None:
        check_password(auth.user, payload.current_password)
    auth.user.password_hash = hash_password(payload.new_password)
    revoke_other_sessions(db, auth.user.id, auth.session.id)
    db.commit()


# ---------- Sessions ----------


@router.get("/sessions", response_model=list[schemas.SessionOut])
def list_sessions(auth: CurrentAuth, db: DbSession):
    rows = db.scalars(
        select(models.UserSession)
        .where(models.UserSession.user_id == auth.user.id)
        .order_by(models.UserSession.last_seen_at.desc())
    )
    return [
        schemas.SessionOut(
            id=s.id,
            created_at=as_aware(s.created_at),
            last_seen_at=as_aware(s.last_seen_at),
            user_agent=s.user_agent,
            current=s.id == auth.session.id,
        )
        for s in rows
        if as_aware(s.expires_at) > dt.datetime.now(dt.timezone.utc)
    ]


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_session(session_id: int, auth: CurrentAuth, db: DbSession, response: Response) -> None:
    session = db.get(models.UserSession, session_id)
    if session is None or session.user_id != auth.user.id:
        raise HTTPException(status_code=404, detail="Session not found")
    db.delete(session)
    db.commit()
    if session_id == auth.session.id:
        clear_session_cookie(response)


@router.post("/sessions/revoke-others", status_code=status.HTTP_204_NO_CONTENT)
def revoke_others(auth: CurrentAuth, db: DbSession) -> None:
    revoke_other_sessions(db, auth.user.id, auth.session.id)
    db.commit()


# ---------- Stats ----------


@router.get("/stats", response_model=schemas.StatsOut)
def get_stats(user: CurrentUser, db: DbSession):
    tz = user_tz(user)
    today = user_today(user)
    habits = load_habits(db, user.id)
    done_tasks = list(
        db.scalars(
            select(models.Task).where(models.Task.user_id == user.id, models.Task.completed_at.is_not(None))
        )
    )

    best: schemas.BestStreak | None = None
    for habit in habits:
        length = best_streak(habit.weekdays, (c.completed_on for c in habit.completions))
        if length > 0 and (best is None or length > best.length):
            best = schemas.BestStreak(habit_name=habit.name, length=length)

    # Activity heatmap: habit completions plus tasks finished, per local day.
    start = today - dt.timedelta(days=ACTIVITY_DAYS - 1)
    per_day: Counter[dt.date] = Counter()
    for habit in habits:
        per_day.update(c.completed_on for c in habit.completions if start <= c.completed_on <= today)
    for task in done_tasks:
        day = local_date(task.completed_at, tz)
        if start <= day <= today:
            per_day[day] += 1

    return schemas.StatsOut(
        total_points=compute_total_points(db, user, habits),
        member_since=as_utc(user.created_at),
        habits_active=sum(1 for h in habits if not h.archived),
        habits_archived=sum(1 for h in habits if h.archived),
        tasks_done=len(done_tasks),
        total_completions=sum(len(h.completions) for h in habits),
        best_streak_ever=best,
        perfect_days=len(perfect_days(habit_record(h, tz) for h in habits)),
        activity=[
            schemas.ActivityDay(date=day, count=per_day.get(day, 0))
            for day in (start + dt.timedelta(days=i) for i in range(ACTIVITY_DAYS))
        ],
    )


@router.get("/activity/monthly", response_model=schemas.MonthlyActivity)
def get_monthly_activity(
    user: CurrentUser,
    db: DbSession,
    month: Annotated[str | None, Query(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")] = None,
):
    today = user_today(user)
    if month is None:
        start = today.replace(day=1)
    else:
        try:
            start = dt.date.fromisoformat(f"{month}-01")
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid month") from None
    end = min(start.replace(day=monthrange(start.year, start.month)[1]), today)

    # Completions already store the local calendar day selected by the user.
    # Join through the owner and count archived habits alongside active ones.
    habit = models.Habit
    day = models.Completion.completed_on
    completions = models.Completion.__table__.join(habit, models.Completion.habit_id == habit.id)
    first = db.scalar(
        select(func.min(day)).select_from(completions).where(habit.user_id == user.id, day <= today)
    )
    rows = db.execute(
        select(habit.id, habit.name, habit.difficulty, day)
        .select_from(completions)
        .where(habit.user_id == user.id, day.between(start, end))
    )
    counts: dict[tuple[int, str, str], Counter[dt.date]] = defaultdict(Counter)
    for habit_id, name, difficulty, completed_on in rows:
        counts[habit_id, name, difficulty][completed_on] += 1

    habits = []
    for (habit_id, name, difficulty), per_day in counts.items():
        points_per_completion = points_for(difficulty)
        count = 0
        daily_points = []
        for offset in range((end - start).days + 1):
            date = start + dt.timedelta(days=offset)
            count += per_day[date]
            daily_points.append(schemas.MonthlyPointsDay(date=date, points=count * points_per_completion))
        habits.append(schemas.MonthlyHabitActivity(
            id=habit_id, name=name, count=count, points=count * points_per_completion, daily_points=daily_points,
        ))

    return schemas.MonthlyActivity(
        month=start.isoformat()[:7],
        first_month=min(local_date(user.created_at, user_tz(user)), first or today, today).isoformat()[:7],
        last_month=today.isoformat()[:7],
        habits=habits,
    )


# ---------- Export ----------


def _iso(moment: dt.datetime | None) -> str | None:
    return as_utc(moment).isoformat() if moment is not None else None


@router.get("/export")
def export_data(user: CurrentUser, db: DbSession):
    """Everything we store about the user, as a JSON download (no password hash or tokens)."""
    profile = user_out(user).model_dump(mode="json")
    habits = [
        {
            "id": h.id,
            "name": h.name,
            "weekdays": h.weekdays,
            "difficulty": h.difficulty,
            "points": points_for(h.difficulty),
            "created_at": _iso(h.created_at),
            "archived_at": _iso(h.archived_at),
            "completions": [c.completed_on.isoformat() for c in h.completions],
        }
        for h in load_habits(db, user.id)
    ]
    tasks = [
        {
            "id": t.id,
            "name": t.name,
            "due_date": t.due_date.isoformat() if t.due_date else None,
            "difficulty": t.difficulty,
            "points": points_for(t.difficulty),
            "created_at": _iso(t.created_at),
            "completed_at": _iso(t.completed_at),
        }
        for t in db.scalars(select(models.Task).where(models.Task.user_id == user.id).order_by(models.Task.id))
    ]
    body = {
        "exported_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "format_version": 1,
        "profile": profile,
        "connected_accounts": [
            {"provider": i.provider, "email": i.email, "created_at": _iso(i.created_at)} for i in user.identities
        ],
        "habits": habits,
        "tasks": tasks,
    }
    filename = f"habit-tracker-export-{user_today(user).isoformat()}.json"
    return JSONResponse(body, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ---------- Account deletion ----------


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(payload: schemas.PasswordConfirm, user: CurrentUser, db: DbSession, response: Response) -> None:
    """Delete the user and all their data (habits, completions, tasks, sessions, avatar)."""
    if user.password_hash is not None:
        check_password(user, payload.password)
    elif (payload.email or "").strip().lower() != user.email:
        raise HTTPException(status_code=400, detail="Type your account email to confirm")
    avatar = user.avatar_path
    db.delete(user)
    db.commit()
    avatars.delete_avatar(avatar)
    clear_session_cookie(response)
