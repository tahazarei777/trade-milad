from __future__ import annotations

import asyncio
import json
import logging
import uuid

import websockets
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.infrastructure.exchanges.lbank.mappers import normalize_symbol

logger = logging.getLogger(__name__)
router = APIRouter(tags=["order-book"])

LBANK_DEPTH_URL = "wss://api.lbank.info/ws/V2/"


def _normalize_levels(raw: object, *, reverse: bool) -> list[list[float]]:
    if not isinstance(raw, list):
        return []
    levels: dict[float, float] = {}
    for item in raw:
        if not isinstance(item, (list, tuple)) or len(item) < 2:
            continue
        try:
            price, quantity = float(item[0]), float(item[1])
        except (TypeError, ValueError):
            continue
        if price <= 0 or quantity < 0:
            continue
        if quantity == 0:
            levels.pop(price, None)
        else:
            levels[price] = quantity
    return [[price, quantity] for price, quantity in sorted(
        levels.items(), key=lambda level: level[0], reverse=reverse
    )[:100]]


@router.websocket("/ws/order-book")
async def order_book_websocket(websocket: WebSocket) -> None:
    await websocket.accept()
    if websocket.query_params.get("exchange", "lbank").lower() != "lbank":
        await websocket.send_json({"type": "error", "message": "Only LBank spot order book is supported"})
        await websocket.close(code=1008)
        return

    try:
        symbol = normalize_symbol(websocket.query_params.get("symbol", "BTC/USDT"))
    except ValueError as exc:
        await websocket.send_json({"type": "error", "message": str(exc)})
        await websocket.close(code=1008)
        return

    pair = symbol.lower().replace("/", "_")
    delay = 1.0
    try:
        while True:
            try:
                await websocket.send_json({"type": "status", "status": "connecting"})
                async with websockets.connect(
                    LBANK_DEPTH_URL,
                    open_timeout=15,
                    close_timeout=3,
                    ping_interval=None,
                    max_size=1024 * 1024,
                    max_queue=16,
                    compression=None,
                ) as upstream:
                    await upstream.send(json.dumps({
                        "action": "subscribe",
                        "subscribe": "depth",
                        "depth": "100",
                        "pair": pair,
                    }))
                    # Ask for an immediate depth snapshot; subsequent subscribed
                    # depth messages keep the displayed book current.
                    await upstream.send(json.dumps({
                        "action": "request",
                        "request": "depth",
                        "depth": "100",
                        "pair": pair,
                    }))
                    await websocket.send_json({"type": "status", "status": "connected"})
                    delay = 1.0

                    while True:
                        raw = await asyncio.wait_for(upstream.recv(), timeout=65)
                        if isinstance(raw, bytes):
                            raw = raw.decode("utf-8")
                        try:
                            payload = json.loads(raw)
                        except (json.JSONDecodeError, TypeError):
                            continue
                        if not isinstance(payload, dict):
                            continue
                        if payload.get("action") == "ping":
                            token = payload.get("ping")
                            if token is not None:
                                await upstream.send(json.dumps({"action": "pong", "pong": token}))
                            continue
                        if payload.get("action") == "pong":
                            continue
                        if payload.get("type") != "depth" or str(payload.get("pair", "")).lower() != pair:
                            continue
                        depth = payload.get("depth")
                        if not isinstance(depth, dict):
                            continue
                        bids = _normalize_levels(depth.get("bids"), reverse=True)
                        asks = _normalize_levels(depth.get("asks"), reverse=False)
                        if not bids or not asks:
                            continue
                        await websocket.send_json({
                            "type": "order_book",
                            "exchange": "lbank",
                            "symbol": symbol.upper(),
                            "timestamp": payload.get("TS"),
                            "bids": bids,
                            "asks": asks,
                        })
            except WebSocketDisconnect:
                return
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("LBank depth stream interrupted for %s: %s", pair, exc)
                try:
                    await websocket.send_json({"type": "status", "status": "reconnecting"})
                except Exception:
                    return
                await asyncio.sleep(delay)
                delay = min(delay * 2, 20.0)
    except WebSocketDisconnect:
        return
    finally:
        logger.debug("Order book client disconnected: %s", pair)
