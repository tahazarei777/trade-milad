from app.application.ports.drawing_repository import (
    DrawingRepository,
)
from app.domain.entities.drawing import Drawing


class SaveDrawing:

    def __init__(
        self,
        repository: DrawingRepository,
    ) -> None:
        self.repository = repository

    async def execute(
        self,
        drawing: Drawing,
    ) -> Drawing:
        return await self.repository.save(drawing)