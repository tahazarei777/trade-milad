from __future__ import annotations

import os
from typing import Any

import httpx

BASE_URL = "https://api.blockmetric.io/v1"
TIMEOUT = httpx.Timeout(12.0, connect=5.0)


class BlockmetricError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


async def fetch_liquidation_heatmap(
    coin: str,
    *,
    timeframe: str = "15m",
    hours: int = 24,
    clusters: int = 8,
) -> dict[str, Any]:
    """Fetch measured liquidation levels from Blockmetric's documented API."""
    api_key = os.getenv("BLOCKMETRIC_API_KEY", "").strip()
    headers = (
        {"Authorization": f"Bearer {api_key}"}
        if api_key
        else {"X-Blockmetric-Access": "public"}
    )
    params = {
        "tf": timeframe,
        "hours": hours,
        "clusters": clusters,
    }

    try:
        async with httpx.AsyncClient(
            base_url=BASE_URL,
            timeout=TIMEOUT,
            headers=headers,
        ) as client:
            response = await client.get(
                f"/heatmap/{coin.upper()}",
                params=params,
            )
    except httpx.TimeoutException as exc:
        raise BlockmetricError("Blockmetric request timed out", 504) from exc
    except httpx.HTTPError as exc:
        raise BlockmetricError("Could not connect to Blockmetric", 502) from exc

    if response.status_code == 429:
        raise BlockmetricError(
            "Blockmetric rate limit reached; retry shortly",
            429,
        )
    if response.status_code in (401, 403):
        try:
            detail = response.json().get("error", {}).get("message")
        except (ValueError, AttributeError):
            detail = None
        raise BlockmetricError(
            detail or "Blockmetric rejected the request or plan",
            response.status_code,
        )
    if response.status_code >= 500:
        raise BlockmetricError("Blockmetric service is temporarily unavailable", 502)
    if response.status_code >= 400:
        try:
            detail = response.json().get("error", {}).get("message")
        except (ValueError, AttributeError):
            detail = None
        raise BlockmetricError(detail or "Invalid Blockmetric request", 400)

    try:
        payload = response.json()
    except ValueError as exc:
        raise BlockmetricError("Blockmetric returned invalid JSON", 502) from exc

    if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
        raise BlockmetricError("Unexpected Blockmetric response format", 502)

    return payload
