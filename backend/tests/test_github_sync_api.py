import base64
from contextlib import closing, contextmanager
from hashlib import sha1
import json
import sqlite3
from time import monotonic, sleep

import httpx
import pytest
from fastapi.testclient import TestClient

from app.infrastructure.persistence.database import DB
from app.infrastructure.persistence import github_sync_store
from app.infrastructure.persistence.github_sync_store import SyncStore
from app.main import app
from app.presentation.api import github_sync


TOKEN_A = "ghp_test_credential_on_device_a"
TOKEN_B = "ghp_test_credential_on_device_b"
GITHUB = "/repos/trader/journal"
API = "/api/github/"
TRADES = "/api/journal/trades"


def blob_sha(content):
    return sha1(f"blob {len(content)}\0".encode() + content, usedforsecurity=False).hexdigest()


class FakeGitHub:
    def __init__(self):
        self.head = "1" * 40
        self.file_commit = None
        self.content = None
        self.private = True
        self.fail = False
        self.timeout = False
        self.commit_then_timeout = False
        self.race_on_put = False
        self.race_on_tree = False
        self.on_contents = None
        self.on_download = None
        self.mismatched_blob = False
        self.calls = []
        self.pending_blob = None

    def next_commit(self):
        self.head = f"{int(self.head or '0', 16) + 1:040x}"
        return self.head

    def write(self, payload):
        self.content = payload
        self.file_commit = self.next_commit()

    def handle(self, request):
        assert request.url.host == "api.github.com"
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        if self.timeout:
            raise httpx.ReadTimeout("GitHub mock timeout", request=request)
        if token not in {TOKEN_A, TOKEN_B} or self.fail:
            return httpx.Response(401, json={"message": f"Bad credential {token}"})
        path = request.url.path.removeprefix(GITHUB)
        method = request.method
        body = json.loads(request.content) if request.content else {}
        self.calls.append((method, path, body))

        def response(data, status=200):
            return httpx.Response(status, json=data)

        if (method, path) == ("GET", ""):
            return response({"private": self.private, "default_branch": "main", "permissions": {"push": True}})
        if path == "/git/ref/heads/main":
            return response({"object": {"sha": self.head}}) if self.head else response({"message": "Empty repository"}, 409)
        if method == "GET" and path.startswith("/compare/"):
            base, target = path.removeprefix("/compare/").split("...")
            return response({"status": "ahead" if int(target, 16) > int(base, 16) else "behind"})
        if path == "/contents/trade.sqlite3" and method == "GET":
            assert request.headers["accept"] == "application/vnd.github.object+json"
            assert request.url.params["ref"] == self.head
            if self.on_contents:
                self.on_contents()
            if self.content is None:
                return response({"message": "Not Found"}, 404)
            large = len(self.content) > github_sync.CONTENTS_LIMIT
            return response({
                "type": "file", "size": len(self.content),
                "sha": "0" * 40 if self.mismatched_blob else blob_sha(self.content),
                "encoding": "none" if large else "base64",
                "content": "" if large else base64.b64encode(self.content).decode(),
            })
        if (method, path) == ("GET", "/commits"):
            assert request.url.params["path"] == "trade.sqlite3"
            assert request.url.params["sha"] == self.head
            return response([{"sha": self.file_commit}])
        if method == "GET" and path.startswith("/git/blobs/"):
            assert path.endswith(blob_sha(self.content))
            if self.on_download:
                self.on_download()
            return response({"encoding": "base64", "content": base64.b64encode(self.content).decode()})
        if (method, path) == ("PUT", "/contents/trade.sqlite3"):
            assert body["message"].startswith("sync: ") and " from " in body["message"]
            if self.race_on_put or body.get("sha") != (blob_sha(self.content) if self.content else None):
                return response({"message": "The database SHA changed"}, 409)
            assert body.get("branch") == ("main" if self.head else None)
            self.write(base64.b64decode(body["content"], validate=True))
            if self.commit_then_timeout:
                self.commit_then_timeout = False
                raise httpx.ReadTimeout("Reply lost after the commit", request=request)
            return response({"commit": {"sha": self.file_commit}, "content": {"sha": blob_sha(self.content)}})
        if method == "GET" and path == f"/git/commits/{self.head}":
            return response({"tree": {"sha": "a" * 40}})
        if (method, path) == ("POST", "/git/blobs"):
            self.pending_blob = base64.b64decode(body["content"], validate=True)
            return response({"sha": blob_sha(self.pending_blob)}, 201)
        if (method, path) == ("POST", "/git/trees"):
            assert body["base_tree"] == "a" * 40
            assert body["tree"] == [{
                "type": "blob", "mode": "100644", "path": "trade.sqlite3", "sha": blob_sha(self.pending_blob),
            }]
            if self.race_on_tree:
                self.next_commit()
            return response({"sha": "b" * 40}, 201)
        if (method, path) == ("POST", "/git/commits"):
            assert body["tree"] == "b" * 40
            assert body["message"].startswith("sync: ")
            return response({"sha": "c" * 40}, 201)
        if (method, path) == ("PATCH", "/git/refs/heads/main"):
            assert body == {"sha": "c" * 40, "force": False}
            self.content = self.pending_blob
            self.head = self.file_commit = body["sha"]
            return response({"object": {"sha": self.head}})
        raise AssertionError(f"Unexpected GitHub request: {method} {path}")


