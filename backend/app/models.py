"""ORM models.

Every habit and task belongs to one user (`user_id`); completions reach their
user through the habit. Deleting a user deletes all of their rows (ORM cascades,
so it works on SQLite without `PRAGMA foreign_keys`).
"""

import datetime as dt

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Time, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.config import DEFAULT_TIMEZONE
from app.db import Base


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Stored normalized (trimmed, lowercase) so uniqueness is case-insensitive.
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    # NULL for accounts created through a social provider that never set a password.
    password_hash: Mapped[str | None] = mapped_column(String(255), default=None)
    display_name: Mapped[str] = mapped_column(String(50))
    # Public handle, stored lowercase; optional.
    username: Mapped[str | None] = mapped_column(String(30), unique=True, default=None)
    bio: Mapped[str] = mapped_column(String(160), default="")
    # File name inside UPLOAD_DIR/avatars, or NULL.
    avatar_path: Mapped[str | None] = mapped_column(String(100), default=None)
    # IANA name; decides what "today" means for this user (US3).
    timezone: Mapped[str] = mapped_column(String(64), default=DEFAULT_TIMEZONE)
    reminder_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    reminder_time: Mapped[dt.time] = mapped_column(Time, default=dt.time(8, 0))
    # 0 = Monday, 6 = Sunday (display preference only).
    week_starts_on: Mapped[int] = mapped_column(Integer, default=0)
    # Welcome form. ISO 3166-1 alpha-2 (e.g. "ES"); NULL = not given.
    country: Mapped[str | None] = mapped_column(String(2), default=None)
    # UI language, BCP 47 primary tag ("es", "en"); NULL = follow the browser.
    language: Mapped[str | None] = mapped_column(String(8), default=None)
    # What the user wants the app for: subset of schemas.GOALS, in that order.
    goals: Mapped[list[str]] = mapped_column(JSON, default=list)
    # When the welcome flow was completed; NULL sends the user to it.
    onboarded_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    habits: Mapped[list["Habit"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    tasks: Mapped[list["Task"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    sessions: Mapped[list["UserSession"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    identities: Mapped[list["UserIdentity"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", order_by="UserIdentity.id"
    )


class UserSession(Base):
    """A logged-in browser. The cookie holds a random token; only its hash is stored."""

    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    user_agent: Mapped[str] = mapped_column(String(255), default="")

    user: Mapped[User] = relationship(back_populates="sessions")


class UserIdentity(Base):
    """A social sign-in account (Google, Apple, Facebook...) linked to a user.

    `provider_subject` is the provider's stable user id (`sub`); the email is only a
    snapshot from the last sign-in, never used to find the identity again.
    """

    __tablename__ = "user_identities"
    __table_args__ = (UniqueConstraint("provider", "provider_subject", name="uq_identity_provider_subject"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(20))
    provider_subject: Mapped[str] = mapped_column(String(255))
    email: Mapped[str | None] = mapped_column(String(254), default=None)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    user: Mapped[User] = relationship(back_populates="identities")


class OAuthFlow(Base):
    """One sign-in attempt in progress (between "redirect to provider" and its callback).

    The browser holds a random token in a short-lived cookie; only its hash is stored.
    The row carries what must match on the way back (state, nonce, PKCE verifier) and is
    deleted when the callback consumes it, so each flow works once.
    """

    __tablename__ = "oauth_flows"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    provider: Mapped[str] = mapped_column(String(20))
    state: Mapped[str] = mapped_column(String(100))
    nonce: Mapped[str] = mapped_column(String(100))
    code_verifier: Mapped[str] = mapped_column(String(128))
    # "login" (sign in or sign up) or "link" (add a provider to the logged-in user).
    intent: Mapped[str] = mapped_column(String(10))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), default=None)
    # Frontend path to return to after a successful login.
    next_path: Mapped[str] = mapped_column(String(200), default="/")
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))


class Habit(Base):
    __tablename__ = "habits"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    # Scheduled weekdays, 0 = Monday ... 6 = Sunday, stored sorted and unique.
    weekdays: Mapped[list[int]] = mapped_column(JSON)
    difficulty: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # Archiving keeps the history; NULL means active.
    archived_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), default=None)

    user: Mapped[User] = relationship(back_populates="habits")
    completions: Mapped[list["Completion"]] = relationship(
        back_populates="habit", cascade="all, delete-orphan", order_by="Completion.completed_on"
    )

    @property
    def archived(self) -> bool:
        return self.archived_at is not None


class Completion(Base):
    """The fact "habit H was done on local date D". Source of truth for streaks and points."""

    __tablename__ = "habit_completions"
    __table_args__ = (UniqueConstraint("habit_id", "completed_on", name="uq_completion_habit_day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    habit_id: Mapped[int] = mapped_column(ForeignKey("habits.id", ondelete="CASCADE"), index=True)
    completed_on: Mapped[dt.date] = mapped_column(Date)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    habit: Mapped[Habit] = relationship(back_populates="completions")


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    due_date: Mapped[dt.date | None] = mapped_column(Date, default=None)
    difficulty: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # NULL means pending.
    completed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), default=None)

    user: Mapped[User] = relationship(back_populates="tasks")

    @property
    def done(self) -> bool:
        return self.completed_at is not None
