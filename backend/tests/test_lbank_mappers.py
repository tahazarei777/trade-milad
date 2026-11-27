from datetime import datetime, timezone
from decimal import Decimal

import pytest
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import (
    LBankMappingError,
    LBankTimeframeNotSupported,
    get_rest_timeframe,
    get_websocket_timeframe,
    normalize_symbol,
    rest_response_to_candles,
    websocket_message_to_candle,
)

FIXED_NOW = datetime(
    2026, 11, 27, 0, 0, 0,
    tzinfo=timezone.utc,
)


def test_normalize_symbol():
    assert normalize_symbol("BTC/USDT") == "btc_usdt"
    assert normalize_symbol("btc_usdt") == "btc_usdt"


def test_rest_timeframe_mapping():
    assert get_rest_timeframe(
        Timeframe.ONE_MINUTE
    ) == "minute1"

    assert get_rest_timeframe(
        Timeframe.FOUR_HOURS
    ) == "hour4"


def test_websocket_timeframe_mapping():
    assert get_websocket_timeframe(
        Timeframe.ONE_MINUTE
    ) == "1min"

    assert get_websocket_timeframe(
        Timeframe.FOUR_HOURS
    ) == "4hr"


def test_unsupported_rest_timeframe():
    with pytest.raises(LBankTimeframeNotSupported):
        get_rest_timeframe("3m")  # type: ignore[arg-type]


def test_unsupported_websocket_timeframe():
    with pytest.raises(LBankTimeframeNotSupported):
        get_websocket_timeframe(Timeframe.TWELVE_HOURS)


def test_rest_response_mapping():
    response = {
        "result": "true",
        "data": [
            [
                1795721700,
                "60651.49",
                "60651.49",
                "60630.53",
                "60637.97",
                "0.1683",
            ]
        ],
    }

    candles = rest_response_to_candles(
        response=response,
        symbol="btc_usdt",
        timeframe=Timeframe.ONE_MINUTE,
        now=FIXED_NOW,
    )

    assert len(candles) == 1

    candle = candles[0]

    assert candle.exchange == "lbank"
    assert candle.symbol == "BTC/USDT"
    assert candle.open == Decimal("60651.49")
    assert candle.volume == Decimal("0.1683")
    assert candle.turnover == Decimal("0")
    assert candle.trade_count == 0
    assert candle.is_closed is True


def test_rest_response_rejects_error():
    response = {
        "result": "false",
        "error_code": 10000,
    }

    with pytest.raises(LBankMappingError):
        rest_response_to_candles(
            response,
            "btc_usdt",
            Timeframe.ONE_MINUTE,
        )


def test_websocket_mapping():
    message = {
        "type": "kbar",
        "pair": "btc_usdt",
        "kbar": {
            "t": "2026-11-27T12:30:00.000",
            "o": "60600",
            "h": "61000",
            "l": "60500",
            "c": "60800",
            "v": "1.5",
            "a": "91200",
            "n": 120,
            "slot": "1min",
        },
    }

    candle = websocket_message_to_candle(
        message=message,
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
        now=FIXED_NOW,
    )

    assert candle.symbol == "BTC/USDT"
    assert candle.open == Decimal("60600")
    assert candle.close == Decimal("60800")
    assert candle.volume == Decimal("1.5")
    assert candle.turnover == Decimal("91200")
    assert candle.trade_count == 120

    # Beijing UTC+8 -> UTC
    assert candle.open_time == datetime(
        2026, 11, 27, 4, 30,
        tzinfo=timezone.utc,
    )


def test_websocket_rejects_invalid_message():
    with pytest.raises(LBankMappingError):
        websocket_message_to_candle(
            message={"type": "ticker"},
            symbol="btc_usdt",
            timeframe=Timeframe.ONE_MINUTE,
        )


def test_candles_are_sorted_and_deduplicated():
    response = {
        "result": "true",
        "data": [
            [1795721760, "100", "110", "90", "105", "2"],
            [1795721700, "100", "110", "90", "105", "2"],
            [1795721760, "100", "115", "90", "112", "3"],
        ],
    }

    candles = rest_response_to_candles(
        response,
        "btc_usdt",
        Timeframe.ONE_MINUTE,
        now=FIXED_NOW,
    )

    assert len(candles) == 2

    assert candles[0].open_time < candles[1].open_time

    assert candles[1].close == Decimal("112")


import logging


def test_rest_response_skips_invalid_candle(caplog):
    response = {
        "result": "true",
        "data": [
            [
                1795721700,
                "100",
                "110",
                "90",
                "105",
                "2",
            ],
            [
                1795721760,
                "100",
                "110",
                "0",
                "105",
                "2",
            ],
            [
                1795721820,
                "105",
                "115",
                "103",
                "112",
                "3",
            ],
        ],
    }

    with caplog.at_level(logging.WARNING):
        candles = rest_response_to_candles(
            response=response,
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
        )

    assert len(candles) == 2

    assert candles[0].open == Decimal("100")
    assert candles[1].close == Decimal("112")

    assert "Skipping invalid LBank candle" in caplog.text

def test_rest_response_repairs_minor_ohlc_inconsistency():
    response = {
        "result": "true",
        "data": [
            [1795721700, "100", "110", "100.01", "105", "2"],
        ],
    }

    candles = rest_response_to_candles(
        response=response,
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
    )

    assert len(candles) == 1
    assert candles[0].open == Decimal("100")
    assert candles[0].high == Decimal("110")
    assert candles[0].low == Decimal("100")
    assert candles[0].close == Decimal("105")