
from datetime import datetime
from typing import Sequence

from asgiref.sync import sync_to_async
from django.db import transaction

from app.application.ports.candle_repository import CandleRepository
from app.domain.entities.candle import Candle as DomainCandle
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.persistence.django_app.models.candle import (
    Candle as CandleModel,
)


class DjangoCandleRepository(CandleRepository):

    async def save(self, candle: DomainCandle) -> None:
        await self.save_many([candle])

    async def save_many(
        self,
        candles: Sequence[DomainCandle],
    ) -> None:
        await self._save_many_sync(candles)

    @sync_to_async(thread_sensitive=True)
    def _save_many_sync(
        self,
        candles: Sequence[DomainCandle],
    ) -> None:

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
            for candle in candles
        ]

        if not objects:
            return

        with transaction.atomic():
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

    async def get_candles(
        self,
        exchange: str,
        symbol: str,
        timeframe: str,
        start_time: datetime,
        end_time: datetime,
    ) -> Sequence[DomainCandle]:

        return await self._get_candles_sync(
            exchange,
            symbol,
            timeframe,
            start_time,
            end_time,
        )

    @sync_to_async(thread_sensitive=True)
    def _get_candles_sync(
        self,
        exchange: str,
        symbol: str,
        timeframe: str,
        start_time: datetime,
        end_time: datetime,
    ) -> Sequence[DomainCandle]:

        records = CandleModel.objects.filter(
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
            open_time__gte=start_time,
            open_time__lte=end_time,
        ).order_by("open_time")

        return [
            self._to_domain(record)
            for record in records
        ]

    async def get_latest_candles(
        self,
        exchange: str,
        symbol: str,
        timeframe: str,
        limit: int = 100,
    ) -> Sequence[DomainCandle]:

        if limit <= 0:
            raise ValueError(
                "Limit must be greater than zero."
            )

        return await self._get_latest_sync(
            exchange,
            symbol,
            timeframe,
            limit,
        )

    @sync_to_async(thread_sensitive=True)
    def _get_latest_sync(
        self,
        exchange: str,
        symbol: str,
        timeframe: str,
        limit: int,
    ) -> Sequence[DomainCandle]:

        records = list(
            CandleModel.objects.filter(
                exchange=exchange,
                symbol=symbol,
                timeframe=timeframe,
            )
            .order_by("-open_time")[:limit]
        )

        records.reverse()

        return [
            self._to_domain(record)
            for record in records
        ]

    @staticmethod
    def _to_domain(
        record: CandleModel,
    ) -> DomainCandle:

        return DomainCandle(
            exchange=record.exchange,
            symbol=record.symbol,
            timeframe=Timeframe.parse(record.timeframe),
            open_time=record.open_time,
            open=record.open,
            high=record.high,
            low=record.low,
            close=record.close,
            volume=record.volume,
            turnover=record.turnover or 0,
            trade_count=record.trade_count,
            is_closed=record.is_closed,
        )
