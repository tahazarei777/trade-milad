from app.application.ports.candle_repository import CandleRepository
from app.application.ports.market_data_port import MarketDataPort
from app.domain.value_objects.timeframe import Timeframe


class LoadHistoricalCandles:
    """
    Fetch the latest N candles from the exchange and persist them.

    Strategy:
    - The exchange adapter is asked for the most recent `max_candles`
      candles in the requested timeframe.
    - Persisted rows are UPSERTed by (exchange, symbol, timeframe, open_time).
    """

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

        if isinstance(max_candles, bool) or not isinstance(max_candles, int):
            raise ValueError("max_candles must be an integer")

        if max_candles <= 0:
            raise ValueError("max_candles must be positive")

        candles = await self.market_data.fetch_historical_candles(
            symbol=symbol,
            timeframe=timeframe,
            limit=max_candles,
        )

        if not candles:
            return 0

        await self.candle_repository.save_many(candles)

        return len(candles)