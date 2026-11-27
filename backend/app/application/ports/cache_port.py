from typing import Protocol, Sequence

from app.domain.entities.candle import Candle
from app.domain.entities.drawing import Drawing
from app.domain.value_objects.timeframe import Timeframe


class CachePort(Protocol):

    async def get_recent_candles(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        limit: int,
    ) -> list[Candle] | None:
        ...

    async def set_recent_candles(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        candles: Sequence[Candle],
        ttl_seconds: int,
    ) -> None:
        ...

    async def upsert_candle(
        self,
        candle: Candle,
        *,
        max_items: int,
        ttl_seconds: int,
    ) -> None:
        ...

    async def get_drawings(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
    ) -> list[Drawing] | None:
        ...

    async def set_drawings(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        drawings: Sequence[Drawing],
        ttl_seconds: int,
    ) -> None:
        ...

    async def invalidate_drawings(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
    ) -> None:
        ...