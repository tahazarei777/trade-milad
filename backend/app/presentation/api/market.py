import logging
from datetime import datetime, timezone
from typing import Annotated

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import get_rest_timeframe, normalize_symbol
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
from fastapi import APIRouter, Depends, HTTPException, Query, Request

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/market",
    tags=["market"],
)


async def get_market_rest(request: Request) -> LBankRestAdapter:
    return request.app.state.market_rest


MarketRest = Annotated[LBankRestAdapter, Depends(get_market_rest)]


async def _fetch_from_lbank(
        adapter: LBankRestAdapter,
        *,
        exchange: str,
        symbol: str,
        timeframe: str,
        limit: int,
        end_time: datetime | None = None,
) -> CandleListResponse:
    normalized_exchange = exchange.strip().lower()

    if normalized_exchange != "lbank":
        raise HTTPException(
            status_code=400,
            detail="Only LBank exchange is supported",
        )

    try:
        tf = Timeframe.parse(timeframe)
        get_rest_timeframe(tf)
        normalized_symbol = normalize_symbol(symbol)

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc

    try:
        candles = await adapter.fetch_historical_candles(
            symbol=normalized_symbol,
            timeframe=tf,
            limit=limit,
            end_time=end_time,
        )

    except LBankRestError as exc:
        logger.exception("LBank historical request failed")

        raise HTTPException(
            status_code=502,
            detail=f"LBank error: {exc}",
        ) from exc

    except Exception as exc:
        logger.exception("Unexpected historical market error")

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


@router.get("/symbols")
async def get_symbols(
        adapter: MarketRest,
        exchange: str = Query("lbank", min_length=1),
) -> dict:
    normalized_exchange = exchange.strip().lower()

    if normalized_exchange != "lbank":
        raise HTTPException(
            status_code=400,
            detail="Only LBank exchange is supported",
        )

    try:
        symbols = await adapter.fetch_symbols()

    except LBankRestError as exc:
        logger.exception("LBank symbols request failed")

        raise HTTPException(
            status_code=502,
            detail=f"LBank error: {exc}",
        ) from exc

    return {
        "exchange": normalized_exchange,
        "symbols": symbols,
    }


@router.get(
    "/candles",
    response_model=CandleListResponse,
    response_model_exclude_none=True,
)
@router.get(
    "/candles/live",
    response_model=CandleListResponse,
    response_model_exclude_none=True,
    include_in_schema=False,
)
async def get_candles(
        adapter: MarketRest,
        exchange: str = Query("lbank", min_length=1),
        symbol: str = Query("BTC/USDT", min_length=3),
        timeframe: str = Query("1m", min_length=1),
        limit: int = Query(1000, ge=1, le=10000),
) -> CandleListResponse:
    return await _fetch_from_lbank(
        adapter,
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        limit=limit,
    )


@router.get(
    "/candles/before",
    response_model=CandleListResponse,
    response_model_exclude_none=True,
)
async def get_candles_before(
        adapter: MarketRest,
        exchange: str = Query("lbank", min_length=1),
        symbol: str = Query("BTC/USDT", min_length=3),
        timeframe: str = Query("1m", min_length=1),
        before: int = Query(..., ge=1),
        limit: int = Query(1000, ge=1, le=2000),
) -> CandleListResponse:
    """
    Return historical candles strictly older than `before`.

    `before` is a Unix timestamp in seconds.
    No database persistence is used.
    """

    try:
        # Exclusive boundary: do not return the candle
        # whose opening time equals `before`.
        end_time = datetime.fromtimestamp(
            before - 1,
            tz=timezone.utc,
        )

    except (ValueError, OverflowError, OSError) as exc:
        raise HTTPException(
            status_code=400,
            detail="Invalid before timestamp",
        ) from exc

    return await _fetch_from_lbank(
        adapter,
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        limit=limit,
        end_time=end_time,
    )


@router.post(
    "/sync",
    response_model=SyncResponse,
)
async def sync_candles(
        payload: SyncRequest,
        adapter: MarketRest,
) -> SyncResponse:
    result = await _fetch_from_lbank(
        adapter,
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
async def debug_lbank(adapter: MarketRest) -> dict:
    try:
        result = await _fetch_from_lbank(
            adapter,
            exchange="lbank",
            symbol="BTC/USDT",
            timeframe="1m",
            limit=10,
        )

        return {
            "ok": True,
            "count": len(result.candles),
            "first": (
                result.candles[0].model_dump(exclude_none=True)
                if result.candles
                else None
            ),
            "last": (
                result.candles[-1].model_dump(exclude_none=True)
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
    return {
        "ok": True,
        "storage": "disabled",
        "database_accessed": False,
        "count": 0,
    }
