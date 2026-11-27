
import os

os.environ.setdefault(
    "DJANGO_SETTINGS_MODULE",
    "app.config.django_settings",
)

import django

django.setup()


import logging

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.infrastructure.exchanges.lbank.websocket_adapter import (
    LBankWebSocketAdapter,
)
from app.infrastructure.messaging.market_stream_manager import (
    MarketStreamManager,
)
from app.presentation.api.drawings import (
    router as drawings_router,
)
from app.presentation.api import market as market_api
from app.presentation.websockets.market import (
    router as market_websocket_router,
)

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    adapter = LBankWebSocketAdapter()

    manager = MarketStreamManager(
        adapter=adapter,
    )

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
    version="0.3.0",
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
app.include_router(drawings_router)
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
