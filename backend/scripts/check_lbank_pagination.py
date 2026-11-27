
import asyncio
from datetime import datetime, timedelta, timezone

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
)


async def main():
    async with LBankRestAdapter() as adapter:
        anchor = datetime.now(timezone.utc) - timedelta(minutes=20)

        first_page = await adapter.fetch_kline_page(
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
            anchor_time=anchor,
            size=3,
        )

        print("\nFIRST PAGE")
        for candle in first_page:
            print(candle.open_time.isoformat())

        if not first_page:
            print("No candles returned.")
            return

        second_anchor = (
            first_page[-1].open_time
            + timedelta(minutes=1)
        )

        second_page = await adapter.fetch_kline_page(
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
            anchor_time=second_anchor,
            size=3,
        )

        print("\nSECOND PAGE")
        for candle in second_page:
            print(candle.open_time.isoformat())


if __name__ == "__main__":
    asyncio.run(main())
