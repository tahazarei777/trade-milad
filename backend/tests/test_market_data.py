import asyncio
import json
from bisect import bisect_right
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from threading import Event

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank import websocket_adapter
from app.infrastructure.exchanges.lbank.mappers import LBankInvalidCandleError, rest_row_to_candle
from app.infrastructure.exchanges.lbank.rest_adapter import LBankRestAdapter
from app.main import app
from app.presentation.api.market import get_market_rest, router


@asynccontextmanager
async def market_client(handler):
    async with httpx.AsyncClient(
        base_url=LBankRestAdapter.BASE_URL,
        transport=httpx.MockTransport(handler),
    ) as upstream:
        adapter = LBankRestAdapter(client=upstream)
        api = FastAPI()
        api.include_router(router)
        api.dependency_overrides[get_market_rest] = lambda: adapter
        async with httpx.AsyncClient(
            base_url="http://testserver",
            transport=httpx.ASGITransport(app=api),
        ) as client:
            yield client


def kline_response(times):
    return httpx.Response(
        200,
        json={"result": True, "data": [[time, 10, 13, 9, 12, 5] for time in times]},
    )


@pytest.mark.asyncio
async def test_latest_includes_current_candle_in_one_request():
    requested = []
    earliest_current_open = int(datetime.now(timezone.utc).timestamp()) // 60 * 60

    def exchange(request):
        requested.append(request.url.params)
        anchor = int(request.url.params["time"]) // 60 * 60
        size = int(request.url.params["size"])
        return kline_response(anchor + offset * 60 for offset in range(size))

    async with market_client(exchange) as client:
        response = await client.get("/api/market/candles", params={"limit": 3})

    assert response.status_code == 200
    times = [candle["time"] for candle in response.json()["candles"]]
    assert len(times) == 3
    assert times[-1] >= earliest_current_open
    assert times == [times[-1] - 120, times[-1] - 60, times[-1]]
    assert len(requested) == 1
    assert requested[0]["size"] == "4"


@pytest.mark.asyncio
async def test_latest_returns_closed_history_when_current_candle_is_unavailable():
    def exchange(request):
        anchor = int(request.url.params["time"]) // 60 * 60
        size = int(request.url.params["size"])
        return kline_response(anchor + offset * 60 for offset in range(size - 1))

    async with market_client(exchange) as client:
        response = await client.get("/api/market/candles", params={"limit": 3})

    assert response.status_code == 200
    assert len(response.json()["candles"]) == 3


@pytest.mark.asyncio
async def test_monthly_history_pages_use_exchange_boundaries(monkeypatch):
    monkeypatch.setattr(LBankRestAdapter, "MAX_PAGE_SIZE", 2)
    # The exchange opens its monthly candles at 00:00 in Beijing.
    march, april, may, june = 1772294400, 1774972800, 1777564800, 1780243200
    listing = [march, april, may, june]
    anchors = []

    def exchange(request):
        anchor = int(request.url.params["time"])
        anchors.append(anchor)
        index = max(0, bisect_right(listing, anchor) - 1)
        size = int(request.url.params["size"])
        return kline_response(listing[index:index + size])

    async with market_client(exchange) as client:
        response = await client.get(
            "/api/market/candles/before",
            params={"timeframe": "1M", "before": june, "limit": 3},
        )

    assert response.status_code == 200
    assert [candle["time"] for candle in response.json()["candles"]] == [march, april, may]
    assert anchors == [march, may]


def test_monthly_candle_closes_at_next_beijing_midnight():
    row = [1777564800, 10, 13, 9, 12, 5]
    june = 1780243200
    before_close = datetime.fromtimestamp(june - 1, timezone.utc)
    after_close = datetime.fromtimestamp(june, timezone.utc)

    assert not rest_row_to_candle(row, "BTC/USDT", Timeframe.ONE_MONTH, before_close).is_closed
    assert rest_row_to_candle(row, "BTC/USDT", Timeframe.ONE_MONTH, after_close).is_closed


@pytest.mark.asyncio
async def test_before_excludes_bars_at_and_after_cursor():
    before = 1787356800

    def exchange(request):
        return kline_response([before - 60, before, before + 60])

    async with market_client(exchange) as client:
        response = await client.get(
            "/api/market/candles/before", params={"before": before, "limit": 3},
        )

    assert response.status_code == 200
    assert [candle["time"] for candle in response.json()["candles"]] == [before - 60]


@pytest.mark.asyncio
async def test_api_exposes_reported_range_when_chart_bounds_are_expanded():
    before = 1787356800

    def exchange(request):
        return httpx.Response(200, json={
            "result": True,
            "data": [
                [before - 120, 10, 13, 9, 12, 5],
                [before - 60, 8, 13, 9, 12, 5],
            ],
        })

    async with market_client(exchange) as client:
        response = await client.get(
            "/api/market/candles/before", params={"before": before, "limit": 2},
        )

    assert response.status_code == 200
    ordinary, adjusted = response.json()["candles"]
    assert "reported_range" not in ordinary
    assert adjusted["low"] == adjusted["open"] == 8
    assert adjusted["reported_range"] == {"high": 13, "low": 9}


def test_rejects_reversed_exchange_bounds():
    with pytest.raises(LBankInvalidCandleError):
        rest_row_to_candle([1787356800, 10, 9, 13, 12, 5], "BTC/USDT", Timeframe.ONE_MINUTE)


@pytest.mark.asyncio
async def test_unsupported_rest_interval_returns_client_error():
    def exchange(request):
        pytest.fail("Unsupported intervals should not reach the exchange")

    async with market_client(exchange) as client:
        response = await client.get("/api/market/candles", params={"timeframe": "1y"})

    assert response.status_code == 400


def test_websocket_reports_and_recovers_from_exchange_disconnection(monkeypatch):
    first_open = 1787356800
    second_open = first_open + 180
    attempts = 0

    class ExchangeSocket:
        def __init__(self, attempt):
            self.attempt = attempt
            self.sent_candle = False

        async def send(self, message):
            pass

        async def recv(self):
            if self.sent_candle:
                if self.attempt == 1:
                    raise OSError("upstream disconnected")
                await asyncio.Event().wait()

            self.sent_candle = True
            return json.dumps({
                "type": "kbar",
                "pair": "btc_usdt",
                "kbar": {
                    "t": first_open if self.attempt == 1 else second_open,
                    "o": 8, "h": 13, "l": 9, "c": 12, "v": 5,
                },
            })

    @asynccontextmanager
    async def connect(*args, **kwargs):
        nonlocal attempts
        attempts += 1
        yield ExchangeSocket(attempts)

    monkeypatch.setattr(websocket_adapter.websockets, "connect", connect)

    async def no_rest_reconciliation(*args, **kwargs):
        return []

    monkeypatch.setattr(LBankRestAdapter, "fetch_kline_page", no_rest_reconciliation)

    disconnected = Event()

    async def tracked_app(scope, receive, send):
        try:
            await app(scope, receive, send)
        finally:
            if scope["type"] == "websocket":
                disconnected.set()

    with TestClient(tracked_app) as client:
        with client.websocket_connect("/ws/market") as socket:
            assert socket.receive_json()["type"] == "connected"
            first = socket.receive_json()["data"]
            assert first["time"] == first_open
            assert first["reported_range"] == {"high": 13, "low": 9}
            assert socket.receive_json() == {"type": "reconnecting"}
            assert socket.receive_json()["type"] == "connected"
            assert socket.receive_json()["data"]["time"] == second_open
            socket.close()
            assert disconnected.wait(timeout=2)
