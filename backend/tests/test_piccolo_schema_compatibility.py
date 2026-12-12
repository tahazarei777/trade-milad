"""Regression tests for Django-era SQLite snapshots and Piccolo metadata."""
from contextlib import closing
import sqlite3

from app.infrastructure.persistence.github_sync_store import (
    _schemas_compatible,
    _tables,
)


def test_device_local_migration_tables_are_not_syncable(tmp_path):
    path = tmp_path / "metadata.sqlite3"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE django_migrations (id INTEGER PRIMARY KEY)")
        db.execute("CREATE TABLE migration (id INTEGER PRIMARY KEY)")
        db.execute("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        db.execute("CREATE TABLE github_sync_queue (id INTEGER PRIMARY KEY)")
        db.execute("CREATE TABLE journal_trades (id INTEGER PRIMARY KEY, symbol TEXT)")
        tables = _tables(db)

    assert set(tables) == {"journal_trades"}


def test_column_order_and_equivalent_sqlite_types_are_compatible(tmp_path):
    local_path = tmp_path / "local.sqlite3"
    incoming_path = tmp_path / "incoming.sqlite3"

    with closing(sqlite3.connect(local_path)) as local, local:
        local.execute(
            "CREATE TABLE journal_trades "
            "(id INTEGER PRIMARY KEY, symbol VARCHAR(64), raw_data TEXT)"
        )
        local.execute(
            "INSERT INTO journal_trades (id, symbol, raw_data) "
            "VALUES (1, 'BTC/USDT', '{\"note\":\"kept\"}')"
        )
        local.execute("ATTACH DATABASE ? AS incoming", (str(incoming_path),))
        with closing(sqlite3.connect(incoming_path)) as incoming, incoming:
            incoming.execute(
                "CREATE TABLE journal_trades "
                "(raw_data TEXT, symbol CHAR(64), id INTEGER PRIMARY KEY)"
            )
            incoming.execute(
                "INSERT INTO journal_trades (id, symbol, raw_data) "
                "VALUES (1, 'BTC/USDT', '{\"note\":\"kept\"}')"
            )

        local_tables = _tables(local, "main")
        incoming_tables = _tables(local, "incoming")
        assert _schemas_compatible(local, local_tables, incoming_tables)


def test_affinity_change_that_would_rewrite_values_is_rejected(tmp_path):
    local_path = tmp_path / "local.sqlite3"
    incoming_path = tmp_path / "incoming.sqlite3"

    with closing(sqlite3.connect(local_path)) as local:
        local.execute("CREATE TABLE journal_trades (id INTEGER PRIMARY KEY, trade_number INTEGER)")
        local.execute("ATTACH DATABASE ? AS incoming", (str(incoming_path),))
        with closing(sqlite3.connect(incoming_path)) as incoming, incoming:
            incoming.execute(
                "CREATE TABLE journal_trades (id INTEGER PRIMARY KEY, trade_number TEXT)"
            )
            incoming.execute(
                "INSERT INTO journal_trades VALUES (1, '00123')"
            )

        local_tables = _tables(local, "main")
        incoming_tables = _tables(local, "incoming")
        assert not _schemas_compatible(local, local_tables, incoming_tables)
