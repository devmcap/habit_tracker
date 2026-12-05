# Habit Tracker — Frontend

React + Vite + TypeScript (strict) client for the habit tracker MVP.
Mobile-first views: **Today**, **Habits**, **Tasks**, plus **Profile** (`/me`) and
**Settings** (`/settings`). Login/registration at `/login` and `/register`; every other
route requires a session and sends you back to the page you asked for after logging in.
Demo account (after `backend/scripts/seed_demo.py`): `demo@example.com` / `demo12345`.

## Requirements

- Node.js 20+ (developed with Node 24) and npm
- The backend API running on `http://localhost:8000` (see `../backend`)

## Run

```bash
cd frontend
npm install        # first time only
npm run dev        # http://localhost:5173
```

The dev server proxies `/api/*` to the backend and strips the prefix:
`GET /api/today?date=2026-12-05` → `GET http://localhost:8000/today?date=2026-12-05`.

To point at a backend on another address:

```bash
API_TARGET=http://localhost:9000 npm run dev
```

To open it from your phone on the same Wi-Fi: `npm run dev -- --host`, then visit
`http://<your-pc-ip>:5173`.

Social sign-in buttons appear only for providers the backend has configured (see
`backend/README.md`, "Social sign-in"). Provider sign-in is a full-page navigation to
`/api/auth/oauth/<id>/start`, so it needs the proxy on the same origin as the frontend.
For local testing without real credentials, start the backend with `AUTH_DEV_PROVIDER=1`.

## Other scripts

| Command           | What it does                                         |
| ----------------- | ---------------------------------------------------- |
| `npm run build`   | Check catalogs, type-check (`tsc -b`), build to `dist/` |
| `npm run check:i18n` | Check every catalog has the same keys, arguments and tags as `en` |
| `npm run preview` | Serve the production build locally                   |
| `npm run lint`    | Lint with oxlint                                     |

## Structure

```
src/
  api.ts              Typed API client (all requests go through fetch('/api/...'), cookie session;
                      a 401 signals the auth context, which redirects to /login)
  auth.tsx            AuthProvider (GET /me), useAuth/useMe, RequireAuth route guard
  image.ts            Client-side avatar crop (square) + resize (256 px) to WebP/JPEG
  dates.ts            Local-date helpers (always local YYYY-MM-DD, never UTC)
  reload.ts           "Backend is back" signal so pages reload after an outage
  i18n/
    LocaleProvider.tsx  useLocale(): t(), rich(), number/date/weekday formatting, week start,
                        setLanguage/setCountry; useDocumentTitle()
    locale.ts         Language/region detection, locale tag, week start per country, catalog list
    format.ts         Tiny ICU MessageFormat subset (args, plural, select, <b> tags)
    errors.ts         Maps API/network/image errors to translated messages
    LanguageSwitcher.tsx  Language buttons (Settings and login/register)
    messages/en.ts    English catalog: source of truth for keys
    messages/es.ts    Spanish catalog (typed as `Catalog`, so keys must match)
  App.tsx             Routes, auth guard, shell (tab navigation + avatar), offline banner
  components/
    ui.tsx            Sheet (dialog), pickers, badges, empty/loading states
    toast.tsx         Toast notifications (with Undo actions)
    icons.tsx         Inline SVG icon set (one stroke style) + tally brand mark
    Avatar.tsx        User picture or initials
    SocialButtons.tsx Provider buttons (brand logos/colours), GET /auth/providers, error texts
  onboarding/
    options.ts        Country codes, languages, goals, starter-habit suggestions, browser defaults
    fields.tsx        Language / country / timezone / goal pickers (welcome + Settings)
    RegionSettings.tsx Settings card: language, country, goals
  pages/
    TodayPage.tsx     Today's habits + pending tasks, points, perfect day
    HabitsPage.tsx    Habit list, create/edit, archive/restore
    TasksPage.tsx     Task list with filter, create/edit, complete, delete
    WelcomePage.tsx   /welcome: language, name, country + timezone, goals, starter habits, done.
                      Logged-in users with onboarded=false are always sent here first.
    AuthPages.tsx     Login and register ("Continue with Google/Apple/Facebook" + email form;
                      shows ?error= from a failed provider sign-in)
    ProfilePage.tsx   Avatar editor, profile, stats, 365-day activity heatmap
    SettingsPage.tsx  Profile fields, timezone, week start, reminder, connected accounts
                      (link/unlink providers), email/password (set one if signed up socially),
                      sessions, export, log out, delete account
  index.css           Imports the style layers below, in order
  styles/
    tokens.css        Colour (light + dark), type, spacing, radius, motion tokens
    base.css          Element defaults, focus ring, reduced motion
    layout.css        App frame, bottom tabs (phone) / sidebar (desktop)
    components.css    Buttons, rows, check boxes, tally, forms, sheet, toast...
    pages.css         Page-specific styles (Today, Habits, Tasks, auth, Profile, Settings)
    welcome.css       Welcome flow and the shared pickers
    social.css        Provider buttons (official brand colours), "or" divider, connected accounts
```

## Languages and regional formats

Every user-facing string lives in `src/i18n/messages/*.ts`; components call `useLocale().t(key, values)`.
Messages use a small ICU subset: `{name}`, `{count, plural, one {# day} other {# days}}`, `{x, select, … other {…}}`
and `<b>…</b>` (rendered by `rich()`). Numbers passed as values are formatted for the locale.

- **Language**: the account's `language` (from `GET /me`), else the choice saved in this browser
  (`localStorage["streaks.locale"]`, set by the switchers), else the first supported browser language, else English.
- **Region**: the account's `country`, else the region of the first browser language.
- **Formatting**: short dates and standalone numbers use the country's conventions. Weekday and month names use the selected UI language.
- **Week start**: onboarding sets it from the country. Changing the country in Settings updates the week start when it still matches the previous country's default. Preferences lets the user override it.

### Adding a language

1. Copy `src/i18n/messages/es.ts` to `<code>.ts`, export it typed as `Catalog`, and translate every value.
2. Register it in `CATALOGS` in `src/i18n/locale.ts` and add the code to `Language` in `src/api.ts`
   (and to the backend's accepted languages).
3. Run `npm run check:i18n` (also part of `npm run build`): it fails on missing/extra keys, or when a
   translation uses different `{arguments}` or tags than English.
