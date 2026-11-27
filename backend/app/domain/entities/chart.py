from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4
from app.domain.value_objects.timeframe import Timeframe


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(slots=True)
class Chart:
    name: str
    exchange: str
    symbol: str
    timeframe: Timeframe
    chart_type: str = "candlestick"
    id: UUID = field(default_factory=uuid4)

    settings: dict[str, Any] = field(default_factory=dict)

    created_at: datetime = field(default_factory=utc_now)
    updated_at: datetime = field(default_factory=utc_now)

    def __post_init__(self) -> None:
        self.name = self.name.strip()
        self.exchange = self.exchange.strip().lower()
        self.symbol = (
            self.symbol.strip().upper().replace("_", "/")
        )

        if not self.name:
            raise ValueError("Chart name cannot be empty")

        if not self.exchange:
            raise ValueError("Exchange cannot be empty")

        if not self.symbol:
            raise ValueError("Symbol cannot be empty")

        if not isinstance(self.timeframe, Timeframe):
            self.timeframe = Timeframe(self.timeframe)
        if self.chart_type not in {
            "candlestick",
            "bar",
            "line",
            "area",
        }:
            raise ValueError("Unsupported chart type")
        if not isinstance(self.settings, dict):
            raise ValueError("Chart settings must be a dictionary")

        if not isinstance(self.id, UUID):
            raise ValueError("Chart ID must be a UUID")

        self.settings = deepcopy(self.settings)

        self.created_at = self._normalize_datetime(
            self.created_at
        )

        self.updated_at = self._normalize_datetime(
            self.updated_at
        )

    @staticmethod
    def _normalize_datetime(value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("Datetime must be timezone-aware")

        return value.astimezone(timezone.utc)

    def update_settings(
        self,
        settings: dict[str, Any],
    ) -> None:
        if not isinstance(settings, dict):
            raise ValueError("Settings must be a dictionary")

        self.settings = deepcopy(settings)
        self.updated_at = utc_now()

    def rename(self, name: str) -> None:
        name = name.strip()

        if not name:
            raise ValueError("Chart name cannot be empty")

        self.name = name
        self.updated_at = utc_now()

    def change_timeframe(
        self,
        timeframe: Timeframe,
    ) -> None:
        if not isinstance(timeframe, Timeframe):
            timeframe = Timeframe(timeframe)

        self.timeframe = timeframe
        self.updated_at = utc_now()
