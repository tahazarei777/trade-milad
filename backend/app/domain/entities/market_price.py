from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation


@dataclass(frozen=True, slots=True)
class MarketPrice:
    """Latest traded price for one exchange market."""

    exchange: str
    symbol: str
    price: Decimal
    timestamp: datetime

    def __post_init__(self) -> None:
        exchange = self.exchange.strip().lower()
        symbol = self.symbol.strip().upper().replace("_", "/")

        if not exchange:
            raise ValueError("Exchange cannot be empty")
        if not symbol or symbol.startswith("/") or symbol.endswith("/"):
            raise ValueError("Invalid market symbol")
        if symbol.count("/") != 1:
            raise ValueError("Symbol must use BASE/QUOTE format")

        try:
            price = Decimal(str(self.price))
        except (InvalidOperation, ValueError, TypeError) as exc:
            raise ValueError("Market price must be a valid decimal") from exc

        if not price.is_finite() or price <= 0:
            raise ValueError("Market price must be finite and positive")

        if not isinstance(self.timestamp, datetime):
            raise ValueError("timestamp must be a datetime")
        if self.timestamp.utcoffset() is None:
            raise ValueError("timestamp must be timezone-aware")

        object.__setattr__(self, "exchange", exchange)
        object.__setattr__(self, "symbol", symbol)
        object.__setattr__(self, "price", price)
        object.__setattr__(self, "timestamp", self.timestamp.astimezone(timezone.utc))
