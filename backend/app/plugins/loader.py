from __future__ import annotations

import importlib.util
import json
import logging
import re
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI
from fastapi.staticfiles import StaticFiles

logger = logging.getLogger(__name__)

# backend/app/plugins/loader.py -> repository_root/plugins
PLUGINS_DIR = Path(__file__).resolve().parents[3] / "plugins"
PLUGIN_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")


def _load_backend_module(plugin_id: str, backend_file: Path) -> Any:
    module_name = f"trade_plugin_{plugin_id.replace('-', '_')}"
    spec = importlib.util.spec_from_file_location(module_name, backend_file)

    if spec is None or spec.loader is None:
        raise ImportError(f"Could not create an import spec for {backend_file}")

    module = importlib.util.module_from_spec(spec)
    # Keep the module registered while it executes. This is important for
    # decorators and libraries that inspect sys.modules during import.
    sys.modules[module_name] = module

    try:
        spec.loader.exec_module(module)
    except Exception:
        sys.modules.pop(module_name, None)
        raise

    return module


def _read_manifest(plugin_dir: Path) -> dict[str, Any]:
    manifest_path = plugin_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    if not isinstance(manifest, dict):
        raise ValueError("Plugin manifest must contain a JSON object")

    plugin_id = manifest.get("id")
    title = manifest.get("title")

    if not isinstance(plugin_id, str) or not PLUGIN_ID_PATTERN.fullmatch(plugin_id):
        raise ValueError("Manifest id must contain lowercase letters, digits, '_' or '-'")

    if not isinstance(title, str) or not title.strip():
        raise ValueError("Manifest title is required")

    manifest.setdefault("version", "0.1.0")
    manifest.setdefault("kind", "tool")
    manifest.setdefault("activation_mode", "exclusive")
    manifest.setdefault("placement", "left-toolbar")
    manifest.setdefault("description", "")

    if manifest["activation_mode"] not in {"exclusive", "persistent"}:
        raise ValueError("activation_mode must be 'exclusive' or 'persistent'")

    return manifest


def register_plugins(app: FastAPI) -> None:
    """Discover trusted local plugins and register their API/static assets."""
    registry = APIRouter(prefix="/api/plugins", tags=["plugins"])
    manifests: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    root = PLUGINS_DIR.resolve()
    if root.exists():
        for candidate in sorted(root.iterdir(), key=lambda item: item.name.lower()):
            if not candidate.is_dir() or not (candidate / "manifest.json").is_file():
                continue

            try:
                plugin_dir = candidate.resolve()
                if root not in plugin_dir.parents:
                    raise ValueError("Plugin directory must be located inside plugins/")

                manifest = _read_manifest(plugin_dir)
                plugin_id = manifest["id"]

                if plugin_id in seen_ids:
                    raise ValueError(f"Duplicate plugin id: {plugin_id}")
                seen_ids.add(plugin_id)

                backend_file = plugin_dir / "backend" / "plugin.py"
                if backend_file.is_file():
                    module = _load_backend_module(plugin_id, backend_file)
                    plugin_router = getattr(module, "router", None)
                    if plugin_router is not None:
                        if not isinstance(plugin_router, APIRouter):
                            raise TypeError("backend/plugin.py router must be a FastAPI APIRouter")
                        app.include_router(
                            plugin_router,
                            prefix=f"/api/plugins/{plugin_id}",
                        )

                frontend_dir = plugin_dir / "frontend"
                entry_file = frontend_dir / "index.js"
                if entry_file.is_file():
                    app.mount(
                        f"/plugins/{plugin_id}",
                        StaticFiles(directory=str(frontend_dir)),
                        name=f"plugin_{plugin_id}",
                    )
                    manifest["frontend_url"] = f"/plugins/{plugin_id}/index.js"
                else:
                    manifest["frontend_url"] = None

                manifests.append(manifest)
                logger.info("Loaded plugin: %s", plugin_id)

            except Exception:
                logger.exception("Failed to load plugin directory: %s", candidate)

    @registry.get("")
    async def list_plugins() -> dict[str, list[dict[str, Any]]]:
        return {"plugins": manifests}

    app.include_router(registry)
    logger.info("Plugin discovery completed: %d plugin(s)", len(manifests))
