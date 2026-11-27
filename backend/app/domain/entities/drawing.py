from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Any
from uuid import UUID, uuid4


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class DrawingType(str, Enum):
    HORIZONTAL_LINE = "horizontal_line"
    TREND_LINE = "trend_line"
    RECTANGLE = "rectangle"
    FIBONACCI = "fibonacci"
    TEXT = "text"
    ARROW = "arrow"


def normalize_price(value: Any) -> str:
    try:
        price = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError("Invalid drawing price") from exc

    if not price.is_finite() or price <= 0:
        raise ValueError("Drawing price must be positive and finite")

    return str(price)


def normalize_point(point: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(point, dict):
        raise ValueError("Point must be a dictionary")

    if "time" not in point or "price" not in point:
        raise ValueError("Point requires time and price")

    timestamp = point["time"]

    if (
        isinstance(timestamp, bool)
        or not isinstance(timestamp, int)
        or timestamp <= 0
    ):
        raise ValueError(
            "Point time must be a positive Unix timestamp in seconds"
        )

    return {
        "time": timestamp,
        "price": normalize_price(point["price"]),
    }


def normalize_geometry(
    tool_type: DrawingType,
    geometry: dict[str, Any],
) -> dict[str, Any]:

    geometry = deepcopy(geometry)

    if not isinstance(geometry, dict):
        raise ValueError("Geometry must be a dictionary")

    if tool_type == DrawingType.HORIZONTAL_LINE:
        if "price" not in geometry:
            raise ValueError("Horizontal line requires price")

        geometry["price"] = normalize_price(
            geometry["price"]
        )

    elif tool_type in {
        DrawingType.TREND_LINE,
        DrawingType.RECTANGLE,
        DrawingType.FIBONACCI,
        DrawingType.ARROW,
    }:
        for key in ("start", "end"):
            if key not in geometry:
                raise ValueError(
                    f"{tool_type.value} requires {key}"
                )

            geometry[key] = normalize_point(
                geometry[key]
            )

    elif tool_type == DrawingType.TEXT:
        if "anchor" not in geometry:
            raise ValueError("Text requires an anchor point")

        if "text" not in geometry:
            raise ValueError("Text content is required")

        geometry["anchor"] = normalize_point(
            geometry["anchor"]
        )

        if not isinstance(geometry["text"], str):
            raise ValueError("Text content must be a string")

    return geometry


@dataclass(slots=True)
class Drawing:
    chart_id: UUID
    tool_type: DrawingType
    geometry: dict[str, Any]

    id: UUID = field(default_factory=uuid4)

    style: dict[str, Any] = field(default_factory=dict)

    is_visible: bool = True
    is_locked: bool = False

    z_index: int = 0

    created_at: datetime = field(default_factory=utc_now)
    updated_at: datetime = field(default_factory=utc_now)

    def __post_init__(self) -> None:
        if not isinstance(self.chart_id, UUID):
            raise ValueError("chart_id must be a UUID")

        if not isinstance(self.id, UUID):
            raise ValueError("Drawing ID must be a UUID")

        if not isinstance(self.tool_type, DrawingType):
            self.tool_type = DrawingType(self.tool_type)

        self.geometry = normalize_geometry(
            self.tool_type,
            self.geometry,
        )

        if not isinstance(self.style, dict):
            raise ValueError("Drawing style must be a dictionary")

        self.style = deepcopy(self.style)

        if not isinstance(self.z_index, int) or isinstance(
            self.z_index, bool
        ):
            raise ValueError("z_index must be an integer")

        if not isinstance(self.is_visible, bool):
            raise ValueError("is_visible must be boolean")

        if not isinstance(self.is_locked, bool):
            raise ValueError("is_locked must be boolean")

        self.created_at = self._normalize_datetime(
            self.created_at
        )

        self.updated_at = self._normalize_datetime(
            self.updated_at
        )

    @staticmethod
    def _normalize_datetime(value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("Datetime must be timezone-aware")

        return value.astimezone(timezone.utc)

    def update(
        self,
        geometry: dict[str, Any] | None = None,
        style: dict[str, Any] | None = None,
    ) -> None:

        if self.is_locked:
            raise ValueError("Drawing is locked")

        if geometry is not None:
            self.geometry = normalize_geometry(
                self.tool_type,
                geometry,
            )

        if style is not None:
            if not isinstance(style, dict):
                raise ValueError("Style must be a dictionary")

            self.style = deepcopy(style)

        self.updated_at = utc_now()

    def set_visibility(self, visible: bool) -> None:
        self.is_visible = visible
        self.updated_at = utc_now()

    def set_lock(self, locked: bool) -> None:
        self.is_locked = locked
        self.updated_at = utc_now()
