"""Piccolo models mapped to the existing SQLite tables."""
from datetime import datetime, timezone
from decimal import Decimal
from piccolo.columns import BigInt, Boolean, Integer, JSON, Numeric, Text, Timestamptz, Varchar
from piccolo.table import Table


def epoch():
    return datetime(1970, 1, 1, tzinfo=timezone.utc)


class Candle(Table, tablename="candles"):
    exchange = Varchar(length=32)
    symbol = Varchar(length=64)
    timeframe = Varchar(length=16)
    open_time = Timestamptz()
    open = Numeric(digits=(30, 12))
    high = Numeric(digits=(30, 12))
    low = Numeric(digits=(30, 12))
    close = Numeric(digits=(30, 12))
    volume = Numeric(digits=(30, 12), default=Decimal(0))
    turnover = Numeric(digits=(36, 12), null=True, default=None)
    trade_count = BigInt(default=0)
    created_at = Timestamptz()
    updated_at = Timestamptz()
    is_closed = Boolean(default=False)


class Chart(Table, tablename="charts"):
    id = Varchar(length=32, primary_key=True)
    name = Varchar(length=100)
    exchange = Varchar(length=32, default="lbank")
    symbol = Varchar(length=64)
    timeframe = Varchar(length=16)
    chart_type = Varchar(length=20, default="candlestick")
    settings = JSON(default="{}")
    created_at = Timestamptz()
    updated_at = Timestamptz()


class Drawing(Table, tablename="drawings"):
    id = Varchar(length=32, primary_key=True)
    exchange = Varchar(length=32)
    symbol = Varchar(length=64)
    timeframe = Varchar(length=16)
    tool_id = Varchar(length=64)
    geometry = JSON(default="{}")
    style = JSON(default="{}")
    is_locked = Boolean(default=False)
    is_visible = Boolean(default=True)
    z_index = Integer(default=0)
    created_at = Timestamptz()
    updated_at = Timestamptz()


class ChartSetting(Table, tablename="chart_settings"):
    setting_key = Varchar(length=128, unique=True)
    schema_version = Integer(default=1)
    settings = JSON(default="{}")
    created_at = Timestamptz()
    updated_at = Timestamptz()


class DrawingToolSetting(Table, tablename="drawing_tool_settings"):
    tool_id = Varchar(length=64, unique=True)
    settings = JSON(default="{}")
    created_at = Timestamptz()
    updated_at = Timestamptz()


class MarketSyncState(Table, tablename="market_sync_states"):
    exchange = Varchar(length=32)
    symbol = Varchar(length=64)
    timeframe = Varchar(length=16)
    status = Varchar(length=16, default="pending")
    next_cursor = Timestamptz(default=epoch)
    last_candle_time = Timestamptz(null=True, default=None)
    backfill_completed_at = Timestamptz(null=True, default=None)
    last_synced_at = Timestamptz(null=True, default=None)
    last_error = Text(default="")
    created_at = Timestamptz()
    updated_at = Timestamptz()


class PriceAlert(Table, tablename="price_alerts"):
    id = Varchar(length=32, primary_key=True)
    exchange = Varchar(length=32, default="lbank")
    symbol = Varchar(length=64)
    timeframe = Varchar(length=16, default="1m")
    price = Numeric(digits=(30, 12))
    direction = Varchar(length=8)
    status = Varchar(length=12, default="active")
    created_at = Timestamptz()
    triggered_at = Timestamptz(null=True, default=None)


class JournalImportBatch(Table, tablename="journal_import_batches"):
    file_sha256 = Varchar(length=64, unique=True)
    file_name = Varchar(length=255)
    sheet_name = Varchar(length=64)
    total_rows = Integer(default=0)
    imported_rows = Integer(default=0)
    rejected_rows = Integer(default=0)
    initial_capital_usd = Numeric(digits=(36, 18), null=True, default=None)
    screenshot_directory = Text(default="")
    screenshot_extension = Varchar(length=12, default="png")
    summary_data = JSON(default="[]")
    guide_data = JSON(default="[]")
    created_at = Timestamptz()


class JournalTrade(Table, tablename="journal_trades"):
    import_batch_id = Integer(null=True, default=None)
    source_row_number = Integer(null=True, default=None)
    trade_number = Integer(null=True, default=None)
    entry_at = Varchar(length=100, default="")
    symbol = Varchar(length=64, default="", index=True)
    position_type = Varchar(length=24, default="")
    timeframe = Varchar(length=32, default="")
    entry_setup = Text(default="")
    entry_price = Numeric(digits=(36, 18), null=True, default=None)
    quantity_coin = Numeric(digits=(36, 18), null=True, default=None)
    leverage = Numeric(digits=(36, 18), null=True, default=None)
    stop_loss = Numeric(digits=(36, 18), null=True, default=None)
    take_profit = Numeric(digits=(36, 18), null=True, default=None)
    risk_reward = Numeric(digits=(36, 18), null=True, default=None)
    exit_at = Varchar(length=100, default="")
    exit_price = Numeric(digits=(36, 18), null=True, default=None)
    total_fee_usd = Numeric(digits=(36, 18), null=True, default=None)
    pnl_usd = Numeric(digits=(36, 18), null=True, default=None)
    capital_usd = Numeric(digits=(36, 18), null=True, default=None)
    pnl_percent = Numeric(digits=(36, 18), null=True, default=None)
    result_r = Numeric(digits=(36, 18), null=True, default=None)
    mistake_note = Text(default="")
    cumulative_pnl_usd = Numeric(digits=(36, 18), null=True, default=None)
    drawdown_usd = Numeric(digits=(36, 18), null=True, default=None)
    entry_image_label = Varchar(length=255, default="")
    exit_image_label = Varchar(length=255, default="")
    entry_image_formula = Text(default="")
    exit_image_formula = Text(default="")
    market_condition = Varchar(length=32, default="", index=True)
    raw_data = JSON(default="{}")
    raw_formulas = JSON(default="{}")
    created_at = Timestamptz()
    updated_at = Timestamptz()


TABLES = (Candle, Chart, Drawing, MarketSyncState, PriceAlert, DrawingToolSetting,
          ChartSetting, JournalImportBatch, JournalTrade)
