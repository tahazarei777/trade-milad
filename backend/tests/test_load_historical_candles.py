
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app.application.use_cases.market.load_historical_candles import (
    LoadHistoricalCandles,
)
from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe


def make_candle(open_time, close="100"):
    return Candle(
        exchange="lbank",
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
        open_time=open_time,
        open=Decimal("100"),
        high=Decimal("110"),
        low=Decimal("99"),
        close=Decimal(close),
        volume=Decimal("1"),
        is_closed=True,
    )


class FakeCandleRepository:

    def __init__(self, candles=None):
        self.candles = list(candles or [])
        self.saved_batches = []
        self.latest_query = None

    async def get_latest_candles(
        self,
        exchange,
        symbol,
        timeframe,
        limit=100,
    ):
        self.latest_query = {
            "exchange": exchange,
            "symbol": symbol,
            "timeframe": timeframe,
        }

        matching = [
            candle
            for candle in self.candles
            if (
                candle.exchange == exchange
                and candle.symbol == symbol
                and candle.timeframe.value == timeframe
            )
        ]

        matching.sort(key=lambda item: item.open_time)

        return matching[-limit:]

    async def save_many(self, candles):
        self.saved_batches.append(list(candles))

        existing = {
            (
                candle.exchange,
                candle.symbol,
                candle.timeframe.value,
                candle.open_time,
            ): candle
            for candle in self.candles
        }

        for candle in candles:
            key = (
                candle.exchange,
                candle.symbol,
                candle.timeframe.value,
                candle.open_time,
            )
            existing[key] = candle

        self.candles = list(existing.values())

    async def save(self, candle):
        await self.save_many([candle])

    async def get_candles(self, *args, **kwargs):
        raise NotImplementedError


class FakeMarketData:

    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def iter_historical_candle_pages(
        self,
        *,
        symbol,
        timeframe,
        start_time=None,
        end_time=None,
        page_size=2000,
    ):
        self.calls.append({
            "symbol": symbol,
            "timeframe": timeframe,
            "start_time": start_time,
            "end_time": end_time,
        })

        async def iterator():
            for page in self.pages:
                yield page

        return iterator()


@pytest.mark.asyncio
async def test_initial_historical_load():
    first_time = datetime(
        2020, 1, 1,
        tzinfo=timezone.utc,
    )

    candles = [
        make_candle(first_time),
        make_candle(
            first_time.replace(minute=1)
        ),
    ]

    repository = FakeCandleRepository()
    market_data = FakeMarketData([
        [candles[0]],
        [candles[1]],
    ])

    loader = LoadHistoricalCandles(
        market_data=market_data,
        candle_repository=repository,
    )

    count = await loader.execute(
        exchange="LBANK",
        symbol="btc_usdt",
        timeframe=Timeframe.ONE_MINUTE,
    )

    assert count == 2
    assert len(repository.candles) == 2
    assert len(repository.saved_batches) == 2

    assert market_data.calls[0]["start_time"] == datetime(
        1970, 1, 1,
        tzinfo=timezone.utc,
    )

    assert market_data.calls[0]["symbol"] == "BTC/USDT"
    assert repository.latest_query["exchange"] == "lbank"


@pytest.mark.asyncio
async def test_incremental_load_resumes_from_latest_candle():
    first_time = datetime(
        2026, 11, 26, 21, 35,
        tzinfo=timezone.utc,
    )

    existing = make_candle(first_time, "100")

    updated = make_candle(first_time, "105")

    new_candle = make_candle(
        first_time.replace(minute=36),
        "107",
    )

    repository = FakeCandleRepository([existing])

    market_data = FakeMarketData([
        [updated, new_candle],
    ])

    loader = LoadHistoricalCandles(
        market_data=market_data,
        candle_repository=repository,
    )

    count = await loader.execute(
        exchange="lbank",
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
    )

    assert count == 2

    assert market_data.calls[0]["start_time"] == first_time

    assert len(repository.candles) == 2

    stored_latest = max(
        repository.candles,
        key=lambda candle: candle.open_time,
    )

    assert stored_latest.close == Decimal("107")

    stored_first = min(
        repository.candles,
        key=lambda candle: candle.open_time,
    )

    assert stored_first.close == Decimal("105")
