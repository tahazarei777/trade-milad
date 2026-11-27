
from __future__ import annotations

import asyncio
import logging

from collections import deque
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.websocket_adapter import (
    LBankWebSocketAdapter,
)
from app.infrastructure.exchanges.lbank.mappers import normalize_symbol


logger = logging.getLogger(__name__)


class SubscriberClosed(Exception):
    """Raised when a market stream subscriber is closed."""


class CandleSubscriber:
    """
    Small bounded buffer for one frontend client.

    Repeated updates for the same current candle are coalesced.
    At most two pending candles are retained so a candle rollover
    can deliver both the previous closed candle and the new candle.
    """

    def __init__(self, max_pending: int = 2) -> None:
        self._items: deque[Candle] = deque()
        self._max_pending = max_pending
        self._ready = asyncio.Event()
        self._closed = False

    def publish(self, candle: Candle) -> None:
        if self._closed:
            return

        # Replace a pending update for the same active candle.
        if (
            self._items
            and self._items[-1].open_time == candle.open_time
            and not self._items[-1].is_closed
            and not candle.is_closed
        ):
            self._items[-1] = candle
        else:
            # Discard the oldest pending update when the client
            # cannot consume data quickly enough.
            if len(self._items) >= self._max_pending:
                self._items.popleft()

            self._items.append(candle)

        self._ready.set()

    async def get(self) -> Candle:
        while not self._items:
            if self._closed:
                raise SubscriberClosed

            self._ready.clear()

            # Re-check after clearing to avoid a missed notification.
            if self._items or self._closed:
                continue

            await self._ready.wait()

        candle = self._items.popleft()

        if not self._items:
            self._ready.clear()

        return candle

    def close(self) -> None:
        self._closed = True
        self._ready.set()


@dataclass
class MarketStream:
    symbol: str
    timeframe: Timeframe
    subscribers: set[CandleSubscriber] = field(default_factory=set)
    task: asyncio.Task | None = None


class MarketStreamManager:
    """
    One upstream LBank connection per symbol/timeframe.

    Multiple frontend clients subscribe to the same in-process stream.
    """

    def __init__(
        self,
        adapter: LBankWebSocketAdapter,
    ) -> None:
        self.adapter = adapter
        self._streams: dict[tuple[str, str], MarketStream] = {}
        self._lock = asyncio.Lock()
        self._closing = False

    @property
    def active_stream_count(self) -> int:
        return len(self._streams)

    @property
    def active_subscriber_count(self) -> int:
        return sum(
            len(stream.subscribers)
            for stream in self._streams.values()
        )

    async def stream_candles(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[Candle]:
        symbol = normalize_symbol(symbol)
        timeframe = Timeframe(timeframe)

        key = (symbol, timeframe.value)
        subscriber = CandleSubscriber()

        async with self._lock:
            if self._closing:
                raise RuntimeError("MarketStreamManager is closing")

            stream = self._streams.get(key)

            if stream is None:
                stream = MarketStream(
                    symbol=symbol,
                    timeframe=timeframe,
                )

                self._streams[key] = stream

                stream.task = asyncio.create_task(
                    self._run_stream(key, stream),
                    name=f"lbank-{symbol}-{timeframe.value}",
                )

                logger.info(
                    "Created shared market stream: %s %s",
                    symbol,
                    timeframe.value,
                )

            stream.subscribers.add(subscriber)

        try:
            while True:
                try:
                    candle = await subscriber.get()
                except SubscriberClosed:
                    return

                yield candle

        finally:
            await self._unsubscribe(key, subscriber)

    async def _run_stream(
        self,
        key: tuple[str, str],
        stream: MarketStream,
    ) -> None:
        while not self._closing:
            try:
                async for candle in self.adapter.stream_candles(
                    symbol=stream.symbol,
                    timeframe=stream.timeframe,
                ):
                    # Snapshot prevents iteration issues if a client
                    # disconnects while the event is being published.
                    for subscriber in tuple(stream.subscribers):
                        subscriber.publish(candle)

            except asyncio.CancelledError:
                raise

            except Exception:
                logger.exception(
                    "Shared market stream failed: %s %s",
                    stream.symbol,
                    stream.timeframe.value,
                )

            if not self._closing:
                await asyncio.sleep(1)

        logger.info("Shared market stream stopped: %s", key)

    async def _unsubscribe(
        self,
        key: tuple[str, str],
        subscriber: CandleSubscriber,
    ) -> None:
        subscriber.close()
        task: asyncio.Task | None = None

        async with self._lock:
            stream = self._streams.get(key)

            if stream is None:
                return

            stream.subscribers.discard(subscriber)

            if not stream.subscribers:
                self._streams.pop(key, None)
                task = stream.task

                logger.info(
                    "Removed unused market stream: %s %s",
                    stream.symbol,
                    stream.timeframe.value,
                )

        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def close(self) -> None:
        self._closing = True

        async with self._lock:
            streams = list(self._streams.values())
            self._streams.clear()

        tasks: list[asyncio.Task] = []

        for stream in streams:
            for subscriber in tuple(stream.subscribers):
                subscriber.close()

            if stream.task is not None and not stream.task.done():
                stream.task.cancel()
                tasks.append(stream.task)

        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

        logger.info("All shared market streams closed.")
