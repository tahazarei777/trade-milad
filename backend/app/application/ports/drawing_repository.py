from typing import Protocol
from uuid import UUID

from app.domain.entities.drawing import Drawing


class DrawingRepository(Protocol):
    """
    Contract for extension-based chart drawing persistence.
    """

    async def save(
        self,
        drawing: Drawing,
    ) -> Drawing:
        ...

    async def get_by_id(
        self,
        drawing_id: UUID,
    ) -> Drawing | None:
        ...

    async def update(self, drawing_id: UUID, **changes) -> Drawing | None:
        ...

    async def get_by_market(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: str,
    ) -> list[Drawing]:
        ...

    async def delete(
        self,
        drawing_id: UUID,
    ) -> bool:
        ...
