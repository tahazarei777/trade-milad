from typing import Protocol
from uuid import UUID

from app.domain.entities.chart import Chart


class ChartRepository(Protocol):
    """
    Contract for chart persistence.
    """

    async def save(
        self,
        chart: Chart,
    ) -> Chart:
        """
        Create or update a chart.
        """

        ...

    async def get_by_id(
        self,
        chart_id: UUID,
    ) -> Chart | None:
        """
        Retrieve a chart by its ID.
        """

        ...

    async def get_all(self) -> list[Chart]:
        """
        Retrieve all saved charts.
        """

        ...

    async def delete(
        self,
        chart_id: UUID,
    ) -> bool:
        """
        Delete a chart by its ID.

        Returns True if the chart was deleted.
        """

        ...