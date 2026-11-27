import logging

logger = logging.getLogger(__name__)
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo
from typing import Any, Sequence
from app.domain.value_objects.timeframe import (
    Timeframe,
    shift_timeframe_time,
)
from app.domain.entities.candle import Candle

# REST and WebSocket have separate timeframe identifiers.

REST_TIMEFRAMES = {
    Timeframe.ONE_MINUTE: "minute1",
    Timeframe.FIVE_MINUTES: "minute5",
    Timeframe.FIFTEEN_MINUTES: "minute15",
    Timeframe.THIRTY_MINUTES: "minute30",

    Timeframe.ONE_HOUR: "hour1",
    Timeframe.FOUR_HOURS: "hour4",
    Timeframe.EIGHT_HOURS: "hour8",
    Timeframe.TWELVE_HOURS: "hour12",

    Timeframe.ONE_DAY: "day1",
    Timeframe.ONE_WEEK: "week1",
    Timeframe.ONE_MONTH: "month1",
}

WEBSOCKET_TIMEFRAMES = {
    Timeframe.ONE_MINUTE: "1min",
    Timeframe.FIVE_MINUTES: "5min",
    Timeframe.FIFTEEN_MINUTES: "15min",
    Timeframe.THIRTY_MINUTES: "30min",

    Timeframe.ONE_HOUR: "1hr",
    Timeframe.FOUR_HOURS: "4hr",

    Timeframe.ONE_DAY: "day",
    Timeframe.ONE_WEEK: "week",
    Timeframe.ONE_MONTH: "month",
    Timeframe.ONE_YEAR: "year",
}


class LBankMappingError(ValueError):
    """Raised when LBank market data cannot be mapped."""


class LBankInvalidCandleError(LBankMappingError):
    """Raised when a candle contains invalid OHLCV values."""


class LBankTimeframeNotSupported(LBankMappingError):
    """Raised when LBank does not support a timeframe."""


BEIJING_TZ = ZoneInfo("Asia/Shanghai")
UTC = timezone.utc

# REST and WebSocket have separate timeframe identifiers.
REST_TIMEFRAMES = {
    Timeframe.ONE_MINUTE: "minute1",
    Timeframe.FIVE_MINUTES: "minute5",
    Timeframe.FIFTEEN_MINUTES: "minute15",
    Timeframe.THIRTY_MINUTES: "minute30",
    Timeframe.ONE_HOUR: "hour1",
    Timeframe.FOUR_HOURS: "hour4",
    Timeframe.TWELVE_HOURS: "hour12",
    Timeframe.ONE_DAY: "day1",
    Timeframe.ONE_WEEK: "week1",
    Timeframe.ONE_MONTH: "month1",
}

WEBSOCKET_TIMEFRAMES = {
    Timeframe.ONE_MINUTE: "1min",
    Timeframe.FIVE_MINUTES: "5min",
    Timeframe.FIFTEEN_MINUTES: "15min",
    Timeframe.THIRTY_MINUTES: "30min",
    Timeframe.ONE_HOUR: "1hr",
    Timeframe.FOUR_HOURS: "4hr",
    Timeframe.ONE_DAY: "day",
    Timeframe.ONE_WEEK: "week",
    Timeframe.ONE_MONTH: "month",
    Timeframe.ONE_YEAR: "year",

}


def normalize_symbol(symbol: str) -> str:
    """
    Convert a symbol into LBank's expected format.

    BTC/USDT -> btc_usdt
    btc_usdt -> btc_usdt
    """

    normalized = symbol.strip().lower().replace("/", "_")

    if not normalized or normalized.startswith("_") or normalized.endswith("_"):
        raise LBankMappingError(
            f"Invalid trading symbol: {symbol}"
        )

    if normalized.count("_") != 1:
        raise LBankMappingError(
            f"Invalid trading symbol: {symbol}"
        )

    return normalized


def get_rest_timeframe(timeframe: Timeframe) -> str:
    """
    Return the LBank REST timeframe identifier.
    """

    try:
        return REST_TIMEFRAMES[Timeframe(timeframe)]
    except (KeyError, ValueError) as exc:
        raise LBankTimeframeNotSupported(
            f"REST does not support timeframe: {timeframe}"
        ) from exc


