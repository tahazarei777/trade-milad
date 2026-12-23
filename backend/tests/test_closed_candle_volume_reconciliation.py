from datetime import datetime, timezone
from decimal import Decimal

import asyncio
import pytest

from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.messaging.market_stream_manager import MarketStreamManager
from app.infrastructure.exchanges.lbank.websocket_adapter import MarketStreamStatus


OPEN_TIME = datetime(2026, 12, 23, 12, 50, tzinfo=timezone.utc)


def make_candle(*, volume: str, is_closed: bool = False) -> Candle:
    return Candle(
        exchange="lbank",
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
        open_time=OPEN_TIME,
        open=Decimal("47348.81"),
        high=Decimal("47355.04"),
        low=Decimal("47333.00"),
        close=Decimal("47339.85"),
        volume=Decimal(volume),
        is_closed=is_closed,
    )


class FakeWebSocketAdapter:
    async def stream_market_data(self, *, symbol, timeframe):
        yield make_candle(volume="2.32941")
        yield make_candle(volume="2.32941", is_closed=True)
        # Keep the upstream stream alive until the test closes its subscriber.
        await asyncio.Event().wait()


class FakeRestAdapter:
    def __init__(self, candles):
        self.candles = candles
        self.calls = []
        self.called = asyncio.Event()

    async def fetch_kline_page(self, **kwargs):
        self.calls.append(kwargs)
        self.called.set()
        return self.candles


@pytest.mark.asyncio
async def test_closed_candle_volume_is_replaced_by_matching_rest_candle():
    rest_candle = make_candle(volume="2.33103", is_closed=True)
    rest = FakeRestAdapter([rest_candle])
    manager = MarketStreamManager(
        adapter=FakeWebSocketAdapter(),
        rest_adapter=rest,
    )
    stream = manager.stream_market_data(
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
    )

    try:
        assert await anext(stream) is MarketStreamStatus.CONNECTED
        live = await anext(stream)
        closed = await anext(stream)
        await asyncio.wait_for(rest.called.wait(), timeout=1)
        corrected = await anext(stream)

        assert isinstance(live, Candle)
        assert live.volume == Decimal("2.32941")
        assert live.is_closed is False
        assert closed.volume == Decimal("2.32941")
        assert closed.is_closed is True
        assert corrected.volume == Decimal("2.33103")
        assert corrected.is_closed is True
        assert len(rest.calls) == 1
        assert rest.calls[0]["symbol"] == "btc_usdt"
        assert rest.calls[0]["timeframe"] is Timeframe.ONE_MINUTE
        assert rest.calls[0]["anchor_time"] == OPEN_TIME
    finally:
        await stream.aclose()
        await manager.close()


@pytest.mark.asyncio
async def test_missing_rest_candle_preserves_websocket_volume():
    rest = FakeRestAdapter([])
    manager = MarketStreamManager(
        adapter=FakeWebSocketAdapter(),
        rest_adapter=rest,
    )
    stream = manager.stream_market_data(
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
    )

    try:
        assert await anext(stream) is MarketStreamStatus.CONNECTED
        await anext(stream)  # live WebSocket candle
        closed = await anext(stream)
        await asyncio.wait_for(rest.called.wait(), timeout=1)

        assert closed.volume == Decimal("2.32941")
        assert closed.is_closed is True
        assert len(rest.calls) == 1
    finally:
        await stream.aclose()
        await manager.close()


@pytest.mark.asyncio
async def test_repeated_closed_update_does_not_repeat_successful_rest_lookup():
    class RepeatedClosedAdapter:
        async def stream_market_data(self, *, symbol, timeframe):
            yield make_candle(volume="2.32941", is_closed=True)
            yield make_candle(volume="2.32950", is_closed=True)
            await asyncio.Event().wait()

    class DelayedRestAdapter(FakeRestAdapter):
        def __init__(self, candles):
            super().__init__(candles)
            self.release = asyncio.Event()

        async def fetch_kline_page(self, **kwargs):
            self.calls.append(kwargs)
            self.called.set()
            await self.release.wait()
            return self.candles

    rest = DelayedRestAdapter([make_candle(volume="2.33103", is_closed=True)])
    manager = MarketStreamManager(
        adapter=RepeatedClosedAdapter(),
        rest_adapter=rest,
    )
    stream = manager.stream_market_data(
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
    )

    try:
        assert await anext(stream) is MarketStreamStatus.CONNECTED
        first = await anext(stream)
        second = await anext(stream)
        await asyncio.wait_for(rest.called.wait(), timeout=1)
        rest.release.set()
        corrected = await anext(stream)

        assert first.volume == Decimal("2.32941")
        assert second.volume == Decimal("2.32950")
        assert corrected.volume == Decimal("2.33103")
        assert len(rest.calls) == 1
    finally:
        await stream.aclose()
        await manager.close()
