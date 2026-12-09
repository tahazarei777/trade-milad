from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.infrastructure.persistence.models import ChartSetting
from app.infrastructure.persistence.models import Drawing


@pytest.mark.parametrize(
    ("tool_id", "count"),
    [("horizontal_line", 1), ("triangle", 3), ("path", 5), ("long_position", 2), ("short_position", 2)],
)
def test_drawing_coordinates_round_trip_across_timeframes(tool_id, count):
    symbol = f"TEST{uuid4().hex.upper()}/USDT"
    points = [{"time": 1_765_000_000 + i * 60, "price": 100} for i in range(count)]
    geometry = {"version": 1, "points": points, "name": "قبل"}
    style = {"color": "#089981", "width": 2}
    if tool_id.endswith("_position"):
        style.update(stopLevel=3, profitLevel=7, riskPercent=2)

    try:
        with TestClient(app) as client:
            created = client.post("/api/drawings", json={
                "symbol": symbol, "timeframe": "1m", "tool_id": tool_id, "geometry": geometry, "style": style,
            })
            assert created.status_code == 201
            assert created.json()["geometry"] == geometry
            assert created.json()["timeframe"] == "*"
            endpoint = f'/api/drawings/{created.json()["id"]}'

            invalid = {"version": 1, "points": [{**points[0], "time": False}, *points[1:]]}
            assert client.patch(endpoint, json={"geometry": invalid}).status_code == 422
            if count > 1:
                incomplete = {"version": 1, "points": points[:1]}
                assert client.patch(endpoint, json={"geometry": incomplete}).status_code == 422

            moved = {"version": 1, "points": [
                {"time": point["time"] + 900.25, "price": point["price"] + 25} for point in points
            ]}
            saved = client.patch(endpoint, json={"geometry": moved})
            assert saved.status_code == 200
            assert saved.json()["geometry"] == moved
            assert saved.json()["style"] == style

            assert client.patch(endpoint, json={"is_locked": True}).json()["is_locked"]
            assert client.patch(endpoint, json={"geometry": geometry}).status_code == 409
            assert client.patch(endpoint, json={"is_visible": False}).status_code == 200

            loaded = client.get("/api/drawings", params={"symbol": symbol, "timeframe": "5m"})
            assert loaded.json()["drawings"][0]["geometry"] == moved
            assert not loaded.json()["drawings"][0]["is_visible"]
    finally:
        Drawing.delete().where(Drawing.symbol == symbol).run_sync()


@pytest.mark.parametrize(("tool_id", "position", "invalid"), [
    ("test_drawing_extension", {}, {"style": []}),
    ("long_position", {"stopPercent": 2, "targetPercent": 120}, {"position": {"stopPercent": 100}}),
    ("short_position", {"stopPercent": 120, "targetPercent": 2}, {"position": {"targetPercent": 100}}),
])
def test_drawing_defaults_validate_on_both_routes(tool_id, position, invalid):
    key = f"drawing-tools:{tool_id}"
    settings = {"style": {"color": "#089981", "extensionField": True}, "name": "پیش‌فرض", "position": position}
    original = ChartSetting.objects().where(ChartSetting.setting_key == key).first().run_sync()
    try:
        with TestClient(app) as client:
            chart_url = f"/api/chart-settings/{key}"
            legacy_url = f"/api/drawing-tool-settings/{tool_id}"
            assert client.put(chart_url, json={"settings": settings}).status_code == 200
            for url in (chart_url, legacy_url):
                assert client.put(url, json={"settings": invalid}).status_code == 422
            assert client.get(chart_url).json()["settings"] == settings
            settings["style"]["width"] = 3
            assert client.put(legacy_url, json={"settings": settings}).status_code == 200
            assert client.get(chart_url).json()["settings"] == settings
    finally:
        rows = ChartSetting.objects().where(ChartSetting.setting_key == key)
        if original is None:
            ChartSetting.delete().where(ChartSetting.setting_key == key).run_sync()
        else:
            ChartSetting.update({ChartSetting.settings: original.settings,
                                 ChartSetting.schema_version: original.schema_version,
                                 ChartSetting.updated_at: original.updated_at}).where(
                ChartSetting.setting_key == key).run_sync()
