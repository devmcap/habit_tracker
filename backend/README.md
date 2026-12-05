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

`pyjwt` + `cryptography` (ID token signatures, Apple's ES256 client secret): `cryptography`
is a compiled wheel; if Application Control ever blocks it, social sign-in keeps working
with reduced checks (see "Social sign-in").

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
app/models.py      User, UserSession, UserIdentity, OAuthFlow, Habit, Completion, Task
app/schemas.py     request/response models (API contract)
app/countries.py   ISO 3166-1 alpha-2 codes (country validation)
app/security.py    scrypt password hashing, session token helpers
app/auth.py        cookie sessions, get_current_user dependency
app/social.py      social sign-in providers: authorize URL, code exchange, ID token checks
app/identities.py  which user a social identity belongs to (sign-in / link / unlink rules)
app/dev_provider.py  DEV ONLY fake OpenID provider (off unless AUTH_DEV_PROVIDER=1)
app/avatars.py     avatar type sniffing + file storage
app/convert.py     ORM -> response glue, user timezone helpers, total points
app/services/      pure rules: streaks.py, points.py (perfect-day bonus)
app/routers/       auth.py, oauth.py (social sign-in, connected accounts), me.py (profile, onboarding, avatar, sessions, stats, export, delete),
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
- Accounts can also sign in with Google, Apple or Facebook; see "Social sign-in" below.

## Social sign-in (Google, Apple, Facebook)

OAuth 2.0 authorization-code flow, handled entirely by the backend: the browser is sent to
the provider and comes back to a callback here, which exchanges the code, signs the user in
with the normal session cookie and redirects to the frontend. Every flow uses `state`
(CSRF), a `nonce` checked inside the ID token, and PKCE S256 (Google, Facebook; Apple does
not document PKCE for the web, it relies on its signed client secret + state + nonce).

| Endpoint | What it does |
|---|---|
| `GET /auth/providers` | Configured providers, e.g. `[{"id":"google","name":"Google"}]`. The frontend shows only these. |
| `GET /auth/oauth/{provider}/start?next=/habits` | Starts sign-in / sign-up; redirects to the provider. |
| `GET` / `POST /auth/oauth/{provider}/callback` | Provider redirect target (`POST` is Apple's `form_post`). Redirects to `FRONTEND_URL + next`, or to `/login?error=<code>&provider=<id>`. |
| `GET /me/identities` | `{has_password, identities: [{provider, provider_name, email, created_at}]}` |
| `POST /me/identities/{provider}` | Starts linking a provider to the logged-in user; returns `{authorization_url}` to navigate to. Comes back to `/settings?linked=<id>` (or `?error=`). |
| `DELETE /me/identities/{provider}` | Unlink. `409` if it is the last way to sign in (no password and no other identity). |

How a flow is tracked: `/start` stores a row in `oauth_flows` (state, nonce, PKCE verifier,
intent, 10 minute expiry) and gives the browser an HttpOnly cookie `ht_oauth_flow` with a
random token that points to it (only its hash is stored). The callback must present that
cookie and the matching `state`, so a callback URL opened in another browser fails (login
CSRF); the row is deleted on first use, so a callback cannot be replayed. Apple posts the
callback cross-site, where `SameSite=Lax` cookies are not sent, so the first `POST` answers
a tiny page that re-posts the same fields from our own origin (`_bounce_form_post`).

Account rules (`app/identities.py`):

- An identity is `(provider, provider_subject)` in `user_identities`; it is never found by email.
- Unknown identity + **verified** email of an existing user: linked to that user and logged in.
- Unknown identity + email of an existing user that the provider does **not** vouch for:
  refused (`email_in_use`); log in with the password and connect it from Settings.
  Facebook emails are always treated as unverified (Facebook gives no `email_verified`).
- Unknown identity + new email: a new user **without a password** (`password_hash` NULL,
  `has_password: false` in `/me`). The display name comes from the provider; Apple only
  sends the name on the very first authorization.
- One identity per provider per user.
- Accounts without a password: `POST /me/password` without `current_password` sets the
  first one; `POST /me/email` needs a password; `DELETE /me` is confirmed with
  `{"email": "<account email>"}` instead of the password.

ID tokens (Google, Apple, dev) are verified in one function, `social.verify_id_token`:
signature against the provider's JWKS (PyJWT + `cryptography`, keys cached for an hour),
`iss`, `aud`, `exp` and `nonce`. If `cryptography` ever cannot be imported on a machine
(Windows Application Control blocks some compiled wheels), it falls back to checking the
claims without the signature, as OpenID Connect Core 3.1.3.7 allows for ID tokens received
directly from the token endpoint over TLS, and logs a warning; Apple is disabled in that
case because its client secret must be ES256-signed. On this machine `cryptography` 51
imports fine. Facebook uses the classic flow plus `GET /me?fields=id,name,email` (with
`appsecret_proof`), so there is no ID token to verify.

### Environment variables

| Variable | Meaning |
|---|---|
| `PUBLIC_BASE_URL` | The API as the **browser** reaches it; redirect URIs are `PUBLIC_BASE_URL/auth/oauth/<provider>/callback`. Default `http://localhost:5173/api` (through the Vite proxy, so cookies stay on the frontend origin). |
| `FRONTEND_URL` | Where the browser lands after a sign-in. Default `http://localhost:5173`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client (type "Web application"). |
| `APPLE_CLIENT_ID` | The **Services ID** (e.g. `com.example.habits.web`), not the App ID. |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY_PATH` | Team ID, Key ID and path to the downloaded `AuthKey_<KEYID>.p8`. Keep the `.p8` out of git. |
| `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | Meta app with the Facebook Login product. `FACEBOOK_GRAPH_VERSION` defaults to `v27.0`. |
| `AUTH_DEV_PROVIDER` | `1` turns on the fake dev provider (see below). Off by default. |

A provider appears only when all of its variables are set. Use `COOKIE_SECURE=1` in production.

### Creating the credentials

The redirect URI to register is `PUBLIC_BASE_URL/auth/oauth/<provider>/callback`, e.g.
`http://localhost:5173/api/auth/oauth/google/callback` for local dev and
`https://habits.example.com/api/auth/oauth/google/callback` in production.

- **Google**: Google Cloud console → *Google Auth Platform* → *Branding* (app name, support
  email) and *Audience* (External; add yourself as a test user while in testing) → *Clients*
  → *Create client* → *Web application*. Add the redirect URI above under *Authorized
  redirect URIs* (`http://localhost` is allowed). Copy the client ID and secret. Scopes
  used: `openid email profile` (no verification review needed).
- **Apple** (needs a paid Apple Developer account): *Certificates, IDs & Profiles* →
  *Identifiers* → an **App ID** with *Sign in with Apple* enabled → a **Services ID**
  (this is `APPLE_CLIENT_ID`), enable *Sign in with Apple* on it and *Configure*: pick the
  App ID, add your domain and the return URL. Apple **rejects `localhost` and plain HTTP**,
  so for local testing expose the frontend through an HTTPS tunnel (e.g. a
  `https://<name>.ngrok-free.app` or Cloudflare tunnel) and set `PUBLIC_BASE_URL` /
  `FRONTEND_URL` to it. Then *Keys* → new key with *Sign in with Apple* → download the
  `.p8` once (`APPLE_PRIVATE_KEY_PATH`) and note its Key ID; the Team ID is in the top
  right of the portal. The backend signs a short-lived ES256 client secret from these.
- **Facebook**: developers.facebook.com → *Create app* → use case *Authenticate and request
  data from users with Facebook Login* → *Facebook Login* → *Settings*: add the redirect URI
  to *Valid OAuth Redirect URIs* (`http://localhost` redirects are allowed while the app is
  in development mode), keep *Use Strict Mode for redirect URIs* on. *App settings* →
  *Basic* gives the App ID and App Secret. Permissions used: `public_profile`, `email`. To
  let people other than app testers sign in, switch the app to *Live* (needs a privacy
  policy URL).

### Dev provider (local testing without real credentials)

```bash
AUTH_DEV_PROVIDER=1 .venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
```

Adds a "Continue with Dev provider" button. It goes through the real redirect → consent
page → callback → code exchange path (with state, nonce and PKCE), and the consent page
lets you choose the email, name, provider user id and whether the email counts as verified,
so every linking rule can be tried by hand. **Never enable it in production**: it lets
anyone sign in as any email. As a safety net it is ignored (routes answer 404, no button)
unless `PUBLIC_BASE_URL` points at `localhost`/`127.0.0.1`, which a real deployment cannot
use, and its signing key is random per process.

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
