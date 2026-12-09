from uuid import UUID
from datetime import datetime, timezone

from app.domain.entities.drawing import Drawing as DomainDrawing, DrawingConflictError, SYMBOL_SCOPE
from app.infrastructure.persistence.models import Drawing as DrawingModel
from app.infrastructure.persistence.database import decode_json, decode_datetime


class PiccoloDrawingRepository:
    async def save(self, drawing: DomainDrawing) -> DomainDrawing:
        row = await DrawingModel.objects().where(DrawingModel.id == drawing.id.hex).first()
        if row is None:
            row = DrawingModel(id=drawing.id.hex, created_at=drawing.created_at)
        for field, value in (
            ("exchange", drawing.exchange), ("symbol", drawing.symbol),
            ("timeframe", drawing.timeframe_value), ("tool_id", drawing.tool_id),
            ("geometry", drawing.geometry), ("style", drawing.style),
            ("is_visible", drawing.is_visible), ("is_locked", drawing.is_locked),
            ("z_index", drawing.z_index), ("updated_at", datetime.now(timezone.utc)),
        ):
            setattr(row, field, value)
        await row.save()
        return self._to_domain(row)

    async def get_by_id(self, drawing_id: UUID) -> DomainDrawing | None:
        row = await DrawingModel.objects().where(DrawingModel.id == drawing_id.hex).first()
        return self._to_domain(row) if row else None

    async def update(self, drawing_id: UUID, **changes) -> DomainDrawing | None:
        for _ in range(5):
            row = await DrawingModel.objects().where(DrawingModel.id == drawing_id.hex).first()
            if row is None:
                return None
            drawing = self._to_domain(row)
            revision = row.updated_at
            drawing.update(**changes)
            values = {getattr(DrawingModel, key): getattr(drawing, key)
                      for key, value in changes.items() if value is not None}
            values[DrawingModel.updated_at] = drawing.updated_at
            result = await DrawingModel.update(values).where(
                (DrawingModel.id == drawing_id.hex) & (DrawingModel.updated_at == revision)
            ).returning(DrawingModel.id)
            if result:
                return drawing
        raise DrawingConflictError("Drawing changed during the update")

    async def get_by_market(self, *, exchange: str, symbol: str, timeframe: str) -> list[DomainDrawing]:
        rows = await DrawingModel.objects().where(
            (DrawingModel.exchange == exchange.strip().lower()) &
            (DrawingModel.symbol == symbol.strip().upper().replace("_", "/")) &
            ((DrawingModel.timeframe == SYMBOL_SCOPE) | (DrawingModel.timeframe == timeframe))
        ).order_by(DrawingModel.z_index, DrawingModel.created_at)
        return [self._to_domain(row) for row in rows]

    async def delete(self, drawing_id: UUID) -> bool:
        return bool(await DrawingModel.delete().where(DrawingModel.id == drawing_id.hex).returning(DrawingModel.id))

    @staticmethod
    def _to_domain(row: DrawingModel) -> DomainDrawing:
        return DomainDrawing(
            id=UUID(str(row.id)), exchange=row.exchange, symbol=row.symbol,
            timeframe=row.timeframe, tool_id=row.tool_id, geometry=decode_json(row.geometry),
            style=decode_json(row.style), is_visible=bool(row.is_visible), is_locked=bool(row.is_locked),
            z_index=row.z_index, created_at=decode_datetime(row.created_at), updated_at=decode_datetime(row.updated_at),
        )
