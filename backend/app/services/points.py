"""Points rules: difficulty values, perfect-day bonus and totals."""

import datetime as dt
from collections.abc import Iterable
from dataclasses import dataclass, field

POINTS_BY_DIFFICULTY: dict[str, int] = {"easy": 5, "medium": 10, "hard": 20}
PERFECT_DAY_BONUS = 10


def points_for(difficulty: str) -> int:
    return POINTS_BY_DIFFICULTY[difficulty]


@dataclass(frozen=True)
class HabitRecord:
    """What the points rules need to know about one habit."""

    weekdays: frozenset[int]
    difficulty: str
    # First local day the habit existed.
    active_from: dt.date
    # Local day it was archived (it no longer counts from that day on), or None.
    archived_on: dt.date | None = None
    completions: frozenset[dt.date] = field(default_factory=frozenset)

    def is_scheduled_on(self, day: dt.date) -> bool:
        if day.weekday() not in self.weekdays or day < self.active_from:
            return False
        return self.archived_on is None or day < self.archived_on


def is_perfect_day(day: dt.date, habits: Iterable[HabitRecord]) -> bool:
    """At least one habit was scheduled that day and every scheduled habit was completed."""
    scheduled = [h for h in habits if h.is_scheduled_on(day)]
    return bool(scheduled) and all(day in h.completions for h in scheduled)


def perfect_days(habits: Iterable[HabitRecord]) -> set[dt.date]:
    habits = list(habits)
    # A perfect day needs at least one completion, so only those days are candidates.
    candidates = set().union(*(h.completions for h in habits))
    return {day for day in candidates if is_perfect_day(day, habits)}


def total_points(habits: Iterable[HabitRecord], done_task_difficulties: Iterable[str]) -> int:
    habits = list(habits)
    habit_points = sum(points_for(h.difficulty) * len(h.completions) for h in habits)
    task_points = sum(points_for(d) for d in done_task_difficulties)
    bonus = PERFECT_DAY_BONUS * len(perfect_days(habits))
    return habit_points + task_points + bonus
