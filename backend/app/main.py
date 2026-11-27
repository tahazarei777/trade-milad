import os

import django
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


os.environ.setdefault(
    "DJANGO_SETTINGS_MODULE",
    "app.config.django_settings",
)

# Django must be initialized before importing anything that touches ORM.
django.setup()


from app.presentation.api import market as market_api  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Trade application started.")
    yield
    print("Trade application stopped.")


app = FastAPI(
    title="Trade Platform API",
    description="Local cryptocurrency trading platform",
    version="0.1.0",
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


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "application": "Trade Platform",
    }