"""Sync the local database with a private GitHub repository."""

import asyncio
import base64
import binascii
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha1
import json
import logging
from pathlib import Path
import re
import sqlite3
from time import monotonic
from urllib.parse import quote
from uuid import uuid4

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StrictBool, field_validator
from starlette.concurrency import run_in_threadpool

from app.infrastructure.persistence.database import DB
from app.infrastructure.persistence.github_sync_store import (
    MAX_SNAPSHOT_BYTES, DatabaseVersion, QueuedUpload, SyncError, SyncStore,
)


CONTENTS_LIMIT = 1024 * 1024
QUEUE_POLL_SECONDS = 2
_logger = logging.getLogger("uvicorn.error.trade_sync")
_sync_trace: ContextVar[tuple[str, str, float] | None] = ContextVar("github_sync_trace", default=None)


def _log_stage(stage: str, *, status: int | None = None, error: Exception | None = None) -> None:
    trace = _sync_trace.get()
    if trace is not None:
        request_id, operation, started = trace
        _logger.info(
            "github_sync request_id=%s operation=%s stage=%s elapsed_ms=%d status=%s error=%s",
            request_id, operation, stage, int((monotonic() - started) * 1000), status,
            type(error).__name__ if error is not None else None,
        )


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _result(message: str, *, changed: bool = False) -> dict:
    return {"ok": True, "message": message, "changed": changed}


class GitHubSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    github_owner: str = Field(default="", max_length=39, pattern=r"^(?:[A-Za-z0-9][A-Za-z0-9-]*)?$")
    github_repo: str = Field(default="", max_length=100, pattern=r"^[A-Za-z0-9_.-]*$")
    github_branch: str = Field(default="main", min_length=1, max_length=255)
    github_db_path: str = Field(default="trade.sqlite3", min_length=1, max_length=512)
    github_token: SecretStr = Field(default=SecretStr(""), max_length=512)
    sync_enabled: StrictBool = False

    @field_validator("github_branch", "github_db_path")
    @classmethod
    def valid_path(cls, value: str) -> str:
        if re.search(r"[\x00-\x1f\x7f\\]", value) or any(
            part in {"", ".", ".."} or part.casefold() == ".git" for part in value.split("/")
        ):
            raise ValueError("Use a relative GitHub path or branch name.")
        return value

    @property
    def token(self) -> str:
        return self.github_token.get_secret_value()

    @property
    def destination(self) -> tuple:
        return self.github_owner, self.github_repo, self.github_branch, self.github_db_path

    def require_connection(self) -> None:
        if not self.github_owner or self.github_repo in {"", ".", ".."} or not self.token:
            raise SyncError("Enter the GitHub owner, repository, and personal access token.")
        if not re.fullmatch(r"[A-Za-z0-9_-]+", self.token) or any(self.token in item for item in self.destination):
            raise SyncError("Enter the token only in the personal access token field.")


class SyncRequest(BaseModel):
    automatic: StrictBool = False
    overwrite_local: StrictBool = False


class RestoreRequest(BaseModel):
    backup: str


async def _body(request: Request) -> dict:
    try:
        value = json.loads(await request.body() or b"{}")
    except (ValueError, UnicodeError) as exc:
        raise SyncError("Expected a JSON object.", 422) from exc
    if not isinstance(value, dict):
        raise SyncError("Expected a JSON object.", 422)
    return value


def _client(config: GitHubSettings) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url="https://api.github.com",
        headers={
            "Authorization": f"Bearer {config.token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
        timeout=httpx.Timeout(15, connect=5),
        follow_redirects=False,
    )


def _blob_sha(payload: bytes) -> str:
    digest = sha1(f"blob {len(payload)}\0".encode(), usedforsecurity=False)
    digest.update(payload)
    return digest.hexdigest()


@dataclass(frozen=True)
class RemoteFile:
    commit: str
    blob: str
    size: int
    encoded: str | None = None

    def state(self, digest: str) -> dict:
        return {"base_commit": self.commit, "base_blob": self.blob, "synced_digest": digest}


