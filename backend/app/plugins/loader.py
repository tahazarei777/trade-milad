import importlib.util, json, logging
from pathlib import Path
from fastapi import FastAPI, APIRouter
from fastapi.staticfiles import StaticFiles

logger = logging.getLogger(__name__)
PLUGINS_DIR = Path(__file__).resolve().parents[3] / "plugins"  # repo_root/plugins

def register_plugins(app: FastAPI) -> None:
    registry = APIRouter(prefix="/api/plugins", tags=["plugins"])
    manifests = []
    if PLUGINS_DIR.exists():
        for d in sorted(PLUGINS_DIR.iterdir()):
            mf = d / "manifest.json"
            if not d.is_dir() or not mf.exists():
                continue
            try:
                manifest = json.loads(mf.read_text(encoding="utf-8"))
                pid = manifest["id"]
                backend = d / "backend" / "plugin.py"
                if backend.exists():
                    spec = importlib.util.spec_from_file_location(f"trade_plugin_{pid}", backend)
                    mod = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(mod)
                    router = getattr(mod, "router", None)
                    if router is not None:
                        app.include_router(router, prefix=f"/api/plugins/{pid}")
                front = d / "frontend"
                if front.exists():
                    app.mount(f"/plugins/{pid}", StaticFiles(directory=str(front)), name=f"plugin_{pid}")
                    manifest["frontend_url"] = f"/plugins/{pid}/index.js"
                manifests.append(manifest)
                logger.info("Loaded plugin: %s", pid)
            except Exception:
                logger.exception("Failed to load plugin at %s", d)

    @registry.get("")
    def list_plugins():
        return {"plugins": manifests}

    app.include_router(registry)