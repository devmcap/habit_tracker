import datetime as dt
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models, schemas
from app.auth import CurrentUser
from app.convert import task_out, user_today
from app.db import get_db
from app.models import utcnow

router = APIRouter(prefix="/tasks", tags=["tasks"])

DbSession = Annotated[Session, Depends(get_db)]
TodayParam = Annotated[
    dt.date | None,
    Query(description="Client local date used to compute 'overdue'. Defaults to today in the user's timezone."),
]


def get_task_or_404(db: Session, user: models.User, task_id: int) -> models.Task:
    """Another user's task is reported as missing (US4)."""
    task = db.get(models.Task, task_id)
    if task is None or task.user_id != user.id:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@router.get("", response_model=list[schemas.TaskOut])
def list_tasks(
    db: DbSession,
    user: CurrentUser,
    status_filter: Annotated[Literal["pending", "done", "all"], Query(alias="status")] = "all",
    today: TodayParam = None,
):
    query = select(models.Task).where(models.Task.user_id == user.id).order_by(models.Task.id)
    if status_filter == "pending":
        query = query.where(models.Task.completed_at.is_(None))
    elif status_filter == "done":
        query = query.where(models.Task.completed_at.is_not(None))
    ref = today or user_today(user)
    return [task_out(t, ref) for t in db.scalars(query)]


@router.post("", response_model=schemas.TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(payload: schemas.TaskCreate, db: DbSession, user: CurrentUser, today: TodayParam = None):
    task = models.Task(
        user_id=user.id, name=payload.name, due_date=payload.due_date, difficulty=payload.difficulty
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return task_out(task, today or user_today(user))


@router.patch("/{task_id}", response_model=schemas.TaskOut)
def update_task(
    task_id: int, payload: schemas.TaskUpdate, db: DbSession, user: CurrentUser, today: TodayParam = None
):
    task = get_task_or_404(db, user, task_id)
    changes = payload.model_dump(exclude_unset=True)
    if "done" in changes:
        done = changes.pop("done")
        if done and task.completed_at is None:
            task.completed_at = utcnow()
        elif not done:
            task.completed_at = None
    for field, value in changes.items():
        setattr(task, field, value)
    db.commit()
    db.refresh(task)
    return task_out(task, today or user_today(user))


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: int, db: DbSession, user: CurrentUser):
    db.delete(get_task_or_404(db, user, task_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
