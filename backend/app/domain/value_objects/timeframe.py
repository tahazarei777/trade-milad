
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
