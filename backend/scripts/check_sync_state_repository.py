
import os
import asyncio
from datetime import datetime, timedelta, timezone
from uuid import uuid4

os.environ.setdefault(
    "DJANGO_SETTINGS_MODULE",
    "app.config.django_settings",
)

import django

django.setup()

from app.domain.entities.market_sync_state import (
    MarketSyncStatus,
)
from app.domain.value_objects.timeframe import Timeframe

from app.infrastructure.persistence.django_app.models.market_sync_state import (
    MarketSyncState as MarketSyncStateModel,
)
from app.infrastructure.persistence.django_app.repositories.market_sync_state_repository import (
    DjangoMarketSyncStateRepository,
)


SYMBOL = f"SYNC{uuid4().hex}/USDT"
EXCHANGE = "lbank"
TIMEFRAME = Timeframe.ONE_MINUTE


async def main():
    repository = DjangoMarketSyncStateRepository()

    state = await repository.get_or_create(
        exchange=EXCHANGE.upper(),
        symbol=SYMBOL,
        timeframe=TIMEFRAME,
    )

    assert state.status == MarketSyncStatus.PENDING
    print("Initial state: PASSED")

    assert state.next_cursor == datetime(
        1970, 1, 1,
        tzinfo=timezone.utc,
    )

    print("Initial cursor: PASSED")

    # Simulate one successfully persisted page.
    last_candle_time = datetime(
        2026, 11, 26, 21, 35,
        tzinfo=timezone.utc,
    )

    next_cursor = last_candle_time + timedelta(minutes=1)

    state.mark_backfilling()

    state.record_page(
        last_candle_time=last_candle_time,
        next_cursor=next_cursor,
    )

    await repository.save(state)

    print("State saved: PASSED")

    # Verify persistence by loading a fresh Domain object.
    loaded = await repository.get_or_create(
        exchange=EXCHANGE,
        symbol=SYMBOL,
        timeframe=TIMEFRAME,
    )

    assert loaded.status == MarketSyncStatus.BACKFILLING
    assert loaded.last_candle_time == last_candle_time
    assert loaded.next_cursor == next_cursor

    print("State retrieval: PASSED")
    print("Cursor persistence: PASSED")

    # Simulate completed historical synchronization.
    loaded.mark_ready()

    await repository.save(loaded)

    completed = await repository.get_or_create(
        exchange=EXCHANGE,
        symbol=SYMBOL,
        timeframe=TIMEFRAME,
    )

    assert completed.status == MarketSyncStatus.READY
    assert completed.backfill_completed_at is not None

    print("Ready state persistence: PASSED")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    finally:
        try:
            MarketSyncStateModel.objects.filter(
                exchange=EXCHANGE,
                symbol=SYMBOL,
                timeframe=TIMEFRAME.value,
            ).delete()

            print("Test cleanup: PASSED")

        except Exception as exc:
            print("Test cleanup warning:", exc)
