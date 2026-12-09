import re
from fastapi import APIRouter, HTTPException, Path

from app.domain.entities.drawing import normalize_json_object
from app.domain.value_objects.drawing_settings import DRAWING_SETTINGS_PREFIX, validate_drawing_tool_defaults
from app.presentation.api._settings_store import list_settings, put_setting
from app.presentation.schemas.drawing_tool_setting import (
    DrawingToolSettingResponse,
    DrawingToolSettingUpdateRequest,
    DrawingToolSettingsListResponse,
)

router = APIRouter(
    prefix="/api/drawing-tool-settings",
    tags=["drawing-tool-settings"],
)

TOOL_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
MAX_SETTINGS_BYTES = 64 * 1024


@router.get("", response_model=DrawingToolSettingsListResponse)
async def list_drawing_tool_settings():
    settings = [
        {"tool_id": row["setting_key"].removeprefix(DRAWING_SETTINGS_PREFIX),
         "settings": row["settings"], "updated_at": row["updated_at"]}
        for row in await list_settings(DRAWING_SETTINGS_PREFIX)
    ]
    return {"settings": settings}


@router.put("/{tool_id}", response_model=DrawingToolSettingResponse)
async def update_drawing_tool_settings(
    payload: DrawingToolSettingUpdateRequest,
    tool_id: str = Path(..., min_length=1, max_length=64),
):
    normalized_tool_id = tool_id.strip().lower()
    if not TOOL_ID_PATTERN.fullmatch(normalized_tool_id):
        raise HTTPException(status_code=422, detail="Invalid tool_id")

    try:
        settings = normalize_json_object(
            payload.settings,
            field_name="settings",
            max_bytes=MAX_SETTINGS_BYTES,
        )
        validate_drawing_tool_defaults(normalized_tool_id, settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    row = await put_setting(DRAWING_SETTINGS_PREFIX + normalized_tool_id, settings)
    result = {"tool_id": normalized_tool_id, "settings": row["settings"], "updated_at": row["updated_at"]}
    return DrawingToolSettingResponse(**result)
