from datetime import datetime, timezone

from asgiref.sync import sync_to_async
from django.db import transaction

from app.application.ports.market_sync_state_repository import (
    MarketSyncStateRepository,
)
from app.domain.entities.market_sync_state import (
    MarketSyncState as DomainMarketSyncState,
    MarketSyncStatus,
)
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.persistence.django_app.models.market_sync_state import (
    MarketSyncState as MarketSyncStateModel,
)


EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


class DjangoMarketSyncStateRepository(MarketSyncStateRepository):
    async def get_or_create(
        self,
        exchange: str,
        symbol: str,
        timeframe: Timeframe | str,
    ) -> DomainMarketSyncState:
        return await self._get_or_create_sync(
            exchange,
            symbol,
            timeframe,
        )

    @sync_to_async(thread_sensitive=True)
    def _get_or_create_sync(
        self,
        exchange: str,
        symbol: str,
        timeframe: Timeframe | str,
    ) -> DomainMarketSyncState:
        timeframe = Timeframe(timeframe)

        exchange = exchange.strip().lower()
        symbol = symbol.strip().upper().replace("_", "/")

        if not exchange or not symbol:
            raise ValueError("Exchange and symbol are required.")

        instance, _ = MarketSyncStateModel.objects.get_or_create(
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe.value,
            defaults={
                "status": MarketSyncStatus.PENDING.value,
                "next_cursor": EPOCH,
            },
        )

        return self._to_domain(instance)

    async def save(self, state: DomainMarketSyncState) -> None:
        await self._save_sync(state)

    @sync_to_async(thread_sensitive=True)
    def _save_sync(self, state: DomainMarketSyncState) -> None:
        with transaction.atomic():
            instance, created = MarketSyncStateModel.objects.get_or_create(
                exchange=state.exchange,
                symbol=state.symbol,
                timeframe=state.timeframe.value,
                defaults={
                    "status": state.status.value,
                    "next_cursor": state.next_cursor,
                    "last_candle_time": state.last_candle_time,
                    "backfill_completed_at": state.backfill_completed_at,
                    "last_synced_at": state.last_synced_at,
                    "last_error": state.last_error,
                },
            )

            if created:
                return

            instance = (
                MarketSyncStateModel.objects
                .select_for_update()
                .get(pk=instance.pk)
            )

            if state.next_cursor > instance.next_cursor:
                instance.next_cursor = state.next_cursor

            if (
                state.last_candle_time is not None
                and (
                    instance.last_candle_time is None
                    or state.last_candle_time > instance.last_candle_time
                )
            ):
                instance.last_candle_time = state.last_candle_time

            if state.last_synced_at is not None and (
                instance.last_synced_at is None
                or state.last_synced_at > instance.last_synced_at
            ):
                instance.last_synced_at = state.last_synced_at

            if (
                state.backfill_completed_at is not None
                and instance.backfill_completed_at is None
            ):
                instance.backfill_completed_at = state.backfill_completed_at

            instance.status = state.status.value
            instance.last_error = state.last_error

            instance.save(
                update_fields=[
                    "next_cursor",
                    "last_candle_time",
                    "backfill_completed_at",
                    "last_synced_at",
                    "status",
                    "last_error",
                    "updated_at",
                ]
            )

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