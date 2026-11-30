from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class DrawingToolSettingUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    settings: dict[str, Any] = Field(default_factory=dict)


class DrawingToolSettingResponse(BaseModel):
    tool_id: str
    settings: dict[str, Any]
    updated_at: datetime


class DrawingToolSettingsListResponse(BaseModel):
    settings: list[DrawingToolSettingResponse]
