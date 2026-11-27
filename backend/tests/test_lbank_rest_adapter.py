from datetime import datetime, timedelta, timezone

import httpx
import pytest
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankHTTPError,
    LBankAPIError,
    LBankRestAdapter,
)
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankPaginationError,
)


def create_client(handler):
    transport = httpx.MockTransport(handler)

    return httpx.AsyncClient(
        transport=transport,
        base_url="https://api.lbank.info",
    )


@pytest.mark.asyncio
async def test_fetch_kline_page():
    def handler(request):
        assert request.url.path == "/v2/kline.do"

        assert request.url.params["symbol"] == "btc_usdt"
        assert request.url.params["size"] == "2"
        assert request.url.params["type"] == "minute1"

        return httpx.Response(
            200,
            json={
                "msg": "Success",
                "result": "true",
                "data": [
                    [
                        1795721700,
                        "60651.49",
                        "60700",
                        "60630",
                        "60680",
                        "0.5",
                    ],
                    [
                        1795721760,
                        "60680",
                        "60750",
                        "60650",
                        "60720",
                        "0.8",
                    ],
                ],
                "error_code": 0,
            },
        )

    client = create_client(handler)

    adapter = LBankRestAdapter(client=client)

    try:
        candles = await adapter.fetch_kline_page(
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
            anchor_time=datetime(
                2026, 11, 26, 23, 35,
                tzinfo=timezone.utc,
            ),
            size=2,
        )

        assert len(candles) == 2
        assert candles[0].symbol == "BTC/USDT"
        assert candles[0].close == 60680
        assert candles[0].volume == 0.5

    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_reject_invalid_page_size():
    async with LBankRestAdapter() as adapter:
        with pytest.raises(ValueError):
            await adapter.fetch_kline_page(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                anchor_time=datetime.now(timezone.utc),
                size=2001,
            )


@pytest.mark.asyncio
async def test_handle_api_error():
    def handler(request):
        return httpx.Response(
            200,
            json={
                "result": "false",
                "error_code": 10008,
                "msg": "Currency pair nonsupport",
            },
        )

    client = create_client(handler)
    adapter = LBankRestAdapter(client=client)

    try:
        with pytest.raises(LBankAPIError):
            await adapter.fetch_kline_page(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                anchor_time=datetime.now(timezone.utc),
                size=10,
            )
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_handle_http_error():
    def handler(request):
        return httpx.Response(503)

    client = create_client(handler)
    adapter = LBankRestAdapter(client=client)

    try:
        with pytest.raises(LBankHTTPError):
            await adapter.fetch_kline_page(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                anchor_time=datetime.now(timezone.utc),
                size=10,
            )
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_fetch_historical_candles_multiple_pages():
    base_time = datetime(
        2026, 11, 26, 21, 35,
        tzinfo=timezone.utc,
    )
    base_timestamp = int(base_time.timestamp())

    requested_times = []
    requested_sizes = []

    def make_row(timestamp):
        return [
            timestamp,
            "100",
            "102",
            "99",
            "101",
            "1",
        ]

    def handler(request):
        requested_time = int(request.url.params["time"])
        requested_size = int(request.url.params["size"])

        requested_times.append(requested_time)
        requested_sizes.append(requested_size)

        if requested_time == base_timestamp:
            return httpx.Response(
                200,
                json={
                    "msg": "Success",
                    "result": "true",
                    "data": [
                        make_row(base_timestamp),
                        make_row(base_timestamp + 60),
                        make_row(base_timestamp + 120),
                    ],
                    "error_code": 0,
                },
            )

        if requested_time == base_timestamp + 180:
            return httpx.Response(
                200,
                json={
                    "msg": "Success",
                    "result": "true",
                    "data": [
                        make_row(base_timestamp + 180),
                        make_row(base_timestamp + 240),
                    ],
                    "error_code": 0,
                },
            )

        return httpx.Response(
            200,
            json={
                "msg": "Success",
                "result": "true",
                "data": [],
                "error_code": 0,
            },
        )

    client = create_client(handler)
    adapter = LBankRestAdapter(client=client)

    try:
        candles = await adapter.fetch_historical_candles(
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
            limit=5,
            start_time=base_time,
        )

        assert len(candles) == 5

        assert [
                   candle.open_time for candle in candles
               ] == [
                   base_time + timedelta(minutes=i)
                   for i in range(5)
               ]

        assert requested_times == [
            base_timestamp,
            base_timestamp + 180,
        ]

        assert requested_sizes == [5, 2]

    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_fetch_historical_candles_rejects_invalid_limit():
    async with LBankRestAdapter() as adapter:
        with pytest.raises(ValueError):
            await adapter.fetch_historical_candles(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                limit=0,
            )

        with pytest.raises(ValueError):
            await adapter.fetch_historical_candles(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                limit=-5,
            )

        with pytest.raises(ValueError):
            await adapter.fetch_historical_candles(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                limit=True,
            )


