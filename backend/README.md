# Habit Tracker API (backend)

FastAPI + SQLAlchemy 2 + Pydantic v2. Interactive docs at http://localhost:8000/docs when running.

## Setup (from `backend/`)

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # Windows (Git Bash)
```

> **Windows Smart App Control / Application Control** may block SQLAlchemy's compiled
> extensions (`DLL load failed while importing _collections_cy`). If so, install the
> pure-Python wheel instead:
>
> ```bash
> .venv/Scripts/python -m pip download sqlalchemy==2.1.10 --no-deps --only-binary=:all: --platform any -d wheels
> .venv/Scripts/python -m pip install --force-reinstall --no-deps wheels/sqlalchemy-2.1.10-py3-none-any.whl
> ```

## Run

```bash
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
```

The database comes from `DATABASE_URL` (default `sqlite:///./habit_tracker.db`, created
automatically). For PostgreSQL install a driver (for example `psycopg[binary]`) and set
`DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/habit_tracker`.
Tables are created on startup with `create_all` until Alembic is added. There are no
migrations yet: after a schema change, delete `habit_tracker.db` (dev data only) and re-seed.

## Demo data

```bash
.venv/Scripts/python scripts/seed_demo.py
```

Creates `demo@example.com` / `demo12345` ("Miguel") with four habits, ~60 days of
completions, an archived habit and some tasks. Idempotent: it deletes and recreates the
demo user each run (completions are inserted directly, since the API only allows
today/yesterday).

## Test

```bash
.venv/Scripts/python -m pytest -q
```

Tests use an isolated in-memory SQLite database; they never touch `habit_tracker.db`.

## Layout

```
app/main.py        app, CORS (http://localhost:5173), routers
app/config.py      env settings (cookie, upload dir, session TTL)
app/db.py          engine, session, get_db dependency
app/models.py      User, UserSession, Habit, Completion, Task
app/schemas.py     request/response models (API contract)
app/countries.py   ISO 3166-1 alpha-2 codes (country validation)
app/security.py    scrypt password hashing, session token helpers
app/auth.py        cookie sessions, get_current_user dependency
app/avatars.py     avatar type sniffing + file storage
app/convert.py     ORM -> response glue, user timezone helpers, total points
app/services/      pure rules: streaks.py, points.py (perfect-day bonus)
app/routers/       auth.py, me.py (profile, onboarding, avatar, sessions, stats, export, delete),
                   habits.py (incl. completions), tasks.py, today.py, uploads.py
scripts/           seed_demo.py
tests/             unit tests for rules + API tests (auth, isolation, account)
```

## Accounts and sessions

- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`. Everything else except
  `/health` and `/uploads/...` requires a session; habits/tasks/completions are scoped to
  the user, and another user's ids answer 404.
- Passwords: stdlib `hashlib.scrypt` with a per-user random salt (no compiled wheels needed).
- Sessions: a random token in an HttpOnly, SameSite=Lax cookie (`ht_session`); only its
  SHA-256 is stored in the `sessions` table. 30-day sliding expiry. Changing the password
  signs out every other session.
- Env: `COOKIE_SECURE=1` when served over HTTPS, `SESSION_TTL_DAYS` (default 30),
  `UPLOAD_DIR` (default `backend/uploads`, git-ignored).

## Avatars

`PUT /me/avatar` (multipart field `file`) accepts PNG/JPEG/WebP up to 2 MB, checked by
magic bytes. The frontend crops/resizes to 256 px before uploading (no Pillow here).
Files are stored as `UPLOAD_DIR/avatars/<random>.<ext>` and served at
`GET /uploads/avatars/<name>`. `avatar_url` in responses is **relative to the API root**
(`/uploads/avatars/x.webp`); clients prefix their API base, so through the Vite proxy the
browser loads `/api/uploads/avatars/x.webp`.

## Welcome form (onboarding)

New users (and any user with `onboarded_at` NULL) are sent by the frontend to `/welcome`.
`POST /me/onboarding` takes `{display_name, country, language, timezone, goals,
starter_habits?: [{name, weekdays, difficulty}]}`, creates the starter habits (max 8),
sets `onboarded_at` and returns the user. It answers 409 if the user is already
onboarded; afterwards `PATCH /me` edits `country`, `language` and `goals`.

- `country`: ISO 3166-1 alpha-2, normalized to uppercase, checked against the list in
  `app/countries.py` (plain data, no compiled dependency). Empty/null clears it.
- `language`: `"es"` or `"en"` (a region like `es-ES` is reduced to `es`). Null means
  "follow the browser".
- `goals`: subset of `health, fitness, productivity, learning, mindfulness, finances,
  relationships, other`, stored unique and in that order.
- User JSON adds `country`, `language`, `goals` and `onboarded` (bool).

**These columns are new: recreate the dev database** (delete `habit_tracker.db` and run
`scripts/seed_demo.py`; the demo user is already onboarded with country `ES`, language `es`).

## Notes on "today"

"Today" is the user's local date in their timezone (`timezone` on the user, default
`Europe/Madrid`, editable via `PATCH /me`). `GET /today?date=` can still pass it
explicitly, and endpoints that depend on today (streaks, `overdue`, the today/yesterday
completion window) accept an optional `?today=YYYY-MM-DD`; without it they use the user's
timezone. Windows needs the `tzdata` package for `zoneinfo` (in requirements).
