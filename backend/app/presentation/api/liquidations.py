from __future__ import annotations

import re
import logging

from fastapi import APIRouter, HTTPException, Query

from app.infrastructure.liquidations.blockmetric import (
    BlockmetricError,
    fetch_liquidation_heatmap,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/liquidations",
    tags=["liquidations"],
)

COIN_PATTERN = re.compile(r"^[A-Z0-9:_-]{2,30}$")


@router.get("/heatmap/{coin}")
async def get_liquidation_heatmap(
    coin: str,
    timeframe: str = Query("15m", alias="tf", pattern="^(15m|1h)$"),
    hours: int = Query(24, ge=1, le=24),
    clusters: int = Query(8, ge=1, le=20),
) -> dict:
    """
    Return the Blockmetric liquidation heatmap grid and nearest clusters.

    Keyless access is intentionally capped at 24 hours. Configure
    BLOCKMETRIC_API_KEY in backend/.env to use the free account quota.
    """
    normalized_coin = coin.strip().upper()
    if not COIN_PATTERN.fullmatch(normalized_coin):
        raise HTTPException(status_code=400, detail="Invalid coin symbol")

    try:
        return await fetch_liquidation_heatmap(
            normalized_coin,
            timeframe=timeframe,
            hours=hours,
            clusters=clusters,
        )
    except BlockmetricError as exc:
        logger.warning("Blockmetric liquidation request failed: %s", exc)
        raise HTTPException(
            status_code=exc.status_code,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected liquidation provider error")
        raise HTTPException(
            status_code=502,
            detail="Liquidation data provider failed",
        ) from exc
