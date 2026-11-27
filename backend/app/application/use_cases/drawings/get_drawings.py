from app.application.ports.drawing_repository import (
    DrawingRepository,
)
from app.domain.entities.drawing import Drawing


class GetDrawings:

    def __init__(
        self,
        repository: DrawingRepository,
    ) -> None:
        self.repository = repository

    async def execute(
        self,
        *,
        exchange: str,
        symbol: str,
        timeframe: str,
    ) -> list[Drawing]:

        return await self.repository.get_by_market(
            exchange=exchange,
            symbol=symbol,
            timeframe=timeframe,
        )