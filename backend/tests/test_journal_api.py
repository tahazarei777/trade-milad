import base64
from contextlib import closing
from io import BytesIO
import sqlite3

from fastapi.testclient import TestClient
from openpyxl import Workbook
import pytest

from app.infrastructure.persistence.database import DB, _migrate_database
from app.infrastructure.persistence.models import DrawingToolSetting, JournalImportBatch, JournalTrade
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


def test_unversioned_database_keeps_images_legacy_fields_and_settings(tmp_path, monkeypatch):
    path = tmp_path / "trade.sqlite3"
    monkeypatch.setattr(DB, "path", str(path))
    image = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg=="
    )
    data_url = "data:image/png;base64," + base64.b64encode(image).decode()
    with closing(sqlite3.connect(path)) as db, db:
        for table in (JournalImportBatch, JournalTrade, DrawingToolSetting):
            for ddl in table.create_table().ddl:
                db.execute(ddl)
        db.execute("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        db.execute("INSERT INTO settings VALUES ('local_preference', '\"kept\"')")
        db.execute("INSERT INTO journal_import_batches (id, file_sha256) VALUES (7, 'legacy')")
        db.execute("""
            INSERT INTO journal_trades (id, import_batch_id, source_row_number, symbol, pnl_percent,
                                        entry_image_label, exit_image_label, entry_image_formula)
            VALUES (42, 7, 8, 'LEGACY/USDT', 0.125, ?, 'legacy/exit.png', '=IMAGE(A8)')
        """, (data_url,))
        db.execute("INSERT INTO drawing_tool_settings (tool_id, settings) VALUES ('ray', '{\"width\":2}')")
        assert db.execute("PRAGMA user_version").fetchone() == (0,)
        original = db.execute("SELECT * FROM journal_trades").fetchall()
    with TestClient(app) as client:
        with closing(sqlite3.connect(path)) as db:
            assert db.execute("PRAGMA user_version").fetchone() == (1,)
            assert db.execute("SELECT * FROM journal_trades").fetchall() == original
            assert db.execute("SELECT value FROM settings WHERE key = 'local_preference'").fetchone() == ('"kept"',)
            assert db.execute(
                "SELECT settings FROM chart_settings WHERE setting_key = 'drawing-tools:ray'"
            ).fetchone() == ('{"width":2}',)
        before = client.get("/api/journal/trades").json()["trades"][0]
        assert client.get(before["entryImage"]).content == image
        updated = client.patch("/api/journal/trades/42", json={"mistake": "only the note", "updatedAt": before["updatedAt"]})
        assert updated.is_success, updated.text
        assert updated.json()["entryImageFormula"] == "=IMAGE(A8)"
        assert updated.json()["exitImage"] == "legacy/exit.png"
        assert updated.json()["pnlPercent"] == "0.125"
        assert updated.json()["entryPrice"] is None
    with TestClient(app) as client:
        after = client.get("/api/journal/trades").json()["trades"][0]
        assert after["mistake"] == "only the note"
        assert client.get(after["entryImage"]).content == image
        with closing(sqlite3.connect(path)) as db:
            assert db.execute("SELECT COUNT(*) FROM chart_settings").fetchone() == (1,)
            assert db.execute("SELECT import_batch_id, source_row_number FROM journal_trades").fetchone() == (7, 8)


def test_incomplete_database_migration_rolls_back(tmp_path):
    path = tmp_path / "trade.sqlite3"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE journal_trades (id INTEGER PRIMARY KEY, legacy_value TEXT)")
        db.execute("INSERT INTO journal_trades VALUES (42, 'preserve me')")
    with pytest.raises(RuntimeError, match="Incompatible SQLite schema"):
        _migrate_database(path)
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (0,)
        assert db.execute("SELECT * FROM journal_trades").fetchall() == [(42, "preserve me")]
        assert db.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall() == [("journal_trades",)]


def test_migration_refuses_to_reinitialize_corrupt_or_newer_database(tmp_path):
    path = tmp_path / "trade.sqlite3"
    broken = b"unrecognized content which must survive a failed launch"
    path.write_bytes(broken)
    with pytest.raises(sqlite3.DatabaseError):
        _migrate_database(path)
    assert path.read_bytes() == broken

    future = tmp_path / "future.sqlite3"
    with closing(sqlite3.connect(future)) as db, db:
        db.execute("PRAGMA user_version = 999")
    with pytest.raises(RuntimeError, match="Unsupported SQLite schema version"):
        _migrate_database(future)
    with closing(sqlite3.connect(future)) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (999,)
