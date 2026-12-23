from __future__ import annotations

import asyncio
import logging
from collections import deque
from collections.abc import AsyncIterator
from dataclasses import dataclass, field, replace
from datetime import datetime

from app.domain.entities.candle import Candle
from app.domain.entities.market_price import MarketPrice
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import normalize_symbol
from app.infrastructure.exchanges.lbank.rest_adapter import LBankRestAdapter
from app.infrastructure.exchanges.lbank.websocket_adapter import (
    LBankWebSocketAdapter,
    MarketEvent,
    MarketStreamStatus,
)

logger = logging.getLogger(__name__)


class SubscriberClosed(Exception):
    """Raised when a market stream subscriber is closed."""


class MarketSubscriber:
    """Bounded subscriber queue that coalesces obsolete tick updates."""

    def __init__(self, max_pending: int = 64) -> None:
        self._items: deque[MarketEvent] = deque()
        self._max_pending = max_pending
        self._ready = asyncio.Event()
        self._closed = False

    def publish(self, event: MarketEvent) -> None:
        if self._closed:
            return

        if isinstance(event, MarketPrice):
            # Only the newest unconsumed tick matters for a current-price marker.
            if self._items and isinstance(self._items[-1], MarketPrice):
                self._items[-1] = event
            else:
                self._items.append(event)
        elif isinstance(event, Candle):
            # Coalesce updates for the same still-open candle, even when tick
            # events were interleaved in the queue.
            replaced = False
            if not event.is_closed:
                for index in range(len(self._items) - 1, -1, -1):
                    pending = self._items[index]
                    if isinstance(pending, MarketStreamStatus):
                        break
                    if isinstance(pending, Candle) and pending.open_time == event.open_time:
                        self._items[index] = event
                        replaced = True
                        break
            if not replaced:
                self._items.append(event)
        else:
            self._items.append(event)

        while len(self._items) > self._max_pending:
            # Prefer dropping an old tick over a candle rollover event.
            price_index = next(
                (i for i, item in enumerate(self._items) if isinstance(item, MarketPrice)),
                None,
            )
            if price_index is None:
                self._items.popleft()
            else:
                del self._items[price_index]

        self._ready.set()

    async def get(self) -> MarketEvent:
        while not self._items:
            if self._closed:
                raise SubscriberClosed
            self._ready.clear()
            if self._items or self._closed:
                continue
            await self._ready.wait()

        event = self._items.popleft()
        if not self._items:
            self._ready.clear()
        return event

    def close(self) -> None:
        self._closed = True
        self._ready.set()


# Backward-compatible name for any older tests or internal imports.
CandleSubscriber = MarketSubscriber


@dataclass
class MarketStream:
    symbol: str
    timeframe: Timeframe
    subscribers: set[MarketSubscriber] = field(default_factory=set)
    task: asyncio.Task | None = None
    status: MarketStreamStatus | None = None
    last_reconciled_open_time: datetime | None = None
    reconciliation_in_flight: set[datetime] = field(default_factory=set)
    reconciliation_tasks: set[asyncio.Task] = field(default_factory=set)

    def publish(self, event: MarketEvent) -> None:
        for subscriber in self.subscribers:
            subscriber.publish(event)

    def set_status(self, status: MarketStreamStatus) -> None:
        if self.status != status:
            self.status = status
            self.publish(status)


