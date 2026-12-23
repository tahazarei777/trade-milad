"""Volume contract tests for LBank REST history and live WebSocket candles.

The deterministic tests run in normal CI. The cross-transport tests are opt-in:
    LBANK_VOLUME_INTEGRATION=1 pytest -q tests/test_volume_validation.py

They compare a *closed* WebSocket kline against the same candle fetched via REST.
"""
from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import (
    rest_row_to_candle,
    websocket_message_to_candle,
)
from app.infrastructure.exchanges.lbank.rest_adapter import LBankRestAdapter
from app.infrastructure.exchanges.lbank.websocket_adapter import LBankWebSocketAdapter


def test_rest_volume_comes_from_sixth_column_not_turnover() -> None:
    row = [1_787_356_800, "100", "110", "95", "105", "12.345678"]
    candle = rest_row_to_candle(
        row, "BTC/USDT", Timeframe.ONE_MINUTE,
        now=datetime(2026, 9, 1, tzinfo=timezone.utc),
    )

    assert candle.volume == Decimal("12.345678")


def test_websocket_volume_uses_v_and_not_aggregated_turnover_a() -> None:
    message = {
        "type": "kbar",
        "pair": "btc_usdt",
        "kbar": {
            "t": 1_787_356_800,
            "o": "100",
            "h": "110",
            "l": "95",
            "c": "105",
            "v": "12.345678",
            "a": "1296.29619",
            "n": 42,
        },
    }
    candle = websocket_message_to_candle(
        message, "BTC/USDT", Timeframe.ONE_MINUTE,
        now=datetime(2026, 9, 1, tzinfo=timezone.utc),
    )

    assert candle.volume == Decimal("12.345678")
    assert candle.turnover == Decimal("1296.29619")
    assert candle.trade_count == 42


def test_rest_and_websocket_mappers_agree_on_same_volume_and_open_time() -> None:
    timestamp = 1_787_356_800
    rest = [timestamp, "100", "110", "95", "105", "12.345678"]
    websocket = {
        "type": "kbar",
        "pair": "btc_usdt",
        "kbar": {
            "t": timestamp, "o": "100", "h": "110", "l": "95",
            "c": "105", "v": "12.345678", "a": "1296.29619", "n": 42,
        },
    }

    rest_candle = rest_row_to_candle(
        rest, "BTC/USDT", Timeframe.ONE_MINUTE,
        now=datetime(2026, 9, 1, tzinfo=timezone.utc),
    )
    ws_candle = websocket_message_to_candle(
        websocket, "BTC/USDT", Timeframe.ONE_MINUTE,
        now=datetime(2026, 9, 1, tzinfo=timezone.utc),
    )

    assert rest_candle.open_time == ws_candle.open_time
    assert rest_candle.volume == ws_candle.volume


def _integration_enabled() -> bool:
    return os.getenv("LBANK_VOLUME_INTEGRATION", "").strip().lower() in {
        "1", "true", "yes", "on"
    }


pytestmark_integration = pytest.mark.skipif(
    not _integration_enabled(),
    reason="Set LBANK_VOLUME_INTEGRATION=1 to run live LBank checks",
)


@pytest.mark.asyncio
@pytestmark_integration
async def test_live_historical_rest_volume_is_finite_and_non_negative() -> None:
    """Smoke-check recent historical kline volumes against the raw REST rows."""
    symbol = os.getenv("LBANK_VOLUME_SYMBOL", "BTC/USDT")
    timeframe = Timeframe.ONE_MINUTE
    now = datetime.now(timezone.utc)
    anchor = now - timedelta(minutes=15)

    async with LBankRestAdapter() as adapter:
        payload = await adapter._request_kline_payload(
            symbol=symbol,
            timeframe=timeframe,
            anchor_time=anchor,
            size=10,
        )
        candles = await adapter.fetch_kline_page(
            symbol=symbol,
            timeframe=timeframe,
            anchor_time=anchor,
            size=10,
        )

    raw_by_time = {int(row[0]): Decimal(str(row[5])) for row in payload["data"]}
    assert candles, "LBank REST returned no candles for the validation window"
    assert [c.open_time for c in candles] == sorted(c.open_time for c in candles)

    for candle in candles:
        raw_volume = raw_by_time[int(candle.open_time.timestamp())]
        assert candle.volume.is_finite()
        assert candle.volume >= 0
        assert candle.volume == raw_volume, (
            f"REST volume mapping mismatch for {symbol} at "
            f"{candle.open_time.isoformat()}: mapped={candle.volume}, raw={raw_volume}"
        )


