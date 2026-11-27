import asyncio

import websockets


async def main():
    url = (
        "ws://localhost:8000/ws/market"
        "?exchange=lbank"
        "&symbol=btc_usdt"
        "&timeframe=1m"
    )

    async with websockets.connect(url) as ws:
        print("Connected to Trade Backend")

        for _ in range(10):
            message = await asyncio.wait_for(
                ws.recv(),
                timeout=45,
            )

            print(message)


if __name__ == "__main__":
    asyncio.run(main())