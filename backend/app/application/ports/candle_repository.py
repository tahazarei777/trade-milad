
from abc import ABC, abstractmethod
from datetime import datetime
from typing import Sequence

from app.domain.entities.candle import Candle


class CandleRepository(ABC):

    @abstractmethod
    async def save(self, candle: Candle) -> None:
        pass

    @abstractmethod
    async def save_many(
        self,
        candles: Sequence[Candle],
    ) -> None:
        pass

    @abstractmethod
    async def get_candles(
        self,
        exchange: str,
        symbol: str,
        timeframe: str,
        start_time: datetime,
        end_time: datetime,
    ) -> Sequence[Candle]:
        pass

    @abstractmethod
    async def get_latest_candles(
        self,
        exchange: str,
        symbol: str,
        timeframe: str,
        limit: int = 100,
    ) -> Sequence[Candle]:
        pass
