
from __future__ import annotations

import asyncio
import logging

from fastapi import (
    APIRouter,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.encoders import jsonable_encoder

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import (
    get_websocket_timeframe,
    normalize_symbol,
)
from app.presentation.schemas.candle import CandleRead


logger = logging.getLogger(__name__)

router = APIRouter(tags=["market-websocket"])


async def _wait_for_disconnect(
    websocket: WebSocket,
) -> None:
    while True:
        message = await websocket.receive()

        if message["type"] == "websocket.disconnect":
            return


@router.websocket("/ws/market")
async def market_websocket(
    websocket: WebSocket,
) -> None:
    await websocket.accept()

    exchange = websocket.query_params.get(
        "exchange",
        "lbank",
    ).strip().lower()

    raw_symbol = websocket.query_params.get(
        "symbol",
        "BTC/USDT",
    )

    raw_timeframe = websocket.query_params.get(
        "timeframe",
        "1m",
    )

    if exchange != "lbank":
        await websocket.send_json({
            "type": "error",
            "message": "Unsupported exchange",
        })
        await websocket.close(code=1008)
        return

    try:
        symbol = normalize_symbol(raw_symbol)
        timeframe = Timeframe.parse(raw_timeframe)

        get_websocket_timeframe(timeframe)

    except ValueError as exc:
        await websocket.send_json({
            "type": "error",
            "message": str(exc),
        })
        await websocket.close(code=1008)
        return

    manager = getattr(
        websocket.app.state,
        "market_stream_manager",
        None,
    )

    if manager is None:
        await websocket.send_json({
            "type": "error",
            "message": "Market stream manager is unavailable",
        })
        await websocket.close(code=1011)
        return

    await websocket.send_json({
        "type": "connected",
        "exchange": exchange,
        "symbol": symbol.upper().replace("_", "/"),
        "timeframe": timeframe.value,
    })

    candle_stream = manager.stream_candles(
        symbol=symbol,
        timeframe=timeframe,
    )

    async def send_candles() -> None:
        async for candle in candle_stream:
            candle_data = CandleRead.from_domain(candle)

            await websocket.send_json({
                "type": "candle_update",
                "data": jsonable_encoder(candle_data),
            })

    stream_task = asyncio.create_task(send_candles())
    disconnect_task = asyncio.create_task(
        _wait_for_disconnect(websocket)
    )

    try:
        done, pending = await asyncio.wait(
            {
                stream_task,
                disconnect_task,
            },
            return_when=asyncio.FIRST_COMPLETED,
        )

        for task in pending:
            task.cancel()

        await asyncio.gather(
            *pending,
            return_exceptions=True,
        )

        if stream_task in done:
            stream_task.result()

    except WebSocketDisconnect:
        logger.info(
            "Frontend disconnected: %s %s",
            symbol,
            timeframe.value,
        )

    except asyncio.CancelledError:
        raise

    except Exception:
        logger.exception(
            "Market WebSocket error: %s %s",
            symbol,
            timeframe.value,
        )

        try:
            await websocket.send_json({
                "type": "error",
                "message": "Market stream failed",
            })
            await websocket.close(code=1011)

        except Exception:
            pass

    finally:
        for task in (stream_task, disconnect_task):
            if not task.done():
                task.cancel()

        await asyncio.gather(
            stream_task,
            disconnect_task,
            return_exceptions=True,
        )

        await candle_stream.aclose()
