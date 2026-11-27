from collections.abc import AsyncIterator

from app.application.ports.market_data_port import (
    MarketDataPort,
)
from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe


class StreamCandles:
    """
    Application use case for streaming live candles.
    """

    def __init__(
        self,
        market_data: MarketDataPort,
    ) -> None:
        self.market_data = market_data

    def execute(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[Candle]:
        """
        Return the live candle stream.

        No database persistence is performed.
        """

        return self.market_data.stream_candles(
            symbol=symbol,
            timeframe=timeframe,
        )