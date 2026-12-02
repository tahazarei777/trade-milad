from datetime import datetime, timedelta, timezone, tzinfo
from enum import Enum


class Timeframe(str, Enum):
    ONE_MINUTE = "1m"
    FIVE_MINUTES = "5m"
    FIFTEEN_MINUTES = "15m"
    THIRTY_MINUTES = "30m"

    ONE_HOUR = "1h"
    FOUR_HOURS = "4h"
    EIGHT_HOURS = "8h"
    TWELVE_HOURS = "12h"

    ONE_DAY = "1d"
    ONE_WEEK = "1w"
    ONE_MONTH = "1M"
    ONE_YEAR = "1y"

    @property
    def duration_seconds(self) -> int:
        durations = {
            Timeframe.ONE_MINUTE: 60,
            Timeframe.FIVE_MINUTES: 300,
            Timeframe.FIFTEEN_MINUTES: 900,
            Timeframe.THIRTY_MINUTES: 1800,
            Timeframe.ONE_HOUR: 3600,
            Timeframe.FOUR_HOURS: 14400,
            Timeframe.EIGHT_HOURS: 28800,
            Timeframe.TWELVE_HOURS: 43200,
            Timeframe.ONE_DAY: 86400,
            Timeframe.ONE_WEEK: 604800,
        }

        if self in {
            Timeframe.ONE_MONTH,
            Timeframe.ONE_YEAR,
        }:
            raise ValueError(
                f"Variable calendar duration: {self.value}"
            )

        return durations[self]

    @classmethod
    def parse(cls, value: str) -> "Timeframe":
        try:
            return cls(value)
        except ValueError as exc:
            raise ValueError(
                f"Unsupported timeframe: {value}"
            ) from exc


def shift_timeframe_time(
    value: datetime,
    timeframe: Timeframe,
    steps: int = 1,
    *,
    calendar_zone: tzinfo = timezone.utc,
) -> datetime:
    """
    Shift a datetime by a number of timeframe intervals.

    Calendar timeframes are aligned in `calendar_zone`:
    1M -> first day of the month
    1y -> first day of the year

    The returned datetime is always UTC-aware.
    """

    if not isinstance(value, datetime):
        raise ValueError("value must be a datetime")

    if value.utcoffset() is None:
        raise ValueError("value must be timezone-aware")

    if isinstance(steps, bool) or not isinstance(steps, int):
        raise ValueError("steps must be an integer")

    timeframe = Timeframe(timeframe)
    if timeframe in {Timeframe.ONE_MONTH, Timeframe.ONE_YEAR}:
        value = value.astimezone(calendar_zone)

    if timeframe == Timeframe.ONE_MONTH:
        month_index = (
            value.year * 12
            + value.month - 1
            + steps
        )

        year, month_index = divmod(month_index, 12)
        month = month_index + 1

        return datetime(
            year,
            month,
            1,
            tzinfo=calendar_zone,
        ).astimezone(timezone.utc)

    if timeframe == Timeframe.ONE_YEAR:
        return datetime(
            value.year + steps,
            1,
            1,
            tzinfo=calendar_zone,
        ).astimezone(timezone.utc)

    return value.astimezone(timezone.utc) + timedelta(
        seconds=timeframe.duration_seconds * steps
    )
