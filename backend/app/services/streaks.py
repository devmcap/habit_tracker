"""Streak rules. Streaks are always computed from completions, never stored.

Only scheduled days count: unscheduled days neither extend nor break a streak.
"""

import datetime as dt
from collections.abc import Iterable

ONE_DAY = dt.timedelta(days=1)


def previous_scheduled_day(day: dt.date, weekdays: frozenset[int]) -> dt.date:
    """Return the closest scheduled day strictly before `day`."""
    candidate = day - ONE_DAY
    while candidate.weekday() not in weekdays:
        candidate -= ONE_DAY
    return candidate


def current_streak(weekdays: Iterable[int], completed: Iterable[dt.date], today: dt.date) -> int:
    """Consecutive completed scheduled days ending today.

    If today is scheduled but not done yet, counting starts at the previous
    scheduled day, so the streak is not shown as broken in the middle of the day.
    """
    days = frozenset(weekdays)
    done = {d for d in completed if d <= today}
    if not days or not done:
        return 0
    earliest = min(done)

    day = today
    if day.weekday() not in days or day not in done:
        day = previous_scheduled_day(day, days)

    streak = 0
    while day >= earliest and day in done:
        streak += 1
        day = previous_scheduled_day(day, days)
    return streak


def best_streak(weekdays: Iterable[int], completed: Iterable[dt.date]) -> int:
    """Longest run ever of consecutive completed scheduled days."""
    days = frozenset(weekdays)
    done = sorted({d for d in completed if d.weekday() in days})
    if not done:
        return 0

    best = run = 1
    for prev, cur in zip(done, done[1:]):
        # Consecutive if no scheduled day sits between the two completions.
        run = run + 1 if previous_scheduled_day(cur, days) == prev else 1
        best = max(best, run)
    return best
