import pytest
from pydantic import ValidationError

from app.presentation.schemas.chart_setting import ChartSettingUpdateRequest


def test_chart_setting_request_accepts_versioned_json_document():
    request = ChartSettingUpdateRequest(
        schema_version=2,
        settings={
            "theme": {"background": "#10141c"},
            "indicators": [{"id": "rsi", "inputs": {"length": 14}}],
        },
    )

    assert request.schema_version == 2
    assert request.settings["theme"]["background"] == "#10141c"


def test_chart_setting_request_rejects_unknown_top_level_fields():
    with pytest.raises(ValidationError):
        ChartSettingUpdateRequest(
            schema_version=1,
            settings={},
            owner_id="must-not-be-client-controlled",
        )


def test_chart_setting_request_requires_positive_schema_version():
    with pytest.raises(ValidationError):
        ChartSettingUpdateRequest(schema_version=0, settings={})
