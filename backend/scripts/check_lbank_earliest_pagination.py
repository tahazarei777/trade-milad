
import asyncio
from datetime import datetime, timedelta, timezone

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
)


async def main():
    timeframe = Timeframe.ONE_MINUTE
    interval = timedelta(
        seconds=timeframe.duration_seconds
    )

    anchor = datetime.fromtimestamp(
        0,
        tz=timezone.utc,
    )

    previous_last_time = None

    async with LBankRestAdapter() as adapter:

        for page_number in range(1, 4):

            candles = await adapter.fetch_kline_page(
                symbol="BTC/USDT",
                timeframe=timeframe,
                anchor_time=anchor,
                size=3,
            )

            print(f"\n========== PAGE {page_number} ==========")

            if not candles:
                print("No more candles.")
                break

            for candle in candles:
                print(
                    candle.open_time.isoformat(),
                    f"O={candle.open}",
                    f"C={candle.close}",
                )

            if previous_last_time is not None:
                expected = previous_last_time + interval

                print("Expected first:", expected)
                print("Actual first:", candles[0].open_time)

                print(
                    "Continuous:",
                    candles[0].open_time == expected,
                )

            latest = max(
                candle.open_time for candle in candles
            )

            next_anchor = latest + interval

            if next_anchor <= anchor:
                print("Pagination did not advance.")
                break

            previous_last_time = latest
            anchor = next_anchor


if __name__ == "__main__":
    asyncio.run(main())