@pytest.fixture
def devices(tmp_path, monkeypatch):
    remote = FakeGitHub()

    def client(config):
        return httpx.AsyncClient(
            base_url="https://api.github.com",
            transport=httpx.MockTransport(remote.handle),
            headers={"Authorization": f"Bearer {config.token}"},
        )

    monkeypatch.setattr(github_sync, "_client", client)

    @contextmanager
    def device(name):
        folder = tmp_path / name
        folder.mkdir(exist_ok=True)
        path = folder / "trade.sqlite3"
        with monkeypatch.context() as local:
            local.setattr(DB, "path", str(path))
            with TestClient(app) as handle:
                yield handle, path

    return remote, device


def checked(response):
    assert response.is_success, response.text
    return response.json()


def configure(client, token=TOKEN_A, enabled=False):
    return checked(client.put(API + "settings", json={
        "github_owner": "trader", "github_repo": "journal", "github_token": token,
        "sync_enabled": enabled,
    }))


def entry(symbol, **fields):
    return {"symbol": symbol, "entryAt": "2026-12-12T10:00", "position": "لانگ",
            "entryPrice": 100, "quantity": 2, "exitPrice": 120, "fees": 1, **fields}


def create(client, symbol, **fields):
    return checked(client.post(TRADES, json=entry(symbol, **fields)))


def symbols(client):
    return [row["symbol"] for row in checked(client.get(TRADES))["trades"]]


def test_manual_journal_writes_survive_reopen_and_reject_stale_requests(devices):
    _, device = devices
    image = b"\x89PNG\r\n\x1a\n"
    data_url = "data:image/png;base64," + base64.b64encode(image).decode()
    with device("phone") as (client, path):
        first = create(client, "BTC/USDT", entryImage=data_url)
        second = create(client, "ETH/USDT")
        assert float(first["pnl"]) == 39
        assert client.get(first["entryImage"]).content == image
        assert "data:image" not in client.get(TRADES).text
        bad = client.post(TRADES, json=entry("BAD/USDT", entryImage="data:image/svg+xml;base64,PHN2Zz4="))
        assert bad.status_code == 422
        edited = checked(client.patch(f"{TRADES}/{first['id']}", json={
            **entry("SOL/USDT", mistake="saved"), "updatedAt": first["updatedAt"],
        }))
        assert client.patch(f"{TRADES}/{first['id']}", json={
            **entry("STALE/USDT"), "updatedAt": first["updatedAt"],
        }).status_code == 409
        revisions = [{key: row[key] for key in ("id", "updatedAt")} for row in (second, first)]
        assert client.request("DELETE", TRADES, json=revisions).status_code == 409
        assert symbols(client) == ["SOL/USDT", "ETH/USDT"]

    with device("phone") as (client, path):
        assert symbols(client) == ["SOL/USDT", "ETH/USDT"]
        assert client.get(edited["entryImage"]).content == image
        assert checked(client.request("DELETE", TRADES, json=[
            {key: row[key] for key in ("id", "updatedAt")} for row in (second, edited)
        ])) == {"deleted": 2}
    with device("phone") as (client, path):
        assert symbols(client) == []


def test_contents_first_push_update_and_second_device_pull(devices):
    remote, device = devices
    remote.head = None
    with device("laptop") as (client, path):
        assert checked(client.get(API + "status"))["enabled"] is False
        configure(client)
        assert checked(client.post(API + "test"))["ok"]
        assert checked(client.post(API + "pull"))["changed"] is False
        create(client, "BTC/USDT")
        assert checked(client.post(API + "push"))["changed"] is True
        first_sha = blob_sha(remote.content)
        create(client, "ETH/USDT")
        assert checked(client.post(API + "push"))["changed"] is True
        puts = [body for method, _, body in remote.calls if method == "PUT"]
        assert len(puts) == 2
        assert "sha" not in puts[0]
        assert puts[1]["sha"] == first_sha
        assert TOKEN_A.encode() not in remote.content
        assert checked(client.post(API + "push"))["changed"] is False
    with device("phone") as (client, path):
        configure(client, TOKEN_B, enabled=True)
        assert checked(client.post(API + "pull", json={"automatic": True}))["changed"] is True
        assert symbols(client) == ["BTC/USDT", "ETH/USDT"]
        status = checked(client.get(API + "status"))
        assert status["last_pull"]
        assert status["token_configured"]
        assert "github_token" not in status["settings"]
        assert checked(client.post(API + "pull"))["changed"] is False


def test_divergence_requires_confirmation_and_backup_is_restorable(devices):
    remote, device = devices
    with device("laptop") as (client, _):
        configure(client)
        create(client, "BASE/USDT")
        checked(client.post(API + "push"))
    with device("phone") as (client, _):
        configure(client, TOKEN_B)
        checked(client.post(API + "pull"))
        create(client, "REMOTE/USDT")
        checked(client.post(API + "push"))
    uploaded = remote.content
    with device("laptop") as (client, path):
        store = SyncStore(path)
        store.save({"device_preference": "dark"})
        create(client, "LOCAL/USDT")
        for request in (lambda: client.post(API + "pull"), lambda: client.post(API + "push")):
            assert request().status_code == 409
        assert store.queue().status == "conflict"
        assert symbols(client) == ["BASE/USDT", "LOCAL/USDT"]
        assert remote.content == uploaded
        assert checked(client.get(API + "status"))["error"]
        assert checked(client.post(API + "pull", json={"overwrite_local": True}))["changed"] is True
        assert symbols(client) == ["BASE/USDT", "REMOTE/USDT"]
        backup = store.backups()[0]
        backup_path = path.parent / "backups" / backup
        assert TOKEN_A.encode() not in backup_path.read_bytes()
        with closing(sqlite3.connect(backup_path)) as snapshot:
            assert snapshot.execute("PRAGMA integrity_check").fetchone() == ("ok",)
            assert snapshot.execute("SELECT 1 FROM sqlite_master WHERE name='settings'").fetchone() is None
        assert client.post(API + "restore", json={"backup": "../trade.sqlite3"}).status_code == 404
        for _ in range(6):
            checked(client.post(API + "restore", json={"backup": store.backups()[0]}))
        assert len(store.backups()) == 5
        assert all(TOKEN_A.encode() not in (backup_path.parent / name).read_bytes() for name in store.backups())
        assert store.settings()["github_token"] == TOKEN_A
        assert store.settings()["device_preference"] == "dark"


