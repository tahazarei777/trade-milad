import math
from typing import Any


DRAWING_SETTINGS_PREFIX = "drawing-tools:"
POSITION_TOOLS = {"long_position", "short_position"}
POSITION_RISK_LIMITS = {"accountSize": 1e12, "riskPercent": 100, "leverage": 1e6, "lotSize": 1e9}
DRAWING_POINT_COUNTS = {
    tool_id: count
    for count, tools in (
        (1, "horizontal_line horizontal_ray vertical_line cross_line arrow_mark_up arrow_mark_down price_label "
            "flag_mark text pin comment signpost font_icon table image anchored_vwap anchored_volume_profile"),
        (2, "trend_line ray extended_line info_line trend_angle arrow arrow_marker gann_fan gann_box "
            "fib_time_zone fib_circles fib_speed_resistance_fan fib_speed_resistance_arcs fib_spiral "
            "gann_square_fixed gann_square cyclic_lines sine_line time_cycles fib_retracement rectangle circle "
            "price_range date_range date_and_price_range position_forecast bar_pattern ghost_feed polyline path "
            "brush highlighter note price_note callout regression_trend fixed_range_volume_profile "
            "long_position short_position"),
        (3, "trend_based_fib_time sector fib_wedge pitchfan ellipse triangle parallel_channel pitchfork "
            "trend_based_fib_extension disjoint_channel flat_top_bottom schiff_pitchfork modified_schiff_pitchfork "
            "inside_pitchfork fib_channel rotated_rectangle curve arc"),
        (4, "double_curve abcd_pattern triangle_pattern elliott_correction elliott_double_combo"),
        (5, "xabcd_pattern cypher_pattern"),
        (6, "elliott_impulse elliott_triangle elliott_triple_combo"),
        (7, "head_and_shoulders three_drives_pattern"),
    )
    for tool_id in tools.split()
}
TOOL_ALIASES = {"line": "trend_line", "segment": "trend_line", "measure": "price_range",
                "date_price_range": "date_and_price_range"}


def _is_number(value: Any) -> bool:
    return type(value) in (int, float) and -math.inf < value < math.inf


def validate_drawing_geometry(tool_id: str, geometry: dict[str, Any]) -> None:
    tool_id = tool_id.replace("-", "_")
    tool_id = TOOL_ALIASES.get(tool_id, tool_id)
    minimum = DRAWING_POINT_COUNTS.get(tool_id)
    if minimum is None and geometry.get("version") != 1 and "points" not in geometry:
        return  # Extension tools can supply their own geometry format.

    points = geometry.get("points")
    if not isinstance(points, list) or not points:
        raise ValueError("geometry.points must be a nonempty array")
    is_position = tool_id in POSITION_TOOLS
    if is_position and len(points) != 2:
        raise ValueError("Position drawings require two points")
    extra_points = geometry.get("legacyExtraPoints", [])
    if not isinstance(extra_points, list):
        raise ValueError("geometry.legacyExtraPoints must be an array")
    if minimum is not None and len(points) + len(extra_points) < minimum:
        raise ValueError(f"{tool_id} requires at least {minimum} points")
    for key, anchors in (("points", points), ("legacyExtraPoints", extra_points)):
        for index, point in enumerate(anchors):
            path = f"geometry.{key}[{index}]"
            if not isinstance(point, dict):
                raise ValueError(f"{path} must be an object")
            time, price = point.get("time"), point.get("price")
            if not _is_number(time) or abs(time) > 8.64e12:
                raise ValueError(f"{path}.time must be a UTC timestamp in seconds")
            if not _is_number(price):
                raise ValueError(f"{path}.price must be a finite number")
            if is_position and key == "points" and price <= 0:
                raise ValueError(f"{path}.price must be greater than zero")


def validate_drawing_style(tool_id: str, style: dict[str, Any], previous: dict[str, Any]) -> None:
    if tool_id.replace("-", "_") not in POSITION_TOOLS:
        return
    for key in ("stopLevel", "profitLevel", *POSITION_RISK_LIMITS):
        if key in style and (key not in previous or style[key] != previous[key] or type(style[key]) is not type(previous[key])):
            _validate_positive(style[key], f"style.{key}", POSITION_RISK_LIMITS.get(key, math.inf))


def _validate_positive(value: Any, path: str, maximum: float) -> None:
    if not _is_number(value) or not 0 < value <= maximum:
        limit = f" and at most {maximum:g}" if math.isfinite(maximum) else ""
        raise ValueError(f"{path} must be greater than zero{limit}")


def validate_drawing_tool_defaults(tool_id: str, settings: dict[str, Any]) -> None:
    if "style" in settings and not isinstance(settings["style"], dict):
        raise ValueError("settings.style must be an object")
    for key in ("text", "name"):
        if key in settings and not isinstance(settings[key], str):
            raise ValueError(f"settings.{key} must be a string")

    tool_id = tool_id.replace("-", "_")
    if tool_id not in POSITION_TOOLS or "position" not in settings:
        return
    position = settings["position"]
    if not isinstance(position, dict):
        raise ValueError("settings.position must be an object")
    for key, maximum in {**POSITION_RISK_LIMITS, "stopPercent": 100000, "targetPercent": 100000}.items():
        if key in position:
            _validate_positive(position[key], f"settings.position.{key}", maximum)
    below_entry = "stopPercent" if tool_id == "long_position" else "targetPercent"
    if position.get(below_entry, 0) >= 100:
        raise ValueError(f"settings.position.{below_entry} must be less than 100")
    for key in ("stopTransparency", "targetTransparency"):
        if key in position and (not _is_number(position[key]) or not 0 <= position[key] <= 100):
            raise ValueError(f"settings.position.{key} must be between 0 and 100")
    for key, expected_type in (("stopColor", str), ("targetColor", str), ("showStats", bool), ("compactStats", bool)):
        if key in position and not isinstance(position[key], expected_type):
            raise ValueError(f"settings.position.{key} must be a {expected_type.__name__}")
