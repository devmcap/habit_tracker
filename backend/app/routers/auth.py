from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.auth import clear_session_cookie, find_session, start_session
from app.convert import user_out
from app.db import get_db
from app.security import DUMMY_PASSWORD_HASH, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])

DbSession = Annotated[Session, Depends(get_db)]

EMAIL_TAKEN = "An account with this email already exists"
BAD_CREDENTIALS = "Incorrect email or password"


@router.post("/register", response_model=schemas.UserOut, status_code=status.HTTP_201_CREATED)
def register(payload: schemas.RegisterIn, request: Request, response: Response, db: DbSession):
    if db.scalar(select(models.User.id).where(models.User.email == payload.email)) is not None:
        raise HTTPException(status_code=409, detail=EMAIL_TAKEN)
    user = models.User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name or "",
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:  # concurrent registration with the same email
        db.rollback()
        raise HTTPException(status_code=409, detail=EMAIL_TAKEN)
    db.refresh(user)
    start_session(db, user, request, response)
    return user_out(user)


@router.post("/login", response_model=schemas.UserOut)
def login(payload: schemas.LoginIn, request: Request, response: Response, db: DbSession):
    user = db.scalar(select(models.User).where(models.User.email == payload.email))
    # Always run the hash so unknown emails are not faster to reject.
    # Social-only accounts have no password: they can only sign in through their provider.
    has_password = user is not None and user.password_hash is not None
    valid = verify_password(payload.password, user.password_hash if has_password else DUMMY_PASSWORD_HASH)
    if not has_password or not valid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=BAD_CREDENTIALS)
    start_session(db, user, request, response)
    return user_out(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: DbSession) -> None:
    """End the current session. Works (and is a no-op) when not logged in."""
    session = find_session(db, request)
    if session is not None:
        db.delete(session)
        db.commit()
    clear_session_cookie(response)
