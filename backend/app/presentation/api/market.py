import logging

from fastapi import APIRouter, HTTPException, Query

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import (
    normalize_symbol,
)
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
    LBankRestError,
)
from app.presentation.schemas.candle import (
    CandleListResponse,
    CandleRead,
    SyncRequest,
    SyncResponse,
)


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/market",
    tags=["market"],
)


async def _fetch_from_lbank(
    *,
    exchange: str,
    symbol: str,
    timeframe: str,
    limit: int,
) -> CandleListResponse:

    normalized_exchange = exchange.strip().lower()

    if normalized_exchange != "lbank":
        raise HTTPException(
            status_code=400,
            detail="Only LBank exchange is supported",
        )

    try:
        tf = Timeframe.parse(timeframe)
        normalized_symbol = normalize_symbol(symbol)

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    try:
        async with LBankRestAdapter() as adapter:
            candles = await adapter.fetch_historical_candles(
                symbol=normalized_symbol,
                timeframe=tf,
                limit=limit,
            )

    except LBankRestError as exc:
        logger.exception("LBank historical request failed")

        raise HTTPException(
            status_code=502,
            detail=f"LBank error: {exc}",
        ) from exc

    except Exception as exc:
        logger.exception(
            "Unexpected historical market error"
        )

        raise HTTPException(
            status_code=500,
            detail="Could not load market candles",
        ) from exc

    return CandleListResponse(
        exchange=normalized_exchange,
        symbol=normalized_symbol.upper().replace("_", "/"),
        timeframe=tf.value,
        candles=[
            CandleRead.from_domain(candle)
            for candle in candles
        ],
    )


@router.get(
    "/candles",
    response_model=CandleListResponse,
)
@router.get(
    "/candles/live",
    response_model=CandleListResponse,
    include_in_schema=False,
)
async def get_candles(
    exchange: str = Query("lbank", min_length=1),
    symbol: str = Query("BTC/USDT", min_length=3),
    timeframe: str = Query("1m", min_length=1),
    limit: int = Query(1000, ge=1, le=10000),
) -> CandleListResponse:
    """
    Fetch historical candles directly from LBank REST.

    No database or Redis persistence is used.
    """

    return await _fetch_from_lbank(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        limit=limit,
    )


@router.post(
    "/sync",
    response_model=SyncResponse,
)
async def sync_candles(
    payload: SyncRequest,
) -> SyncResponse:
    """
    Compatibility endpoint.

    It fetches historical candles from LBank but does not
    write anything to PostgreSQL.
    """

    result = await _fetch_from_lbank(
        exchange=payload.exchange,
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        limit=payload.max_candles,
    )

    last_candle_time = (
        result.candles[-1].time
        if result.candles
        else None
    )

    return SyncResponse(
        loaded=len(result.candles),
        last_candle_time=last_candle_time,
    )


@router.get("/debug/lbank")
async def debug_lbank() -> dict:
    """
    Test direct public LBank REST connectivity.
    """

    try:
        result = await _fetch_from_lbank(
            exchange="lbank",
            symbol="BTC/USDT",
            timeframe="1m",
            limit=10,
        )

        return {
            "ok": True,
            "count": len(result.candles),
            "first": (
                result.candles[0].model_dump()
                if result.candles
                else None
            ),
            "last": (
                result.candles[-1].model_dump()
                if result.candles
                else None
            ),
        }

    except HTTPException as exc:
        return {
            "ok": False,
            "status_code": exc.status_code,
            "error": exc.detail,
        }


@router.get("/debug/db")
async def debug_db() -> dict:
    """
    Informational endpoint.

    Market candle persistence has been disabled.
    """

    return {
        "ok": True,
        "storage": "disabled",
        "database_accessed": False,
        "count": 0,
    }