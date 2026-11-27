
import asyncio
from datetime import datetime, timedelta, timezone

from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.rest_adapter import (
    LBankRestAdapter,
    LBankRestError,
)


async def main() -> None:
    anchor_time = datetime.now(timezone.utc) - timedelta(minutes=5)

    try:
        async with LBankRestAdapter(timeout=20) as adapter:
            candles = await adapter.fetch_kline_page(
                symbol="BTC/USDT",
                timeframe=Timeframe.ONE_MINUTE,
                anchor_time=anchor_time,
                size=5,
            )

        print(f"Received candles: {len(candles)}")

        for candle in candles:
            print(
                f"{candle.open_time.isoformat()} | "
                f"O: {candle.open} | "
                f"H: {candle.high} | "
                f"L: {candle.low} | "
                f"C: {candle.close} | "
                f"V: {candle.volume} | "
                f"Closed: {candle.is_closed}"
            )

    except LBankRestError as exc:
        print(f"LBank REST error: {type(exc).__name__}: {exc}")


if __name__ == "__main__":
    asyncio.run(main())
