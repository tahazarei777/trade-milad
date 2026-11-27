from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field


def _to_unix_seconds(value: datetime) -> int:
    """
    Convert an aware datetime to a Unix timestamp in seconds.

    The Domain layer guarantees timezone awareness.
    """
    return int(value.timestamp())


def _to_float(value: Decimal | int | float) -> float:
    """
    Convert a Decimal to float for JSON transport.

    Precision is sufficient for chart rendering.
    """
    return float(value)


class CandleRead(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float
    is_closed: bool

    @classmethod
    def from_domain(cls, candle) -> "CandleRead":
        return cls(
            time=_to_unix_seconds(candle.open_time),
            open=_to_float(candle.open),
            high=_to_float(candle.high),
            low=_to_float(candle.low),
            close=_to_float(candle.close),
            volume=_to_float(candle.volume),
            is_closed=candle.is_closed,
        )


class CandleListResponse(BaseModel):
    exchange: str
    symbol: str
    timeframe: str
    candles: list[CandleRead]


class SyncRequest(BaseModel):
    exchange: str = Field(default="lbank", min_length=1)
    symbol: str = Field(default="BTC/USDT", min_length=3)
    timeframe: str = Field(default="1m", min_length=1)
    max_candles: int = Field(default=1000, ge=1, le=10000)


class SyncResponse(BaseModel):
    loaded: int
    last_candle_time: int | None = None