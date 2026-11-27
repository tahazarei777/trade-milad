from __future__ import annotations

import asyncio
import json
import logging
import os
from dataclasses import replace
from collections.abc import AsyncIterator
from typing import Any

import websockets
from websockets.exceptions import WebSocketException

from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe
from app.infrastructure.exchanges.lbank.mappers import (
    LBankMappingError,
    get_websocket_timeframe,
    normalize_symbol,
    websocket_message_to_candle,
)

logger = logging.getLogger(__name__)


class LBankWebSocketError(Exception):
    """Base error for LBank WebSocket connection."""


# LBank offers three interchangeable WebSocket hosts. We rotate between
# them on connection failure to survive host-specific / regional blocks.
DEFAULT_WS_URLS = [
    "wss://www.lbkex.net/ws/V2/",
    "wss://api.lbkex.com/ws/V2/",
    "wss://api.lbank.info/ws/V2/",
]


class LBankWebSocketAdapter:
    URL = DEFAULT_WS_URLS[0]

    def __init__(
        self,
        url: str | None = None,
        urls: list[str] | None = None,
        receive_timeout: float = 30.0,
        pong_timeout: float = 10.0,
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

        self.url = self.urls[0]
        self.receive_timeout = receive_timeout
        self.pong_timeout = pong_timeout
        self.reconnect_initial = reconnect_initial
        self.reconnect_max = reconnect_max
        self.open_timeout = open_timeout
        # "direct" => force no proxy; otherwise an explicit proxy URL,
        # or None to let websockets auto-detect the OS/env proxy.
        self.proxy = proxy if proxy is not None else os.getenv("LBANK_WS_PROXY")
        self._url_index = 0

    async def stream_candles(
        self,
        *,
        symbol: str,
        timeframe: Timeframe,
    ) -> AsyncIterator[Candle]:
        symbol = normalize_symbol(symbol)
        timeframe = Timeframe(timeframe)
        lbank_timeframe = get_websocket_timeframe(timeframe)

        delay = self.reconnect_initial
        last_candle: Candle | None = None

        subscription = {
            "action": "subscribe",
            "subscribe": "kbar",
            "kbar": lbank_timeframe,
            "pair": symbol,
        }

        while True:
            connected_at: float | None = None
            url = self.urls[self._url_index % len(self.urls)]

            try:
                logger.info(
                    "Connecting to LBank: %s %s (%s)",
                    symbol,
                    timeframe.value,
                    url,
                )

                connect_kwargs: dict[str, Any] = dict(
                    open_timeout=self.open_timeout,
                    close_timeout=3,
                    ping_interval=None,
                    max_size=1024 * 1024,
                    max_queue=16,
                    compression=None,
                )
                if self.proxy == "direct":
                    connect_kwargs["proxy"] = None
                elif self.proxy:
                    connect_kwargs["proxy"] = self.proxy

                async with websockets.connect(url, **connect_kwargs) as connection:
                    self.url = url
                    connected_at = asyncio.get_running_loop().time()

                    await connection.send(json.dumps(subscription))
                    logger.info("Subscribed to LBank kbar: %s", subscription)

                    while True:
                        raw_message = await self._receive(connection)
                        payload = self._decode(raw_message)
                        if payload is None:
                            continue

                        action = payload.get("action")

                        if action == "ping":
                            ping_value = payload.get("ping")
                            if ping_value is not None:
                                await connection.send(
                                    json.dumps(
                                        {"action": "pong", "pong": ping_value}
                                    )
                                )
                            continue

                        if action == "pong":
                            continue

                        if payload.get("type") != "kbar":
                            continue

                        received_pair = str(payload.get("pair", "")).strip().lower()
                        if received_pair and received_pair != symbol:
                            continue

                        try:
                            candle = websocket_message_to_candle(
                                message=payload,
                                symbol=symbol,
                                timeframe=timeframe,
                            )
                        except LBankMappingError:
                            logger.exception("Invalid LBank kbar message")
                            continue

                        # Live updates: do not trust local-clock is_closed.
                        candle = replace(candle, is_closed=False)

                        if last_candle is None:
                            last_candle = candle
                            yield candle
                            continue

                        if candle.open_time < last_candle.open_time:
                            logger.warning(
                                "Ignoring older LBank candle: received=%s latest=%s",
                                candle.open_time,
                                last_candle.open_time,
                            )
                            continue

                        if candle.open_time == last_candle.open_time:
                            last_candle = candle
                            yield candle
                            continue

                        # A newer candle arrived -> previous one is closed.
                        closed_previous = replace(last_candle, is_closed=True)
                        yield closed_previous

                        last_candle = candle
                        yield candle

            except asyncio.CancelledError:
                logger.info(
                    "LBank stream cancelled: %s %s", symbol, timeframe.value
                )
                raise

            except (TimeoutError, OSError, WebSocketException) as exc:
                # Expected connectivity problems: concise warning + rotate host.
                logger.warning(
                    "LBank WS connect failed (%s): %s %s — %s",
                    url,
                    symbol,
                    timeframe.value,
                    exc,
                )
                self._url_index += 1

            except Exception:
                logger.exception(
                    "LBank WebSocket disconnected: %s %s", symbol, timeframe.value
                )
                self._url_index += 1

            # Exponential reconnect backoff.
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

    async def _receive(self, connection: Any) -> str | bytes:
        try:
            return await asyncio.wait_for(
                connection.recv(), timeout=self.receive_timeout
            )
        except asyncio.TimeoutError:
            await connection.send(
                json.dumps({"action": "ping", "ping": "trade-heartbeat"})
            )
            try:
                return await asyncio.wait_for(
                    connection.recv(), timeout=self.pong_timeout
                )
            except asyncio.TimeoutError as exc:
                raise LBankWebSocketError("LBank heartbeat timeout") from exc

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

        if not isinstance(payload, dict):
            return None

        return payload