"""Serve uploaded files. Avatar names are random and unguessable, so no auth is required
(an <img> tag can load them, and they would be visible to other users once profiles are shared)."""

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app import avatars

router = APIRouter(prefix="/uploads", tags=["uploads"])


@router.get("/avatars/{name}")
def get_avatar(name: str) -> FileResponse:
    path = avatars.avatar_file(name)
    if path is None:
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(
        path,
        media_type=avatars.MEDIA_TYPES[path.suffix.lstrip(".")],
        headers={
            # A new upload gets a new name, so the file at a given URL never changes.
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )
