import re
from fastapi import APIRouter, Header, HTTPException, Path

from app.domain.entities.drawing import normalize_json_object
from app.domain.value_objects.drawing_settings import DRAWING_SETTINGS_PREFIX, validate_drawing_tool_defaults
from app.presentation.api._settings_store import get_setting, list_settings, put_setting
from app.presentation.schemas.chart_setting import (
    ChartSettingResponse,
    ChartSettingUpdateRequest,
    ChartSettingsListResponse,
)

router = APIRouter(prefix="/api/chart-settings", tags=["chart-settings"])

SETTING_KEY_PATTERN = re.compile(r"^[a-z0-9][a-z0-9:._/-]{0,127}$")
MAX_SETTINGS_BYTES = 256 * 1024


@router.get("", response_model=ChartSettingsListResponse)
async def list_chart_settings():
    rows = await list_settings()
    return {"settings": rows}


@router.get("/{setting_key}", response_model=ChartSettingResponse)
async def get_chart_setting(
    setting_key: str = Path(..., min_length=1, max_length=128),
):
    key = setting_key.strip().lower()
    if not SETTING_KEY_PATTERN.fullmatch(key):
        raise HTTPException(status_code=422, detail="Invalid setting_key")
    item = await get_setting(key)
    if item is None:
        raise HTTPException(status_code=404, detail="Chart setting not found")
    return ChartSettingResponse(**item)


@router.put("/{setting_key}", response_model=ChartSettingResponse)
async def update_chart_setting(
    payload: ChartSettingUpdateRequest,
    if_match: str | None = Header(default=None),
    if_none_match: str | None = Header(default=None),
    setting_key: str = Path(..., min_length=1, max_length=128),
):
    key = setting_key.strip().lower()
    if not SETTING_KEY_PATTERN.fullmatch(key):
        raise HTTPException(status_code=422, detail="Invalid setting_key")
    try:
        settings = normalize_json_object(
            payload.settings,
            field_name="settings",
            max_bytes=MAX_SETTINGS_BYTES,
        )
        if key.startswith(DRAWING_SETTINGS_PREFIX):
            validate_drawing_tool_defaults(key.removeprefix(DRAWING_SETTINGS_PREFIX), settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    row = await put_setting(key, settings, payload.schema_version, if_match, if_none_match)
    return ChartSettingResponse(**row)
