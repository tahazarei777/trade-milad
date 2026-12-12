"""SQLite lifecycle. The table names match databases produced by the old application."""
import asyncio
from contextlib import closing
import json
import os
import sqlite3
from datetime import datetime, timezone
import sys
from pathlib import Path

from piccolo.columns import Serial
from piccolo.engine.sqlite import SQLiteEngine
from .models import TABLES


QUEUE_TABLE = "github_sync_queue"
QUEUE_TRIGGER_PREFIX = "trademilad_queue_"


def data_directory() -> Path:
    if os.getenv("TRADE_DATA_DIR"):
        return Path(os.environ["TRADE_DATA_DIR"]).resolve()
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[3]


def decode_json(value):
    return json.loads(value) if isinstance(value, str) else value


def decode_datetime(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


DB = SQLiteEngine(path=str(data_directory() / "trade.sqlite3"))
for table in TABLES:
    table._meta.db = DB


def _validate_application_schema(db: sqlite3.Connection) -> None:
    for table in TABLES:
        name = table._meta.tablename
        columns = {row[1]: row for row in db.execute(f'PRAGMA table_info("{name}")')}
        for column in table._meta.columns:
            field = column._meta.db_column_name
            actual = columns.get(field)
            if actual is None or bool(actual[5]) != column._meta.primary_key:
                raise RuntimeError(f"Incompatible SQLite schema for {name}.{field}.")
        if isinstance(table._meta.primary_key, Serial) and columns["id"][2].upper() != "INTEGER":
            raise RuntimeError(f"Incompatible SQLite primary key for {name}.")


def _migrate_to_v1(db: sqlite3.Connection) -> None:
    for table in TABLES:
        for ddl in table.create_table(if_not_exists=True).ddl:
            db.execute(ddl)
    _validate_application_schema(db)
    for ddl in (
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_candle_market_time ON candles(exchange, symbol, timeframe, open_time)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_market_sync_identity ON market_sync_states(exchange, symbol, timeframe)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_batch_source_row ON journal_trades(import_batch_id, source_row_number)",
        "CREATE INDEX IF NOT EXISTS idx_drawing_market_z ON drawings(exchange, symbol, timeframe, z_index)",
    ):
        db.execute(ddl)
    db.execute("""
        INSERT INTO chart_settings (setting_key, schema_version, settings, created_at, updated_at)
        SELECT 'drawing-tools:' || tool_id, 1, settings, created_at, updated_at
        FROM drawing_tool_settings AS legacy
        WHERE NOT EXISTS (
            SELECT 1 FROM chart_settings WHERE setting_key = 'drawing-tools:' || legacy.tool_id
        )
    """)
    db.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    db.execute("""
        CREATE TABLE github_sync_queue (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            revision INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL CHECK (status IN ('idle', 'pending', 'in_progress', 'completed', 'conflict')),
            attempts INTEGER NOT NULL DEFAULT 0,
            retry_at REAL NOT NULL DEFAULT 0,
            upload_digest TEXT,
            upload_blob TEXT,
            tracking INTEGER NOT NULL DEFAULT 1
        )
    """)
    has_data = any(db.execute(f'SELECT 1 FROM "{table._meta.tablename}" LIMIT 1').fetchone() for table in TABLES)
    has_baseline = db.execute("SELECT 1 FROM settings WHERE key = 'base_blob' AND value != 'null'").fetchone()
    db.execute("INSERT INTO github_sync_queue (id, status) VALUES (1, ?)",
               ("pending" if has_data or has_baseline else "idle",))
    for table in TABLES:
        name = table._meta.tablename
        for operation in ("INSERT", "UPDATE", "DELETE"):
            db.execute(f"""
                CREATE TRIGGER "{QUEUE_TRIGGER_PREFIX}{name}_{operation.lower()}"
                AFTER {operation} ON "{name}"
                BEGIN
                    UPDATE github_sync_queue
                    SET revision = revision + 1,
                        status = CASE WHEN status IN ('idle', 'completed') THEN 'pending' ELSE status END
                    WHERE id = 1 AND tracking = 1;
                END
            """)


MIGRATIONS = (_migrate_to_v1,)


def _migrate_database(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    existed = path.exists()
    with closing(sqlite3.connect(path, timeout=5)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if not 0 <= version <= len(MIGRATIONS):
            raise RuntimeError(f"Unsupported SQLite schema version {version}.")
        if version < len(MIGRATIONS):
            if existed:
                names = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
                if not names.intersection(table._meta.tablename for table in TABLES):
                    raise RuntimeError("The existing SQLite file has no recognized application tables.")
                if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise RuntimeError("The existing SQLite file failed its integrity check.")
            for target, migrate in enumerate(MIGRATIONS[version:], start=version + 1):
                migrate(db)
                db.execute(f"PRAGMA user_version = {target}")
        _validate_application_schema(db)
        if db.execute("SELECT id FROM github_sync_queue WHERE id = 1").fetchone() is None:
            raise RuntimeError("The SQLite sync queue is missing its state.")


async def initialize_database() -> None:
    await asyncio.to_thread(_migrate_database, Path(DB.path))
