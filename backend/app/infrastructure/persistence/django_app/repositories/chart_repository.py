
from uuid import UUID

from asgiref.sync import sync_to_async
from django.db import transaction

from app.application.ports.chart_repository import ChartRepository
from app.domain.entities.chart import Chart as DomainChart
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.persistence.django_app.models.chart.candle import (
    Chart as ChartModel,
)


class DjangoChartRepository(ChartRepository):

    async def save(self, chart: DomainChart) -> DomainChart:
        return await self._save_sync(chart)

    @sync_to_async(thread_sensitive=True)
    def _save_sync(self, chart: DomainChart) -> DomainChart:
        with transaction.atomic():
            instance, _ = ChartModel.objects.update_or_create(
                id=chart.id,
                defaults={
                    "name": chart.name,
                    "exchange": chart.exchange,
                    "symbol": chart.symbol,
                    "timeframe": chart.timeframe.value,
                    "chart_type": chart.chart_type,
                    "settings": chart.settings,
                },
            )

        return self._to_domain(instance)

    async def get_by_id(
        self,
        chart_id: UUID,
    ) -> DomainChart | None:
        return await self._get_by_id_sync(chart_id)

    @sync_to_async(thread_sensitive=True)
    def _get_by_id_sync(
        self,
        chart_id: UUID,
    ) -> DomainChart | None:
        instance = ChartModel.objects.filter(
            id=chart_id,
        ).first()

        if instance is None:
            return None

        return self._to_domain(instance)

    async def get_all(self) -> list[DomainChart]:
        return await self._get_all_sync()

    @sync_to_async(thread_sensitive=True)
    def _get_all_sync(self) -> list[DomainChart]:
        instances = ChartModel.objects.all()

        return [
            self._to_domain(instance)
            for instance in instances
        ]

    async def delete(self, chart_id: UUID) -> bool:
        return await self._delete_sync(chart_id)

    @sync_to_async(thread_sensitive=True)
    def _delete_sync(self, chart_id: UUID) -> bool:
        deleted_count, _ = ChartModel.objects.filter(
            id=chart_id,
        ).delete()

        return deleted_count > 0

    @staticmethod
    def _to_domain(instance: ChartModel) -> DomainChart:
        return DomainChart(
            id=instance.id,
            name=instance.name,
            exchange=instance.exchange,
            symbol=instance.symbol,
            timeframe=Timeframe.parse(instance.timeframe),
            chart_type=instance.chart_type,
            settings=instance.settings,
            created_at=instance.created_at,
            updated_at=instance.updated_at,
        )
