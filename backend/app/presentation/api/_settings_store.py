"""Shared storage for versioned chart and drawing tool settings."""
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException

from app.infrastructure.persistence.database import DB, decode_datetime, decode_json
from app.infrastructure.persistence.models import ChartSetting


def serialize_setting(item: ChartSetting) -> dict[str, Any]:
    return {
        "setting_key": item.setting_key,
        "schema_version": item.schema_version,
        "settings": decode_json(item.settings),
        "updated_at": decode_datetime(item.updated_at),
    }


async def get_setting(setting_key: str) -> dict[str, Any] | None:
    item = await ChartSetting.objects().where(ChartSetting.setting_key == setting_key).first()
    return serialize_setting(item) if item is not None else None


async def put_setting(
    setting_key: str, settings: dict[str, Any], schema_version: int | None = None,
    if_match: str | None = None, if_none_match: str | None = None,
) -> dict[str, Any]:
    async with DB.transaction():
        item = await ChartSetting.objects().where(ChartSetting.setting_key == setting_key).first()
        if if_none_match == "*" and item is not None:
            raise HTTPException(status_code=412, detail="Setting already exists")
        if if_match is not None:
            try:
                revision = datetime.fromisoformat(if_match.strip('"').replace("Z", "+00:00"))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Invalid setting revision") from exc
            if revision.tzinfo is None:
                raise HTTPException(status_code=400, detail="Invalid setting revision")
            if item is None or decode_datetime(item.updated_at) != revision:
                raise HTTPException(status_code=412, detail="Setting has changed")
        now = datetime.now(timezone.utc)
        if item is None:
            item = ChartSetting(
                setting_key=setting_key, schema_version=schema_version or 1,
                settings=settings, created_at=now, updated_at=now,
            )
        else:
            if schema_version is not None:
                item.schema_version = schema_version
            item.settings = settings
            item.updated_at = now
        await item.save()
        return serialize_setting(item)


async def list_settings(prefix: str | None = None) -> list[dict[str, Any]]:
    query = ChartSetting.objects()
    if prefix is not None:
        query = query.where(ChartSetting.setting_key.like(prefix + "%"))
    return [serialize_setting(item) for item in await query.order_by(ChartSetting.setting_key)]
