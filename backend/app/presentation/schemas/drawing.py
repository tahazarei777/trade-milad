from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
)


class DrawingCreateRequest(BaseModel):

    model_config = ConfigDict(
        extra="forbid",
    )

    exchange: str = Field(
        default="lbank",
        min_length=1,
        max_length=32,
    )

    symbol: str = Field(
        min_length=3,
        max_length=64,
    )

    timeframe: str = Field(
        min_length=1,
        max_length=16,
    )

    tool_id: str = Field(
        min_length=1,
        max_length=64,
        pattern=r"^[a-z0-9][a-z0-9._-]{0,63}$",
    )

    geometry: dict[str, Any]

    style: dict[str, Any] = Field(
        default_factory=dict,
    )

    is_visible: bool = True

    is_locked: bool = False

    z_index: int = Field(
        default=0,
        ge=0,
    )


class DrawingUpdateRequest(BaseModel):

    model_config = ConfigDict(
        extra="forbid",
    )

    geometry: dict[str, Any] | None = None

    style: dict[str, Any] | None = None

    is_visible: bool | None = None

    is_locked: bool | None = None

    z_index: int | None = Field(
        default=None,
        ge=0,
    )

    @model_validator(mode="after")
    def validate_update(self):
        if all(
            value is None
            for value in self.model_dump().values()
        ):
            raise ValueError(
                "At least one field must be provided"
            )

        return self


class DrawingResponse(BaseModel):

    id: UUID

    exchange: str
    symbol: str
    timeframe: str

    tool_id: str

    geometry: dict[str, Any]
    style: dict[str, Any]

    is_visible: bool
    is_locked: bool

    z_index: int

    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, drawing):
        return cls(
            id=drawing.id,
            exchange=drawing.exchange,
            symbol=drawing.symbol,
            timeframe=drawing.timeframe.value,
            tool_id=drawing.tool_id,
            geometry=drawing.geometry,
            style=drawing.style,
            is_visible=drawing.is_visible,
            is_locked=drawing.is_locked,
            z_index=drawing.z_index,
            created_at=drawing.created_at,
            updated_at=drawing.updated_at,
        )


class DrawingListResponse(BaseModel):

    exchange: str
    symbol: str
    timeframe: str

    drawings: list[DrawingResponse]