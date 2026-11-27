from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import StrEnum

from app.domain.value_objects.timeframe import Timeframe


EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


class MarketSyncStatus(StrEnum):
    PENDING = "pending"
    BACKFILLING = "backfilling"
    READY = "ready"
    FAILED = "failed"


def ensure_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None

    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Datetime must be timezone-aware.")

    return value.astimezone(timezone.utc)


@dataclass(slots=True)
class MarketSyncState:
    exchange: str
    symbol: str
    timeframe: Timeframe

    status: MarketSyncStatus = MarketSyncStatus.PENDING
    next_cursor: datetime = field(default_factory=lambda: EPOCH)

    last_candle_time: datetime | None = None
    backfill_completed_at: datetime | None = None
    last_synced_at: datetime | None = None

    last_error: str = ""

    def __post_init__(self) -> None:
        self.exchange = self.exchange.strip().lower()
        self.symbol = self.symbol.strip().upper().replace("_", "/")

        if not self.exchange:
            raise ValueError("Exchange cannot be empty.")

        if not self.symbol:
            raise ValueError("Symbol cannot be empty.")

        if not isinstance(self.timeframe, Timeframe):
            self.timeframe = Timeframe.parse(self.timeframe)

        if not isinstance(self.status, MarketSyncStatus):
            self.status = MarketSyncStatus(self.status)

        self.next_cursor = ensure_utc(self.next_cursor)
        self.last_candle_time = ensure_utc(self.last_candle_time)
        self.backfill_completed_at = ensure_utc(
            self.backfill_completed_at
        )
        self.last_synced_at = ensure_utc(self.last_synced_at)

    def record_page(
        self,
        last_candle_time: datetime,
        next_cursor: datetime,
    ) -> None:
        last_candle_time = ensure_utc(last_candle_time)
        next_cursor = ensure_utc(next_cursor)

        if next_cursor < self.next_cursor:
            raise ValueError("Sync cursor cannot move backwards.")

        self.next_cursor = next_cursor

        if (
            self.last_candle_time is None
            or last_candle_time > self.last_candle_time
        ):
            self.last_candle_time = last_candle_time

        self.last_synced_at = datetime.now(timezone.utc)

    def mark_backfilling(self) -> None:
        self.status = MarketSyncStatus.BACKFILLING
        self.last_error = ""

    def mark_ready(self) -> None:
        now = datetime.now(timezone.utc)

        self.status = MarketSyncStatus.READY
        self.backfill_completed_at = now
        self.last_synced_at = now
        self.last_error = ""

    def mark_failed(self, error: str) -> None:
        self.status = MarketSyncStatus.FAILED
        self.last_error = error