"""Avatar files on disk: type sniffing, storage and removal.

Images are resized client-side, so the server only checks the real file type
(magic bytes, not the client's content-type) and the size, then stores the bytes
under UPLOAD_DIR/avatars with a random name.
"""

import re
import secrets
from pathlib import Path

from app import config

# Extension -> media type for the formats we accept.
MEDIA_TYPES = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}
_NAME_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}\.(png|jpg|webp)$")


def avatar_dir() -> Path:
    return config.UPLOAD_DIR / "avatars"


def sniff_image_type(data: bytes) -> str | None:
    """Return 'png', 'jpg' or 'webp' from the file signature, or None."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def save_avatar(data: bytes, ext: str) -> str:
    folder = avatar_dir()
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_urlsafe(18)}.{ext}"
    (folder / name).write_bytes(data)
    return name


def avatar_file(name: str) -> Path | None:
    """Resolve a stored avatar name to its file; None for anything suspicious or missing."""
    if not _NAME_RE.match(name):
        return None
    path = avatar_dir() / name
    return path if path.is_file() else None


def delete_avatar(name: str | None) -> None:
    if not name:
        return
    path = avatar_file(name)
    if path is not None:
        path.unlink(missing_ok=True)
