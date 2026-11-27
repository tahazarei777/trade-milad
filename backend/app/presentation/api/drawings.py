from uuid import UUID

from fastapi import (
    APIRouter,
    HTTPException,
    Query,
    Response,
    status,
)

from app.application.use_cases.drawings.save_drawing import (
    SaveDrawing,
)
from app.application.use_cases.drawings.get_drawings import (
    GetDrawings,
)
from app.application.use_cases.drawings.update_drawing import (
    UpdateDrawing,
)
from app.application.use_cases.drawings.delete_drawing import (
    DeleteDrawing,
)

from app.domain.entities.drawing import (
    Drawing,
    DrawingLockedError,
)

from app.domain.value_objects.timeframe import Timeframe

from app.infrastructure.persistence.django_app.repositories.drawing_repository import (
    DjangoDrawingRepository,
)

from app.presentation.schemas.drawing import (
    DrawingCreateRequest,
    DrawingUpdateRequest,
    DrawingResponse,
    DrawingListResponse,
)


router = APIRouter(
    prefix="/api/drawings",
    tags=["drawings"],
)

repository = DjangoDrawingRepository()


def normalize_market_context(
    exchange: str,
    symbol: str,
    timeframe: str,
) -> tuple[str, str, str]:

    exchange = exchange.strip().lower()

    symbol = (
        symbol.strip()
        .upper()
        .replace("_", "/")
    )

    timeframe = Timeframe.parse(
        timeframe
    ).value

    if not exchange:
        raise ValueError("Exchange cannot be empty")

    if not symbol or symbol.count("/") != 1:
        raise ValueError("Invalid symbol")

    return exchange, symbol, timeframe


@router.get(
    "",
    response_model=DrawingListResponse,
)
async def get_drawings(
    exchange: str = Query(
        default="lbank",
        min_length=1,
    ),

    symbol: str = Query(
        ...,
        min_length=3,
    ),

    timeframe: str = Query(
        ...,
        min_length=1,
    ),
):

    try:
        exchange, symbol, timeframe = (
            normalize_market_context(
                exchange,
                symbol,
                timeframe,
            )
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    drawings = await GetDrawings(
        repository
    ).execute(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
    )

    return DrawingListResponse(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        drawings=[
            DrawingResponse.from_domain(drawing)
            for drawing in drawings
        ],
    )


@router.post(
    "",
    response_model=DrawingResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_drawing(
    payload: DrawingCreateRequest,
):

    try:
        drawing = Drawing(
            exchange=payload.exchange,
            symbol=payload.symbol,
            timeframe=payload.timeframe,
            tool_id=payload.tool_id,
            geometry=payload.geometry,
            style=payload.style,
            is_visible=payload.is_visible,
            is_locked=payload.is_locked,
            z_index=payload.z_index,
        )

        saved = await SaveDrawing(
            repository
        ).execute(drawing)

        return DrawingResponse.from_domain(saved)

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc


@router.patch(
    "/{drawing_id}",
    response_model=DrawingResponse,
)
async def update_drawing(
    drawing_id: UUID,
    payload: DrawingUpdateRequest,
):

    changes = payload.model_dump(
        exclude_unset=True,
    )

    try:
        drawing = await UpdateDrawing(
            repository
        ).execute(
            drawing_id,
            **changes,
        )

    except DrawingLockedError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    if drawing is None:
        raise HTTPException(
            status_code=404,
            detail="Drawing not found",
        )

    return DrawingResponse.from_domain(drawing)


@router.delete(
    "/{drawing_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_drawing(
    drawing_id: UUID,
):

    deleted = await DeleteDrawing(
        repository
    ).execute(drawing_id)

    if not deleted:
        raise HTTPException(
            status_code=404,
            detail="Drawing not found",
        )

    return Response(
        status_code=status.HTTP_204_NO_CONTENT
    )