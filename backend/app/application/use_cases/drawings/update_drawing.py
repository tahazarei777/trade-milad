from uuid import UUID

from app.application.ports.drawing_repository import (
    DrawingRepository,
)
from app.domain.entities.drawing import Drawing


class UpdateDrawing:

    def __init__(
        self,
        repository: DrawingRepository,
    ) -> None:
        self.repository = repository

    async def execute(
        self,
        drawing_id: UUID,
        **changes,
    ) -> Drawing | None:

        drawing = await self.repository.get_by_id(
            drawing_id
        )

        if drawing is None:
            return None

        drawing.update(**changes)

        return await self.repository.save(drawing)