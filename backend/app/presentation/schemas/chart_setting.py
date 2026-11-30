from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ChartSettingUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: int = Field(default=1, ge=1)
    settings: dict[str, Any] = Field(default_factory=dict)


class ChartSettingResponse(BaseModel):
    setting_key: str
    schema_version: int
    settings: dict[str, Any]
    updated_at: datetime


class ChartSettingsListResponse(BaseModel):
    settings: list[ChartSettingResponse]