def test_restore_backup_recovers_previous_rows_and_preserves_settings_from_incoming(devices):
    remote, device = devices
    with device("laptop") as (client, path):
        configure(client)
        store = SyncStore(path)
        create(client, "REMOTE/USDT")
        snapshot_path = path.parent / "remote.sqlite3"
        snapshot_path.write_bytes(store.snapshot(TOKEN_A)[0])
        with closing(sqlite3.connect(snapshot_path)) as db, db:
            db.execute("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            db.execute("INSERT INTO settings VALUES (?, ?)", ("github_token", json.dumps(TOKEN_B)))
        remote.write(snapshot_path.read_bytes())
    with device("phone") as (client, path):
        configure(client, TOKEN_A)
        store = SyncStore(path)
        store.save({"local_setting": "preserve"})
        create(client, "LOCAL/USDT")
        checked(client.post(API + "pull", json={"overwrite_local": True}))
        assert symbols(client) == ["REMOTE/USDT"]
        assert store.settings()["github_token"] == TOKEN_A
        checked(client.post(API + "restore", json={"backup": store.backups()[0]}))
        assert symbols(client) == ["LOCAL/USDT"]
        assert store.settings()["local_setting"] == "preserve"
        backup = store.backups()[0]
        (path.parent / "backups" / backup).write_bytes(b"broken backup")
        assert client.post(API + "restore", json={"backup": backup}).status_code == 422
        assert symbols(client) == ["LOCAL/USDT"]


@pytest.mark.parametrize(("invalid_format", "status"), [("text", 422), ("schema", 422), ("sha", 502)])

def test_legacy_django_snapshot_restores_by_column_name_without_losing_journal_data(devices):
    remote, device = devices
    image = b"\x89PNG\r\n\x1a\nlegacy-journal-image"
    data_url = "data:image/png;base64," + base64.b64encode(image).decode()

    with device("laptop") as (client, path):
        configure(client)
        create(
            client,
            "REMOTE/USDT",
            entryImage=data_url,
            entrySetup="legacy setup description",
            mistake="legacy lesson retained",
        )
        store = SyncStore(path)
        payload, _ = store.snapshot(TOKEN_A)
        legacy_path = path.parent / "legacy-django-snapshot.sqlite3"
        legacy_path.write_bytes(payload)

        # Emulate an older Django snapshot: legacy migration metadata plus
        # a journal table with the same fields in a different physical order
        # and a semantically equivalent CHAR declaration.
        with closing(sqlite3.connect(legacy_path)) as db, db:
            info = db.execute("PRAGMA table_info('journal_trades')").fetchall()
            definitions = []
            names = []
            for row in reversed(info):
                name, declared_type, not_null, _default, primary_key = row[1:]
                names.append(name)
                sql_type = "CHAR(64)" if name == "symbol" else (declared_type or "BLOB")
                definition = f'"{name}" {sql_type}'
                if primary_key:
                    definition += " PRIMARY KEY"
                elif not_null:
                    definition += " NOT NULL"
                definitions.append(definition)

            db.execute(
                "CREATE TABLE journal_trades_legacy ("
                + ", ".join(definitions)
                + ")"
            )
            fields = ", ".join(f'"{name}"' for name in names)
            db.execute(
                f"INSERT INTO journal_trades_legacy ({fields}) "
                f"SELECT {fields} FROM journal_trades"
            )
            db.execute("DROP TABLE journal_trades")
            db.execute(
                "ALTER TABLE journal_trades_legacy RENAME TO journal_trades"
            )
            db.execute(
                "CREATE TABLE django_migrations "
                "(id INTEGER PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL)"
            )
            db.execute(
                "INSERT INTO django_migrations (app, name) VALUES (?, ?)",
                ("trade_persistence", "0005_journalimportbatch_journaltrade"),
            )

        remote.write(legacy_path.read_bytes())

        # A current snapshot must exclude all device-local migration metadata.
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(
                "CREATE TABLE django_migrations "
                "(id INTEGER PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL)"
            )
            db.execute(
                "INSERT INTO django_migrations (app, name) VALUES (?, ?)",
                ("trade_persistence", "0005_journalimportbatch_journaltrade"),
            )
        current_snapshot, _ = store.snapshot(TOKEN_A)
        with store._incoming(current_snapshot) as (uri, _, _), closing(
            sqlite3.connect(uri, uri=True)
        ) as snapshot_db:
            local_names = {
                row[0]
                for row in snapshot_db.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                )
            }
            assert "settings" not in local_names
            assert "github_sync_queue" not in local_names
            assert "migration" not in local_names
            assert "django_migrations" not in local_names

    with device("phone") as (client, path):
        configure(client, TOKEN_B)
        create(client, "LOCAL/USDT")
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(
                "CREATE TABLE django_migrations "
                "(id INTEGER PRIMARY KEY, app TEXT NOT NULL, name TEXT NOT NULL)"
            )
            db.execute(
                "INSERT INTO django_migrations (app, name) VALUES (?, ?)",
                ("local_device", "keep-local-migration-history"),
            )

        pulled = client.post(API + "pull", json={"overwrite_local": True})
        assert pulled.status_code == 200, pulled.text
        assert pulled.json()["changed"] is True
        assert symbols(client) == ["REMOTE/USDT"]

        trades = checked(client.get(TRADES))["trades"]
        assert trades[0]["entrySetup"] == "legacy setup description"
        assert trades[0]["mistake"] == "legacy lesson retained"
        assert client.get(trades[0]["entryImage"]).content == image

        with closing(sqlite3.connect(path)) as db:
            marker = db.execute(
                "SELECT app, name FROM django_migrations"
            ).fetchone()
        assert marker == ("local_device", "keep-local-migration-history")


