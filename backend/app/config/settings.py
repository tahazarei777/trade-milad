
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    APP_NAME: str = "Trade"

    DATABASE_URL: str = (
        "postgresql+asyncpg://trade:"
        "trade_dev_password@127.0.0.1:5432/trade_db"
    )

    DATABASE_ECHO: bool = False

    DATABASE_POOL_SIZE: int = Field(
        default=5,
        ge=1,
        le=50,
    )

    DATABASE_MAX_OVERFLOW: int = Field(
        default=10,
        ge=0,
        le=100,
    )

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
