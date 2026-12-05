"""Pydantic request/response models (the API contract)."""

import datetime as dt
import re
from typing import Annotated, Literal, get_args
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.countries import COUNTRY_CODES

Difficulty = Literal["easy", "medium", "hard"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
TaskName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Weekday = Annotated[int, Field(ge=0, le=6)]
Weekdays = Annotated[list[Weekday], Field(min_length=1)]


def _normalize_weekdays(value: list[int] | None) -> list[int] | None:
    return None if value is None else sorted(set(value))


def _reject_explicit_nulls(model: BaseModel, fields: tuple[str, ...]) -> None:
    for name in fields:
        if name in model.model_fields_set and getattr(model, name) is None:
            raise ValueError(f"{name} cannot be null")


# ---------- Habits ----------


class HabitCreate(BaseModel):
    name: Name
    weekdays: Weekdays
    difficulty: Difficulty

    _weekdays = field_validator("weekdays")(_normalize_weekdays)


class HabitUpdate(BaseModel):
    name: Name | None = None
    weekdays: Weekdays | None = None
    difficulty: Difficulty | None = None
    archived: bool | None = None

    _weekdays = field_validator("weekdays")(_normalize_weekdays)

    @model_validator(mode="after")
    def no_nulls(self) -> "HabitUpdate":
        _reject_explicit_nulls(self, ("name", "weekdays", "difficulty", "archived"))
        return self


class HabitOut(BaseModel):
    id: int
    name: str
    weekdays: list[int]
    difficulty: Difficulty
    points: int
    archived: bool
    created_at: dt.datetime
    current_streak: int
    best_streak: int


class TodayHabitOut(HabitOut):
    done_today: bool
    done_yesterday: bool


class CompletionCreate(BaseModel):
    date: dt.date


class CompletionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    habit_id: int
    completed_on: dt.date


# ---------- Tasks ----------


class TaskCreate(BaseModel):
    name: TaskName
    due_date: dt.date | None = None
    difficulty: Difficulty


class TaskUpdate(BaseModel):
    name: TaskName | None = None
    due_date: dt.date | None = None  # explicit null clears the due date
    difficulty: Difficulty | None = None
    done: bool | None = None

    @model_validator(mode="after")
    def no_nulls(self) -> "TaskUpdate":
        _reject_explicit_nulls(self, ("name", "difficulty", "done"))
        return self


class TaskOut(BaseModel):
    id: int
    name: str
    due_date: dt.date | None
    difficulty: Difficulty
    points: int
    done: bool
    completed_at: dt.datetime | None
    overdue: bool


# ---------- Today ----------


class TodayOut(BaseModel):
    date: dt.date
    habits: list[TodayHabitOut]
    tasks: list[TaskOut]
    total_points: int
    perfect_day: bool


# ---------- Accounts ----------

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_USERNAME_RE = re.compile(r"^[a-z0-9_]{3,30}$")

NewPassword = Annotated[str, StringConstraints(min_length=12, max_length=128)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
Bio = Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]
WeekStart = Literal[0, 4, 5, 6]


def normalize_email(value: str) -> str:
    """Trim and lowercase; a light syntax check (deliverability is not verified)."""
    email = value.strip().lower()
    if len(email) > 254 or not _EMAIL_RE.match(email):
        raise ValueError("Enter a valid email address")
    return email


def validate_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("Unknown timezone") from None
    return value


def normalize_username(value: str | None) -> str | None:
    """Lowercase handle; a leading @ is ignored and an empty value clears it."""
    if value is None:
        return None
    handle = value.strip().lstrip("@").lower()
    if handle == "":
        return None
    if not _USERNAME_RE.match(handle):
        raise ValueError("Use 3-30 letters, numbers or underscores")
    return handle


# ---------- Welcome form: country, language, goals ----------

Language = Literal["en", "es", "de", "fr", "it", "nl", "pl", "pt"]
LANGUAGES = get_args(Language)
GOALS = ("health", "fitness", "productivity", "learning", "mindfulness", "finances", "relationships", "other")
Goal = Literal["health", "fitness", "productivity", "learning", "mindfulness", "finances", "relationships", "other"]
MAX_STARTER_HABITS = 8


def normalize_country(value: str | None) -> str | None:
    """ISO 3166-1 alpha-2, stored uppercase; an empty value clears it."""
    if value is None:
        return None
    code = value.strip().upper()
    if code == "":
        return None
    if code not in COUNTRY_CODES:
        raise ValueError("Unknown country code (use ISO 3166-1 alpha-2, e.g. ES)")
    return code


def normalize_language(value: str | None) -> str | None:
    """Accept any case and a region subtag ("es-ES" -> "es"); only supported languages."""
    if value is None:
        return None
    primary = value.strip().replace("_", "-").split("-")[0].lower()
    if primary == "":
        return None
    if primary not in LANGUAGES:
        raise ValueError(f"Unsupported language (one of: {', '.join(LANGUAGES)})")
    return primary


def normalize_goals(value: list[str] | None) -> list[str] | None:
    """Unique, in the fixed GOALS order (Literal already rejected unknown ones)."""
    if value is None:
        return None
    chosen = set(value)
    return [g for g in GOALS if g in chosen]


class RegisterIn(BaseModel):
    email: str
    password: NewPassword
    display_name: DisplayName | None = None

    _email = field_validator("email")(normalize_email)


class LoginIn(BaseModel):
    email: str
    password: str = Field(max_length=128)

    # No syntax check on login: a malformed email simply does not match anybody.
    _email = field_validator("email")(lambda v: v.strip().lower())


class UserOut(BaseModel):
    id: int
    email: str
    display_name: str
    username: str | None
    bio: str
    # Relative to the API root, e.g. "/uploads/avatars/<name>.webp".
    avatar_url: str | None
    timezone: str
    reminder_enabled: bool
    reminder_time: dt.time
    week_starts_on: WeekStart
    # ISO 3166-1 alpha-2 or null.
    country: str | None
    # Supported UI language, or null = follow the browser.
    language: Language | None
    goals: list[Goal]
    # False until the welcome flow is done (POST /me/onboarding).
    onboarded: bool
    created_at: dt.datetime
    # False for accounts created with a social provider that never set a password.
    has_password: bool


class UserUpdate(BaseModel):
    display_name: DisplayName | None = None
    username: str | None = None  # empty string or explicit null clears it
    bio: Bio | None = None
    timezone: str | None = None
    reminder_enabled: bool | None = None
    reminder_time: dt.time | None = None
    week_starts_on: WeekStart | None = None
    country: str | None = None  # empty string or explicit null clears it
    language: str | None = None  # explicit null = follow the browser
    goals: list[Goal] | None = None

    _username = field_validator("username")(normalize_username)
    _timezone = field_validator("timezone")(lambda v: None if v is None else validate_timezone(v))
    _country = field_validator("country")(normalize_country)
    _language = field_validator("language")(normalize_language)
    _goals = field_validator("goals")(normalize_goals)

    @model_validator(mode="after")
    def no_nulls(self) -> "UserUpdate":
        _reject_explicit_nulls(
            self,
            ("display_name", "bio", "timezone", "reminder_enabled", "reminder_time", "week_starts_on", "goals"),
        )
        return self


class OnboardingIn(BaseModel):
    """The welcome flow, submitted once at the end. Country and goals may be skipped."""

    display_name: DisplayName
    country: str | None = None
    language: str
    timezone: str
    goals: list[Goal] = Field(default_factory=list)
    week_starts_on: WeekStart | None = None
    starter_habits: list[HabitCreate] = Field(default_factory=list, max_length=MAX_STARTER_HABITS)

    _country = field_validator("country")(normalize_country)
    _language = field_validator("language")(normalize_language)
    _timezone = field_validator("timezone")(validate_timezone)
    _goals = field_validator("goals")(normalize_goals)

    @model_validator(mode="after")
    def language_required(self) -> "OnboardingIn":
        # normalize_language maps "" to None; here a choice is required.
        if self.language is None:
            raise ValueError("language is required")
        return self


class EmailChange(BaseModel):
    new_email: str
    current_password: str = Field(max_length=128)

    _email = field_validator("new_email")(normalize_email)


class PasswordChange(BaseModel):
    # Ignored (may be omitted) when the account has no password yet: that sets the first one.
    current_password: str = Field(default="", max_length=128)
    new_password: NewPassword


class PasswordConfirm(BaseModel):
    password: str = Field(default="", max_length=128)
    # Accounts without a password confirm by typing their email instead.
    email: str | None = None


class SessionOut(BaseModel):
    id: int
    created_at: dt.datetime
    last_seen_at: dt.datetime
    user_agent: str
    current: bool


class BestStreak(BaseModel):
    habit_name: str
    length: int


class ActivityDay(BaseModel):
    date: dt.date
    count: int


class MonthlyPointsDay(BaseModel):
    date: dt.date
    points: int


class MonthlyHabitActivity(BaseModel):
    id: int
    name: str
    count: int
    points: int
    daily_points: list[MonthlyPointsDay]


class MonthlyActivity(BaseModel):
    month: str
    first_month: str
    last_month: str
    habits: list[MonthlyHabitActivity]


class StatsOut(BaseModel):
    total_points: int
    member_since: dt.datetime
    habits_active: int
    habits_archived: int
    tasks_done: int
    total_completions: int
    best_streak_ever: BestStreak | None
    perfect_days: int
    # One entry per day for the last 365 days (oldest first, ending today).
    activity: list[ActivityDay]