def test_bad_remote_snapshot_does_not_replace_local_db(devices, invalid_format, status):
    remote, device = devices
    with device("laptop") as (client, path):
        configure(client)
        create(client, "LOCAL/USDT")
        if invalid_format == "sha":
            remote.write(SyncStore(path).snapshot(TOKEN_A)[0])
            remote.mismatched_blob = True
        elif invalid_format == "schema":
            invalid = path.parent / "other.sqlite3"
            with closing(sqlite3.connect(invalid)) as db:
                db.execute("CREATE TABLE other (id INTEGER)")
            remote.write(invalid.read_bytes())
        else:
            remote.write(b"Invalid SQLite file")
        rejected = client.post(API + "pull", json={"overwrite_local": True})
        assert rejected.status_code == status
        assert symbols(client) == ["LOCAL/USDT"]
        assert SyncStore(path).backups() == []


@pytest.mark.parametrize("phase", ["contents", "download"])
def test_large_snapshot_git_data_and_local_write_fence(devices, phase):
    remote, device = devices
    with device("laptop") as (client, path):
        configure(client)
        row = create(client, "LARGE/USDT")
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("UPDATE journal_trades SET raw_data = ? WHERE id = ?",
                       (json.dumps({"large": "x" * (1024 * 1024 + 2048)}), row["id"]))
        assert checked(client.post(API + "push"))["changed"] is True
        assert len(remote.content) > github_sync.CONTENTS_LIMIT
        assert [path for method, path, _ in remote.calls if method == "POST"] == [
            "/git/blobs", "/git/trees", "/git/commits",
        ]
    with device("phone") as (client, path):
        configure(client)
        row = create(client, "LOCAL/USDT")

        def local_write():
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("UPDATE journal_trades SET symbol = 'RACE' WHERE id = ?", (row["id"],))

        setattr(remote, "on_" + phase, local_write)
        assert client.post(API + "pull", json={"overwrite_local": True}).status_code == 409
        assert SyncStore(path).backups() == []
        assert symbols(client) == ["RACE"]
        setattr(remote, "on_" + phase, None)
        assert checked(client.post(API + "pull", json={"overwrite_local": True}))["changed"] is True
        assert symbols(client) == ["LARGE/USDT"]


@pytest.mark.parametrize("large", [False, True])
def test_remote_write_race_keeps_original_snapshot(devices, large):
    remote, device = devices
    with device("laptop") as (client, path):
        configure(client)
        create(client, "BASE/USDT")
        checked(client.post(API + "push"))
        original = remote.content
        row = create(client, "PENDING/USDT")
        if large:
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("UPDATE journal_trades SET raw_data = ? WHERE id = ?",
                           (json.dumps({"large": "x" * (1024 * 1024 + 2048)}), row["id"]))
            remote.race_on_tree = True
        else:
            remote.race_on_put = True
        assert client.post(API + "push").status_code == 409
        assert remote.content == original
        assert symbols(client) == ["BASE/USDT", "PENDING/USDT"]