def get_websocket_timeframe(timeframe: Timeframe) -> str:
    """
    Return the LBank WebSocket timeframe identifier.
    """

    try:
        return WEBSOCKET_TIMEFRAMES[Timeframe(timeframe)]
    except (KeyError, ValueError) as exc:
        raise LBankTimeframeNotSupported(
            f"WebSocket does not support timeframe: {timeframe}"
        ) from exc


def _to_decimal(value: Any, field_name: str) -> Decimal:
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise LBankMappingError(
            f"Invalid {field_name}: {value}"
        ) from exc

    if not result.is_finite():
        raise LBankMappingError(
            f"{field_name} must be finite"
        )

    return result


def _parse_rest_timestamp(value: Any) -> datetime:
    """
    REST timestamp is Unix time in seconds.
    """

    try:
        timestamp = Decimal(str(value))

        if not timestamp.is_finite():
            raise ValueError

        return datetime.fromtimestamp(
            float(timestamp),
            tz=UTC,
        )

    except (ValueError, TypeError, OverflowError) as exc:
        raise LBankMappingError(
            f"Invalid REST timestamp: {value}"
        ) from exc


def rest_row_open_time(row: Sequence[Any]) -> datetime:
    """
    Extract the opening timestamp from a raw LBank REST row.

    This is also used for pagination progress, even when
    the candle's OHLCV values are invalid.
    """

    if not isinstance(row, (list, tuple)) or len(row) != 6:
        raise LBankMappingError(
            f"Invalid LBank REST row structure: {row}"
        )

    return _parse_rest_timestamp(row[0])


def _parse_websocket_timestamp(value: Any) -> datetime:
    """
    WebSocket timestamps are Beijing-local datetime strings.

    Example:
    2026-11-27T12:30:00.000

    Numeric timestamps, when supplied, are Unix seconds.
    """

    if isinstance(value, (int, float, Decimal)):
        return _parse_rest_timestamp(value)

    if not isinstance(value, str):
        raise LBankMappingError(
            f"Invalid WebSocket timestamp: {value}"
        )

    try:
        parsed = datetime.fromisoformat(
            value.replace("Z", "+00:00")
        )

        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=BEIJING_TZ)

        return parsed.astimezone(UTC)

    except (ValueError, OverflowError) as exc:
        raise LBankMappingError(
            f"Invalid WebSocket timestamp: {value}"
        ) from exc


def _is_closed(
        open_time: datetime,
        timeframe: Timeframe,
        now: datetime | None = None,
) -> bool:
    """
    Estimate whether a candle interval has ended.
    Supports both fixed and calendar-based timeframes.
    """

    timeframe = Timeframe(timeframe)

    now = now or datetime.now(UTC)

    if now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")

    now = now.astimezone(UTC)

    if timeframe in {
        Timeframe.ONE_MONTH,
        Timeframe.ONE_YEAR,
    }:
        close_time = shift_timeframe_time(
            open_time,
            timeframe,
            1,
        )

    else:
        fixed_timeframes = {
            Timeframe.ONE_MINUTE,
            Timeframe.FIVE_MINUTES,
            Timeframe.FIFTEEN_MINUTES,
            Timeframe.THIRTY_MINUTES,
            Timeframe.ONE_HOUR,
            Timeframe.FOUR_HOURS,
            Timeframe.EIGHT_HOURS,
            Timeframe.TWELVE_HOURS,
            Timeframe.ONE_DAY,
            Timeframe.ONE_WEEK,
        }

        if timeframe not in fixed_timeframes:
            raise LBankTimeframeNotSupported(
                f"Cannot determine candle close time: {timeframe}"
            )

        close_time = open_time + timedelta(
            seconds=timeframe.duration_seconds
        )

    return close_time <= now


