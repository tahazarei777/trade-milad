
from uuid import UUID

from asgiref.sync import sync_to_async
from django.db import transaction

from app.application.ports.drawing_repository import DrawingRepository
from app.domain.entities.drawing import (
    Drawing as DomainDrawing,
    DrawingType,
)
from app.infrastructure.persistence.django_app.models.drawing import (
    Drawing as DrawingModel,
)


class DjangoDrawingRepository(DrawingRepository):

    async def save(
        self,
        drawing: DomainDrawing,
    ) -> DomainDrawing:
        return await self._save_sync(drawing)

    @sync_to_async(thread_sensitive=True)
    def _save_sync(
        self,
        drawing: DomainDrawing,
    ) -> DomainDrawing:

        with transaction.atomic():
            instance, _ = DrawingModel.objects.update_or_create(
                id=drawing.id,
                defaults={
                    "chart_id": drawing.chart_id,
                    "tool_type": drawing.tool_type.value,
                    "geometry": drawing.geometry,
                    "style": drawing.style,
                    "is_visible": drawing.is_visible,
                    "is_locked": drawing.is_locked,
                    "z_index": drawing.z_index,
                },
            )

        return self._to_domain(instance)

    async def get_by_id(
        self,
        drawing_id: UUID,
    ) -> DomainDrawing | None:
        return await self._get_by_id_sync(drawing_id)

    @sync_to_async(thread_sensitive=True)
    def _get_by_id_sync(
        self,
        drawing_id: UUID,
    ) -> DomainDrawing | None:

        instance = DrawingModel.objects.filter(
            id=drawing_id,
        ).first()

        if instance is None:
            return None

        return self._to_domain(instance)

    async def get_by_chart(
        self,
        chart_id: UUID,
    ) -> list[DomainDrawing]:
        return await self._get_by_chart_sync(chart_id)

    @sync_to_async(thread_sensitive=True)
    def _get_by_chart_sync(
        self,
        chart_id: UUID,
    ) -> list[DomainDrawing]:

        instances = DrawingModel.objects.filter(
            chart_id=chart_id,
        ).order_by("z_index", "created_at")

        return [
            self._to_domain(instance)
            for instance in instances
        ]

    async def delete(
        self,
        drawing_id: UUID,
    ) -> bool:
        return await self._delete_sync(drawing_id)

    @sync_to_async(thread_sensitive=True)
    def _delete_sync(
        self,
        drawing_id: UUID,
    ) -> bool:

        deleted_count, _ = DrawingModel.objects.filter(
            id=drawing_id,
        ).delete()

        return deleted_count > 0

    @staticmethod
    def _to_domain(
        instance: DrawingModel,
    ) -> DomainDrawing:

        return DomainDrawing(
            id=instance.id,
            chart_id=instance.chart_id,
            tool_type=DrawingType(instance.tool_type),
            geometry=instance.geometry,
            style=instance.style,
            is_visible=instance.is_visible,
            is_locked=instance.is_locked,
            z_index=instance.z_index,
            created_at=instance.created_at,
            updated_at=instance.updated_at,
        )