def test_token_validation_redaction_and_network_errors(devices, caplog):
    remote, device = devices
    with device("laptop") as (client, path):
        configure(client)
        store = SyncStore(path)
        remote.private = False
        assert client.post(API + "test").status_code == 403
        remote.private = True
        invalid = client.put(API + "settings", json={"github_token": {"secret": TOKEN_B}})
        assert invalid.status_code == 422
        assert TOKEN_B not in invalid.text
        rejected_token = "ghp_rejected_test_credential"
        rejected = client.put(API + "settings", json={"github_token": rejected_token})
        assert rejected.status_code == 502
        assert rejected_token not in rejected.text
        assert store.settings()["github_token"] == TOKEN_A
        remote.fail = True
        for route in ("test", "pull", "push"):
            failed = client.post(API + route)
            assert failed.status_code == 502
            assert TOKEN_A not in failed.text
        assert "[redacted]" in client.get(API + "status").text
        assert TOKEN_A not in client.get(API + "status").text + caplog.text
        remote.fail = False
        remote.timeout = True
        assert "ReadTimeout" in client.post(API + "pull").json()["message"]
        assert client.get("/health").is_success
        assert client.post(API + "pull", headers={"Origin": "https://external.example"}).status_code == 403


def test_request_diagnostics_show_stages_and_status_without_secrets(devices, caplog):
    remote, device = devices
    with device("laptop") as (client, _), caplog.at_level("INFO", logger="uvicorn.error.trade_sync"):
        configure(client)
        caplog.clear()
        remote.fail = True
        response = client.post(
            API + "test", json={"github_token": TOKEN_A},
            headers={
                "X-Trade-Sync-Request-Id": "tm-fixture-1",
                "Cookie": "trade_session=fixture-cookie",
                "Authorization": "Bearer fixture-local-authorization",
            },
        )
        assert response.status_code == 502
        assert "GitHub HTTP 401" in response.json()["message"]
        assert all("request_id=tm-fixture-1 operation=test" in record.getMessage() for record in caplog.records)
        assert "stage=validate_request" in caplog.text
        assert "stage=github.repository.request" in caplog.text
        assert any("stage=github.repository.response" in line and "status=401" in line
                   for line in caplog.text.splitlines())
        assert any("stage=failed" in line and "status=502" in line for line in caplog.text.splitlines())
        assert all(secret not in caplog.text for secret in (
            TOKEN_A, "fixture-cookie", "fixture-local-authorization", GITHUB, "Bad credential",
        ))

        caplog.clear()
        remote.fail = False
        remote.timeout = True
        response = client.post(API + "test", headers={"X-Trade-Sync-Request-Id": TOKEN_B})
        assert response.status_code == 502
        assert any("stage=github.repository.failed" in line and "error=ReadTimeout" in line
                   for line in caplog.text.splitlines())
        assert TOKEN_B not in caplog.text and "GitHub mock timeout" not in caplog.text


def test_background_sync_pushes_a_committed_change_after_startup_pull(devices):
    remote, device = devices
    with device("phone") as (client, _):
        configure(client, enabled=True)
        checked(client.post(API + "pull", json={"automatic": True}))
        create(client, "AUTOMATIC/USDT")
        deadline = monotonic() + 6
        while not checked(client.get(API + "status"))["last_push"] and monotonic() < deadline:
            sleep(0.1)
        assert remote.content is not None
        assert checked(client.get(API + "status"))["last_push"]


def test_outbox_survives_restart_and_retries_offline_with_backoff(devices, monkeypatch):
    remote, device = devices
    clock = [1000]
    monkeypatch.setattr(github_sync_store, "time", lambda: clock[0])
    with device("phone") as (client, path):
        configure(client, enabled=True)
        remote.timeout = True
        create(client, "OFFLINE/USDT")
        store = SyncStore(path)
        assert store.queue().status == "pending"
        assert client.post(API + "push").status_code == 502
        failed = store.queue()
        assert (failed.attempts, failed.retry_at) == (1, 1005)

    monkeypatch.setattr(github_sync, "QUEUE_POLL_SECONDS", 0.05)
    with device("phone") as (client, path):
        store = SyncStore(path)
        assert store.queue() == failed
        sleep(0.15)
        assert store.queue() == failed
        clock[0] = 1005
        deadline = monotonic() + 3
        while store.queue().attempts < 2 and monotonic() < deadline:
            sleep(0.025)
        deadline = monotonic() + 3
        while store.queue().status == "in_progress" and monotonic() < deadline:
            sleep(0.025)
        assert (store.queue().status, store.queue().attempts, store.queue().retry_at) == ("pending", 2, 1015)
        remote.timeout = False
        clock[0] = 1015
        deadline = monotonic() + 3
        while store.queue().status != "completed" and monotonic() < deadline:
            sleep(0.025)
        assert store.queue().status == "completed"
        sleep(0.15)
        assert len([call for call in remote.calls if call[0] == "PUT"]) == 1
        assert symbols(client) == ["OFFLINE/USDT"]


