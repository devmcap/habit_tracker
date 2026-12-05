"""Glue between ORM models, pure domain rules and response schemas."""

import datetime as dt
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app import models, schemas
from app.services.points import HabitRecord, points_for, total_points
from app.services.streaks import best_streak, current_streak


def user_tz(user: models.User) -> ZoneInfo:
    try:
        return ZoneInfo(user.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def user_today(user: models.User) -> dt.date:
    """The user's current local date (US3: "today" follows the user's timezone)."""
    return dt.datetime.now(user_tz(user)).date()


def local_date(moment: dt.datetime, tz: ZoneInfo) -> dt.date:
    """Calendar date of a stored timestamp in `tz` (SQLite returns naive UTC)."""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.timezone.utc)
    return moment.astimezone(tz).date()


def as_utc(moment: dt.datetime | None) -> dt.datetime | None:
    """Make timestamps timezone-aware so responses always carry an offset."""
    if moment is not None and moment.tzinfo is None:
        return moment.replace(tzinfo=dt.timezone.utc)
    return moment


def completion_dates(habit: models.Habit) -> frozenset[dt.date]:
    return frozenset(c.completed_on for c in habit.completions)


def habit_out(habit: models.Habit, today: dt.date) -> schemas.HabitOut:
    done = completion_dates(habit)
    return schemas.HabitOut(
        id=habit.id,
        name=habit.name,
        weekdays=habit.weekdays,
        difficulty=habit.difficulty,
        points=points_for(habit.difficulty),
        archived=habit.archived,
        created_at=as_utc(habit.created_at),
        current_streak=current_streak(habit.weekdays, done, today),
        best_streak=best_streak(habit.weekdays, done),
    )


def today_habit_out(habit: models.Habit, today: dt.date) -> schemas.TodayHabitOut:
    done = completion_dates(habit)
    return schemas.TodayHabitOut(
        **habit_out(habit, today).model_dump(),
        done_today=today in done,
        done_yesterday=(today - dt.timedelta(days=1)) in done,
    )


def task_out(task: models.Task, today: dt.date) -> schemas.TaskOut:
    return schemas.TaskOut(
        id=task.id,
        name=task.name,
        due_date=task.due_date,
        difficulty=task.difficulty,
        points=points_for(task.difficulty),
        done=task.done,
        completed_at=as_utc(task.completed_at),
        overdue=not task.done and task.due_date is not None and task.due_date < today,
    )


def habit_record(habit: models.Habit, tz: ZoneInfo) -> HabitRecord:
    done = completion_dates(habit)
    # The client day may differ from the stored timestamp, so a completion
    # dated before creation also proves the habit existed that day.
    active_from = min([local_date(habit.created_at, tz), *done])
    return HabitRecord(
        weekdays=frozenset(habit.weekdays),
        difficulty=habit.difficulty,
        active_from=active_from,
        archived_on=local_date(habit.archived_at, tz) if habit.archived_at else None,
        completions=done,
    )


def load_habits(db: Session, user_id: int, include_archived: bool = True) -> list[models.Habit]:
    query = (
        select(models.Habit)
        .where(models.Habit.user_id == user_id)
        .options(selectinload(models.Habit.completions))
        .order_by(models.Habit.id)
    )
    if not include_archived:
        query = query.where(models.Habit.archived_at.is_(None))
    return list(db.scalars(query))


def compute_total_points(db: Session, user: models.User, habits: list[models.Habit] | None = None) -> int:
    habits = habits if habits is not None else load_habits(db, user.id)
    tz = user_tz(user)
    done_tasks = db.scalars(
        select(models.Task.difficulty).where(
            models.Task.user_id == user.id, models.Task.completed_at.is_not(None)
        )
    )
    return total_points([habit_record(h, tz) for h in habits], done_tasks)


def avatar_url(user: models.User) -> str | None:
    """Path relative to the API root; clients prefix their API base (e.g. `/api`)."""
    return f"/uploads/avatars/{user.avatar_path}" if user.avatar_path else None


def user_out(user: models.User) -> schemas.UserOut:
    return schemas.UserOut(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        username=user.username,
        bio=user.bio,
        avatar_url=avatar_url(user),
        timezone=user.timezone,
        reminder_enabled=user.reminder_enabled,
        reminder_time=user.reminder_time,
        week_starts_on=user.week_starts_on,
        country=user.country,
        language=user.language,
        goals=list(user.goals or []),
        onboarded=user.onboarded_at is not None,
        created_at=as_utc(user.created_at),
        has_password=user.password_hash is not None,
    )


def count(db: Session, query) -> int:
    return db.scalar(select(func.count()).select_from(query.subquery())) or 0
