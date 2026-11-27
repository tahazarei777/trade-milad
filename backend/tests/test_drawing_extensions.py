import pytest

from app.domain.entities.drawing import (
    Drawing,
    DrawingLockedError,
)


def create_drawing(
    tool_id: str = "trend_line",
    geometry: dict | None = None,
    **kwargs,
) -> Drawing:

    if geometry is None:
        geometry = {
            "points": [
                {
                    "time": 1795795920,
                    "price": "60000",
                },
                {
                    "time": 1795800000,
                    "price": "62000",
                },
            ],
        }

    return Drawing(
        exchange="lbank",
        symbol="BTC/USDT",
        timeframe="1m",
        tool_id=tool_id,
        geometry=geometry,
        **kwargs,
    )


def test_unknown_extension_tool_is_accepted():
    drawing = create_drawing(
        tool_id="elliott_wave_impulse",
    )

    assert drawing.tool_id == "elliott_wave_impulse"


def test_custom_geometry_is_preserved():
    geometry = {
        "points": [
            {"time": 1000, "price": "100"},
            {"time": 2000, "price": "200"},
        ],
        "extension_data": {
            "wave_count": 5,
            "labels": ["1", "2", "3", "4", "5"],
        },
    }

    drawing = create_drawing(
        tool_id="custom_wave",
        geometry=geometry,
    )

    assert drawing.geometry == geometry


def test_invalid_extension_id_is_rejected():
    with pytest.raises(ValueError):
        create_drawing(
            tool_id="Invalid Tool!",
        )


def test_locked_drawing_cannot_be_modified():
    drawing = create_drawing(
        is_locked=True,
    )

    with pytest.raises(DrawingLockedError):
        drawing.update(
            geometry={"points": []},
        )


def test_locked_drawing_can_be_unlocked_and_updated():
    drawing = create_drawing(
        is_locked=True,
    )

    new_geometry = {
        "price": "61000",
    }

    drawing.update(
        is_locked=False,
        geometry=new_geometry,
    )

    assert not drawing.is_locked
    assert drawing.geometry == new_geometry


def test_drawings_are_independent():
    first = create_drawing()
    second = create_drawing()

    assert first.id != second.id