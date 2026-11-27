from datetime import datetime, timezone

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
)


async def main():
    async with LBankRestAdapter() as adapter:
        candles = await adapter.fetch_kline_page(
            symbol="BTC/USDT",
            timeframe=Timeframe.ONE_MINUTE,
            anchor_time=datetime.fromtimestamp(0, tz=timezone.utc),
            size=3,
        )

    print(f"Received candles: {len(candles)}")

    for candle in candles:
        print(
            candle.open_time.isoformat(),
            f"O={candle.open}",
            f"H={candle.high}",
            f"L={candle.low}",
            f"C={candle.close}",
        )


if __name__ == "__main__":
    import asyncio

    asyncio.run(main())