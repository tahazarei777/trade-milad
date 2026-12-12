"""SQLite snapshots and device-local sync state."""

from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
from tempfile import NamedTemporaryFile
from time import time
from uuid import uuid4

from .database import QUEUE_TABLE, QUEUE_TRIGGER_PREFIX

MAX_SNAPSHOT_BYTES = 100 * 1024 * 1024
BACKUP_NAME = re.compile(r"trade-\d{8}T\d{12}Z\.sqlite3")
RETRY_BASE_SECONDS = 5
RETRY_MAX_SECONDS = 300


class SyncError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class DatabaseVersion:
    digest: str
    has_data: bool


@dataclass(frozen=True)
class QueuedUpload:
    revision: int
    status: str
    attempts: int
    retry_at: float
    upload_digest: str | None
    upload_blob: str | None


def _retry_delay(attempts: int) -> int:
    return min(RETRY_MAX_SECONDS, RETRY_BASE_SECONDS * 2 ** min(max(0, attempts - 1), 10))


def _identifier(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _tables(db: sqlite3.Connection, schema: str = "main") -> dict:
    tables = {}
    local_only = {"settings", QUEUE_TABLE, "migration", "django_migrations"}
    for name, sql in db.execute(f"SELECT name, sql FROM {schema}.sqlite_master WHERE type = 'table' ORDER BY name"):
        if name.lower() in local_only or name.startswith("sqlite_"):
            continue
        if not sql or sql.lstrip().upper().startswith("CREATE VIRTUAL TABLE"):
            raise SyncError("The snapshot has an unsupported SQLite table.", 422)
        quoted = _identifier(name)
        tables[name] = tuple(row[1:] for row in db.execute(f"PRAGMA {schema}.table_info({quoted})"))
    return tables



def _sqlite_affinity(declared_type: str) -> str:
    """Return SQLite's storage affinity for a declared column type."""
    value = (declared_type or "").upper()
    if "INT" in value:
        return "INTEGER"
    if any(token in value for token in ("CHAR", "CLOB", "TEXT")):
        return "TEXT"
    if "BLOB" in value or not value.strip():
        return "BLOB"
    if any(token in value for token in ("REAL", "FLOA", "DOUB")):
        return "REAL"
    return "NUMERIC"


def _lossless_affinity_copy(
    db: sqlite3.Connection, table: str, column: str, target_type: str
) -> bool:
    """Check that inserting this column into the local declared type preserves every value."""
    declared = (target_type or "BLOB").strip()
    if not re.fullmatch(
        r"[A-Za-z0-9_ ]+(?:\(\s*\d+(?:\s*,\s*\d+)?\s*\))?",
        declared,
    ):
        return False

    probe = f"_tm_schema_probe_{uuid4().hex}"
    quoted_probe = _identifier(probe)
    quoted_table = _identifier(table)
    quoted_column = _identifier(column)
    db.execute(
        f"CREATE TEMP TABLE {quoted_probe} "
        f"(source_value, target_value {declared})"
    )
    try:
        db.execute(
            f"INSERT INTO temp.{quoted_probe} (source_value, target_value) "
            f"SELECT {quoted_column}, {quoted_column} "
            f"FROM incoming.{quoted_table}"
        )
        changed = db.execute(
            f"SELECT 1 FROM temp.{quoted_probe} "
            "WHERE typeof(source_value) != typeof(target_value) "
            "OR NOT (source_value IS target_value) LIMIT 1"
        ).fetchone()
        return changed is None
    finally:
        db.execute(f"DROP TABLE IF EXISTS temp.{quoted_probe}")


def _schemas_compatible(
    db: sqlite3.Connection, local_tables: dict, incoming_tables: dict
) -> bool:
    """Compare syncable columns by name and primary key, not physical order.

    Type spelling differences are accepted when SQLite uses the same affinity.
    If affinities differ, a temporary probe verifies that copying the actual
    incoming values into the local type would not coerce any value.
    """
    if set(local_tables) != set(incoming_tables):
        return False

    for table in sorted(local_tables):
        local_columns = {column[0]: column for column in local_tables[table]}
        incoming_columns = {
            column[0]: column for column in incoming_tables[table]
        }
        if set(local_columns) != set(incoming_columns):
            return False

        quoted_table = _identifier(table)
        for column_name in sorted(local_columns):
            local = local_columns[column_name]
            incoming = incoming_columns[column_name]

            # Primary key identity and composite-key order must remain stable.
            if local[4] != incoming[4]:
                return False

            if _sqlite_affinity(local[1]) != _sqlite_affinity(incoming[1]):
                if not _lossless_affinity_copy(
                    db, table, column_name, local[1]
                ):
                    return False

            # Reject incoming NULLs which would violate a local NOT NULL field.
            if local[2] and db.execute(
                f"SELECT 1 FROM incoming.{quoted_table} "
                f"WHERE {_identifier(column_name)} IS NULL LIMIT 1"
            ).fetchone():
                return False

    return True


def _content_digest(
    db: sqlite3.Connection, schema: str, tables: dict
) -> str:
    """Hash table contents independently of physical column order and type spelling."""
    digest = sha256()
    for table in sorted(tables):
        columns = sorted(column[0] for column in tables[table])
        primary_key = sorted(
            (column for column in tables[table] if column[4]),
            key=lambda column: column[4],
        )
        order = [column[0] for column in primary_key] or columns
        select_sql = ", ".join(_identifier(column) for column in columns)
        order_sql = ", ".join(_identifier(column) + " COLLATE BINARY" for column in order)
        for row in db.execute(
            f"SELECT {select_sql} FROM {schema}.{_identifier(table)} "
            f"ORDER BY {order_sql}"
        ):
            digest.update(repr((table, tuple(row))).encode() + b"\n")
    return digest.hexdigest()


def _version(db: sqlite3.Connection, tables: dict) -> DatabaseVersion:
    digest = sha256(repr(tables).encode())
    has_data = False
    for name, columns in tables.items():
        primary_key = sorted((column for column in columns if column[4]), key=lambda column: column[4])
        order = ", ".join(_identifier(column[0]) + " COLLATE BINARY" for column in primary_key or columns)
        for row in db.execute(f"SELECT * FROM {_identifier(name)} ORDER BY {order}"):
            digest.update(repr((name, row)).encode() + b"\n")
            has_data = True
    return DatabaseVersion(digest.hexdigest(), has_data)


class SyncStore:
    def __init__(self, path: Path):
        self.path = path
        self.backup_dir = path.parent / "backups"

    def connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path, timeout=5, uri=True)
        db.execute("PRAGMA trusted_schema = OFF")
        return db

    def initialize(self) -> None:
        with closing(self.connect()) as db, db:
            db.execute("INSERT OR IGNORE INTO settings VALUES ('device_id', ?)", (json.dumps(uuid4().hex),))
            db.execute("UPDATE github_sync_queue SET status = 'pending' WHERE status = 'in_progress'")

    def settings(self) -> dict:
        with closing(self.connect()) as db:
            values = {}
            for key, value in db.execute("SELECT key, value FROM settings"):
                try:
                    values[key] = json.loads(value)
                except (ValueError, TypeError):
                    values[key] = value
            return values

    @staticmethod
    def _save(db: sqlite3.Connection, settings: dict) -> None:
        db.executemany(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
            [(key, json.dumps(value)) for key, value in settings.items()],
        )

    def save(self, settings: dict) -> None:
        with closing(self.connect()) as db, db:
            self._save(db, settings)

    def configure(self, settings: dict, destination_changed: bool) -> None:
        with closing(self.connect()) as db, db:
            self._save(db, settings)
            if destination_changed:
                db.execute("""
                    UPDATE github_sync_queue
                    SET status = CASE WHEN status = 'idle' THEN 'idle' ELSE 'pending' END,
                        revision = revision + 1, attempts = 0, retry_at = 0,
                        upload_digest = NULL, upload_blob = NULL
                    WHERE id = 1
                """)

    @staticmethod
    def _queue(db: sqlite3.Connection) -> QueuedUpload:
        return QueuedUpload(*db.execute("""
            SELECT revision, status, attempts, retry_at, upload_digest, upload_blob
            FROM github_sync_queue WHERE id = 1
        """).fetchone())

    def queue(self) -> QueuedUpload:
        with closing(self.connect()) as db:
            return self._queue(db)

    def claim(self, automatic: bool) -> QueuedUpload | None:
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            entry = self._queue(db)
            now = time()
            if automatic and (entry.status != "pending" or entry.retry_at > now):
                return None
            attempts = entry.attempts + 1
            db.execute("""
                UPDATE github_sync_queue SET status = 'in_progress', attempts = ?, retry_at = ? WHERE id = 1
            """, (attempts, now + _retry_delay(attempts)))
            return self._queue(db)

    def stage_upload(self, revision: int, digest: str, blob: str) -> bool:
        with closing(self.connect()) as db, db:
            return db.execute("""
                UPDATE github_sync_queue SET upload_digest = ?, upload_blob = ?
                WHERE id = 1 AND status = 'in_progress' AND revision = ?
            """, (digest, blob, revision)).rowcount == 1

    def complete(self, revision: int, settings: dict) -> None:
        with closing(self.connect()) as db, db:
            self._save(db, settings)
            db.execute("""
                UPDATE github_sync_queue
                SET status = CASE WHEN revision = ? THEN 'completed' ELSE 'pending' END,
                    attempts = 0, retry_at = 0, upload_digest = NULL, upload_blob = NULL
                WHERE id = 1
            """, (revision,))

    def defer(self, *, retry: bool = False, error: SyncError | None = None) -> None:
        with closing(self.connect()) as db, db:
            if error:
                self._save(db, {"error": str(error)})
            if error and error.status == 409:
                db.execute("UPDATE github_sync_queue SET status = 'conflict' WHERE id = 1")
            elif retry:
                db.execute("""
                    UPDATE github_sync_queue SET status = 'pending', retry_at = ?
                    WHERE id = 1 AND status = 'in_progress'
                """, (time() + _retry_delay(self._queue(db).attempts),))
            elif not error:
                db.execute("UPDATE github_sync_queue SET status = 'pending', retry_at = 0 WHERE id = 1")

    def version(self) -> DatabaseVersion:
        with closing(self.connect()) as db, db:
            db.execute("BEGIN")
            return _version(db, _tables(db))

    @contextmanager
    def _temporary_path(self):
        with NamedTemporaryFile(dir=self.path.parent, prefix=".sync-", suffix=".sqlite3", delete=False) as file:
            path = Path(file.name)
        try:
            yield path
        finally:
            path.unlink(missing_ok=True)

    def snapshot(self, token: str) -> tuple[bytes, DatabaseVersion]:
        # The only copy containing credentials stays in memory. VACUUM removes
        # freed settings pages before the redacted database reaches disk.
        with closing(self.connect()) as live, closing(sqlite3.connect(":memory:")) as copy:
            live.backup(copy)
            trigger_names = copy.execute("SELECT name FROM sqlite_master WHERE type = 'trigger'").fetchall()
            for (name,) in trigger_names:
                if name.startswith(QUEUE_TRIGGER_PREFIX):
                    copy.execute(f"DROP TRIGGER {_identifier(name)}")
            # Keep device-local metadata out of portable snapshots.
            for local_table in (
                "github_sync_queue", "settings", "migration", "django_migrations"
            ):
                copy.execute(f"DROP TABLE IF EXISTS {_identifier(local_table)}")
            # A portable snapshot contains the application tables only.
            copy.execute("PRAGMA user_version = 0")
            copy.commit()
            copy.execute("VACUUM")
            version = _version(copy, _tables(copy))
            with self._temporary_path() as path:
                with closing(sqlite3.connect(path)) as output:
                    copy.backup(output)
                if path.stat().st_size > MAX_SNAPSHOT_BYTES:
                    raise SyncError("The database exceeds GitHub's 100 MiB file limit.", 413)
                payload = path.read_bytes()
        if token and any(token.encode(encoding) in payload for encoding in ("utf-8", "utf-16-le", "utf-16-be")):
            raise SyncError("The database contains the GitHub token outside its settings table.", 422)
        return payload, version

    @contextmanager
    def _incoming(self, payload: bytes):
        if len(payload) > MAX_SNAPSHOT_BYTES:
            raise SyncError("The snapshot exceeds 100 MiB.", 413)
        if not payload.startswith(b"SQLite format 3\x00"):
            raise SyncError("The snapshot is not a SQLite database.", 422)
        with self._temporary_path() as path:
            path.write_bytes(payload)
            uri = path.resolve().as_uri() + "?mode=ro&immutable=1"
            try:
                with closing(sqlite3.connect(uri, uri=True)) as db:
                    db.execute("PRAGMA trusted_schema = OFF")
                    if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                        raise SyncError("The SQLite snapshot failed its integrity check.", 422)
                    tables = _tables(db)
                    version = _version(db, tables)
            except sqlite3.DatabaseError as exc:
                raise SyncError("The SQLite snapshot is invalid.", 422) from exc
            yield uri, tables, version

    def describe(self, payload: bytes) -> DatabaseVersion:
        with self._incoming(payload) as (_, _, version):
            return version

    def backups(self) -> list[str]:
        return sorted(
            (path.name for path in self.backup_dir.glob("trade-*.sqlite3")
             if BACKUP_NAME.fullmatch(path.name) and path.is_file() and not path.is_symlink()),
            reverse=True,
        )

    def read_backup(self, name: str) -> bytes:
        if name not in self.backups():
            raise SyncError("The backup was not found.", 404)
        path = self.backup_dir / name
        if path.stat().st_size > MAX_SNAPSHOT_BYTES:
            raise SyncError("The backup exceeds 100 MiB.", 413)
        return path.read_bytes()

    def _backup(self, token: str) -> None:
        payload, _ = self.snapshot(token)
        self.backup_dir.mkdir(exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        with self._temporary_path() as path:
            path.write_bytes(payload)
            path.replace(self.backup_dir / f"trade-{stamp}.sqlite3")
        for name in self.backups()[5:]:
            (self.backup_dir / name).unlink()

    def restore(self, payload: bytes, current: DatabaseVersion, token: str, settings: dict, *, pulled: bool = False) -> None:
        with self._incoming(payload) as (uri, incoming_tables, incoming_version):
            with closing(self.connect()) as db, db:
                db.execute("PRAGMA foreign_keys = OFF")
                db.execute("ATTACH DATABASE ? AS incoming", (uri,))
                db.execute("BEGIN IMMEDIATE")
                tables = _tables(db)
                if not _schemas_compatible(db, tables, incoming_tables):
                    raise SyncError(
                        "The snapshot uses an incompatible database schema. "
                        "A syncable table, column, primary key, or stored value differs.",
                        422,
                    )
                if _version(db, tables) != current:
                    raise SyncError("Local data changed during sync. Review it and try again.", 409)
                self._backup(token)
                db.execute("UPDATE github_sync_queue SET tracking = 0 WHERE id = 1")
                for table, columns in tables.items():
                    name = _identifier(table)
                    fields = ", ".join(_identifier(column[0]) for column in columns)
                    db.execute(f"DELETE FROM main.{name}")
                    db.execute(f"INSERT INTO main.{name} ({fields}) SELECT {fields} FROM incoming.{name}")
                if db.execute("SELECT 1 FROM incoming.sqlite_master WHERE name = 'sqlite_sequence'").fetchone():
                    for table in tables:
                        db.execute("DELETE FROM main.sqlite_sequence WHERE name = ?", (table,))
                        db.execute(
                            "INSERT INTO main.sqlite_sequence SELECT name, seq FROM incoming.sqlite_sequence WHERE name = ?",
                            (table,),
                        )
                if db.execute("PRAGMA main.foreign_key_check").fetchone():
                    raise SyncError("The snapshot contains invalid database references.", 422)
                if _content_digest(db, "main", tables) != _content_digest(
                    db, "incoming", incoming_tables
                ):
                    raise SyncError(
                        "The snapshot could not be restored without changing its data.",
                        422,
                    )
                # The remote digest includes its historical declared schema.
                # After copying rows into the local schema, store the destination
                # digest so future pulls don't mistake schema normalization for
                # an unsynced local data edit.
                if "synced_digest" in settings:
                    settings = {
                        **settings,
                        "synced_digest": _version(db, tables).digest,
                    }
                self._save(db, settings)
                db.execute("""
                    UPDATE github_sync_queue
                    SET status = ?, tracking = 1, revision = revision + 1,
                        attempts = 0, retry_at = 0, upload_digest = NULL, upload_blob = NULL
                    WHERE id = 1
                """, ("completed" if pulled else "conflict",))
