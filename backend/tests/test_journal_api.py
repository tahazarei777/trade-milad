from io import BytesIO

from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.main import app
from app.presentation.api.journal import FIELD_SPECS, JOURNAL_SHEET_NAME


def test_excel_import_persists_trades_and_rejects_duplicate():
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = JOURNAL_SHEET_NAME
    sheet.append([header for header, _field, _kind in FIELD_SPECS])
    cells = [None] * len(FIELD_SPECS)
    for field, value in (("symbol", "BTC/USDT"), ("position_type", "long"),
                         ("entry_price", 12.5)):
        cells[next(i for i, (_h, name, _k) in enumerate(FIELD_SPECS) if name == field)] = value
    sheet.append(cells)
    content = BytesIO()
    workbook.save(content)
    upload = {"file": ("sample.xlsx", content.getvalue(),
                       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}

    with TestClient(app) as client:
        first = client.post("/api/journal/import", files=upload)
        assert first.status_code == 200
        assert first.json()["importedRows"] == 1
        assert client.post("/api/journal/import", files=upload).status_code == 409
        listed = client.get("/api/journal/trades")
        assert listed.status_code == 200
        assert listed.json()["trades"][0]["symbol"] == "BTC/USDT"
