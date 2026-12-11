"""Business-date helpers for the Asia/Kolkata calendar (05-data-model.md §6.1).

Timestamps are stored in UTC; business dates are IST calendar dates. India has no
daylight saving, so a fixed +05:30 offset is exact and avoids relying on a platform
time-zone database. Inclusive date ranges become half-open UTC boundaries:

    start_utc = from 00:00 IST
    end_utc   = (to + 1 day) 00:00 IST
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30), "IST")
MAX_DATE_RANGE_DAYS = 731


def ist_today(now: datetime) -> date:
    """The current IST calendar date for an aware UTC timestamp."""
    return now.astimezone(IST).date()


def ist_day_start(value: date) -> datetime:
    """UTC instant of 00:00 IST on `value`."""
    return datetime.combine(value, time.min, tzinfo=IST).astimezone(UTC)


def ist_day_end_exclusive(value: date) -> datetime:
    """UTC instant of 00:00 IST on the day after `value` (exclusive upper bound)."""
    return ist_day_start(value + timedelta(days=1))


def inclusive_day_count(start: date, end: date) -> int:
    """Number of calendar days in the inclusive range `start..end`."""
    return (end - start).days + 1


__all__ = [
    "IST",
    "MAX_DATE_RANGE_DAYS",
    "inclusive_day_count",
    "ist_day_end_exclusive",
    "ist_day_start",
    "ist_today",
]