@pytest.mark.asyncio
async def test_pagination_advances_after_invalid_last_candle():
    base_time = datetime(
        2026, 11, 26, 21, 35,
        tzinfo=timezone.utc,
    )

    base_timestamp = int(base_time.timestamp())
    requested_times = []

    def make_row(timestamp, low="99"):
        return [
            timestamp,
            "100",
            "102",
            low,
            "101",
            "1",
        ]

    def handler(request):
        cursor = int(request.url.params["time"])
        requested_times.append(cursor)

        if cursor == base_timestamp:
            return httpx.Response(
                200,
                json={
                    "result": "true",
                    "data": [
                        make_row(base_timestamp),
                        # Invalid: low is greater than open.
                        make_row(base_timestamp + 60, "100.01"),
                    ],
                },
            )

        return httpx.Response(
            200,
            json={
                "result": "true",
                "data": [
                    make_row(base_timestamp + 120),
                ],
            },
        )

    client = create_client(handler)
    adapter = LBankRestAdapter(client=client)

    try:
        pages = []

        async for page in adapter.iter_historical_candle_pages(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                start_time=base_time,
                end_time=base_time + timedelta(minutes=2),
                page_size=2,
        ):
            pages.append(page)

        assert len(pages) == 2

        # First page: one valid candle and one invalid candle.
        assert len(pages[0].candles) == 1
        assert pages[0].candles[0].open_time == base_time
        assert pages[0].last_candle_time == base_time
        assert pages[0].next_cursor == base_time + timedelta(minutes=2)

        # Second page: pagination continues after the invalid row.
        assert len(pages[1].candles) == 1
        assert pages[1].candles[0].open_time == base_time + timedelta(minutes=2)

        assert requested_times == [
            base_timestamp,
            base_timestamp + 120,
        ]
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_pagination_detects_repeated_page():
    base_time = datetime(
        2026, 11, 26, 21, 35,
        tzinfo=timezone.utc,
    )

    timestamp = int(base_time.timestamp())

    def handler(request):
        return httpx.Response(
            200,
            json={
                "result": "true",
                "data": [
                    [
                        timestamp,
                        "100",
                        "102",
                        "99",
                        "101",
                        "1",
                    ],
                ],
            },
        )

    client = create_client(handler)
    adapter = LBankRestAdapter(client=client)

    try:
        with pytest.raises(LBankPaginationError):
            async for _ in adapter.iter_historical_candle_pages(
                    symbol="BTC/USDT",
                    timeframe=Timeframe.ONE_MINUTE,
                    start_time=base_time,
                    end_time=base_time + timedelta(minutes=3),
                    page_size=1,
            ):
                pass

    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_invalid_only_page_advances_cursor():
    base_time = datetime(
        2026, 11, 26, 21, 35,
        tzinfo=timezone.utc,
    )

    base_timestamp = int(base_time.timestamp())
    requested_times = []

    def invalid_row(timestamp):
        return [
            timestamp,
            "100",
            "110",
            "100.01",
            "105",
            "1",
        ]

    def valid_row(timestamp):
        return [
            timestamp,
            "100",
            "110",
            "99",
            "105",
            "1",
        ]

    def handler(request):
        cursor = int(request.url.params["time"])
        requested_times.append(cursor)

        if cursor == base_timestamp:
            return httpx.Response(
                200,
                json={
                    "result": "true",
                    "data": [
                        invalid_row(base_timestamp),
                        invalid_row(base_timestamp + 60),
                    ],
                },
            )

        if cursor == base_timestamp + 120:
            return httpx.Response(
                200,
                json={
                    "result": "true",
                    "data": [
                        valid_row(base_timestamp + 120),
                    ],
                },
            )

        return httpx.Response(
            200,
            json={
                "result": "true",
                "data": [],
            },
        )

    client = create_client(handler)
    adapter = LBankRestAdapter(client=client)

    try:
        pages = []

        async for page in adapter.iter_historical_candle_pages(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                start_time=base_time,
                end_time=base_time + timedelta(minutes=2),
                page_size=2,
        ):
            pages.append(page)

        assert len(pages) == 2

        # First page: raw rows exist, but all candles are invalid.
        assert pages[0].candles == ()
        assert pages[0].last_candle_time is None

        assert pages[0].next_cursor == (
                base_time + timedelta(minutes=2)
        )

        # Second page: valid candle is returned.
        assert len(pages[1].candles) == 1

        assert pages[1].last_candle_time == (
                base_time + timedelta(minutes=2)
        )

        assert requested_times == [
            base_timestamp,
            base_timestamp + 120,
        ]

    finally:
        await client.aclose()
