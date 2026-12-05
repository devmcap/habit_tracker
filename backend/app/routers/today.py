import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import models, schemas
from app.convert import (
    compute_total_points,
    habit_record,
    load_habits,
    local_date,
    task_out,
    today_habit_out,
    user_today,
    user_tz,
)
from app.auth import CurrentUser
from app.db import get_db
from app.services.points import is_perfect_day

router = APIRouter(prefix="/today", tags=["today"])


@router.get("", response_model=schemas.TodayOut)
def get_today(
    db: Annotated[Session, Depends(get_db)],
    user: CurrentUser,
    day: Annotated[
        dt.date | None,
        Query(alias="date", description="Client local date (YYYY-MM-DD). Defaults to today in the user's timezone."),
    ] = None,
):
    day = day or user_today(user)
    tz = user_tz(user)
    all_habits = load_habits(db, user.id)

    habits = [
        today_habit_out(h, day)
        for h in all_habits
        if not h.archived and day.weekday() in h.weekdays
    ]

    # Pending tasks due by that day (or undated), plus tasks completed that day.
    candidates = db.scalars(
        select(models.Task)
        .where(
            models.Task.user_id == user.id,
            or_(
                models.Task.completed_at.is_not(None),
                models.Task.due_date.is_(None),
                models.Task.due_date <= day,
            )
        )
        .order_by(models.Task.id)
    )
    tasks = [
        task_out(t, day)
        for t in candidates
        if (not t.done and (t.due_date is None or t.due_date <= day))
        or (t.done and local_date(t.completed_at, tz) == day)
    ]

    return schemas.TodayOut(
        date=day,
        habits=habits,
        tasks=tasks,
        total_points=compute_total_points(db, user, all_habits),
        perfect_day=is_perfect_day(day, [habit_record(h, tz) for h in all_habits]),
    )