class GitHub:
    def __init__(self, config: GitHubSettings, client: httpx.AsyncClient):
        self.config = config
        self.client = client
        self.repo = f"/repos/{config.github_owner}/{config.github_repo}"
        self.contents = "/contents/" + quote(config.github_db_path, safe="/")
        self.heads = "/heads/" + quote(config.github_branch, safe="/")

    def safe_message(self, message: object) -> str:
        return str(message).replace(self.config.token, "[redacted]")[:300]

    async def request(self, method: str, path: str, *, stage: str, allow: tuple[int, ...] = (), **kwargs):
        _log_stage(f"github.{stage}.request")
        try:
            response = await self.client.request(method, self.repo + path, **kwargs)
        except httpx.RequestError as exc:
            _log_stage(f"github.{stage}.failed", error=exc)
            detail = self.safe_message(exc)
            raise SyncError(f"GitHub connection failed ({type(exc).__name__}): {detail}", 502) from exc
        _log_stage(f"github.{stage}.response", status=response.status_code)
        if response.status_code in allow:
            return None
        if not response.is_success:
            try:
                message = response.json().get("message", "")
            except (ValueError, AttributeError):
                message = ""
            message = self.safe_message(message)
            code = response.status_code
            status = 409 if code == 409 else 502
            raise SyncError(f"GitHub HTTP {code}" + (f": {message}" if message else "."), status)
        try:
            return response.json()
        except ValueError as exc:
            _log_stage(f"github.{stage}.invalid_json", status=response.status_code, error=exc)
            raise

    async def head(self) -> str | None:
        repository = await self.request("GET", "", stage="repository")
        _log_stage("validate_repository")
        if repository.get("private") is not True:
            raise SyncError("Choose a private GitHub repository.", 403)
        if repository.get("permissions", {}).get("push") is False:
            raise SyncError("The GitHub token needs write access to repository contents.", 403)
        branch = await self.request("GET", "/git/ref" + self.heads, stage="branch", allow=(409,))
        if branch is None:
            if self.config.github_branch != repository.get("default_branch"):
                raise SyncError("Use the default branch or initialize the repository first.")
            return None
        return branch["object"]["sha"]

    async def file(self, head: str | None) -> RemoteFile | None:
        if head is None:
            return None
        data = await self.request(
            "GET", self.contents, stage="contents", allow=(404,), params={"ref": head},
            headers={"Accept": "application/vnd.github.object+json"},
        )
        if data is None:
            return None
        if not isinstance(data, dict) or data.get("type") != "file":
            raise SyncError("The GitHub database path must point to a file.")
        size = data["size"]
        if size > MAX_SNAPSHOT_BYTES:
            raise SyncError("The GitHub snapshot exceeds 100 MiB.", 413)
        commits = await self.request(
            "GET", "/commits", stage="file_history",
            params={"path": self.config.github_db_path, "sha": head, "per_page": 1},
        )
        if not commits:
            raise SyncError("GitHub did not return a commit for the database file.", 502)
        return RemoteFile(
            commits[0]["sha"], data["sha"], size,
            data.get("content") if data.get("encoding") == "base64" else None,
        )

    async def download(self, remote: RemoteFile) -> bytes:
        encoded = remote.encoded
        if encoded is None:
            blob = await self.request("GET", f"/git/blobs/{remote.blob}", stage="download_blob")
            if blob.get("encoding") != "base64":
                raise SyncError("GitHub returned an unsupported blob encoding.", 502)
            encoded = blob["content"]
        try:
            content = base64.b64decode("".join(encoded.split()), validate=True)
        except (binascii.Error, ValueError) as exc:
            raise SyncError("GitHub returned invalid Base64 data.", 502) from exc
        if len(content) != remote.size or _blob_sha(content) != remote.blob:
            raise SyncError("The downloaded file does not match the GitHub blob SHA.", 502)
        return content

    async def check_history(self, base: str | None, remote: RemoteFile | None) -> None:
        if not base or remote is None or remote.commit == base:
            return
        comparison = await self.request(
            "GET", f"/compare/{quote(base, safe='')}...{quote(remote.commit, safe='')}", stage="compare_history",
            allow=(404, 409, 422), params={"per_page": 1},
        )
        if not comparison or comparison.get("status") != "ahead":
            raise SyncError("GitHub history changed or moved backward. Review both versions before syncing.", 409)

    async def upload(self, payload: bytes, state: dict, head: str | None, remote: RemoteFile | None) -> RemoteFile:
        message = f"sync: {_now()} from {state['device_id']}"
        encoded = base64.b64encode(payload).decode("ascii")
        if len(payload) <= CONTENTS_LIMIT:
            body = {"message": message, "content": encoded}
            if head is not None:
                body["branch"] = self.config.github_branch
            if remote is not None:
                body["sha"] = remote.blob
            uploaded = await self.request("PUT", self.contents, stage="write_contents", json=body)
            return RemoteFile(uploaded["commit"]["sha"], uploaded["content"]["sha"], len(payload))
        if head is None:
            raise SyncError("Initialize the GitHub branch with a commit before pushing a database over 1 MiB.", 409)
        parent = await self.request("GET", f"/git/commits/{head}", stage="read_commit")
        blob = await self.request("POST", "/git/blobs", stage="write_blob", json={"encoding": "base64", "content": encoded})
        tree = await self.request(
            "POST", "/git/trees", stage="write_tree",
            json={"base_tree": parent["tree"]["sha"], "tree": [
                {"path": self.config.github_db_path, "mode": "100644", "type": "blob", "sha": blob["sha"]},
            ]},
        )
        commit = await self.request(
            "POST", "/git/commits", stage="write_commit",
            json={"message": message, "tree": tree["sha"], "parents": [head]},
        )
        branch = await self.request("GET", "/git/ref" + self.heads, stage="recheck_branch")
        if branch["object"]["sha"] != head:
            raise SyncError("The GitHub branch changed during upload. Pull before pushing again.", 409)
        await self.request(
            "PATCH", "/git/refs" + self.heads, stage="update_branch", json={"sha": commit["sha"], "force": False},
        )
        return RemoteFile(commit["sha"], blob["sha"], len(payload))


