
from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

import pytest

from app.domain.entities.candle import Candle
from app.domain.entities.chart import Chart
from app.domain.entities.drawing import Drawing, DrawingType
from app.domain.value_objects.timeframe import Timeframe


def test_create_candle():
    candle = Candle(
        exchange="lbank",
        symbol="btc_usdt",
        timeframe=Timeframe.ONE_MINUTE,
        open_time=datetime.now(timezone.utc),
        open=Decimal("60651.49"),
        high=Decimal("60700"),
        low=Decimal("60600"),
        close=Decimal("60680"),
        volume=Decimal("0.5"),
        trade_count=10,
    )

    assert candle.symbol == "BTC/USDT"
    assert candle.timeframe == Timeframe.ONE_MINUTE
    assert candle.close == Decimal("60680")


def test_invalid_candle():
    with pytest.raises(ValueError):
        Candle(
            exchange="lbank",
            symbol="btc_usdt",
            timeframe=Timeframe.ONE_MINUTE,
            open_time=datetime.now(timezone.utc),
            open=Decimal("100"),
            high=Decimal("90"),
            low=Decimal("80"),
            close=Decimal("95"),
            volume=Decimal("1"),
        )


def test_create_chart():
    chart = Chart(
        name="Bitcoin 1m",
        exchange="lbank",
        symbol="btc_usdt",
        timeframe=Timeframe.ONE_MINUTE,
    )

    assert chart.symbol == "BTC/USDT"
    assert chart.id is not None


def test_create_horizontal_line():
    chart_id = uuid4()

    drawing = Drawing(
        chart_id=chart_id,
        tool_type=DrawingType.HORIZONTAL_LINE,
        geometry={
            "price": "60000",
        },
        style={
            "color": "#ff0000",
        },
    )

    assert drawing.geometry["price"] == "60000"
    assert drawing.chart_id == chart_id


def test_locked_drawing_cannot_be_updated():
    drawing = Drawing(
        chart_id=uuid4(),
        tool_type=DrawingType.HORIZONTAL_LINE,
        geometry={
            "price": "60000",
        },
        is_locked=True,
    )

    with pytest.raises(ValueError):
        drawing.update(
            geometry={"price": "61000"}
        )
