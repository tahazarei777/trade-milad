from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Any

import httpx
from app.application.dto.historical_candle_page import (
    HistoricalCandlePage,
)
from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import (
    Timeframe,
    shift_timeframe_time,
)
from app.infrastructure.exchanges.lbank.mappers import (
    BEIJING_TZ,
    LBankMappingError,
    get_rest_timeframe,
    normalize_symbol,
    rest_response_to_candles,
    rest_row_open_time,
)

UNIX_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


class LBankRestError(Exception):
    """Base exception for LBank REST errors."""


class LBankHTTPError(LBankRestError):
    """Raised when an HTTP request fails."""


class LBankAPIError(LBankRestError):
    """Raised when LBank returns an API error."""


class LBankPaginationError(LBankRestError):
    """Raised when historical pagination cannot make progress."""


class LBankRestAdapter:
    BASE_URL = "https://api.lbank.info"
    KLINE_ENDPOINT = "/v2/kline.do"
    SYMBOLS_URL = "https://api.lbkex.com/v2/currencyPairs.do"
    MAX_PAGE_SIZE = 2000
    MIN_PAGE_SIZE = 1

    DEFAULT_TIMEOUT = 15.0

    def __init__(
            self,
            base_url: str | None = None,
            timeout: float = DEFAULT_TIMEOUT,
            client: httpx.AsyncClient | None = None,
    ) -> None:
        self._owns_client = client is None

        self.client = client or httpx.AsyncClient(
            base_url=base_url or self.BASE_URL,
            timeout=httpx.Timeout(timeout),
            headers={
                "Accept": "application/json",
                "User-Agent": "TradePlatform/0.1.0",
            },
        )

    async def fetch_symbols(self) -> list[str]:
        """
        Fetch all available LBank trading pairs.
        Returns symbols in frontend format: BTC/USDT.
        """

        try:
            response = await self.client.get(self.SYMBOLS_URL)
            response.raise_for_status()

        except httpx.TimeoutException as exc:
            raise LBankHTTPError(
                "LBank symbols request timed out"
            ) from exc

        except httpx.HTTPStatusError as exc:
            raise LBankHTTPError(
                f"LBank returned HTTP {exc.response.status_code}"
            ) from exc

        except httpx.RequestError as exc:
            raise LBankHTTPError(
                f"Could not connect to LBank: {exc}"
            ) from exc

        try:
            payload = response.json()
        except ValueError as exc:
            raise LBankAPIError(
                "LBank returned invalid JSON for symbols"
            ) from exc

        self._validate_response(payload)

        data = payload.get("data")

        if not isinstance(data, list):
            raise LBankAPIError(
                "LBank symbols response data must be a list"
            )

        symbols = set()

        for raw_symbol in data:
            if not isinstance(raw_symbol, str):
                continue

            symbol = raw_symbol.strip().replace("_", "/").upper()

            if not symbol or "/" not in symbol:
                continue

            base, quote = symbol.split("/", 1)

            if base and quote:
                symbols.add(symbol)

        if not symbols:
            raise LBankAPIError(
                "LBank returned no valid trading symbols"
            )

        return sorted(symbols)

    async def _request_kline_payload(
            self,
            *,
            symbol: str,
            timeframe: Timeframe,
            anchor_time: datetime,
            size: int,
    ) -> dict[str, Any]:

        if not isinstance(anchor_time, datetime):
            raise ValueError("anchor_time must be a datetime")

        if anchor_time.utcoffset() is None:
            raise ValueError(
                "anchor_time must be timezone-aware"
            )

        if isinstance(size, bool) or not isinstance(size, int):
            raise ValueError("size must be an integer")

        if not self.MIN_PAGE_SIZE <= size <= self.MAX_PAGE_SIZE:
            raise ValueError(
                f"size must be between "
                f"{self.MIN_PAGE_SIZE} and {self.MAX_PAGE_SIZE}"
            )

        timeframe = Timeframe(timeframe)

        params = {
            "symbol": normalize_symbol(symbol),
            "size": size,
            "type": get_rest_timeframe(timeframe),
            "time": int(
                anchor_time.astimezone(timezone.utc).timestamp()
            ),
        }

        try:
            response = await self.client.get(
                self.KLINE_ENDPOINT,
                params=params,
            )

            response.raise_for_status()

        except httpx.TimeoutException as exc:
            raise LBankHTTPError(
                "LBank REST request timed out"
            ) from exc

        except httpx.HTTPStatusError as exc:
            raise LBankHTTPError(
                f"LBank returned HTTP {exc.response.status_code}"
            ) from exc

        except httpx.RequestError as exc:
            raise LBankHTTPError(
                f"Could not connect to LBank: {exc}"
            ) from exc

        try:
            payload = response.json()
        except ValueError as exc:
            raise LBankAPIError(
                "LBank returned invalid JSON"
            ) from exc

        self._validate_response(payload)

        return payload

    async def fetch_kline_page(
            self,
            *,
            symbol: str,
            timeframe: Timeframe,
            anchor_time: datetime,
            size: int = MAX_PAGE_SIZE,
    ) -> list[Candle]:

        timeframe = Timeframe(timeframe)

        payload = await self._request_kline_payload(
            symbol=symbol,
            timeframe=timeframe,
            anchor_time=anchor_time,
            size=size,
        )

        try:
            return rest_response_to_candles(
                response=payload,
                symbol=symbol,
                timeframe=timeframe,
            )

        except LBankMappingError as exc:
            raise LBankAPIError(
                f"Could not parse LBank candles: {exc}"
            ) from exc

    async def fetch_historical_candles(
            self,
            *,
            symbol: str,
            timeframe: Timeframe,
            limit: int,
            start_time: datetime | None = None,
            end_time: datetime | None = None,
    ) -> list[Candle]:
        """
        Fetch candles in ascending order, including the current candle if available.
        Without a start time, request the window ending at end_time or now.
        """

        if (
                isinstance(limit, bool)
                or not isinstance(limit, int)
                or limit <= 0
        ):
            raise ValueError("limit must be a positive integer")

        timeframe = Timeframe(timeframe)

        if (
                start_time is not None
                and start_time.utcoffset() is None
        ):
            raise ValueError(
                "start_time must be timezone-aware"
            )

        if (
                end_time is not None
                and end_time.utcoffset() is None
        ):
            raise ValueError(
                "end_time must be timezone-aware"
            )

        normalized_start = (
            start_time.astimezone(timezone.utc)
            if start_time is not None
            else None
        )

        normalized_end = (
            end_time.astimezone(timezone.utc)
            if end_time is not None
            else None
        )

        if (
                normalized_start is not None
                and normalized_end is not None
                and normalized_start > normalized_end
        ):
            raise ValueError(
                "start_time cannot be after end_time"
            )

        now = datetime.now(timezone.utc)
        end = min(normalized_end, now) if normalized_end is not None else now
        window_size = limit
        if normalized_start is None and normalized_end is None and limit < self.MAX_PAGE_SIZE:
            # Keep one older candle available when the current bucket has no data yet.
            window_size += 1

        if normalized_start is not None:
            cursor = normalized_start
        else:
            # LBank rounds the anchor down to the candle containing it.
            cursor = shift_timeframe_time(
                end,
                timeframe,
                -(window_size - 1),
                calendar_zone=BEIJING_TZ,
            )

        cursor = max(cursor, UNIX_EPOCH)
        candles_by_time: dict[datetime, Candle] = {}

        while cursor <= end and len(candles_by_time) < limit:

            remaining = window_size - len(candles_by_time)

            page_size = min(
                remaining,
                self.MAX_PAGE_SIZE,
            )

            page = await self.fetch_kline_page(
                symbol=symbol,
                timeframe=timeframe,
                anchor_time=cursor,
                size=page_size,
            )

            if not page:
                break

            for candle in page:
                if (
                        normalized_start is not None
                        and candle.open_time < normalized_start
                ):
                    continue

                if (
                        candle.open_time > end
                ):
                    break

                candles_by_time[candle.open_time] = candle

            next_cursor = shift_timeframe_time(
                page[-1].open_time,
                timeframe,
                calendar_zone=BEIJING_TZ,
            )

            if next_cursor <= cursor:
                raise LBankPaginationError("LBank historical pagination did not advance")

            cursor = next_cursor

        candles = sorted(
            candles_by_time.values(),
            key=lambda candle: candle.open_time,
        )
        return candles[-limit:] if normalized_start is None else candles[:limit]

    @staticmethod
    def _validate_response(
            payload: Any,
    ) -> None:

        if not isinstance(payload, dict):
            raise LBankAPIError(
                "LBank response must be a JSON object"
            )

        result = str(payload.get("result", "")).lower()

        if result != "true":
            error_code = payload.get("error_code")
            message = payload.get("msg", "Unknown API error")

            raise LBankAPIError(
                f"LBank API error "
                f"(code={error_code}): {message}"
            )

        if "data" not in payload:
            raise LBankAPIError(
                "LBank response does not contain data"
            )

    async def close(self) -> None:
        """
        Close the HTTP client if this adapter owns it.
        """

        if self._owns_client and not self.client.is_closed:
            await self.client.aclose()

    async def __aenter__(self):
        return self

    async def __aexit__(
            self,
            exc_type,
            exc_value,
            traceback,
    ) -> None:
        await self.close()

    async def iter_historical_candle_pages(
            self,
            *,
            symbol: str,
            timeframe: Timeframe,
            start_time: datetime | None = None,
            end_time: datetime | None = None,
            page_size: int = MAX_PAGE_SIZE,
    ) -> AsyncIterator[HistoricalCandlePage]:
        """
        Stream historical candles page by page.

        Cursor progress is calculated from raw API timestamps,
        not only from valid Domain candles.
        """

        if (
                isinstance(page_size, bool)
                or not isinstance(page_size, int)
                or not self.MIN_PAGE_SIZE <= page_size <= self.MAX_PAGE_SIZE
        ):
            raise ValueError(
                f"page_size must be between "
                f"{self.MIN_PAGE_SIZE} and {self.MAX_PAGE_SIZE}"
            )

        timeframe = Timeframe(timeframe)

        def normalize_boundary(
                value: datetime | None,
                field_name: str,
        ) -> datetime | None:
            if value is None:
                return None

            if not isinstance(value, datetime):
                raise ValueError(
                    f"{field_name} must be a datetime"
                )

            if value.utcoffset() is None:
                raise ValueError(
                    f"{field_name} must be timezone-aware"
                )

            return value.astimezone(timezone.utc)

        start = normalize_boundary(
            start_time,
            "start_time",
        )

        end = normalize_boundary(
            end_time,
            "end_time",
        )

        if start is None:
            start = UNIX_EPOCH

        if end is None:
            end = datetime.now(timezone.utc)

        if start > end:
            raise ValueError(
                "start_time cannot be after end_time"
            )

        cursor = start
        last_yielded_time: datetime | None = None

        while cursor <= end:

            payload = await self._request_kline_payload(
                symbol=symbol,
                timeframe=timeframe,
                anchor_time=cursor,
                size=page_size,
            )

            rows = payload["data"]

            if not rows:
                break

            # Read timestamps before candle validation.
            # Even invalid OHLCV rows must advance pagination.
            try:
                raw_times = [
                    rest_row_open_time(row)
                    for row in rows
                ]

            except LBankMappingError as exc:
                raise LBankAPIError(
                    f"Invalid raw LBank candle timestamps: {exc}"
                ) from exc

            latest_raw_time = max(raw_times)

            next_cursor = shift_timeframe_time(
                latest_raw_time,
                timeframe,
                calendar_zone=BEIJING_TZ,
            )

            if next_cursor <= cursor:
                raise LBankPaginationError(
                    "LBank pagination did not advance: "
                    f"cursor={cursor.isoformat()}, "
                    f"latest={latest_raw_time.isoformat()}"
                )

            try:
                candles = rest_response_to_candles(
                    response=payload,
                    symbol=symbol,
                    timeframe=timeframe,
                )

            except LBankMappingError as exc:
                raise LBankAPIError(
                    f"Could not process historical page: {exc}"
                ) from exc

            valid_page: list[Candle] = []

            for candle in candles:

                if candle.open_time < start:
                    continue

                if candle.open_time > end:
                    continue

                if (
                        last_yielded_time is not None
                        and candle.open_time <= last_yielded_time
                ):
                    continue

                valid_page.append(candle)

            if valid_page:
                last_yielded_time = valid_page[-1].open_time

            yield HistoricalCandlePage(
                candles=tuple(valid_page),
                next_cursor=next_cursor,
                last_candle_time=(
                    valid_page[-1].open_time
                    if valid_page
                    else None
                ),
            )

            if latest_raw_time >= end:
                break

            cursor = next_cursor
