import re
from typing import Any

from asgiref.sync import sync_to_async
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from fastapi import APIRouter, Header, HTTPException, Path

from app.domain.entities.drawing import normalize_json_object
from app.domain.value_objects.drawing_settings import DRAWING_SETTINGS_PREFIX, validate_drawing_tool_defaults
from app.infrastructure.persistence.django_app.models.chart_setting import ChartSetting
from app.presentation.schemas.chart_setting import (
    ChartSettingResponse,
    ChartSettingUpdateRequest,
    ChartSettingsListResponse,
)

router = APIRouter(prefix="/api/chart-settings", tags=["chart-settings"])

SETTING_KEY_PATTERN = re.compile(r"^[a-z0-9][a-z0-9:._/-]{0,127}$")
MAX_SETTINGS_BYTES = 256 * 1024


def _serialize(item: ChartSetting) -> dict[str, Any]:
    return {
        "setting_key": item.setting_key,
        "schema_version": item.schema_version,
        "settings": item.settings,
        "updated_at": item.updated_at,
    }


def _list_settings_sync() -> list[dict[str, Any]]:
    return [_serialize(item) for item in ChartSetting.objects.all().order_by("setting_key")]


@sync_to_async(thread_sensitive=True)
def _get_setting_sync(setting_key: str) -> dict[str, Any] | None:
    item = ChartSetting.objects.filter(setting_key=setting_key).first()
    return _serialize(item) if item is not None else None


@sync_to_async(thread_sensitive=True)
def _upsert_setting_sync(
    setting_key: str,
    schema_version: int,
    settings: dict[str, Any],
    if_match: str | None,
    if_none_match: str | None,
) -> dict[str, Any]:
    fields = {"schema_version": schema_version, "settings": settings}
    if if_none_match == "*":
        item, created = ChartSetting.objects.get_or_create(setting_key=setting_key, defaults=fields)
        if not created:
            raise HTTPException(status_code=412, detail="Setting already exists")
        return _serialize(item)
    if if_match is not None:
        try:
            version = parse_datetime(if_match.strip('"'))
        except ValueError:
            version = None
        if version is None or version.tzinfo is None:
            raise HTTPException(status_code=400, detail="Invalid setting revision")
        with transaction.atomic():
            updated = ChartSetting.objects.filter(setting_key=setting_key, updated_at=version).update(
                **fields, updated_at=timezone.now(),
            )
            if not updated:
                raise HTTPException(status_code=412, detail="Setting has changed")
            return _serialize(ChartSetting.objects.get(setting_key=setting_key))
    with transaction.atomic():
        item, _ = ChartSetting.objects.update_or_create(
            setting_key=setting_key,
            defaults=fields,
        )
    return _serialize(item)


@router.get("", response_model=ChartSettingsListResponse)
async def list_chart_settings():
    rows = await sync_to_async(_list_settings_sync, thread_sensitive=True)()
    return {"settings": rows}


@router.get("/{setting_key}", response_model=ChartSettingResponse)
async def get_chart_setting(
    setting_key: str = Path(..., min_length=1, max_length=128),
):
    key = setting_key.strip().lower()
    if not SETTING_KEY_PATTERN.fullmatch(key):
        raise HTTPException(status_code=422, detail="Invalid setting_key")
    item = await _get_setting_sync(key)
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

    row = await _upsert_setting_sync(key, payload.schema_version, settings, if_match, if_none_match)
    return ChartSettingResponse(**row)
