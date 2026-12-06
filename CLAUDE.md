# Habit Tracker

Mobile-first habit and task tracker for me and a few friends. Product definition and
decisions: `docs/product.md`. Setup details: `backend/README.md`, `frontend/README.md`.

- `backend/`: FastAPI + SQLAlchemy 2 + Pydantic v2, SQLite in dev.
- `frontend/`: React 19 + Vite + TypeScript (strict), react-router, oxlint. No UI library.

## Commands

Backend (from `backend/`; always use the venv python, never bare `python`):

```bash
.venv/Scripts/python -m pytest -q                          # tests
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
.venv/Scripts/python scripts/seed_demo.py                  # demo data
```

Frontend (from `frontend/`):

```bash
npm run dev          # http://localhost:5173, proxies /api/* to :8000 (prefix stripped)
npm run lint         # oxlint
npm run check:i18n   # every catalog must match English keys and ICU signatures
npm run build        # runs check:i18n + tsc first
```

Demo account after seeding: `demo@example.com` / `demo12345`.

## Gotchas

- **No migrations.** Tables come from `create_all`. After a schema change, delete
  `backend/habit_tracker.db` and re-run `seed_demo.py` (dev data only).
- **Windows Smart App Control** can block SQLAlchemy's compiled extension
  (`DLL load failed while importing _collections_cy`). Fix: install the pure-Python wheel,
  see `backend/README.md`.
- **i18n:** every user-facing string goes through the catalogs in
  `frontend/src/i18n/messages/` for all 8 languages (en, es, de, fr, it, nl, pl, pt).
  A key missing in any language fails the build.
- "Today" is the user's local day (their timezone), never the server's.
- Streaks are computed from completions, never stored as counters.
- Social sign-in can be tested locally with `AUTH_DEV_PROVIDER=1` (see backend README).

## Automatic checks (hooks in `.claude/settings.json`)

- After editing a `.ts`/`.tsx` file in `frontend/`, oxlint runs on it. Errors come back
  as feedback; warnings arrive as context (some predate your edit).
- Before a turn ends, `pytest` runs if `backend/` has uncommitted changes and
  `check:i18n` if `frontend/` does. A failure keeps the turn going until fixed.

## How I work

- When I list several changes, use one agent per change, in parallel, each in its own git
  worktree on a `feat/*` branch.
- UI work: follow the design memory (no stock "AI-made" look). Load the
  `frontend-design` skill for new or reshaped UI.
- Forms: no native browser validation bubbles. Use custom inline errors and mark
  required fields with asterisks.
