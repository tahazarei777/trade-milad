import os

import logging

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.infrastructure.persistence.database import initialize_database
from app.infrastructure.exchanges.lbank.rest_adapter import LBankRestAdapter
from app.infrastructure.exchanges.lbank.websocket_adapter import (
    LBankWebSocketAdapter,
)
from app.infrastructure.messaging.market_stream_manager import (
    MarketStreamManager,
)
from app.presentation.api.drawings import (
    router as drawings_router,
)
from app.presentation.api.chart_settings import (
    router as chart_settings_router,
)
from app.presentation.api.drawing_tool_settings import (
    router as drawing_tool_settings_router,
)
from app.presentation.api.liquidations import (
    router as liquidations_router,
)
from app.presentation.api import market as market_api
from app.presentation.websockets.market import (
    router as market_websocket_router,
)
from app.presentation.websockets.order_book import (
    router as order_book_websocket_router,
)
from app.presentation.api.journal import (
    router as journal_router,
)
from app.presentation.api.github_sync import router as github_sync_router

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await initialize_database()
    adapter = LBankWebSocketAdapter()

    async with LBankRestAdapter() as market_rest:
        manager = MarketStreamManager(
            adapter=adapter,
            rest_adapter=market_rest,
        )
        app.state.market_rest = market_rest
        app.state.market_stream_manager = manager

        logger.info("Trade application started.")

        try:
            yield
        finally:
            await manager.close()
            logger.info("Trade application stopped.")


app = FastAPI(
    title="Trade Platform API",
    description="Local cryptocurrency market and chart platform",
    version="0.4.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(market_api.router)
app.include_router(market_websocket_router)
app.include_router(order_book_websocket_router)
app.include_router(drawings_router)
app.include_router(drawing_tool_settings_router)
app.include_router(chart_settings_router)
app.include_router(liquidations_router)
app.include_router(journal_router)
app.include_router(github_sync_router)
from app.plugins.loader import register_plugins

register_plugins(app)


@app.get("/health")
async def health_check():
    manager = getattr(
        app.state,
        "market_stream_manager",
        None,
    )

    return {
        "status": "ok",
        "application": "Trade Platform",
        "market_data": "lbank",
        "candle_storage": "disabled",
        "websocket": True,
        "active_market_streams": (
            manager.active_stream_count
            if manager
            else 0
        ),
        "active_market_subscribers": (
            manager.active_subscriber_count
            if manager
            else 0
        ),
    }


# TRADE_DESKTOP_STATIC_BEGIN
# Serve the production Vue build from the same origin as the API/WebSocket.
from pathlib import Path as _TradePath
from fastapi import HTTPException as _TradeHTTPException
from fastapi.responses import FileResponse as _TradeFileResponse

_TRADE_FRONTEND_DIST = _TradePath(
    os.environ.get(
        "TRADE_FRONTEND_DIST",
        str(_TradePath(__file__).resolve().parents[2] / "frontend" / "dist"),
    )
).resolve()


@app.get("/", include_in_schema=False)
async def _trade_serve_frontend_index():
    index_file = _TRADE_FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        raise _TradeHTTPException(status_code=404, detail="Frontend build not found.")
    return _TradeFileResponse(index_file)


@app.get("/{full_path:path}", include_in_schema=False)
async def _trade_serve_frontend(full_path: str):
    normalized = full_path.replace("\\", "/").lstrip("/")
    reserved = ("api", "plugins", "ws")
    if any(normalized == item or normalized.startswith(item + "/") for item in reserved):
        raise _TradeHTTPException(status_code=404, detail="Not found")

    requested_file = (_TRADE_FRONTEND_DIST / normalized).resolve()
    try:
        requested_file.relative_to(_TRADE_FRONTEND_DIST)
    except ValueError:
        raise _TradeHTTPException(status_code=404, detail="Not found")

    if requested_file.is_file():
        return _TradeFileResponse(requested_file)

    # Do not return index.html for missing JS/CSS/image assets.
    if normalized.startswith("assets/"):
        raise _TradeHTTPException(status_code=404, detail="Asset not found")

    index_file = _TRADE_FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        raise _TradeHTTPException(status_code=404, detail="Frontend build not found.")
    return _TradeFileResponse(index_file)
# TRADE_DESKTOP_STATIC_END
