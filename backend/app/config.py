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
