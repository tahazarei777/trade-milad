
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Protocol

from app.application.dto.historical_candle_page import (
    HistoricalCandlePage,
)
from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe


class MarketDataPort(Protocol):
    """
    Contract for retrieving market data from exchanges.
    """

    async def fetch_historical_candles(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
        limit: int,
        start_time: datetime | None = None,
        end_time: datetime | None = None,
    ) -> list[Candle]:
        """
        Retrieve a limited historical candle collection.
        """
        ...

    def iter_historical_candle_pages(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
        start_time: datetime | None = None,
        end_time: datetime | None = None,
        page_size: int = 2000,
    ) -> AsyncIterator[HistoricalCandlePage]:
        """
        Stream historical candle pages.

        Each page includes valid candles and the raw pagination
        checkpoint, even when no valid candles exist.
        """
        ...

    def stream_candles(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[Candle]:
        """
        Subscribe to live candle updates.
        """
        ...
