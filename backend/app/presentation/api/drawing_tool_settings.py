import re
from typing import Any

from asgiref.sync import sync_to_async
from django.db import transaction
from fastapi import APIRouter, HTTPException, Path

from app.domain.entities.drawing import normalize_json_object
from app.domain.value_objects.drawing_settings import DRAWING_SETTINGS_PREFIX, validate_drawing_tool_defaults
from app.infrastructure.persistence.django_app.models.chart_setting import ChartSetting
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


def _list_settings_sync() -> list[dict[str, Any]]:
    return [
        {
            "tool_id": item.setting_key.removeprefix(DRAWING_SETTINGS_PREFIX),
            "settings": item.settings,
            "updated_at": item.updated_at,
        }
        for item in ChartSetting.objects.filter(setting_key__startswith=DRAWING_SETTINGS_PREFIX).order_by("setting_key")
    ]


@sync_to_async(thread_sensitive=True)
def _upsert_setting_sync(tool_id: str, settings: dict[str, Any]) -> dict[str, Any]:
    with transaction.atomic():
        item, _ = ChartSetting.objects.update_or_create(
            setting_key=DRAWING_SETTINGS_PREFIX + tool_id,
            defaults={"settings": settings},
        )

    return {
        "tool_id": tool_id,
        "settings": item.settings,
        "updated_at": item.updated_at,
    }


@router.get("", response_model=DrawingToolSettingsListResponse)
async def list_drawing_tool_settings():
    settings = await sync_to_async(
        _list_settings_sync,
        thread_sensitive=True,
    )()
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

    result = await _upsert_setting_sync(normalized_tool_id, settings)
    return DrawingToolSettingResponse(**result)
