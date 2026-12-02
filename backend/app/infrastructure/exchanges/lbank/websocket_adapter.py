from __future__ import annotations

import asyncio
import json
import logging
import os
import uuid
from collections.abc import AsyncIterator
from dataclasses import replace
from enum import Enum
from typing import Any, TypeAlias

import websockets
from websockets.exceptions import WebSocketException

from app.domain.entities.candle import Candle
from app.domain.entities.market_price import MarketPrice
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import (
    LBankMappingError,
    get_websocket_timeframe,
    normalize_symbol,
    websocket_message_to_candle,
)
from app.infrastructure.exchanges.lbank.tick_mapper import (
    websocket_message_to_market_price,
)

logger = logging.getLogger(__name__)


class MarketStreamStatus(Enum):
    CONNECTED = "connected"
    RECONNECTING = "reconnecting"


MarketEvent: TypeAlias = Candle | MarketPrice | MarketStreamStatus


class LBankWebSocketError(Exception):
    """Base error for LBank WebSocket connection."""


DEFAULT_WS_URLS = [
    "wss://api.lbank.info/ws/V2/",
    "wss://www.lbkex.net/ws/V2/",
    "wss://api.lbkex.com/ws/V2/",
]


class LBankWebSocketAdapter:
    URL = DEFAULT_WS_URLS[0]

    def __init__(
        self,
        url: str | None = None,
        urls: list[str] | None = None,
        receive_timeout: float = 45.0,
        pong_timeout: float = 25.0,
        reconnect_initial: float = 1.0,
        reconnect_max: float = 20.0,
        open_timeout: float = 20.0,
        proxy: str | None = None,
    ) -> None:
        env_url = os.getenv("LBANK_WS_URL")
        if urls:
            self.urls = list(urls)
        elif url:
            self.urls = [url]
        elif env_url:
            self.urls = [env_url]
        else:
            self.urls = list(DEFAULT_WS_URLS)

        if not self.urls:
            raise ValueError("At least one LBank WebSocket URL is required")

        self.url = self.urls[0]
        self.receive_timeout = receive_timeout
        self.pong_timeout = pong_timeout
        self.reconnect_initial = reconnect_initial
        self.reconnect_max = reconnect_max
        self.open_timeout = open_timeout
        self.proxy = proxy if proxy is not None else os.getenv("LBANK_WS_PROXY")

    async def stream_candles(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[Candle]:
        """Backward-compatible candle-only iterator."""
        async for event in self.stream_market_data(symbol=symbol, timeframe=timeframe):
            if isinstance(event, Candle):
                yield event

    async def stream_market_data(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[MarketEvent]:
        """Subscribe to kbar and tick on one upstream LBank socket."""
        symbol = normalize_symbol(symbol)
        timeframe = Timeframe(timeframe)
        lbank_timeframe = get_websocket_timeframe(timeframe)

        delay = self.reconnect_initial
        url_index = 0

        subscriptions = (
            {
                "action": "subscribe",
                "subscribe": "kbar",
                "kbar": lbank_timeframe,
                "pair": symbol,
            },
            {
                "action": "subscribe",
                "subscribe": "tick",
                "pair": symbol,
            },
        )

        while True:
            connected_at: float | None = None
            url = self.urls[url_index % len(self.urls)]

            try:
                logger.info(
                    "Connecting to LBank market stream: %s %s (%s)",
                    symbol,
                    timeframe.value,
                    url,
                )

                connect_kwargs: dict[str, Any] = {
                    "open_timeout": self.open_timeout,
                    "close_timeout": 3,
                    # LBank V2 uses JSON application-level ping/pong messages.
                    # We handle those below instead of relying only on RFC6455 pings.
                    "ping_interval": None,
                    "max_size": 1024 * 1024,
                    "max_queue": 64,
                    "compression": None,
                }
                if self.proxy == "direct":
                    connect_kwargs["proxy"] = None
                elif self.proxy:
                    connect_kwargs["proxy"] = self.proxy

                async with websockets.connect(url, **connect_kwargs) as connection:
                    self.url = url
                    connected_at = asyncio.get_running_loop().time()
                    last_candle: Candle | None = None

                    for subscription in subscriptions:
                        await connection.send(json.dumps(subscription))

                    logger.info(
                        "Subscribed to LBank kbar and tick: %s %s",
                        symbol,
                        timeframe.value,
                    )

                    while True:
                        raw_message = await self._receive(connection)
                        if raw_message is None:
                            # A heartbeat ping/pong was consumed by _receive.
                            continue

                        payload = self._decode(raw_message)
                        if payload is None:
                            continue

                        action = payload.get("action")
                        if action == "ping":
                            # Defensive fallback; _receive normally handles server pings.
                            ping_value = payload.get("ping")
                            if ping_value is not None:
                                await connection.send(
                                    json.dumps({"action": "pong", "pong": ping_value})
                                )
                            continue
                        if action == "pong":
                            continue

                        message_type = payload.get("type")
                        received_pair = str(payload.get("pair", "")).strip().lower()
                        if received_pair and received_pair != symbol:
                            continue

                        if message_type == "tick":
                            try:
                                market_price = websocket_message_to_market_price(
                                    message=payload,
                                    symbol=symbol,
                                )
                            except LBankMappingError as exc:
                                logger.warning("Ignoring invalid LBank tick: %s", exc)
                                continue
                            yield market_price
                            continue

                        if message_type != "kbar":
                            continue

                        try:
                            candle = websocket_message_to_candle(
                                message=payload,
                                symbol=symbol,
                                timeframe=timeframe,
                            )
                        except LBankMappingError as exc:
                            logger.warning("Ignoring invalid LBank kbar: %s", exc)
                            continue

                        if last_candle is None:
                            last_candle = candle
                            yield candle
                            continue

                        if candle.open_time < last_candle.open_time:
                            logger.debug(
                                "Ignoring older LBank candle: received=%s latest=%s",
                                candle.open_time,
                                last_candle.open_time,
                            )
                            continue

                        if candle.open_time == last_candle.open_time:
                            last_candle = candle
                            yield candle
                            continue

                        if not last_candle.is_closed:
                            yield replace(last_candle, is_closed=True)
                        last_candle = candle
                        yield candle

            except asyncio.CancelledError:
                logger.info("LBank stream cancelled: %s %s", symbol, timeframe.value)
                raise
            except LBankWebSocketError as exc:
                # A missed heartbeat is normally a transient network/remote issue.
                # Avoid printing a full traceback for this expected reconnect path.
                logger.warning(
                    "LBank heartbeat lost (%s): %s %s — %s",
                    url,
                    symbol,
                    timeframe.value,
                    exc,
                )
                url_index += 1
            except (TimeoutError, OSError, WebSocketException) as exc:
                logger.warning(
                    "LBank WS connection failed (%s): %s %s — %s",
                    url,
                    symbol,
                    timeframe.value,
                    exc,
                )
                url_index += 1
            except Exception:
                logger.exception(
                    "Unexpected LBank WebSocket error: %s %s",
                    symbol,
                    timeframe.value,
                )
                url_index += 1

            yield MarketStreamStatus.RECONNECTING
            uptime = (
                asyncio.get_running_loop().time() - connected_at
                if connected_at is not None
                else 0
            )
            if uptime >= 30:
                delay = self.reconnect_initial
            else:
                delay = min(delay * 2, self.reconnect_max)

            logger.info("Reconnecting to LBank in %.1f seconds", delay)
            await asyncio.sleep(delay)

    async def _receive(self, connection: Any) -> str | bytes | None:
        """Receive one market message and correctly handle LBank JSON heartbeat.

        Returns None when a ping/pong control message was consumed. A client ping
        uses a unique token and accepts only the matching pong. Market data received
        while waiting for that pong is returned immediately: valid market traffic
        itself proves that the connection is alive.
        """
        try:
            raw_message = await asyncio.wait_for(
                connection.recv(), timeout=self.receive_timeout
            )
        except asyncio.TimeoutError:
            ping_token = uuid.uuid4().hex
            await connection.send(
                json.dumps({"action": "ping", "ping": ping_token})
            )
            logger.debug("Sent LBank application heartbeat ping: %s", ping_token)

            deadline = asyncio.get_running_loop().time() + self.pong_timeout
            while True:
                remaining = deadline - asyncio.get_running_loop().time()
                if remaining <= 0:
                    raise LBankWebSocketError(
                        f"No matching pong received within {self.pong_timeout:.1f}s"
                    )

                try:
                    raw_message = await asyncio.wait_for(
                        connection.recv(), timeout=remaining
                    )
                except asyncio.TimeoutError as exc:
                    raise LBankWebSocketError(
                        f"No matching pong received within {self.pong_timeout:.1f}s"
                    ) from exc

                payload = self._decode(raw_message)
                if payload is None:
                    # Ignore malformed frames while waiting for the heartbeat.
                    continue

                action = payload.get("action")
                if action == "ping":
                    server_token = payload.get("ping")
                    if server_token is not None:
                        await connection.send(
                            json.dumps({"action": "pong", "pong": server_token})
                        )
                    continue

                if action == "pong":
                    if str(payload.get("pong", "")) == ping_token:
                        logger.debug("Received matching LBank heartbeat pong")
                        return None
                    logger.debug("Ignoring unmatched LBank heartbeat pong")
                    continue

                # Do not discard a real tick/kbar received while awaiting a pong.
                return raw_message

        payload = self._decode(raw_message)
        if payload is not None and payload.get("action") == "ping":
            server_token = payload.get("ping")
            if server_token is not None:
                await connection.send(
                    json.dumps({"action": "pong", "pong": server_token})
                )
                logger.debug("Replied to LBank server heartbeat ping")
            return None

        if payload is not None and payload.get("action") == "pong":
            # A delayed pong is harmless; the heartbeat exchange has completed.
            return None

        return raw_message

    @staticmethod
    def _decode(raw_message: str | bytes) -> dict[str, Any] | None:
        if isinstance(raw_message, bytes):
            try:
                raw_message = raw_message.decode("utf-8")
            except UnicodeDecodeError:
                logger.warning("Invalid UTF-8 received from LBank")
                return None

        try:
            payload = json.loads(raw_message)
        except (json.JSONDecodeError, TypeError):
            logger.debug("Ignoring non-JSON LBank message: %r", raw_message)
            return None

        return payload if isinstance(payload, dict) else None
