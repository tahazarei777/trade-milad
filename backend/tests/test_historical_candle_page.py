
from datetime import datetime, timezone

import pytest

from app.application.dto.historical_candle_page import (
    HistoricalCandlePage,
)
from app.domain.entities.candle import Candle
from app.domain.value_objects.timeframe import Timeframe


def make_candle():
    return Candle(
        exchange="lbank",
        symbol="BTC/USDT",
        timeframe=Timeframe.ONE_MINUTE,
        open_time=datetime(
            2026, 11, 26, 21, 35,
            tzinfo=timezone.utc,
        ),
        open="100",
        high="110",
        low="99",
        close="105",
        volume="1",
    )


def test_create_historical_candle_page():
    candle = make_candle()
    cursor = datetime(
        2026, 11, 26, 21, 36,
        tzinfo=timezone.utc,
    )

    page = HistoricalCandlePage(
        candles=(candle,),
        next_cursor=cursor,
        last_candle_time=candle.open_time,
    )

    assert len(page.candles) == 1
    assert page.next_cursor == cursor
    assert page.last_candle_time == candle.open_time


def test_page_normalizes_timestamp_to_utc():
    candle = make_candle()

    local_time = datetime.fromisoformat(
        "2026-11-27T01:06:00+03:30"
    )

    page = HistoricalCandlePage(
        candles=(candle,),
        next_cursor=local_time,
        last_candle_time=candle.open_time,
    )

    assert page.next_cursor.tzinfo == timezone.utc


def test_page_rejects_naive_cursor():
    candle = make_candle()

    with pytest.raises(ValueError):
        HistoricalCandlePage(
            candles=(candle,),
            next_cursor=datetime(2026, 11, 26),
            last_candle_time=candle.open_time,
        )


def test_empty_page_can_advance_cursor():
    cursor = datetime(
        2026, 11, 26, 21, 36,
        tzinfo=timezone.utc,
    )

    page = HistoricalCandlePage(
        candles=(),
        next_cursor=cursor,
        last_candle_time=None,
    )

    assert page.candles == ()
    assert page.last_candle_time is None
    assert page.next_cursor == cursor