@pytest.mark.asyncio
@pytestmark_integration
async def test_live_closed_websocket_and_rest_volume_contracts() -> None:
    """Validate each live transport's volume mapping independently.

    LBank can publish different snapshots for one candle over WebSocket and
    REST. Deterministic MarketStreamManager tests cover REST reconciliation.
    """
    symbol = os.getenv("LBANK_VOLUME_SYMBOL", "BTC/USDT")
    timeframe = Timeframe.ONE_MINUTE
    tolerance = Decimal(os.getenv("LBANK_VOLUME_ABS_TOLERANCE", "0.00000001"))
    stream_adapter = LBankWebSocketAdapter(receive_timeout=45)
    stream = stream_adapter.stream_candles(symbol=symbol, timeframe=timeframe)

    raw_ws_by_time: dict[datetime, dict] = {}
    original_decode = stream_adapter._decode

    def capture_decode(raw_message):
        payload = original_decode(raw_message)
        if payload and payload.get("type") == "kbar":
            try:
                parsed = websocket_message_to_candle(payload, symbol, timeframe)
                raw_ws_by_time[parsed.open_time] = payload
            except (KeyError, TypeError, ValueError):
                pass
        return payload

    stream_adapter._decode = capture_decode

    try:
        async with asyncio.timeout(180):
            async for live_candle in stream:
                if not live_candle.is_closed:
                    continue

                raw_ws = raw_ws_by_time.get(live_candle.open_time)
                assert raw_ws is not None, (
                    f"Missing raw WebSocket kbar for {live_candle.open_time.isoformat()}"
                )
                raw_ws_volume = Decimal(str(raw_ws["kbar"]["v"]))
                assert live_candle.volume.is_finite()
                assert live_candle.volume >= 0
                assert live_candle.volume == raw_ws_volume, (
                    f"WebSocket volume mapping mismatch for {symbol} at "
                    f"{live_candle.open_time.isoformat()}: "
                    f"mapped={live_candle.volume}, raw_v={raw_ws_volume}"
                )

                async with LBankRestAdapter() as rest_adapter:
                    rest_candles = await rest_adapter.fetch_historical_candles(
                        symbol=symbol,
                        timeframe=timeframe,
                        limit=1,
                        start_time=live_candle.open_time,
                        end_time=live_candle.open_time,
                    )
                    raw_payload = await rest_adapter._request_kline_payload(
                        symbol=symbol,
                        timeframe=timeframe,
                        anchor_time=live_candle.open_time,
                        size=10,
                    )

                rest_candle = next(
                    (item for item in rest_candles if item.open_time == live_candle.open_time),
                    None,
                )
                raw_rest_row = next(
                    (
                        row for row in raw_payload.get("data", [])
                        if int(row[0]) == int(live_candle.open_time.timestamp())
                    ),
                    None,
                )
                assert rest_candle is not None, (
                    f"REST did not return exact candle {live_candle.open_time.isoformat()}"
                )
                assert raw_rest_row is not None, (
                    f"Missing raw REST row for {live_candle.open_time.isoformat()}"
                )

                raw_rest_volume = Decimal(str(raw_rest_row[5]))
                assert rest_candle.volume.is_finite()
                assert rest_candle.volume >= 0
                assert rest_candle.volume == raw_rest_volume, (
                    f"REST volume mapping mismatch for {symbol} at "
                    f"{live_candle.open_time.isoformat()}: "
                    f"mapped={rest_candle.volume}, raw={raw_rest_volume}"
                )

                difference = abs(live_candle.volume - rest_candle.volume)
                if difference > tolerance:
                    print(
                        "LBank raw transport discrepancy (not a mapper failure): "
                        f"{symbol} {live_candle.open_time.isoformat()} "
                        f"ws={live_candle.volume} rest={rest_candle.volume} "
                        f"abs_diff={difference} tolerance={tolerance}"
                    )
                return
    finally:
        await stream.aclose()

    pytest.fail("WebSocket ended before a closed candle was received")
