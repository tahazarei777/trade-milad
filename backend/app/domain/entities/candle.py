from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from app.domain.value_objects.timeframe import Timeframe


@dataclass(frozen=True, slots=True)
class Candle:
    exchange: str
    symbol: str
    timeframe: Timeframe

    open_time: datetime

    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal

    volume: Decimal
    turnover: Decimal = Decimal("0")
    trade_count: int = 0

    is_closed: bool = False
    reported_range: tuple[Decimal, Decimal] | None = None

    def __post_init__(self) -> None:
        self._normalize_identity()
        self._normalize_timestamp()
        self._normalize_decimal_fields()
        self._validate()

    def _normalize_identity(self) -> None:
        exchange = self.exchange.strip().lower()
        symbol = self.symbol.strip().upper().replace("_", "/")

        if not exchange:
            raise ValueError("Exchange cannot be empty")

        if not symbol:
            raise ValueError("Symbol cannot be empty")

        object.__setattr__(self, "exchange", exchange)
        object.__setattr__(self, "symbol", symbol)

        if not isinstance(self.timeframe, Timeframe):
            object.__setattr__(
                self,
                "timeframe",
                Timeframe(self.timeframe),
            )

    def _normalize_timestamp(self) -> None:
        if not isinstance(self.open_time, datetime):
            raise ValueError("open_time must be a datetime")

        if self.open_time.tzinfo is None:
            raise ValueError(
                "open_time must be timezone-aware"
            )

        object.__setattr__(
            self,
            "open_time",
            self.open_time.astimezone(timezone.utc),
        )

    def _normalize_decimal_fields(self) -> None:
        fields = (
            "open",
            "high",
            "low",
            "close",
            "volume",
            "turnover",
        )

        for field_name in fields:
            value = getattr(self, field_name)

            try:
                decimal_value = Decimal(str(value))
            except (InvalidOperation, ValueError, TypeError) as exc:
                raise ValueError(
                    f"Invalid decimal value: {field_name}"
                ) from exc

            if not decimal_value.is_finite():
                raise ValueError(
                    f"{field_name} must be finite"
                )

            object.__setattr__(
                self,
                field_name,
                decimal_value,
            )

    def _validate(self) -> None:
        if min(
            self.open,
            self.high,
            self.low,
            self.close,
        ) <= 0:
            raise ValueError("Candle prices must be positive")

        if self.high < max(self.open, self.close):
            raise ValueError(
                "High cannot be lower than open or close"
            )

        if self.low > min(self.open, self.close):
            raise ValueError(
                "Low cannot be higher than open or close"
            )

        if self.high < self.low:
            raise ValueError("High cannot be lower than low")

        if self.volume < 0 or self.turnover < 0:
            raise ValueError(
                "Volume and turnover cannot be negative"
            )

        if (
            isinstance(self.trade_count, bool)
            or not isinstance(self.trade_count, int)
            or self.trade_count < 0
        ):
            raise ValueError(
                "trade_count must be a non-negative integer"
            )

        if not isinstance(self.is_closed, bool):
            raise ValueError("is_closed must be boolean")