def rest_row_to_candle(
        row: Sequence[Any],
        symbol: str,
        timeframe: Timeframe,
        now: datetime | None = None,
) -> Candle:
    """
    Convert one LBank REST kline row into a Domain Candle.

    REST format:
    [timestamp, open, high, low, close, volume]
    """

    timeframe = Timeframe(timeframe)

    if not isinstance(row, (list, tuple)) or len(row) != 6:
        raise LBankMappingError(
            f"Expected 6 REST fields, received invalid row: {row}"
        )

    open_time = rest_row_open_time(row)

    open_price = _to_decimal(row[1], "open")
    high_price = _to_decimal(row[2], "high")
    low_price = _to_decimal(row[3], "low")
    close_price = _to_decimal(row[4], "close")
    volume = _to_decimal(row[5], "volume")

    is_closed = _is_closed(
        open_time,
        timeframe,
        now,
    )

    try:
        return Candle(
            exchange="lbank",
            symbol=symbol,
            timeframe=timeframe,
            open_time=open_time,
            open=open_price,
            high=high_price,
            low=low_price,
            close=close_price,
            volume=volume,
            turnover=Decimal("0"),
            trade_count=0,
            is_closed=is_closed,
        )

    except (ValueError, TypeError) as exc:
        raise LBankInvalidCandleError(
            f"Invalid candle OHLCV data: {row}"
        ) from exc


def rest_response_to_candles(
        response: dict[str, Any],
        symbol: str,
        timeframe: Timeframe,
        now: datetime | None = None,
) -> list[Candle]:
    """
    Convert LBank REST response into valid Domain candles.

    Invalid OHLCV candles are skipped with a warning.
    Invalid response structures still raise an exception.
    """

    if not isinstance(response, dict):
        raise LBankMappingError(
            "REST response must be a dictionary"
        )

    if str(response.get("result", "")).lower() != "true":
        raise LBankMappingError(
            f"LBank REST error: {response}"
        )

    rows = response.get("data")

    if not isinstance(rows, list):
        raise LBankMappingError(
            "REST response data must be a list"
        )

    candles_by_time: dict[datetime, Candle] = {}

    for index, row in enumerate(rows):
        try:
            candle = rest_row_to_candle(
                row=row,
                symbol=symbol,
                timeframe=timeframe,
                now=now,
            )

        except LBankInvalidCandleError as exc:
            logger.warning(
                "Skipping invalid LBank candle: "
                "symbol=%s timeframe=%s row_index=%s error=%s row=%r",
                symbol,
                timeframe.value,
                index,
                exc,
                row,
            )
            continue

        candles_by_time[candle.open_time] = candle

    return sorted(
        candles_by_time.values(),
        key=lambda candle: candle.open_time,
    )


def websocket_message_to_candle(
        message: dict[str, Any],
        symbol: str,
        timeframe: Timeframe,
        now: datetime | None = None,
) -> Candle:
    """
    Convert one LBank WebSocket kbar message into a Domain Candle.

    Expected format:

    {
        "type": "kbar",
        "pair": "btc_usdt",
        "kbar": {
            "t": "2026-11-27T12:30:00.000",
            "o": "60000",
            "h": "60500",
            "l": "59900",
            "c": "60300",
            "v": "1.5",
            "a": "90450",
            "n": 120,
            "slot": "1min"
        }
    }
    """

    if not isinstance(message, dict):
        raise LBankMappingError(
            "WebSocket message must be a dictionary"
        )

    if message.get("type") != "kbar":
        raise LBankMappingError(
            "Expected a kbar WebSocket message"
        )

    data = message.get("kbar")

    if not isinstance(data, dict):
        raise LBankMappingError(
            "WebSocket kbar data must be a dictionary"
        )

    open_time = _parse_websocket_timestamp(
        data.get("t")
    )

    try:
        return Candle(
            exchange="lbank",
            symbol=symbol,
            timeframe=timeframe,
            open_time=open_time,
            open=_to_decimal(data.get("o"), "open"),
            high=_to_decimal(data.get("h"), "high"),
            low=_to_decimal(data.get("l"), "low"),
            close=_to_decimal(data.get("c"), "close"),
            volume=_to_decimal(data.get("v"), "volume"),
            turnover=_to_decimal(
                data.get("a", "0"),
                "turnover",
            ),
            trade_count=int(data.get("n", 0)),
            is_closed=_is_closed(
                open_time,
                timeframe,
                now,
            ),
        )

    except (ValueError, TypeError) as exc:
        raise LBankMappingError(
            f"Failed to map WebSocket candle: {data}"
        ) from exc
