
from datetime import datetime, timezone

from asgiref.sync import sync_to_async
from django.db import transaction

from app.application.dto.historical_candle_page import (
    HistoricalCandlePage,
)
from app.application.ports.historical_candle_page_repository import (
    HistoricalCandlePageRepository,
)
from app.domain.entities.market_sync_state import (
    MarketSyncState as DomainMarketSyncState,
    MarketSyncStatus,
)
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.persistence.django_app.models.candle import (
    Candle as CandleModel,
)
from app.infrastructure.persistence.django_app.models.market_sync_state import (
    MarketSyncState as MarketSyncStateModel,
)


EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


class DjangoHistoricalCandlePageRepository(
    HistoricalCandlePageRepository
):

    async def save_page(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        page: HistoricalCandlePage,
    ) -> DomainMarketSyncState:

        return await self._save_page_sync(
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            page=page,
        )

    @sync_to_async(thread_sensitive=True)
    def _save_page_sync(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: Timeframe,
        page: HistoricalCandlePage,
    ) -> DomainMarketSyncState:

        exchange = exchange.strip().lower()
        symbol = symbol.strip().upper().replace("_", "/")
        timeframe = Timeframe(timeframe)

        with transaction.atomic():

            state, _ = MarketSyncStateModel.objects.get_or_create(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe.value,
                defaults={
                    "status": MarketSyncStatus.PENDING.value,
                    "next_cursor": EPOCH,
                },
            )

            state = (
                MarketSyncStateModel.objects
                .select_for_update()
                .get(pk=state.pk)
            )

            # Ignore an already processed or stale page.
            if page.next_cursor <= state.next_cursor:
                return self._to_domain(state)

            objects = [
                CandleModel(
                    exchange=candle.exchange,
                    symbol=candle.symbol,
                    timeframe=candle.timeframe.value,
                    open_time=candle.open_time,
                    open=candle.open,
                    high=candle.high,
                    low=candle.low,
                    close=candle.close,
                    volume=candle.volume,
                    turnover=candle.turnover,
                    trade_count=candle.trade_count,
                    is_closed=candle.is_closed,
                )
                for candle in page.candles
            ]

            if objects:
                CandleModel.objects.bulk_create(
                    objects,
                    batch_size=1000,
                    update_conflicts=True,
                    unique_fields=[
                        "exchange",
                        "symbol",
                        "timeframe",
                        "open_time",
                    ],
                    update_fields=[
                        "open",
                        "high",
                        "low",
                        "close",
                        "volume",
                        "turnover",
                        "trade_count",
                        "is_closed",
                        "updated_at",
                    ],
                )

            state.next_cursor = page.next_cursor

            if page.last_candle_time is not None:
                if (
                    state.last_candle_time is None
                    or page.last_candle_time > state.last_candle_time
                ):
                    state.last_candle_time = page.last_candle_time

            state.last_synced_at = datetime.now(timezone.utc)

            state.save(
                update_fields=[
                    "next_cursor",
                    "last_candle_time",
                    "last_synced_at",
                    "updated_at",
                ]
            )

            return self._to_domain(state)

    @staticmethod
    def _to_domain(
        instance: MarketSyncStateModel,
    ) -> DomainMarketSyncState:

        return DomainMarketSyncState(
            exchange=instance.exchange,
            symbol=instance.symbol,
            timeframe=Timeframe(instance.timeframe),
            status=MarketSyncStatus(instance.status),
            next_cursor=instance.next_cursor,
            last_candle_time=instance.last_candle_time,
            backfill_completed_at=instance.backfill_completed_at,
            last_synced_at=instance.last_synced_at,
            last_error=instance.last_error,
        )