@pytest.mark.parametrize("newer_edit", [False, True])
def test_lost_push_acknowledgement_reconciles_without_a_duplicate(devices, newer_edit):
    remote, device = devices
    with device("phone") as (client, path):
        configure(client)
        create(client, "BASE/USDT")
        checked(client.post(API + "push"))
        create(client, "AMBIGUOUS/USDT")
        remote.commit_then_timeout = True
        assert client.post(API + "push").status_code == 502
        store = SyncStore(path)
        assert store.queue().upload_blob == blob_sha(remote.content)
        if newer_edit:
            create(client, "NEWER/USDT")
        pending = store.queue()

    with device("phone") as (client, path):
        store = SyncStore(path)
        assert store.queue() == pending
        assert checked(client.post(API + "push"))["changed"] == newer_edit
        assert store.queue().status == "completed"
        assert len([call for call in remote.calls if call[0] == "PUT"]) == 2 + newer_edit
        assert store.describe(remote.content) == store.version()
        with store._incoming(remote.content) as (uri, _, _), closing(sqlite3.connect(uri, uri=True)) as db:
            objects = {name for (name,) in db.execute("SELECT name FROM sqlite_master")}
            assert "github_sync_queue" not in objects and "settings" not in objects
            assert not any(name.startswith(github_sync_store.QUEUE_TRIGGER_PREFIX) for name in objects)


def test_new_local_edit_fences_stale_upload(devices):
    remote, device = devices
    with device("phone") as (client, path):
        configure(client)
        choice = create(client, "BASE/USDT")
        checked(client.post(API + "push"))
        old = remote.content
        changed = checked(client.patch(f"{TRADES}/{choice['id']}", json={
            "symbol": "PENDING/USDT", "updatedAt": choice["updatedAt"],
        }))

        def local_write():
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("UPDATE journal_trades SET symbol = 'NEWER/USDT' WHERE id = ?", (changed["id"],))

        remote.on_contents = local_write
        assert checked(client.post(API + "push"))["changed"] is False
        assert remote.content == old
        assert SyncStore(path).queue().status == "pending"
        remote.on_contents = None
        checked(client.post(API + "push"))
        assert symbols(client) == ["NEWER/USDT"]
        assert SyncStore(path).describe(remote.content) == SyncStore(path).version()


def test_remote_rollback_and_restored_local_data_are_not_auto_uploaded(devices, monkeypatch):
    remote, device = devices
    with device("phone") as (client, path):
        configure(client)
        create(client, "BASE/USDT")
        checked(client.post(API + "push"))
        older = remote.head, remote.file_commit, remote.content
        create(client, "NEWER/USDT")
        checked(client.post(API + "push"))
        newer = remote.head, remote.file_commit, remote.content
        remote.head, remote.file_commit, remote.content = older
        assert client.post(API + "pull").status_code == 409
        assert symbols(client) == ["BASE/USDT", "NEWER/USDT"]
        assert SyncStore(path).queue().status == "conflict"
        remote.head, remote.file_commit, remote.content = newer

    with device("other") as (client, _):
        configure(client, TOKEN_B)
        checked(client.post(API + "pull"))
        create(client, "THIRD/USDT")
        checked(client.post(API + "push"))
    other_version = remote.content

    monkeypatch.setattr(github_sync, "QUEUE_POLL_SECONDS", 0.05)
    with device("phone") as (client, path):
        checked(client.post(API + "pull"))
        configure(client, enabled=True)
        store = SyncStore(path)
        checked(client.post(API + "restore", json={"backup": store.backups()[0]}))
        sleep(0.15)
        assert store.queue().status == "conflict"
        assert symbols(client) == ["BASE/USDT", "NEWER/USDT"]
        assert remote.content == other_version