class SyncService:
    def __init__(self, store: SyncStore):
        self.store = store
        self.lock = asyncio.Lock()

    async def status(self) -> dict:
        _log_stage("read_status")
        state = await run_in_threadpool(self.store.settings)
        queue = await run_in_threadpool(self.store.queue)
        config = self.config(state)
        return {
            "enabled": config.sync_enabled, "last_pull": state.get("last_pull"),
            "last_push": state.get("last_push"), "error": state.get("error"),
            "settings": config.model_dump(exclude={"github_token"}),
            "token_configured": bool(config.token),
            "backups": await run_in_threadpool(self.store.backups),
            "queue": {
                "status": queue.status, "revision": queue.revision, "attempts": queue.attempts,
                "retry_at": datetime.fromtimestamp(queue.retry_at, timezone.utc).isoformat()
                if queue.status == "pending" and queue.retry_at else None,
            },
        }

    @staticmethod
    def config(state: dict, values: dict | None = None) -> GitHubSettings:
        fields = {key: state[key] for key in GitHubSettings.model_fields if key in state}
        if values is not None:
            fields.update(values)
            if fields.get("github_token") == "":
                fields["github_token"] = state.get("github_token", "")
        return GitHubSettings.model_validate(fields)

    async def remember(self, state: dict, **values) -> None:
        updates = {key: value for key, value in values.items() if state.get(key) != value}
        if updates:
            await run_in_threadpool(self.store.save, updates)

    async def connection_settings(self, values: dict, save: bool) -> dict:
        _log_stage("wait_for_lock")
        async with self.lock:
            _log_stage("validate_settings")
            state = await run_in_threadpool(self.store.settings)
            config = self.config(state, values)
            previous = self.config(state)
            disabling = save and not config.sync_enabled and config.destination == previous.destination and config.token == previous.token
            if not disabling:
                config.require_connection()
                async with _client(config) as client:
                    await GitHub(config, client).head()
            if save:
                updates = config.model_dump(exclude={"github_token"})
                updates["github_token"] = config.token
                destination_changed = config.destination != previous.destination
                if destination_changed:
                    updates.update(base_commit=None, base_blob=None, synced_digest=None, last_pull=None, last_push=None)
                await run_in_threadpool(self.store.configure, {**updates, "error": None}, destination_changed)
                return _result("GitHub sync settings saved.")
            return _result("Connected to the private GitHub repository.")

    async def reconcile_upload(self, state: dict, remote: RemoteFile | None, entry: QueuedUpload) -> None:
        if remote and entry.upload_digest and remote.blob == entry.upload_blob:
            updates = remote.state(entry.upload_digest)
            await self.remember(state, **updates, last_push=_now(), error=None)
            state.update(updates)

    async def pull(
        self, github: GitHub, state: dict, remote: RemoteFile | None, options: SyncRequest,
        current: DatabaseVersion, entry: QueuedUpload,
    ) -> dict:
        stamp = _now()
        clear_error = {} if entry.status == "conflict" else {"error": None}
        if remote is None:
            if state.get("base_blob"):
                raise SyncError("The previously synced file was removed from GitHub.", 409)
            await self.remember(state, last_pull=stamp, **clear_error)
            return _result("There is no database on GitHub yet.")
        if remote.blob == state.get("base_blob"):
            updates = {"base_commit": remote.commit, "last_pull": stamp}
            if current.digest == state.get("synced_digest"):
                await run_in_threadpool(self.store.complete, entry.revision, {**updates, "error": None})
            else:
                await self.remember(state, **updates, **clear_error)
            return _result("The GitHub database content has not changed.")
        _log_stage("download_snapshot")
        payload = await github.download(remote)
        _log_stage("validate_snapshot")
        incoming = await run_in_threadpool(self.store.describe, payload)
        updates = {**remote.state(incoming.digest), "last_pull": stamp}
        if incoming == current:
            await run_in_threadpool(self.store.complete, entry.revision, {**updates, "error": None})
            return _result("The local database already matches GitHub.")
        if incoming.digest == state.get("synced_digest"):
            await self.remember(state, **{**updates, **clear_error})
            return _result("The GitHub database still matches the last sync.")
        has_local_edits = current.digest != state["synced_digest"] if state.get("synced_digest") else current.has_data
        if has_local_edits and (options.automatic or not options.overwrite_local):
            raise SyncError("Local and GitHub data both changed. Review the data before confirming a pull.", 409)
        _log_stage("apply_snapshot")
        await run_in_threadpool(
            self.store.restore, payload, current, github.config.token, {**updates, "error": None}, pulled=True,
        )
        return _result("Database pulled from GitHub. A local backup was saved.", changed=True)

    async def push(self, github: GitHub, state: dict, entry: QueuedUpload) -> dict:
        _log_stage("create_snapshot")
        payload, version = await run_in_threadpool(self.store.snapshot, github.config.token)
        blob = _blob_sha(payload)
        head = await github.head()
        remote = await github.file(head)
        await github.check_history(state.get("base_commit"), remote)
        await self.reconcile_upload(state, remote, entry)
        if remote is None and state.get("base_blob"):
            raise SyncError("The previously synced file was removed from GitHub.", 409)
        if remote is not None:
            matches = remote.blob == blob or (
                remote.blob == state.get("base_blob") and state.get("synced_digest") == version.digest
            )
            if not matches and remote.blob != state.get("base_blob"):
                content = await github.download(remote)
                incoming = await run_in_threadpool(self.store.describe, content)
                matches = incoming == version
                if not matches and incoming.digest != state.get("synced_digest"):
                    raise SyncError("The GitHub database changed. Pull before pushing local edits.", 409)
            if matches:
                await run_in_threadpool(self.store.complete, entry.revision, {
                    **remote.state(version.digest), "last_push": _now(), "error": None,
                })
                return _result("GitHub already has this database.")
        staged = await run_in_threadpool(self.store.stage_upload, entry.revision, version.digest, blob)
        if not staged:
            await run_in_threadpool(self.store.defer)
            return _result("A newer local change is queued for upload.")
        uploaded = await github.upload(payload, state, head, remote)
        if uploaded.blob != blob:
            raise SyncError("GitHub did not acknowledge the uploaded database SHA.", 502)
        _log_stage("verify_upload")
        confirmed = await github.file(await github.head())
        if confirmed is None:
            raise SyncError("The uploaded database could not yet be verified on GitHub.", 502)
        if confirmed.blob != blob:
            raise SyncError("GitHub changed before upload verification. Both versions need review.", 409)
        await run_in_threadpool(self.store.complete, entry.revision, {
            **confirmed.state(version.digest), "last_push": _now(), "error": None,
        })
        return _result("Database pushed to GitHub.", changed=True)

    async def sync(self, action: str, options: SyncRequest) -> dict:
        async with self.lock:
            state = await run_in_threadpool(self.store.settings)
            config = self.config(state)
            if options.automatic and not config.sync_enabled:
                return _result("Automatic GitHub sync is inactive.")
            try:
                if action == "push":
                    entry = await run_in_threadpool(self.store.claim, options.automatic)
                    if entry is None:
                        return _result("No queued upload is ready.")
                    _log_stage("queue_claimed")
                else:
                    _log_stage("read_queue")
                    entry = await run_in_threadpool(self.store.queue)
                _log_stage("validate_settings")
                config.require_connection()
                async with _client(config) as client:
                    github = GitHub(config, client)
                    if action == "push":
                        return await self.push(github, state, entry)
                    current = await run_in_threadpool(self.store.version)
                    remote = await github.file(await github.head())
                    if options.automatic or not options.overwrite_local:
                        await github.check_history(state.get("base_commit"), remote)
                    await self.reconcile_upload(state, remote, entry)
                    return await self.pull(github, state, remote, options, current, entry)
            except (SyncError, sqlite3.Error, OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
                error = _public_error(exc)
                _log_stage("sync_failed", status=error.status, error=exc)
                await run_in_threadpool(self.store.defer, retry=action == "push", error=error)
                raise error from None

    async def restore(self, name: str) -> dict:
        async with self.lock:
            state = await run_in_threadpool(self.store.settings)
            version = await run_in_threadpool(self.store.version)
            payload = await run_in_threadpool(self.store.read_backup, name)
            message = "Backup restored locally. Review the restored version before pushing it to GitHub."
            await run_in_threadpool(self.store.restore, payload, version, self.config(state).token, {"error": message})
            return _result(message, changed=True)

    async def watch(self) -> None:
        while True:
            await asyncio.sleep(QUEUE_POLL_SECONDS)
            trace = _sync_trace.set((uuid4().hex, "worker_push", monotonic()))
            try:
                await self.sync("push", SyncRequest(automatic=True))
            except (SyncError, sqlite3.Error, OSError, ValueError):
                continue
            finally:
                _sync_trace.reset(trace)


def _public_error(error: Exception) -> SyncError:
    if isinstance(error, SyncError):
        return error
    if isinstance(error, (sqlite3.Error, OSError)):
        return SyncError("Local sync storage is unavailable. Check file access and try again.", 503)
    return SyncError("Invalid sync settings or unexpected GitHub response.", 422)


@asynccontextmanager
async def _lifespan(app):
    service = SyncService(SyncStore(Path(DB.path)))
    await run_in_threadpool(service.store.initialize)
    app.state.github_sync = service
    task = asyncio.create_task(service.watch())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


router = APIRouter(prefix="/api/github", tags=["github-sync"], lifespan=_lifespan)


async def _respond(request: Request, action: str, operation):
    request_id = request.headers.get("x-trade-sync-request-id", "")
    if not re.fullmatch(r"tm-[a-z0-9]{1,12}-[a-z0-9]{1,8}", request_id):
        request_id = uuid4().hex
    trace = _sync_trace.set((request_id, action, monotonic()))
    _log_stage("request")
    try:
        result = await operation()
        _log_stage("complete", status=200)
        return result
    except (SyncError, sqlite3.Error, OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        error = _public_error(exc)
        _log_stage("failed", status=error.status, error=exc)
        return JSONResponse(status_code=error.status, content={"ok": False, "message": str(error)})
    except Exception as exc:
        _log_stage("failed", status=500, error=exc)
        raise
    finally:
        _sync_trace.reset(trace)


async def _write_body(request: Request) -> dict:
    _log_stage("validate_request")
    origin = request.headers.get("origin")
    if origin and origin not in {
        str(request.base_url).rstrip("/"), "http://localhost:5173", "http://127.0.0.1:5173",
    }:
        raise SyncError("Sync requests must come from the local app.", 403)
    return await _body(request)


@router.get("/status")
async def github_status(request: Request):
    return await _respond(request, "status", request.app.state.github_sync.status)


@router.post("/test")
async def github_test(request: Request):
    async def test():
        return await request.app.state.github_sync.connection_settings(await _write_body(request), save=False)
    return await _respond(request, "test", test)


@router.put("/settings")
async def github_settings(request: Request):
    async def save():
        return await request.app.state.github_sync.connection_settings(await _write_body(request), save=True)
    return await _respond(request, "settings", save)


async def _sync_request(request: Request, action: str):
    async def sync():
        options = SyncRequest.model_validate(await _write_body(request))
        _log_stage("wait_for_lock")
        return await request.app.state.github_sync.sync(action, options)
    return await _respond(request, action, sync)


@router.post("/pull")
async def github_pull(request: Request):
    return await _sync_request(request, "pull")


@router.post("/push")
async def github_push(request: Request):
    return await _sync_request(request, "push")


@router.post("/restore")
async def github_restore(request: Request):
    async def restore():
        options = RestoreRequest.model_validate(await _write_body(request))
        return await request.app.state.github_sync.restore(options.backup)
    return await _respond(request, "restore", restore)
