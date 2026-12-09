"""SQLite lifecycle. The table names match databases produced by the old application."""
import os
import json
from datetime import datetime, timezone
import sys
from pathlib import Path

from piccolo.engine.sqlite import SQLiteEngine
from .models import TABLES, ChartSetting, DrawingToolSetting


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


async def initialize_database() -> None:
    data_directory().mkdir(parents=True, exist_ok=True)
    for table in TABLES:
        await table.create_table(if_not_exists=True)
    for ddl in (
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_candle_market_time ON candles(exchange, symbol, timeframe, open_time)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_market_sync_identity ON market_sync_states(exchange, symbol, timeframe)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_batch_source_row ON journal_trades(import_batch_id, source_row_number)",
        "CREATE INDEX IF NOT EXISTS idx_drawing_market_z ON drawings(exchange, symbol, timeframe, z_index)",
    ):
        await DB.run_ddl(ddl)
    # Older installations stored tool defaults in a separate table. Carry
    # forward values absent from the unified settings document.
    for item in await DrawingToolSetting.objects():
        key = f"drawing-tools:{item.tool_id}"
        if not await ChartSetting.exists().where(ChartSetting.setting_key == key):
            await ChartSetting(
                setting_key=key, settings=decode_json(item.settings),
                created_at=decode_datetime(item.created_at), updated_at=decode_datetime(item.updated_at),
            ).save()
