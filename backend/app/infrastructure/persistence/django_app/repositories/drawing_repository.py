from uuid import UUID

from asgiref.sync import sync_to_async
from django.db import transaction
from django.db.models import Q

from app.application.ports.drawing_repository import DrawingRepository
from app.domain.entities.drawing import Drawing as DomainDrawing, DrawingConflictError, SYMBOL_SCOPE
from app.infrastructure.persistence.django_app.models.drawing import Drawing as DrawingModel


class DjangoDrawingRepository(DrawingRepository):
    async def save(self, drawing: DomainDrawing) -> DomainDrawing:
        return await self._save_sync(drawing)

    @sync_to_async(thread_sensitive=True)
    def _save_sync(self, drawing: DomainDrawing) -> DomainDrawing:
        with transaction.atomic():
            instance, _ = DrawingModel.objects.update_or_create(
                id=drawing.id,
                defaults={
                    "exchange": drawing.exchange,
                    "symbol": drawing.symbol,
                    "timeframe": drawing.timeframe_value,
                    "tool_id": drawing.tool_id,
                    "geometry": drawing.geometry,
                    "style": drawing.style,
                    "is_visible": drawing.is_visible,
                    "is_locked": drawing.is_locked,
                    "z_index": drawing.z_index,
                },
            )
        return self._to_domain(instance)

    @sync_to_async(thread_sensitive=True)
    def get_by_id(self, drawing_id: UUID) -> DomainDrawing | None:
        return self._get_by_id_sync(drawing_id)

    def _get_by_id_sync(self, drawing_id: UUID) -> DomainDrawing | None:
        instance = DrawingModel.objects.filter(id=drawing_id).first()
        return self._to_domain(instance) if instance else None

    @sync_to_async(thread_sensitive=True)
    def update(self, drawing_id: UUID, **changes) -> DomainDrawing | None:
        for _ in range(5):
            drawing = self._get_by_id_sync(drawing_id)
            if drawing is None:
                return None
            revision = drawing.updated_at
            drawing.update(**changes)
            fields = {key: getattr(drawing, key) for key, value in changes.items() if value is not None}
            if DrawingModel.objects.filter(id=drawing_id, updated_at=revision).update(
                **fields, updated_at=drawing.updated_at,
            ):
                return drawing
        raise DrawingConflictError("Drawing changed during the update")

    async def get_by_market(self, *, exchange: str, symbol: str, timeframe: str) -> list[DomainDrawing]:
        return await self._get_by_market_sync(exchange=exchange, symbol=symbol, timeframe=timeframe)

    @sync_to_async(thread_sensitive=True)
    def _get_by_market_sync(self, *, exchange: str, symbol: str, timeframe: str) -> list[DomainDrawing]:
        instances = DrawingModel.objects.filter(
            exchange=exchange.strip().lower(),
            symbol=symbol.strip().upper().replace("_", "/"),
        ).filter(Q(timeframe=SYMBOL_SCOPE) | Q(timeframe=timeframe)).order_by("z_index", "created_at")
        return [self._to_domain(instance) for instance in instances]

    async def delete(self, drawing_id: UUID) -> bool:
        return await self._delete_sync(drawing_id)

    @sync_to_async(thread_sensitive=True)
    def _delete_sync(self, drawing_id: UUID) -> bool:
        deleted_count, _ = DrawingModel.objects.filter(id=drawing_id).delete()
        return deleted_count > 0

    @staticmethod
    def _to_domain(instance: DrawingModel) -> DomainDrawing:
        return DomainDrawing(
            id=instance.id, exchange=instance.exchange, symbol=instance.symbol,
            timeframe=instance.timeframe, tool_id=instance.tool_id,
            geometry=instance.geometry, style=instance.style,
            is_visible=instance.is_visible, is_locked=instance.is_locked,
            z_index=instance.z_index, created_at=instance.created_at,
            updated_at=instance.updated_at,
        )
