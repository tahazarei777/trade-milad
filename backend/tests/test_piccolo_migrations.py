"""Piccolo migration bootstrap tests against isolated SQLite files."""
from contextlib import closing
import sqlite3

import pytest

from app.infrastructure.persistence.database import DB, initialize_database
from app.infrastructure.persistence.models import TABLES


@pytest.mark.asyncio
async def test_piccolo_migration_bootstraps_existing_database_idempotently(tmp_path):
    previous_path = DB.path
    database_path = tmp_path / "legacy-trade.sqlite3"
    DB.path = str(database_path)

    try:
        # Simulate a database created by the previous in-app initializer.
        # The application tables already exist, alongside Django metadata.
        with closing(sqlite3.connect(database_path)) as db, db:
            for table in TABLES:
                for statement in table.create_table(if_not_exists=True).ddl:
                    db.execute(statement)

            db.execute(
                "CREATE TABLE settings "
                "(key TEXT PRIMARY KEY, value TEXT NOT NULL)"
            )
            db.execute(
                """
                CREATE TABLE github_sync_queue (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    revision INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    retry_at REAL NOT NULL DEFAULT 0,
                    upload_digest TEXT,
                    upload_blob TEXT,
                    tracking INTEGER NOT NULL DEFAULT 1
                )
                """
            )
            db.execute(
                "INSERT INTO github_sync_queue (id, status) VALUES (1, 'idle')"
            )
            db.execute(
                "CREATE TABLE django_migrations "
                "(id INTEGER PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL)"
            )
            db.execute(
                "INSERT INTO django_migrations (app, name) VALUES (?, ?)",
                ("trade_persistence", "0005_journalimportbatch_journaltrade"),
            )
            db.execute(
                """
                INSERT INTO journal_trades (
                    symbol, entry_setup, mistake_note,
                    entry_image_label, exit_image_label,
                    raw_data, raw_formulas, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "BTC/USDT",
                    "legacy setup",
                    "legacy lesson",
                    "data:image/png;base64,ZW50cnk=",
                    "data:image/png;base64,ZXhpdA==",
                    '{"source":"django"}',
                    '{"entry":"=A1"}',
                    "2026-12-11T10:00:00+00:00",
                    "2026-12-11T11:00:00+00:00",
                ),
            )

        await initialize_database()

        with closing(sqlite3.connect(database_path)) as db:
            trade = db.execute(
                """
                SELECT symbol, entry_setup, mistake_note,
                       entry_image_label, exit_image_label, raw_data, raw_formulas
                FROM journal_trades
                """
            ).fetchone()
            assert trade == (
                "BTC/USDT",
                "legacy setup",
                "legacy lesson",
                "data:image/png;base64,ZW50cnk=",
                "data:image/png;base64,ZXhpdA==",
                '{"source":"django"}',
                '{"entry":"=A1"}',
            )
            assert db.execute(
                "SELECT app, name FROM django_migrations"
            ).fetchone() == (
                "trade_persistence",
                "0005_journalimportbatch_journaltrade",
            )
            assert db.execute(
                "SELECT COUNT(*) FROM migration WHERE app_name = ?",
                ("trade_persistence",),
            ).fetchone() == (1,)

        # A second startup must not copy, rewrite, or duplicate the legacy row.
        await initialize_database()
        with closing(sqlite3.connect(database_path)) as db:
            assert db.execute(
                "SELECT COUNT(*) FROM journal_trades"
            ).fetchone() == (1,)
            assert db.execute(
                "SELECT COUNT(*) FROM migration WHERE app_name = ?",
                ("trade_persistence",),
            ).fetchone() == (1,)
    finally:
        DB.path = previous_path
