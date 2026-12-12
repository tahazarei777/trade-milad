"""Bootstrap the current SQLite schema without removing legacy data."""
from piccolo.apps.migrations.auto.migration_manager import MigrationManager
from piccolo.columns import Serial
from piccolo.querystring import QueryString

from app.infrastructure.persistence.database import DB, QUEUE_TABLE, QUEUE_TRIGGER_PREFIX
from app.infrastructure.persistence.models import TABLES

ID = "20261212T120000"
VERSION = "1"
DESCRIPTION = "Create and validate the Piccolo application schema while preserving existing rows."


async def _apply_schema() -> None:
    # Piccolo DDL is executed through the active migration transaction.
    for table in TABLES:
        for statement in table.create_table(if_not_exists=True).ddl:
            await DB.run_ddl(statement)

    for statement in (
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_candle_market_time "
        "ON candles(exchange, symbol, timeframe, open_time)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_market_sync_identity "
        "ON market_sync_states(exchange, symbol, timeframe)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_batch_source_row "
        "ON journal_trades(import_batch_id, source_row_number)",
        "CREATE INDEX IF NOT EXISTS idx_drawing_market_z "
        "ON drawings(exchange, symbol, timeframe, z_index)",
    ):
        await DB.run_ddl(statement)

    # Copy old drawing defaults without deleting the original legacy table.
    await DB.run_ddl(
        """
        INSERT INTO chart_settings
            (setting_key, schema_version, settings, created_at, updated_at)
        SELECT
            'drawing-tools:' || tool_id, 1, settings, created_at, updated_at
        FROM drawing_tool_settings AS legacy
        WHERE NOT EXISTS (
            SELECT 1 FROM chart_settings
            WHERE setting_key = 'drawing-tools:' || legacy.tool_id
        )
        """
    )

    await DB.run_ddl(
        "CREATE TABLE IF NOT EXISTS settings "
        "(key TEXT PRIMARY KEY, value TEXT NOT NULL)"
    )
    await DB.run_ddl(
        """
        CREATE TABLE IF NOT EXISTS github_sync_queue (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            revision INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL CHECK (
                status IN ('idle', 'pending', 'in_progress', 'completed', 'conflict')
            ),
            attempts INTEGER NOT NULL DEFAULT 0,
            retry_at REAL NOT NULL DEFAULT 0,
            upload_digest TEXT,
            upload_blob TEXT,
            tracking INTEGER NOT NULL DEFAULT 1
        )
        """
    )

    has_data = False
    for table in TABLES:
        table_name = table._meta.tablename
        rows = await DB.run_querystring(
            QueryString(f'SELECT 1 FROM "{table_name}" LIMIT 1')
        )
        if rows:
            has_data = True
            break

    baseline = await DB.run_querystring(
        QueryString(
            "SELECT 1 FROM settings "
            "WHERE key = 'base_blob' AND value != 'null' LIMIT 1"
        )
    )
    initial_status = "pending" if has_data or baseline else "idle"
    await DB.run_ddl(
        "INSERT OR IGNORE INTO github_sync_queue (id, status) "
        f"VALUES (1, '{initial_status}')"
    )

    for table in TABLES:
        table_name = table._meta.tablename
        for operation in ("INSERT", "UPDATE", "DELETE"):
            trigger_name = (
                f"{QUEUE_TRIGGER_PREFIX}{table_name}_{operation.lower()}"
            )
            await DB.run_ddl(
                f'''
                CREATE TRIGGER IF NOT EXISTS "{trigger_name}"
                AFTER {operation} ON "{table_name}"
                BEGIN
                    UPDATE "{QUEUE_TABLE}"
                    SET revision = revision + 1,
                        status = CASE
                            WHEN status IN ('idle', 'completed') THEN 'pending'
                            ELSE status
                        END
                    WHERE id = 1 AND tracking = 1;
                END
                '''
            )


    # Validate within the migration transaction. A failure rolls back the
    # bootstrap and prevents Piccolo from recording this migration as complete.
    for table in TABLES:
        table_name = table._meta.tablename
        rows = await DB.run_querystring(
            QueryString(f'PRAGMA table_info("{table_name}")')
        )
        columns = {row["name"]: row for row in rows}
        for column in table._meta.columns:
            field = column._meta.db_column_name
            actual = columns.get(field)
            if actual is None or bool(actual["pk"]) != column._meta.primary_key:
                raise RuntimeError(
                    f"Incompatible SQLite schema for {table_name}.{field}."
                )
        if isinstance(table._meta.primary_key, Serial):
            primary_key = columns.get("id")
            if primary_key is None or primary_key["type"].upper() != "INTEGER":
                raise RuntimeError(
                    f"Incompatible SQLite primary key for {table_name}."
                )

    queue_state = await DB.run_querystring(
        QueryString('SELECT 1 FROM github_sync_queue WHERE id = 1')
    )
    if not queue_state:
        raise RuntimeError("The SQLite sync queue is missing its state.")


async def forwards():
    manager = MigrationManager(
        migration_id=ID,
        app_name="trade_persistence",
        description=DESCRIPTION,
    )
    manager.add_raw(_apply_schema)
    return manager
