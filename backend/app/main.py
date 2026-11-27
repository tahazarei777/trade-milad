import os

os.environ.setdefault(
    "DJANGO_SETTINGS_MODULE",
    "app.config.django_settings",
)

import django

# Keep Django initialization because the project may still use
# Django ORM for charts and drawings.
django.setup()


import logging
from contextlib import asynccontextmanager

from app.presentation.api.drawings import (
    router as drawings_router,
)
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

logger = logging.getLogger(__name__)


from app.presentation.api import market as market_api  # noqa: E402
from app.presentation.websockets.market import (  # noqa: E402
    router as market_websocket_router,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Trade application started.")

    yield

    logger.info("Trade application stopped.")


app = FastAPI(
    title="Trade Platform API",
    description="Local cryptocurrency market and chart platform",
    version="0.2.0",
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


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "application": "Trade Platform",
        "market_data": "lbank",
        "candle_storage": "disabled",
        "websocket": True,
    }
