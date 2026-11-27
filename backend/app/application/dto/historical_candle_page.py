
from dataclasses import dataclass
from datetime import datetime, timezone

from app.domain.entities.candle import Candle


def normalize_utc(value: datetime) -> datetime:
    if not isinstance(value, datetime):
        raise ValueError("Timestamp must be a datetime")

    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timestamp must be timezone-aware")

    return value.astimezone(timezone.utc)


@dataclass(frozen=True, slots=True)
class HistoricalCandlePage:
    candles: tuple[Candle, ...]
    next_cursor: datetime
    last_candle_time: datetime | None

    def __post_init__(self) -> None:
        if not isinstance(self.candles, tuple):
            object.__setattr__(
                self,
                "candles",
                tuple(self.candles),
            )

        if not all(
            isinstance(candle, Candle)
            for candle in self.candles
        ):
            raise ValueError(
                "All items must be Candle instances"
            )

        object.__setattr__(
            self,
            "next_cursor",
            normalize_utc(self.next_cursor),
        )

        if self.last_candle_time is not None:
            object.__setattr__(
                self,
                "last_candle_time",
                normalize_utc(self.last_candle_time),
            )

        if self.last_candle_time is None and self.candles:
            raise ValueError(
                "last_candle_time is required when candles exist"
            )
