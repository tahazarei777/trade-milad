import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from app.application.use_cases.market.load_historical_candles import (
    LoadHistoricalCandles,
)
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
    LBankRestError,
)
from app.infrastructure.persistence.django_app.repositories.candle_repository import (
    DjangoCandleRepository,
)
from app.presentation.schemas.candle import (
    CandleListResponse,
    CandleRead,
    SyncRequest,
    SyncResponse,
)


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/market", tags=["market"])


def _normalize_symbol(symbol: str) -> str:
    return symbol.strip().upper().replace("_", "/")


def get_candle_repository() -> DjangoCandleRepository:
    return DjangoCandleRepository()


# ---------------------------------------------------------------------------
# DB-backed endpoint
# ---------------------------------------------------------------------------

@router.get("/candles", response_model=CandleListResponse)
async def get_candles(
    exchange: str = Query("lbank", min_length=1),
    symbol: str = Query("BTC/USDT", min_length=3),
    timeframe: str = Query("1m", min_length=1),
    limit: int = Query(1000, ge=1, le=10000),
    repo: DjangoCandleRepository = Depends(get_candle_repository),
) -> CandleListResponse:
    try:
        tf = Timeframe.parse(timeframe)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    normalized_exchange = exchange.strip().lower()
    normalized_symbol = _normalize_symbol(symbol)

    candles = await repo.get_latest_candles(
        exchange=normalized_exchange,
        symbol=normalized_symbol,
        timeframe=tf.value,
        limit=limit,
    )

    return CandleListResponse(
        exchange=normalized_exchange,
        symbol=normalized_symbol,
        timeframe=tf.value,
        candles=[CandleRead.from_domain(c) for c in candles],
    )


# ---------------------------------------------------------------------------
# Live endpoint (NO DATABASE)
# ---------------------------------------------------------------------------

@router.get("/candles/live", response_model=CandleListResponse)
async def get_live_candles(
    exchange: str = Query("lbank", min_length=1),
    symbol: str = Query("BTC/USDT", min_length=3),
    timeframe: str = Query("1m", min_length=1),
    limit: int = Query(1000, ge=1, le=2000),
) -> CandleListResponse:
    """
    Fetch candles directly from LBank.

    This endpoint does not touch PostgreSQL.
    Use it when the database is not yet configured.
    """
    try:
        tf = Timeframe.parse(timeframe)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    normalized_exchange = exchange.strip().lower()
    normalized_symbol = _normalize_symbol(symbol)

    try:
        async with LBankRestAdapter() as adapter:
            candles = await adapter.fetch_historical_candles(
                symbol=normalized_symbol,
                timeframe=tf,
                limit=limit,
            )
    except LBankRestError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"LBank error: {exc}",
        ) from exc
    except Exception as exc:
        logger.exception("Live LBank fetch failed")
        raise HTTPException(
            status_code=500,
            detail=f"{type(exc).__name__}: {exc}",
        ) from exc

    return CandleListResponse(
        exchange=normalized_exchange,
        symbol=normalized_symbol,
        timeframe=tf.value,
        candles=[CandleRead.from_domain(c) for c in candles],
    )


# ---------------------------------------------------------------------------
# Sync endpoint (LBank -> PostgreSQL)
# ---------------------------------------------------------------------------

@router.post("/sync", response_model=SyncResponse)
async def sync_candles(payload: SyncRequest) -> SyncResponse:
    try:
        tf = Timeframe.parse(payload.timeframe)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        repo = DjangoCandleRepository()

        async with LBankRestAdapter() as adapter:
            use_case = LoadHistoricalCandles(
                market_data=adapter,
                candle_repository=repo,
            )
            loaded = await use_case.execute(
                exchange=payload.exchange,
                symbol=payload.symbol,
                timeframe=tf,
                max_candles=payload.max_candles,
            )

        latest = await repo.get_latest_candles(
            exchange=payload.exchange.strip().lower(),
            symbol=_normalize_symbol(payload.symbol),
            timeframe=tf.value,
            limit=1,
        )

        last_ts = (
            int(latest[-1].open_time.timestamp())
            if latest
            else None
        )

        return SyncResponse(loaded=loaded, last_candle_time=last_ts)

    except LBankRestError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"LBank error: {exc}",
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Sync failed with unexpected error")
        raise HTTPException(
            status_code=500,
            detail=f"{type(exc).__name__}: {exc}",
        ) from exc


# ---------------------------------------------------------------------------
# Diagnostics
# ---------------------------------------------------------------------------

@router.get("/debug/lbank")
async def debug_lbank() -> dict:
    """
    Direct LBank connectivity check. Returns full traceback on failure.
    """
    import traceback

    try:
        async with LBankRestAdapter() as adapter:
            candles = await adapter.fetch_historical_candles(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                limit=10,
            )

        return {
            "ok": True,
            "count": len(candles),
            "first": (
                {
                    "time": int(candles[0].open_time.timestamp()),
                    "close": float(candles[0].close),
                }
                if candles
                else None
            ),
        }
    except Exception:
        return {"ok": False, "error": traceback.format_exc()}


@router.get("/debug/db")
async def debug_db() -> dict:
    """
    Database connectivity check. Returns full traceback on failure.
    """
    import traceback

    try:
        repo = DjangoCandleRepository()
        candles = await repo.get_latest_candles(
            exchange="lbank",
            symbol="BTC/USDT",
            timeframe="1m",
            limit=1,
        )
        return {"ok": True, "count": len(candles)}
    except Exception:
        return {"ok": False, "error": traceback.format_exc()}