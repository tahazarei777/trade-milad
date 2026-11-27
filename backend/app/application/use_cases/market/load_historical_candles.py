
from datetime import datetime, timezone

from app.application.dto.historical_candle_page import (
    HistoricalCandlePage,
)
from app.application.ports.candle_repository import CandleRepository
from app.application.ports.market_data_port import MarketDataPort
from app.domain.value_objects.timeframe import Timeframe


class LoadHistoricalCandles:
    """
    Load historical candles page by page.

    Supports both:
    - HistoricalCandlePage returned by the real adapter.
    - Candle lists returned by test doubles.
    """

    MAX_PAGE_SIZE = 2000

    def __init__(
        self,
        market_data: MarketDataPort,
        candle_repository: CandleRepository,
    ) -> None:
        self.market_data = market_data
        self.candle_repository = candle_repository

    async def execute(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        max_candles: int = 1000,
    ) -> int:

        exchange = exchange.strip().lower()
        symbol = symbol.strip().upper().replace("_", "/")
        timeframe = Timeframe(timeframe)

        if not exchange:
            raise ValueError("Exchange cannot be empty")

        if not symbol:
            raise ValueError("Symbol cannot be empty")

        if (
            isinstance(max_candles, bool)
            or not isinstance(max_candles, int)
            or max_candles <= 0
        ):
            raise ValueError(
                "max_candles must be a positive integer"
            )

        latest_candles = (
            await self.candle_repository.get_latest_candles(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe.value,
                limit=1,
            )
        )

        if latest_candles:
            # Re-fetch the latest candle because it may
            # still be open or may have changed.
            start_time = latest_candles[-1].open_time

        else:
            # Initial historical synchronization.
            start_time = datetime(
                1970,
                1,
                1,
                tzinfo=timezone.utc,
            )

        end_time = datetime.now(timezone.utc)

        saved_count = 0

        page_size = min(
            max_candles,
            self.MAX_PAGE_SIZE,
        )

        async for page in (
            self.market_data.iter_historical_candle_pages(
                symbol=symbol,
                timeframe=timeframe,
                start_time=start_time,
                end_time=end_time,
                page_size=page_size,
            )
        ):

            if isinstance(page, HistoricalCandlePage):
                page_candles = list(page.candles)
            else:
                # Compatibility with test doubles that yield
                # plain lists of Candle objects.
                page_candles = list(page)

            if not page_candles:
                continue

            remaining = max_candles - saved_count

            if remaining <= 0:
                break

            page_candles = page_candles[:remaining]

            await self.candle_repository.save_many(
                page_candles
            )

            saved_count += len(page_candles)

            if saved_count >= max_candles:
                break

        return saved_count
