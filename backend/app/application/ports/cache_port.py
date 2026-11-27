from typing import Protocol, Sequence
from uuid import UUID

from app.domain.entities.candle import Candle
from app.domain.entities.drawing import Drawing
from app.domain.value_objects.timeframe import Timeframe


class CachePort(Protocol):
    """
    Contract for application caching.
    """

    async def get_recent_candles(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        limit: int,
    ) -> list[Candle] | None:
        """
        Retrieve recent candles from cache.

        Returns None when the cache does not contain the data.
        """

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
        """
        Store recent candles in cache.
        """

        ...

    async def upsert_candle(
        self,
        candle: Candle,
        *,
        max_items: int,
        ttl_seconds: int,
    ) -> None:
        """
        Insert or update one cached candle.

        The cache must not contain duplicate candle timestamps.
        """

        ...

    async def get_drawings(
        self,
        chart_id: UUID,
    ) -> list[Drawing] | None:
        """
        Retrieve cached drawings for a chart.

        Returns None on cache miss.
        An empty list means the chart has no drawings.
        """

        ...

    async def set_drawings(
        self,
        chart_id: UUID,
        drawings: Sequence[Drawing],
        ttl_seconds: int,
    ) -> None:
        """
        Store chart drawings in cache.
        """

        ...

    async def invalidate_drawings(
        self,
        chart_id: UUID,
    ) -> None:
        """
        Invalidate cached drawings after modifications.
        """

        ...