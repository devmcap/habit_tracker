"""Create (or recreate) the demo account with ~60 days of history.

Run from backend/:

    .venv/Scripts/python scripts/seed_demo.py

Idempotent: an existing demo user is deleted (with all their data and avatar)
and created again. Uses DATABASE_URL like the app does. Completions are inserted
directly because the API only accepts today/yesterday.
"""

import datetime as dt
import random
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select  # noqa: E402

from app import avatars, models  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.security import hash_password  # noqa: E402

EMAIL = "demo@example.com"
PASSWORD = "demo12345"
TIMEZONE = "Europe/Madrid"
HISTORY_DAYS = 60

EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

# name, weekdays, difficulty, completion rate, days of guaranteed recent streak, done today
HABITS = [
    ("Beber agua", EVERY_DAY, "easy", 0.9, 14, True),
    ("Leer 10 páginas", EVERY_DAY, "medium", 0.7, 5, False),
    ("Ir al gimnasio", [0, 2, 4], "hard", 0.8, 4, False),
    ("Meditar", [0, 1, 2, 3, 4], "easy", 0.6, 2, False),
]

# name, difficulty, due in N days (None = no date), completed N days ago (None = pending)
TASKS = [
    ("Pedir cita con el dentista", "easy", None, 12),
    ("Renovar el DNI", "hard", -20, 18),
    ("Ordenar el escritorio", "medium", None, 6),
    ("Comprar zapatillas de correr", "medium", -2, 1),
    ("Llamar a la abuela", "easy", 0, None),
    ("Preparar la declaración de la renta", "hard", 10, None),
    ("Revisar el presupuesto mensual", "medium", -1, None),
]


def local_noon(day: dt.date, tz: ZoneInfo) -> dt.datetime:
    return dt.datetime.combine(day, dt.time(12, 0), tzinfo=tz).astimezone(dt.timezone.utc)


def seed() -> None:
    Base.metadata.create_all(bind=engine)
    tz = ZoneInfo(TIMEZONE)
    today = dt.datetime.now(tz).date()
    start = today - dt.timedelta(days=HISTORY_DAYS)
    rng = random.Random(2026)

    with SessionLocal() as db:
        existing = db.scalar(select(models.User).where(models.User.email == EMAIL))
        if existing is not None:
            avatars.delete_avatar(existing.avatar_path)
            db.delete(existing)
            db.commit()

        user = models.User(
            email=EMAIL,
            password_hash=hash_password(PASSWORD),
            display_name="Miguel",
            username="miguel",
            bio="Construyendo hábitos poco a poco.",
            timezone=TIMEZONE,
            reminder_enabled=True,
            reminder_time=dt.time(8, 0),
            week_starts_on=0,
            country="ES",
            language="es",
            goals=["health", "fitness", "learning", "mindfulness"],
            onboarded_at=local_noon(start - dt.timedelta(days=2), tz),
            created_at=local_noon(start - dt.timedelta(days=2), tz),
        )
        db.add(user)
        db.flush()

        completions = 0
        for name, weekdays, difficulty, rate, streak_days, done_today in HABITS:
            habit = models.Habit(
                user_id=user.id,
                name=name,
                weekdays=weekdays,
                difficulty=difficulty,
                created_at=local_noon(start, tz),
            )
            db.add(habit)
            db.flush()
            streak_from = today - dt.timedelta(days=streak_days)
            for offset in range(HISTORY_DAYS + 1):
                day = start + dt.timedelta(days=offset)
                if day.weekday() not in weekdays:
                    continue
                if day == today:
                    done = done_today
                elif day >= streak_from:
                    done = True
                else:
                    done = rng.random() < rate
                if done:
                    db.add(models.Completion(habit_id=habit.id, completed_on=day, created_at=local_noon(day, tz)))
                    completions += 1

        # A habit that was tried and archived, so the profile shows some history.
        archived = models.Habit(
            user_id=user.id,
            name="Correr 5 km",
            weekdays=[1, 3, 5],
            difficulty="hard",
            created_at=local_noon(start, tz),
            archived_at=local_noon(today - dt.timedelta(days=25), tz),
        )
        db.add(archived)
        db.flush()
        for offset in range(HISTORY_DAYS - 25):
            day = start + dt.timedelta(days=offset)
            if day.weekday() in (1, 3, 5) and rng.random() < 0.5:
                db.add(models.Completion(habit_id=archived.id, completed_on=day, created_at=local_noon(day, tz)))
                completions += 1

        for name, difficulty, due_in, done_ago in TASKS:
            db.add(
                models.Task(
                    user_id=user.id,
                    name=name,
                    difficulty=difficulty,
                    due_date=today + dt.timedelta(days=due_in) if due_in is not None else None,
                    created_at=local_noon(today - dt.timedelta(days=25), tz),
                    completed_at=local_noon(today - dt.timedelta(days=done_ago), tz) if done_ago is not None else None,
                )
            )

        db.commit()
        print(f"Demo user ready: {EMAIL} / {PASSWORD} ({len(HABITS) + 1} habits, {completions} completions, {len(TASKS)} tasks)")


if __name__ == "__main__":
    seed()
