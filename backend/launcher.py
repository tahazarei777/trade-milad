
from __future__ import annotations

import os
import shutil
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path


def bundle_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)

    return Path(__file__).resolve().parents[1]


def choose_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def open_browser_when_ready(url: str) -> None:
    deadline = time.monotonic() + 40
    health_url = url.rstrip("/") + "/health"

    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=1) as response:
                if response.status == 200:
                    webbrowser.open(url)
                    return
        except Exception:
            time.sleep(0.3)


def main() -> None:
    root = bundle_root()
    frontend_dist = root / "frontend" / "dist"

    if not (frontend_dist / "index.html").is_file():
        raise RuntimeError(
            f"Frontend build is missing: {frontend_dist}"
        )

    if getattr(sys, "frozen", False):
        # Production: database next to Trade.exe
        data_dir = Path(sys.executable).resolve().parent
    else:
        # Development: persistent user data directory
        local_app_data = Path(
            os.environ.get(
                "LOCALAPPDATA",
                str(Path.home() / "AppData" / "Local"),
            )
        )
        data_dir = local_app_data / "Trade"

    data_dir.mkdir(parents=True, exist_ok=True)

    target_database = data_dir / "trade.sqlite3"

    # Preserve an existing development database on first launch.
    source_database = Path(__file__).resolve().parent / "db.sqlite3"

    if (
        not getattr(sys, "frozen", False)
        and source_database.is_file()
        and not target_database.exists()
    ):
        shutil.copy2(source_database, target_database)

    os.environ["TRADE_DATA_DIR"] = str(data_dir)
    os.environ["TRADE_FRONTEND_DIST"] = str(frontend_dist)
    os.environ.setdefault(
        "DJANGO_SETTINGS_MODULE",
        "app.config.django_settings",
    )

    from app.main import app
    from django.core.management import call_command

    print(f"Trade data directory: {data_dir}")
    print("Checking/updating SQLite database...")

    call_command(
        "migrate",
        interactive=False,
        verbosity=1,
    )

    import uvicorn

    port = choose_port()
    url = f"http://127.0.0.1:{port}"

    threading.Thread(
        target=open_browser_when_ready,
        args=(url,),
        daemon=True,
        name="trade-browser-opener",
    ).start()

    print("\nTrade is running.")
    print(f"URL: {url}")
    print(f"Database: {target_database}")
    print("Keep this window open while using Trade. Press Ctrl+C to stop.\n")

    uvicorn.run(
        app,
        host="127.0.0.1",
        port=port,
        log_level="info",
    )


if __name__ == "__main__":
    if sys.platform == "win32":
        import multiprocessing

        multiprocessing.freeze_support()

    main()
