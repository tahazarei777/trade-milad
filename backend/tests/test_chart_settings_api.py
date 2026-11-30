from fastapi.testclient import TestClient

from app.main import app
from app.infrastructure.persistence.django_app.models.chart_setting import ChartSetting


def test_chart_settings_api_round_trip():
    key = "test:settings-round-trip"
    document = {
        "theme": {"background": "#10141c"},
        "indicators": [{"id": "rsi", "inputs": {"length": 14}}],
    }

    try:
        with TestClient(app) as client:
            saved = client.put(
                f"/api/chart-settings/{key}",
                json={"schema_version": 2, "settings": document},
            )
            assert saved.status_code == 200
            assert saved.json()["schema_version"] == 2
            assert saved.json()["settings"] == document

            loaded = client.get(f"/api/chart-settings/{key}")
            assert loaded.status_code == 200
            assert loaded.json()["settings"] == document

            listed = client.get("/api/chart-settings")
            assert listed.status_code == 200
            assert any(row["setting_key"] == key for row in listed.json()["settings"])
    finally:
        ChartSetting.objects.filter(setting_key=key).delete()


def test_chart_settings_api_rejects_invalid_key():
    with TestClient(app) as client:
        response = client.put(
            "/api/chart-settings/INVALID KEY",
            json={"schema_version": 1, "settings": {}},
        )

    assert response.status_code == 422
