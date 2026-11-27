
from typing import Protocol

from app.application.dto.historical_candle_page import (
    HistoricalCandlePage,
)
from app.domain.entities.market_sync_state import MarketSyncState
from app.domain.value_objects.timeframe import Timeframe


class HistoricalCandlePageRepository(Protocol):

    async def save_page(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        page: HistoricalCandlePage,
    ) -> MarketSyncState:
        ...