class MarketStreamManager:
    """One upstream LBank socket per market/timeframe, shared by clients."""

    def __init__(
        self,
        adapter: LBankWebSocketAdapter,
        rest_adapter: LBankRestAdapter | None = None,
    ) -> None:
        self.adapter = adapter
        self.rest_adapter = rest_adapter
        self._streams: dict[tuple[str, str], MarketStream] = {}
        self._lock = asyncio.Lock()
        self._closing = False

    @property
    def active_stream_count(self) -> int:
        return len(self._streams)

    @property
    def active_subscriber_count(self) -> int:
        return sum(len(stream.subscribers) for stream in self._streams.values())

    async def stream_market_data(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[MarketEvent]:
        symbol = normalize_symbol(symbol)
        timeframe = Timeframe(timeframe)
        key = (symbol, timeframe.value)
        subscriber = MarketSubscriber()

        async with self._lock:
            if self._closing:
                raise RuntimeError("MarketStreamManager is closing")
            stream = self._streams.get(key)
            if stream is None:
                stream = MarketStream(symbol=symbol, timeframe=timeframe)
                self._streams[key] = stream
                stream.task = asyncio.create_task(
                    self._run_stream(key, stream),
                    name=f"lbank-{symbol}-{timeframe.value}",
                )
                logger.info("Created shared market stream: %s %s", symbol, timeframe.value)
            stream.subscribers.add(subscriber)
            if stream.status is not None:
                subscriber.publish(stream.status)

        try:
            while True:
                try:
                    yield await subscriber.get()
                except SubscriberClosed:
                    return
        finally:
            await self._unsubscribe(key, subscriber)

    async def stream_candles(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[Candle]:
        """Compatibility iterator for consumers that only need candles."""
        event_stream = self.stream_market_data(symbol=symbol, timeframe=timeframe)
        try:
            async for event in event_stream:
                if isinstance(event, Candle):
                    yield event
        finally:
            await event_stream.aclose()

    async def _run_stream(
        self,
        key: tuple[str, str],
        stream: MarketStream,
    ) -> None:
        while not self._closing:
            try:
                market_data_method = getattr(self.adapter, "stream_market_data", None)
                if callable(market_data_method):
                    source = market_data_method(
                        symbol=stream.symbol,
                        timeframe=stream.timeframe,
                    )
                else:
                    # Compatibility for existing test doubles / adapters.
                    source = self.adapter.stream_candles(
                        symbol=stream.symbol,
                        timeframe=stream.timeframe,
                    )

                async for event in source:
                    if isinstance(event, MarketStreamStatus):
                        stream.set_status(event)
                    else:
                        stream.set_status(MarketStreamStatus.CONNECTED)
                        stream.publish(event)
                        if isinstance(event, Candle) and event.is_closed:
                            self._schedule_closed_candle_reconciliation(stream, event)

            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception(
                    "Shared market stream failed: %s %s",
                    stream.symbol,
                    stream.timeframe.value,
                )

            if not self._closing:
                stream.set_status(MarketStreamStatus.RECONNECTING)
                await asyncio.sleep(1)

        logger.info("Market stream stopped: %s", key)


    def _schedule_closed_candle_reconciliation(
        self,
        stream: MarketStream,
        candle: Candle,
    ) -> None:
        if self.rest_adapter is None:
            return
        if stream.last_reconciled_open_time == candle.open_time:
            return
        if candle.open_time in stream.reconciliation_in_flight:
            return

        stream.reconciliation_in_flight.add(candle.open_time)
        task = asyncio.create_task(
            self._reconcile_and_publish(stream, candle),
            name=f"lbank-volume-reconcile-{stream.symbol}-{stream.timeframe.value}",
        )
        stream.reconciliation_tasks.add(task)
        task.add_done_callback(stream.reconciliation_tasks.discard)

    async def _reconcile_and_publish(
        self,
        stream: MarketStream,
        candle: Candle,
    ) -> None:
        try:
            reconciled = await self._reconcile_closed_candle(stream, candle)
            if reconciled.volume != candle.volume:
                # A same-timestamp correction replaces the candle in the frontend.
                stream.publish(reconciled)
        finally:
            stream.reconciliation_in_flight.discard(candle.open_time)

    async def _reconcile_closed_candle(
        self,
        stream: MarketStream,
        candle: Candle,
    ) -> Candle:
        """Replace a closed WebSocket candle's volume with its matching REST value.

        The shared stream manager performs at most one successful REST
        reconciliation per candle, regardless of subscriber count. If REST
        is unavailable or does not return the exact candle, the WebSocket
        candle is preserved.
        """
        if self.rest_adapter is None:
            return candle
        if stream.last_reconciled_open_time == candle.open_time:
            return candle

        try:
            rest_candles = await self.rest_adapter.fetch_kline_page(
                symbol=stream.symbol,
                timeframe=stream.timeframe,
                anchor_time=candle.open_time,
                size=10,
            )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning(
                "Could not reconcile closed candle volume from LBank REST: "
                "%s %s %s",
                stream.symbol,
                stream.timeframe.value,
                candle.open_time.isoformat(),
                exc_info=True,
            )
            return candle

        rest_candle = next(
            (
                item
                for item in rest_candles
                if item.open_time == candle.open_time
            ),
            None,
        )
        if rest_candle is None:
            logger.warning(
                "LBank REST did not return the closed candle for volume "
                "reconciliation: %s %s %s",
                stream.symbol,
                stream.timeframe.value,
                candle.open_time.isoformat(),
            )
            return candle

        stream.last_reconciled_open_time = candle.open_time
        if (
            rest_candle.open != candle.open
            or rest_candle.high != candle.high
            or rest_candle.low != candle.low
            or rest_candle.close != candle.close
        ):
            logger.warning(
                "LBank REST/WebSocket OHLC differs for closed candle; "
                "keeping WebSocket OHLC and replacing volume only: "
                "%s %s %s",
                stream.symbol,
                stream.timeframe.value,
                candle.open_time.isoformat(),
            )

        if rest_candle.volume != candle.volume:
            logger.info(
                "Reconciled LBank closed candle volume: %s %s %s "
                "websocket=%s rest=%s",
                stream.symbol,
                stream.timeframe.value,
                candle.open_time.isoformat(),
                candle.volume,
                rest_candle.volume,
            )
        return replace(candle, volume=rest_candle.volume)

    async def _unsubscribe(
        self,
        key: tuple[str, str],
        subscriber: MarketSubscriber,
    ) -> None:
        subscriber.close()
        task: asyncio.Task | None = None
        reconciliation_tasks: list[asyncio.Task] = []

        async with self._lock:
            stream = self._streams.get(key)
            if stream is None:
                return
            stream.subscribers.discard(subscriber)
            if not stream.subscribers:
                self._streams.pop(key, None)
                task = stream.task
                reconciliation_tasks = list(stream.reconciliation_tasks)
                logger.info(
                    "Removed unused market stream: %s %s",
                    stream.symbol,
                    stream.timeframe.value,
                )

        for reconciliation_task in reconciliation_tasks:
            if not reconciliation_task.done():
                reconciliation_task.cancel()
        if task is not None and not task.done():
            task.cancel()
        await asyncio.gather(
            *(reconciliation_tasks + ([task] if task is not None else [])),
            return_exceptions=True,
        )

    async def close(self) -> None:
        self._closing = True
        async with self._lock:
            streams = list(self._streams.values())
            self._streams.clear()

        tasks: list[asyncio.Task] = []
        for stream in streams:
            for subscriber in tuple(stream.subscribers):
                subscriber.close()
            for reconciliation_task in tuple(stream.reconciliation_tasks):
                if not reconciliation_task.done():
                    reconciliation_task.cancel()
                    tasks.append(reconciliation_task)
            if stream.task is not None and not stream.task.done():
                stream.task.cancel()
                tasks.append(stream.task)

        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        logger.info("All market streams closed.")
