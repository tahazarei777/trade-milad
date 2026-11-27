from typing import Protocol

from app.domain.entities.market_sync_state import MarketSyncState
from app.domain.value_objects.timeframe import Timeframe


class MarketSyncStateRepository(Protocol):

    async def get_or_create(
        self,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
    ) -> MarketSyncState:
        ...

    async def save(
        self,
        state: MarketSyncState,
    ) -> None:
        ...