from typing import Protocol
from uuid import UUID

from app.domain.entities.drawing import Drawing


class DrawingRepository(Protocol):
    """
    Contract for chart drawing persistence.
    """

    async def save(
        self,
        drawing: Drawing,
    ) -> Drawing:
        """
        Create or update a drawing.
        """

        ...

    async def get_by_id(
        self,
        drawing_id: UUID,
    ) -> Drawing | None:
        """
        Retrieve a drawing by its ID.
        """

        ...

    async def get_by_chart(
        self,
        chart_id: UUID,
    ) -> list[Drawing]:
        """
        Retrieve all drawings belonging to a chart.

        Results should be ordered by z_index.
        """

        ...

    async def delete(
        self,
        drawing_id: UUID,
    ) -> bool:
        """
        Permanently delete a drawing.
        """

        ...