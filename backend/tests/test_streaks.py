import datetime as dt

from app.services.streaks import best_streak, current_streak

EVERY_DAY = range(7)
MON_WED_FRI = [0, 2, 4]
# 2026-12-07 is a Monday.
MON = dt.date(2026, 12, 7)


def d(offset: int) -> dt.date:
    return MON + dt.timedelta(days=offset)


def test_no_completions_means_zero():
    assert current_streak(EVERY_DAY, [], MON) == 0
    assert best_streak(EVERY_DAY, []) == 0


def test_daily_streak_ending_today():
    assert current_streak(EVERY_DAY, [d(0), d(1), d(2)], d(2)) == 3


def test_today_not_done_yet_does_not_break_streak():
    assert current_streak(EVERY_DAY, [d(0), d(1)], d(2)) == 2


def test_missed_scheduled_day_breaks_streak():
    assert current_streak(EVERY_DAY, [d(0), d(2)], d(2)) == 1  # Tuesday missed
    assert current_streak(EVERY_DAY, [d(0), d(1)], d(3)) == 0  # Wednesday missed
    assert current_streak(EVERY_DAY, [d(0), d(2), d(3)], d(3)) == 2


def test_unscheduled_days_are_skipped():
    # Mon, Wed, Fri done; Tue/Thu are not scheduled so they do not break it.
    assert current_streak(MON_WED_FRI, [d(0), d(2), d(4)], d(4)) == 3


def test_today_unscheduled_counts_previous_scheduled_days():
    # Saturday: not scheduled, streak from Mon/Wed/Fri still alive.
    assert current_streak(MON_WED_FRI, [d(0), d(2), d(4)], d(5)) == 3
    # Next Monday not done yet, still alive.
    assert current_streak(MON_WED_FRI, [d(0), d(2), d(4)], d(7)) == 3
    # Next Wednesday: Monday was missed, streak broken.
    assert current_streak(MON_WED_FRI, [d(0), d(2), d(4)], d(9)) == 0


def test_completions_on_unscheduled_days_are_ignored():
    assert current_streak(MON_WED_FRI, [d(0), d(1), d(2)], d(2)) == 2
    assert best_streak(MON_WED_FRI, [d(1), d(3)]) == 0


def test_future_completions_are_ignored_for_current_streak():
    assert current_streak(EVERY_DAY, [d(0), d(5)], d(1)) == 1


def test_best_streak_is_longest_run_ever():
    done = [d(0), d(1), d(2), d(4), d(5)]
    assert best_streak(EVERY_DAY, done) == 3
    assert current_streak(EVERY_DAY, done, d(5)) == 2


def test_best_streak_across_unscheduled_gaps():
    done = [d(0), d(2), d(4), d(7), d(11)]  # Mon Wed Fri Mon, then Fri (Wed missed)
    assert best_streak(MON_WED_FRI, done) == 4
