from uuid import UUID

from app.application.ports.drawing_repository import (
    DrawingRepository,
)


class DeleteDrawing:

    def __init__(
        self,
        repository: DrawingRepository,
    ) -> None:
        self.repository = repository

    async def execute(
        self,
        drawing_id: UUID,
    ) -> bool:

        return await self.repository.delete(
            drawing_id
        )