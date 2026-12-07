from copy import deepcopy
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
import json
import math
import re
from typing import Any
from uuid import UUID, uuid4

from app.domain.value_objects.drawing_settings import validate_drawing_geometry, validate_drawing_style
from app.domain.value_objects.timeframe import Timeframe

MAX_GEOMETRY_BYTES = 64 * 1024
MAX_STYLE_BYTES = 32 * 1024
MAX_JSON_DEPTH = 16
TOOL_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
EXCHANGE_PATTERN = re.compile(r"^[a-z0-9_-]{1,32}$")
SYMBOL_PATTERN = re.compile(r"^[A-Z0-9][A-Z0-9._-]*/[A-Z0-9][A-Z0-9._-]*$")
SYMBOL_SCOPE = "*"


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class DrawingType(str, Enum):
    HORIZONTAL_LINE = "horizontal_line"
    TREND_LINE = "trend_line"
    RECTANGLE = "rectangle"
    FIBONACCI = "fibonacci"
    TEXT = "text"
    ARROW = "arrow"


class DrawingLockedError(ValueError):
    """Raised when a locked drawing is modified."""


class DrawingConflictError(ValueError):
    """Raised when a drawing keeps changing while an update is retried."""


def _validate_json_value(value: Any, depth: int = 0) -> None:
    if depth > MAX_JSON_DEPTH:
        raise ValueError("Drawing JSON is too deeply nested")
    if value is None or isinstance(value, (str, bool, int)):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Drawing JSON cannot contain NaN or Infinity")
        return
    if isinstance(value, list):
        for item in value:
            _validate_json_value(item, depth + 1)
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                raise ValueError("Drawing JSON object keys must be strings")
            _validate_json_value(item, depth + 1)
        return
    raise ValueError(f"Unsupported drawing JSON value: {type(value).__name__}")


def normalize_json_object(value: dict[str, Any], *, field_name: str, max_bytes: int) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError(f"{field_name} must be an object")
    _validate_json_value(value)
    try:
        serialized = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid {field_name} JSON") from exc
    if len(serialized.encode("utf-8")) > max_bytes:
        raise ValueError(f"{field_name} exceeds the allowed size")
    return deepcopy(value)


@dataclass(slots=True)
class Drawing:
    geometry: dict[str, Any]
    tool_id: str | None = None
    exchange: str = "lbank"
    symbol: str = "BTC/USDT"
    # '*' means the drawing belongs to the symbol, not a specific timeframe.
    timeframe: Timeframe | str = SYMBOL_SCOPE
    id: UUID = field(default_factory=uuid4)
    style: dict[str, Any] = field(default_factory=dict)
    is_visible: bool = True
    is_locked: bool = False
    z_index: int = 0
    created_at: datetime = field(default_factory=utc_now)
    updated_at: datetime = field(default_factory=utc_now)
    chart_id: UUID | None = None
    tool_type: DrawingType | str | None = None

    def __post_init__(self) -> None:
        self._normalize_identity()
        self._validate_id()
        self.geometry = normalize_json_object(self.geometry, field_name="geometry", max_bytes=MAX_GEOMETRY_BYTES)
        self.style = normalize_json_object(self.style, field_name="style", max_bytes=MAX_STYLE_BYTES)
        self._validate_state()
        self._normalize_timestamps()

    @property
    def timeframe_value(self) -> str:
        return self.timeframe.value if isinstance(self.timeframe, Timeframe) else self.timeframe

    def _normalize_identity(self) -> None:
        self.exchange = self.exchange.strip().lower()
        if not EXCHANGE_PATTERN.fullmatch(self.exchange):
            raise ValueError("Invalid exchange")
        self.symbol = self.symbol.strip().upper().replace("_", "/")
        if not SYMBOL_PATTERN.fullmatch(self.symbol):
            raise ValueError("Invalid trading symbol")
        if self.timeframe != SYMBOL_SCOPE and not isinstance(self.timeframe, Timeframe):
            self.timeframe = Timeframe.parse(str(self.timeframe))
        if self.tool_id is None:
            if isinstance(self.tool_type, DrawingType):
                self.tool_id = self.tool_type.value
            elif isinstance(self.tool_type, str):
                self.tool_id = self.tool_type
        if not isinstance(self.tool_id, str):
            raise ValueError("tool_id is required")
        self.tool_id = self.tool_id.strip().lower()
        if not TOOL_ID_PATTERN.fullmatch(self.tool_id):
            raise ValueError("Invalid tool_id")

    def _validate_id(self) -> None:
        if not isinstance(self.id, UUID):
            raise ValueError("Drawing ID must be a UUID")
        if self.chart_id is not None and not isinstance(self.chart_id, UUID):
            raise ValueError("Invalid legacy chart_id")

    def _validate_state(self) -> None:
        if not isinstance(self.is_visible, bool):
            raise ValueError("is_visible must be boolean")
        if not isinstance(self.is_locked, bool):
            raise ValueError("is_locked must be boolean")
        if isinstance(self.z_index, bool) or not isinstance(self.z_index, int) or self.z_index < 0:
            raise ValueError("z_index must be a non-negative integer")

    def _normalize_timestamps(self) -> None:
        for field_name in ("created_at", "updated_at"):
            value = getattr(self, field_name)
            if not isinstance(value, datetime) or value.utcoffset() is None:
                raise ValueError(f"{field_name} must be timezone-aware")
            setattr(self, field_name, value.astimezone(timezone.utc))

    def update(self, *, geometry: dict[str, Any] | None = None, style: dict[str, Any] | None = None,
               is_visible: bool | None = None, is_locked: bool | None = None, z_index: int | None = None) -> None:
        if self.is_locked and is_locked is not False:
            if geometry is not None or style is not None or z_index is not None:
                raise DrawingLockedError("Drawing is locked")
        if geometry is not None:
            geometry = normalize_json_object(geometry, field_name="geometry", max_bytes=MAX_GEOMETRY_BYTES)
            validate_drawing_geometry(self.tool_id, geometry)
        if style is not None:
            style = normalize_json_object(style, field_name="style", max_bytes=MAX_STYLE_BYTES)
            validate_drawing_style(self.tool_id, style, self.style)
        if is_visible is not None and not isinstance(is_visible, bool):
            raise ValueError("is_visible must be boolean")
        if z_index is not None and (type(z_index) is not int or z_index < 0):
            raise ValueError("z_index must be a non-negative integer")
        if is_locked is not None and not isinstance(is_locked, bool):
            raise ValueError("is_locked must be boolean")
        for field_name, value in (("geometry", geometry), ("style", style), ("is_visible", is_visible),
                                  ("z_index", z_index), ("is_locked", is_locked)):
            if value is not None:
                setattr(self, field_name, value)
        self.updated_at = utc_now()
