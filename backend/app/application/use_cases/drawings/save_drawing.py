from app.application.ports.drawing_repository import (
    DrawingRepository,
)
from app.domain.entities.drawing import Drawing
from app.domain.value_objects.drawing_settings import validate_drawing_geometry, validate_drawing_style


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
        validate_drawing_geometry(drawing.tool_id, drawing.geometry)
        validate_drawing_style(drawing.tool_id, drawing.style, {})
        return await self.repository.save(drawing)
