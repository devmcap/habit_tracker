import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.auth import CurrentUser
from app.convert import habit_out, load_habits, user_today
from app.db import get_db
from app.models import utcnow

router = APIRouter(prefix="/habits", tags=["habits"])

DbSession = Annotated[Session, Depends(get_db)]
# Optional reference day (client local date); defaults to today in the user's timezone.
TodayParam = Annotated[
    dt.date | None,
    Query(description="Client local date used as 'today'. Defaults to today in the user's timezone."),
]


def get_habit_or_404(db: Session, user: models.User, habit_id: int) -> models.Habit:
    """Another user's habit is reported as missing, not forbidden (US4: no existence leak)."""
    habit = db.get(models.Habit, habit_id)
    if habit is None or habit.user_id != user.id:
        raise HTTPException(status_code=404, detail="Habit not found")
    return habit


def check_completion_window(day: dt.date, today: dt.date) -> None:
    """D3: a habit can be completed (or un-completed) only for today or yesterday."""
    if day not in (today, today - dt.timedelta(days=1)):
        raise HTTPException(status_code=400, detail="Completions are only allowed for today or yesterday")


@router.get("", response_model=list[schemas.HabitOut])
def list_habits(db: DbSession, user: CurrentUser, include_archived: bool = False, today: TodayParam = None):
    ref = today or user_today(user)
    return [habit_out(h, ref) for h in load_habits(db, user.id, include_archived)]


@router.post("", response_model=schemas.HabitOut, status_code=status.HTTP_201_CREATED)
def create_habit(payload: schemas.HabitCreate, db: DbSession, user: CurrentUser):
    habit = models.Habit(
        user_id=user.id, name=payload.name, weekdays=payload.weekdays, difficulty=payload.difficulty
    )
    db.add(habit)
    db.commit()
    db.refresh(habit)
    return habit_out(habit, user_today(user))


@router.patch("/{habit_id}", response_model=schemas.HabitOut)
def update_habit(
    habit_id: int, payload: schemas.HabitUpdate, db: DbSession, user: CurrentUser, today: TodayParam = None
):
    habit = get_habit_or_404(db, user, habit_id)
    changes = payload.model_dump(exclude_unset=True)
    if "archived" in changes:
        archived = changes.pop("archived")
        if archived and habit.archived_at is None:
            habit.archived_at = utcnow()
        elif not archived:
            habit.archived_at = None
    for field, value in changes.items():
        setattr(habit, field, value)
    db.commit()
    db.refresh(habit)
    return habit_out(habit, today or user_today(user))


@router.delete("/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_habit(habit_id: int, db: DbSession, user: CurrentUser):
    """Archive instead of deleting so the completion history (streaks, points) is kept."""
    habit = get_habit_or_404(db, user, habit_id)
    if habit.archived_at is None:
        habit.archived_at = utcnow()
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{habit_id}/completions",
    response_model=schemas.CompletionOut,
    status_code=status.HTTP_201_CREATED,
)
def complete_habit(
    habit_id: int, payload: schemas.CompletionCreate, db: DbSession, user: CurrentUser, today: TodayParam = None
):
    get_habit_or_404(db, user, habit_id)
    check_completion_window(payload.date, today or user_today(user))

    exists = db.scalar(
        select(models.Completion.id).where(
            models.Completion.habit_id == habit_id, models.Completion.completed_on == payload.date
        )
    )
    if exists is not None:
        raise HTTPException(status_code=409, detail="Habit already completed on that date")

    completion = models.Completion(habit_id=habit_id, completed_on=payload.date)
    db.add(completion)
    try:
        db.commit()
    except IntegrityError:  # concurrent duplicate request
        db.rollback()
        raise HTTPException(status_code=409, detail="Habit already completed on that date")
    return completion


@router.delete("/{habit_id}/completions/{day}", status_code=status.HTTP_204_NO_CONTENT)
def uncomplete_habit(habit_id: int, day: dt.date, db: DbSession, user: CurrentUser, today: TodayParam = None):
    """Undo a completion. Idempotent: deleting a missing completion is still 204."""
    get_habit_or_404(db, user, habit_id)
    check_completion_window(day, today or user_today(user))
    completion = db.scalar(
        select(models.Completion).where(
            models.Completion.habit_id == habit_id, models.Completion.completed_on == day
        )
    )
    if completion is not None:
        db.delete(completion)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
