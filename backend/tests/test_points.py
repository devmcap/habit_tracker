import datetime as dt

import pytest

from app.services.points import HabitRecord, is_perfect_day, perfect_days, points_for, total_points

MON = dt.date(2026, 12, 7)
TUE = MON + dt.timedelta(days=1)


def habit(weekdays, difficulty="medium", completions=(), active_from=MON, archived_on=None):
    return HabitRecord(
        weekdays=frozenset(weekdays),
        difficulty=difficulty,
        active_from=active_from,
        archived_on=archived_on,
        completions=frozenset(completions),
    )


@pytest.mark.parametrize(("difficulty", "points"), [("easy", 5), ("medium", 10), ("hard", 20)])
def test_points_by_difficulty(difficulty, points):
    assert points_for(difficulty) == points


def test_perfect_day_needs_all_scheduled_habits_done():
    a = habit([0], completions=[MON])
    b = habit([0])
    assert not is_perfect_day(MON, [a, b])
    assert is_perfect_day(MON, [a, habit([0], completions=[MON])])


def test_unscheduled_habits_do_not_block_perfect_day():
    a = habit([0], completions=[MON])
    tuesday_only = habit([1])
    assert is_perfect_day(MON, [a, tuesday_only])


def test_no_scheduled_habits_is_not_perfect():
    assert not is_perfect_day(TUE, [habit([0], completions=[MON])])
    assert not is_perfect_day(MON, [])


def test_habits_created_later_or_archived_before_do_not_count():
    done = habit([0], completions=[MON])
    created_later = habit([0], active_from=TUE)
    archived_before = habit([0], active_from=MON - dt.timedelta(days=7), archived_on=MON)
    assert is_perfect_day(MON, [done, created_later, archived_before])


def test_total_points_with_bonus():
    a = habit([0, 1], difficulty="easy", completions=[MON, TUE])  # 2 x 5
    b = habit([0], difficulty="hard", completions=[MON])  # 20
    c = habit([1], difficulty="medium")  # Tuesday not done -> Tuesday not perfect
    assert perfect_days([a, b, c]) == {MON}
    # 10 + 20 habits, 10 + 5 tasks, 10 bonus for Monday
    assert total_points([a, b, c], ["medium", "easy"]) == 55


def test_total_points_empty():
    assert total_points([], []) == 0
