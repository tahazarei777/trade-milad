from __future__ import annotations

import re
from decimal import Decimal
from typing import Literal
from uuid import UUID

from asgiref.sync import sync_to_async
from django.utils import timezone
from fastapi import APIRouter, HTTPException, Query, Response, status
from pydantic import BaseModel, Field

from app.infrastructure.persistence.django_app.models.price_alert import PriceAlert

router = APIRouter()
SYMBOL_PATTERN = re.compile(r"^[A-Z0-9][A-Z0-9._-]*/[A-Z0-9][A-Z0-9._-]*$")
EXCHANGE_PATTERN = re.compile(r"^[a-z0-9_-]{1,32}$")


class AlertCreate(BaseModel):
    exchange: str = "lbank"
    symbol: str = Field(min_length=3, max_length=64)
    timeframe: str = Field(default="1m", min_length=1, max_length=16)
    price: Decimal = Field(gt=0, max_digits=30, decimal_places=12)
    direction: Literal["above", "below"]


def _normalize_market(exchange: str, symbol: str, timeframe: str) -> tuple[str, str, str]:
    normalized_exchange = exchange.strip().lower()
    normalized_symbol = symbol.strip().upper().replace("_", "/")
    normalized_timeframe = timeframe.strip()

    if not EXCHANGE_PATTERN.fullmatch(normalized_exchange):
        raise ValueError("Invalid exchange")
    if not SYMBOL_PATTERN.fullmatch(normalized_symbol):
        raise ValueError("Invalid symbol; expected BASE/QUOTE")
    if not normalized_timeframe or len(normalized_timeframe) > 16:
        raise ValueError("Invalid timeframe")

    return normalized_exchange, normalized_symbol, normalized_timeframe


def _serialize(alert: PriceAlert) -> dict:
    return {
        "id": str(alert.id),
        "exchange": alert.exchange,
        "symbol": alert.symbol,
        "timeframe": alert.timeframe,
        "price": str(alert.price),
        "direction": alert.direction,
        "status": alert.status,
        "created_at": alert.created_at.isoformat() if alert.created_at else None,
        "triggered_at": alert.triggered_at.isoformat() if alert.triggered_at else None,
    }


@sync_to_async(thread_sensitive=True)
def _list_alerts(exchange: str, symbol: str, timeframe: str | None, include_triggered: bool) -> list[dict]:
    queryset = PriceAlert.objects.filter(exchange=exchange, symbol=symbol)
    if timeframe:
        queryset = queryset.filter(timeframe=timeframe)
    if not include_triggered:
        queryset = queryset.filter(status=PriceAlert.Status.ACTIVE)
    return [_serialize(alert) for alert in queryset]


@sync_to_async(thread_sensitive=True)
def _create_alert(payload: AlertCreate, exchange: str, symbol: str, timeframe: str) -> dict:
    alert = PriceAlert.objects.create(
        exchange=exchange,
        symbol=symbol,
        timeframe=timeframe,
        price=payload.price,
        direction=payload.direction,
    )
    return _serialize(alert)


@sync_to_async(thread_sensitive=True)
def _trigger_alert(alert_id: UUID) -> dict | None:
    updated = PriceAlert.objects.filter(
        id=alert_id,
        status=PriceAlert.Status.ACTIVE,
    ).update(
        status=PriceAlert.Status.TRIGGERED,
        triggered_at=timezone.now(),
    )
    if not updated:
        return None
    alert = PriceAlert.objects.get(id=alert_id)
    return _serialize(alert)


@sync_to_async(thread_sensitive=True)
def _delete_alert(alert_id: UUID) -> bool:
    deleted, _ = PriceAlert.objects.filter(id=alert_id).delete()
    return deleted > 0


@router.get("/alerts")
async def list_alerts(
    symbol: str = Query(min_length=3, max_length=64),
    exchange: str = Query(default="lbank", min_length=1, max_length=32),
    timeframe: str | None = Query(default=None, max_length=16),
    include_triggered: bool = False,
) -> dict:
    try:
        normalized_exchange, normalized_symbol, _ = _normalize_market(
            exchange,
            symbol,
            timeframe or "1m",
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    alerts = await _list_alerts(
        normalized_exchange,
        normalized_symbol,
        timeframe,
        include_triggered,
    )
    return {"alerts": alerts}


@router.post("/alerts", status_code=status.HTTP_201_CREATED)
async def create_alert(payload: AlertCreate) -> dict:
    try:
        exchange, symbol, timeframe = _normalize_market(
            payload.exchange,
            payload.symbol,
            payload.timeframe,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return await _create_alert(payload, exchange, symbol, timeframe)


@router.post("/alerts/{alert_id}/trigger")
async def trigger_alert(alert_id: UUID) -> dict:
    alert = await _trigger_alert(alert_id)
    if alert is None:
        return {"ok": False, "already_triggered_or_missing": True}
    return {"ok": True, "alert": alert}


@router.delete("/alerts/{alert_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_alert(alert_id: UUID) -> Response:
    deleted = await _delete_alert(alert_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Alert not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
