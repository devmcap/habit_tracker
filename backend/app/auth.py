"""Cookie sessions: creating/ending them and the `get_current_user` dependency."""

import datetime as dt
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import config, models
from app.db import get_db
from app.models import utcnow
from app.security import hash_token, new_session_token

# Refresh last_seen_at / extend the expiry at most this often (avoids a write per request).
_TOUCH_INTERVAL = dt.timedelta(minutes=5)


def as_aware(moment: dt.datetime) -> dt.datetime:
    """SQLite returns naive datetimes; they are stored as UTC."""
    return moment if moment.tzinfo is not None else moment.replace(tzinfo=dt.timezone.utc)


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=config.SESSION_COOKIE_NAME,
        value=token,
        max_age=config.SESSION_TTL_DAYS * 24 * 3600,
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=config.SESSION_COOKIE_NAME, path="/", httponly=True, secure=config.COOKIE_SECURE, samesite="lax"
    )


def start_session(db: Session, user: models.User, request: Request, response: Response) -> models.UserSession:
    """Create a session row for `user` and send its token as the cookie."""
    token = new_session_token()
    now = utcnow()
    session = models.UserSession(
        user_id=user.id,
        token_hash=hash_token(token),
        created_at=now,
        last_seen_at=now,
        expires_at=now + dt.timedelta(days=config.SESSION_TTL_DAYS),
        user_agent=(request.headers.get("user-agent") or "")[:255],
    )
    db.add(session)
    db.commit()
    _set_cookie(response, token)
    return session


def find_session(db: Session, request: Request) -> models.UserSession | None:
    token = request.cookies.get(config.SESSION_COOKIE_NAME)
    if not token:
        return None
    session = db.scalar(select(models.UserSession).where(models.UserSession.token_hash == hash_token(token)))
    if session is None:
        return None
    if as_aware(session.expires_at) <= utcnow():
        db.delete(session)
        db.commit()
        return None
    return session


@dataclass
class Auth:
    user: models.User
    session: models.UserSession


def get_auth(request: Request, response: Response, db: Annotated[Session, Depends(get_db)]) -> Auth:
    session = find_session(db, request)
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    # Sliding expiry: active users stay logged in.
    now = utcnow()
    if now - as_aware(session.last_seen_at) > _TOUCH_INTERVAL:
        session.last_seen_at = now
        session.expires_at = now + dt.timedelta(days=config.SESSION_TTL_DAYS)
        db.commit()
        token = request.cookies[config.SESSION_COOKIE_NAME]
        _set_cookie(response, token)
    return Auth(user=session.user, session=session)


def get_current_user(auth: Annotated[Auth, Depends(get_auth)]) -> models.User:
    return auth.user


CurrentAuth = Annotated[Auth, Depends(get_auth)]
CurrentUser = Annotated[models.User, Depends(get_current_user)]


def revoke_other_sessions(db: Session, user_id: int, keep_session_id: int) -> None:
    db.execute(
        delete(models.UserSession).where(
            models.UserSession.user_id == user_id, models.UserSession.id != keep_session_id
        )
    )
