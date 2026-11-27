from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo
from typing import Any

from app.domain.entities.market_price import MarketPrice
from app.infrastructure.exchanges.lbank.mappers import LBankMappingError, normalize_symbol

BEIJING_TZ = ZoneInfo("Asia/Shanghai")
UTC = timezone.utc


def _parse_tick_timestamp(value: Any) -> datetime:
    if value is None:
        return datetime.now(UTC)

    if isinstance(value, (int, float, Decimal)):
        try:
            numeric = Decimal(str(value))
            if not numeric.is_finite() or numeric <= 0:
                raise ValueError
            # LBank timestamps are generally ISO strings. Numeric timestamps
            # are accepted in seconds or milliseconds for compatibility.
            seconds = float(numeric / 1000 if numeric > Decimal("100000000000") else numeric)
            return datetime.fromtimestamp(seconds, tz=UTC)
        except (ValueError, TypeError, OverflowError, InvalidOperation) as exc:
            raise LBankMappingError(f"Invalid LBank tick timestamp: {value}") from exc

    if not isinstance(value, str):
        raise LBankMappingError(f"Invalid LBank tick timestamp: {value}")

    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=BEIJING_TZ)
        return parsed.astimezone(UTC)
    except (ValueError, OverflowError) as exc:
        raise LBankMappingError(f"Invalid LBank tick timestamp: {value}") from exc


def websocket_message_to_market_price(
    message: dict[str, Any],
    symbol: str,
) -> MarketPrice:
    """Map LBank V2 `type=tick` messages to a domain MarketPrice."""
    if not isinstance(message, dict) or message.get("type") != "tick":
        raise LBankMappingError("Expected an LBank tick WebSocket message")

    tick = message.get("tick")
    if not isinstance(tick, dict):
        raise LBankMappingError("LBank tick payload must be an object")

    try:
        price = Decimal(str(tick.get("latest")))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise LBankMappingError("Invalid LBank tick latest price") from exc

    if not price.is_finite() or price <= 0:
        raise LBankMappingError("LBank tick latest price must be positive")

    received_pair = str(message.get("pair", "")).strip().lower()
    normalized_symbol = normalize_symbol(symbol)
    if received_pair and received_pair != normalized_symbol:
        raise LBankMappingError(
            f"Tick pair mismatch: expected {normalized_symbol}, received {received_pair}"
        )

    timestamp = _parse_tick_timestamp(
        message.get("TS") or message.get("ts") or message.get("timestamp")
    )

    try:
        return MarketPrice(
            exchange="lbank",
            symbol=normalized_symbol,
            price=price,
            timestamp=timestamp,
        )
    except ValueError as exc:
        raise LBankMappingError(f"Invalid LBank tick message: {message}") from exc
