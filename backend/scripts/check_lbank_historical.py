
import asyncio
from datetime import datetime, timezone

import httpx

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
)


async def main():
    requests = []

    async def track_request(request):
        requests.append(str(request.url))

    client = httpx.AsyncClient(
        base_url="https://api.lbank.info",
        timeout=30,
        event_hooks={
            "request": [track_request],
        },
    )

    adapter = LBankRestAdapter(client=client)

    try:
        candles = await adapter.fetch_historical_candles(
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
            limit=2001,
        )

        print("\n========== RESULT ==========")

        print("Total candles:", len(candles))
        print("HTTP requests:", len(requests))

        if candles:
            print(
                "First candle:",
                candles[0].open_time.isoformat(),
            )

            print(
                "Last candle:",
                candles[-1].open_time.isoformat(),
            )

            print(
                "Chronological order:",
                all(
                    candles[i].open_time < candles[i + 1].open_time
                    for i in range(len(candles) - 1)
                ),
            )

            print(
                "Unique timestamps:",
                len({c.open_time for c in candles}),
            )

        print("\n========== REQUEST URLS ==========")

        for url in requests:
            print(url)

    finally:
        await client.aclose()


if __name__ == "__main__":
    asyncio.run(main())
