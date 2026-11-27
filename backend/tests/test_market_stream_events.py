import asyncio
from datetime import datetime, timezone
from decimal import Decimal

from app.domain.entities.market_price import MarketPrice
from app.infrastructure.messaging.market_stream_manager import MarketSubscriber


def make_price(value: str, timestamp_second: int) -> MarketPrice:
    return MarketPrice(
        exchange="lbank",
        symbol="BTC/USDT",
        price=Decimal(value),
        timestamp=datetime.fromtimestamp(timestamp_second, tz=timezone.utc),
    )


def test_pending_tick_updates_are_coalesced_to_latest_price():
    async def scenario():
        subscriber = MarketSubscriber(max_pending=8)
        subscriber.publish(make_price("100", 1))
        subscriber.publish(make_price("101", 2))
        subscriber.publish(make_price("102", 3))
        latest = await subscriber.get()
        assert isinstance(latest, MarketPrice)
        assert latest.price == Decimal("102")
        subscriber.close()

    asyncio.run(scenario())


def test_market_price_queue_keeps_latest_tick_after_candle_event():
    async def scenario():
        subscriber = MarketSubscriber(max_pending=8)
        first = make_price("100", 1)
        second = make_price("101", 2)
        subscriber.publish(first)
        subscriber.publish(second)
        latest = await subscriber.get()
        assert isinstance(latest, MarketPrice)
        assert latest.price == Decimal("101")
        subscriber.close()

    asyncio.run(scenario())
