"""Runtime settings read from environment variables (all optional for local dev)."""

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _env_flag(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


# Session cookie. Set COOKIE_SECURE=1 when served over HTTPS.
SESSION_COOKIE_NAME = os.getenv("SESSION_COOKIE_NAME", "ht_session")
COOKIE_SECURE = _env_flag("COOKIE_SECURE", False)
SESSION_TTL_DAYS = int(os.getenv("SESSION_TTL_DAYS", "30"))

# User uploads (avatars). Tests point this at a temporary directory.
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", str(BACKEND_DIR / "uploads")))
AVATAR_MAX_BYTES = 2 * 1024 * 1024

DEFAULT_TIMEZONE = "Europe/Madrid"

# ---------- Social sign-in (OAuth 2.0 / OpenID Connect) ----------
# Each provider is enabled only when its credentials are set; see README "Social sign-in".

# Public URL of this API as the *browser* reaches it (provider redirect URIs are built
# from it). In dev the frontend proxies /api to the backend, so it is the Vite origin + /api.
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "http://localhost:5173/api").rstrip("/")
# Where the browser is sent after a sign-in finishes (or fails).
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")

APPLE_CLIENT_ID = os.getenv("APPLE_CLIENT_ID", "")  # the Services ID, e.g. com.example.web
APPLE_TEAM_ID = os.getenv("APPLE_TEAM_ID", "")
APPLE_KEY_ID = os.getenv("APPLE_KEY_ID", "")
APPLE_PRIVATE_KEY_PATH = os.getenv("APPLE_PRIVATE_KEY_PATH", "")  # the downloaded AuthKey_XXXX.p8

FACEBOOK_APP_ID = os.getenv("FACEBOOK_APP_ID", "")
FACEBOOK_APP_SECRET = os.getenv("FACEBOOK_APP_SECRET", "")
FACEBOOK_GRAPH_VERSION = os.getenv("FACEBOOK_GRAPH_VERSION", "v27.0")

# DEV ONLY: a fake provider that simulates the whole redirect/callback flow locally.
# Off by default, and ignored unless PUBLIC_BASE_URL points at localhost (see social.py).
AUTH_DEV_PROVIDER = _env_flag("AUTH_DEV_PROVIDER", False)

# How long a started sign-in may take before its state expires.
OAUTH_FLOW_TTL_MINUTES = 10
