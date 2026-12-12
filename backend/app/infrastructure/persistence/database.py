"""SQLite lifecycle and the Piccolo migration entry point."""
import asyncio
from contextlib import closing
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

from piccolo.columns import Serial
from piccolo.engine.sqlite import SQLiteEngine

from .models import TABLES

QUEUE_TABLE = "github_sync_queue"
QUEUE_TRIGGER_PREFIX = "trademilad_queue_"


def decode_json(value):
    return json.loads(value) if isinstance(value, str) else value


def decode_datetime(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def data_directory() -> Path:
    if os.getenv("TRADE_DATA_DIR"):
        return Path(os.environ["TRADE_DATA_DIR"]).resolve()
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[3]


DB = SQLiteEngine(path=str(data_directory() / "trade.sqlite3"), timeout=15)
for table in TABLES:
    table._meta.db = DB


def _validate_application_schema(db: sqlite3.Connection) -> None:
    """Fail closed if an existing application table is missing required fields."""
    for table in TABLES:
        name = table._meta.tablename
        columns = {
            row[1]: row
            for row in db.execute(f'PRAGMA table_info("{name}")')
        }
        for column in table._meta.columns:
            field = column._meta.db_column_name
            actual = columns.get(field)
            if actual is None or bool(actual[5]) != column._meta.primary_key:
                raise RuntimeError(f"Incompatible SQLite schema for {name}.{field}.")
        if isinstance(table._meta.primary_key, Serial):
            primary_key = columns.get("id")
            if primary_key is None or primary_key[2].upper() != "INTEGER":
                raise RuntimeError(f"Incompatible SQLite primary key for {name}.")


def _validate_database(path: Path) -> None:
    with closing(sqlite3.connect(path)) as db:
        integrity = db.execute("PRAGMA quick_check").fetchall()
        if integrity != [("ok",)]:
            raise RuntimeError("The SQLite database failed its integrity check.")
        _validate_application_schema(db)

        queue = db.execute(
            f'SELECT id FROM "{QUEUE_TABLE}" WHERE id = 1'
        ).fetchone()
        if queue is None:
            raise RuntimeError("The SQLite sync queue is missing its state.")

        migration_table = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migration'"
        ).fetchone()
        if migration_table is None:
            raise RuntimeError("Piccolo's migration history table is missing.")


async def initialize_database() -> None:
    """Run the registered Piccolo migrations, then validate the resulting file."""
    path = Path(DB.path).resolve()
    path.parent.mkdir(parents=True, exist_ok=True)

    # The Android packaging step includes app/**/*.py, so keep Piccolo's
    # configuration inside the app package rather than at backend root.
    os.environ.setdefault("PICCOLO_CONF", "app.piccolo_conf")

    from piccolo.apps.migrations.commands.forwards import run_forwards

    result = await run_forwards(app_name="trade_persistence")
    if not result.success:
        raise RuntimeError(result.message or "Piccolo database migration failed.")

    await asyncio.to_thread(_validate_database, path)
