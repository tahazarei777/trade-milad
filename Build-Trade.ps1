$ErrorActionPreference = 'Stop'

# Build a self-contained Windows executable for the Trade application.
# Run this script from any PowerShell window; it locates the project by its own path.

$Root = (Resolve-Path $PSScriptRoot).Path
$Backend = Join-Path $Root 'backend'
$Frontend = Join-Path $Root 'frontend'
$SettingsFile = Join-Path $Backend 'app\config\django_settings.py'
$MainFile = Join-Path $Backend 'app\main.py'
$LauncherFile = Join-Path $Backend 'launcher.py'
$FrontendDist = Join-Path $Frontend 'dist'
$ReleaseDir = Join-Path $Root 'release'
$BuildDir = Join-Path $Root '.trade-build'
$Python = $null

if (!(Test-Path $Backend) -or !(Test-Path $Frontend)) {
    throw "Expected backend and frontend folders beside this script. Project root: $Root"
}
if (!(Test-Path $SettingsFile) -or !(Test-Path $MainFile)) {
    throw 'Could not locate Django settings or FastAPI app entry point.'
}

# Bootstrap uv if it is not installed, then let uv manage the build Python and venv.
$Uv = $null
$UvCommand = Get-Command uv -ErrorAction SilentlyContinue
if ($UvCommand) {
    $Uv = $UvCommand.Source
} else {
    Write-Host 'uv was not found. Installing uv with the official Astral installer...' -ForegroundColor Yellow
    $UvInstaller = Join-Path $env:TEMP "uv-install-$PID.ps1"
    try {
        Invoke-WebRequest -Uri 'https://astral.sh/uv/install.ps1' -OutFile $UvInstaller
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $UvInstaller
        if ($LASTEXITCODE -ne 0) {
            throw 'The official uv installer returned a non-zero exit code.'
        }
    } finally {
        if (Test-Path $UvInstaller) { Remove-Item $UvInstaller -Force -ErrorAction SilentlyContinue }
    }

    # Refresh PATH for this PowerShell process; the installer updates the user PATH.
    $env:Path = "$env:USERPROFILE\.local\bin;$env:USERPROFILE\.cargo\bin;$env:Path"
    $UvCommand = Get-Command uv -ErrorAction SilentlyContinue
    if ($UvCommand) { $Uv = $UvCommand.Source }

    if (!$Uv) {
        $UvCandidates = @(
            (Join-Path $env:USERPROFILE '.local\bin\uv.exe'),
            (Join-Path $env:USERPROFILE '.cargo\bin\uv.exe')
        )
        foreach ($candidate in $UvCandidates) {
            if (Test-Path $candidate) {
                $Uv = $candidate
                break
            }
        }
    }
}
if (!$Uv -or !(Test-Path $Uv)) {
    throw 'Could not locate uv.exe after installation. Install uv from https://docs.astral.sh/uv/getting-started/installation/ and rerun this script.'
}

Write-Host "Using uv: $Uv" -ForegroundColor Green
& $Uv --version
if ($LASTEXITCODE -ne 0) { throw 'uv could not be started.' }

# Keep build tooling isolated from the developer's active .venv.
$VenvDir = Join-Path $BuildDir 'venv'
New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null
if (Test-Path $VenvDir) {
    Remove-Item $VenvDir -Recurse -Force
}

$PythonVersion = '3.13'
Write-Host "Downloading/ensuring Python $PythonVersion through uv..." -ForegroundColor Cyan
& $Uv python install $PythonVersion
if ($LASTEXITCODE -ne 0) { throw "uv could not install Python $PythonVersion." }

Write-Host 'Creating an isolated build virtual environment with uv...' -ForegroundColor Cyan
& $Uv venv --python $PythonVersion $VenvDir
if ($LASTEXITCODE -ne 0) { throw 'uv could not create the build virtual environment.' }

$Python = Join-Path $VenvDir 'Scripts\python.exe'
if (!(Test-Path $Python)) { throw "uv virtual environment did not create python.exe at $Python" }

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BackupDir = Join-Path $Root ".trade-release-backup\$timestamp"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
Copy-Item $SettingsFile (Join-Path $BackupDir 'django_settings.py')
Copy-Item $MainFile (Join-Path $BackupDir 'main.py')

function Write-Utf8NoBom([string]$Path, [string]$Content) {
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $utf8)
}

Write-Host '[0/6] Downloading/installing backend Python requirements with uv...' -ForegroundColor Cyan
$RequirementsFile = Join-Path $Backend 'requirements.txt'
if (!(Test-Path $RequirementsFile)) { throw "Backend requirements file not found: $RequirementsFile" }
& $Uv pip install --python $Python -r $RequirementsFile
if ($LASTEXITCODE -ne 0) { throw 'uv failed to install backend requirements.' }

Write-Host '[1/6] Preparing persistent SQLite location...' -ForegroundColor Cyan
$settings = Get-Content $SettingsFile -Raw
if ($settings -notmatch '(?m)^DATA_DIR\s*=') {
    $basePattern = '(?m)^BASE_DIR = Path\(__file__\)\.resolve\(\)\.parents\[2\]\s*$'
    if ($settings -notmatch $basePattern) {
        throw 'Could not safely identify BASE_DIR in django_settings.py; no automatic patch was applied.'
    }
    $settings = [regex]::Replace(
        $settings,
        $basePattern,
        'BASE_DIR = Path(__file__).resolve().parents[2]' + "`r`n`r`n" +
        'DATA_DIR = Path(os.getenv("TRADE_DATA_DIR", str(BASE_DIR)))' + "`r`n" +
        'DATA_DIR.mkdir(parents=True, exist_ok=True)',
        1
    )
}
if ($settings -match '"NAME"\s*:\s*BASE_DIR\s*/\s*"db\.sqlite3"') {
    $settings = [regex]::Replace(
        $settings,
        '"NAME"\s*:\s*BASE_DIR\s*/\s*"db\.sqlite3"',
        '"NAME": DATA_DIR / "db.sqlite3"',
        1
    )
} elseif ($settings -notmatch '"NAME"\s*:\s*DATA_DIR\s*/\s*"db\.sqlite3"') {
    throw 'SQLite NAME setting was not the expected BASE_DIR/db.sqlite3 value. Inspect django_settings.py manually.'
}
Write-Utf8NoBom $SettingsFile $settings

Write-Host '[2/6] Configuring FastAPI to serve the built Vue application...' -ForegroundColor Cyan
$main = Get-Content $MainFile -Raw
if ($main -notmatch 'TRADE_DESKTOP_STATIC_BEGIN') {
    $staticRoutes = @'

# TRADE_DESKTOP_STATIC_BEGIN
# Serve the production Vue build from the same origin as the API/WebSocket.
from pathlib import Path as _TradePath
from fastapi import HTTPException as _TradeHTTPException
from fastapi.responses import FileResponse as _TradeFileResponse

_TRADE_FRONTEND_DIST = _TradePath(
    os.environ.get(
        "TRADE_FRONTEND_DIST",
        str(_TradePath(__file__).resolve().parents[2] / "frontend" / "dist"),
    )
).resolve()


@app.get("/", include_in_schema=False)
async def _trade_serve_frontend_index():
    index_file = _TRADE_FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        raise _TradeHTTPException(status_code=404, detail="Frontend build not found.")
    return _TradeFileResponse(index_file)


@app.get("/{full_path:path}", include_in_schema=False)
async def _trade_serve_frontend(full_path: str):
    normalized = full_path.replace("\\", "/").lstrip("/")
    reserved = ("api", "plugins", "ws")
    if any(normalized == item or normalized.startswith(item + "/") for item in reserved):
        raise _TradeHTTPException(status_code=404, detail="Not found")

    requested_file = (_TRADE_FRONTEND_DIST / normalized).resolve()
    try:
        requested_file.relative_to(_TRADE_FRONTEND_DIST)
    except ValueError:
        raise _TradeHTTPException(status_code=404, detail="Not found")

    if requested_file.is_file():
        return _TradeFileResponse(requested_file)

    # Do not return index.html for missing JS/CSS/image assets.
    if normalized.startswith("assets/"):
        raise _TradeHTTPException(status_code=404, detail="Asset not found")

    index_file = _TRADE_FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        raise _TradeHTTPException(status_code=404, detail="Frontend build not found.")
    return _TradeFileResponse(index_file)
# TRADE_DESKTOP_STATIC_END
'@
    $main = $main.TrimEnd() + "`r`n" + $staticRoutes + "`r`n"
    Write-Utf8NoBom $MainFile $main
}

Write-Host '[3/6] Creating desktop launcher...' -ForegroundColor Cyan
$launcher = @'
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
    # launcher.py is located in <project>/backend/.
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
        raise RuntimeError(f"Frontend build is missing: {frontend_dist}")

    local_app_data = Path(
        os.environ.get("LOCALAPPDATA", str(Path.home() / "AppData" / "Local"))
    )
    data_dir = local_app_data / "Trade"
    data_dir.mkdir(parents=True, exist_ok=True)

    # When launched from source for a first local test, preserve the existing
    # backend/db.sqlite3 by copying it to the persistent user-data directory.
    # The database is deliberately NOT bundled inside the distributed EXE.
    source_database = Path(__file__).resolve().parent / "db.sqlite3"
    target_database = data_dir / "db.sqlite3"
    if not getattr(sys, "frozen", False) and source_database.is_file() and not target_database.exists():
        shutil.copy2(source_database, target_database)

    os.environ["TRADE_DATA_DIR"] = str(data_dir)
    os.environ["TRADE_FRONTEND_DIST"] = str(frontend_dist)
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "app.config.django_settings")

    # Importing app.main initializes Django. Apply migrations before accepting requests.
    from app.main import app
    from django.core.management import call_command

    print(f"Trade data directory: {data_dir}")
    print("Checking/updating SQLite database...")
    call_command("migrate", interactive=False, verbosity=1)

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
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")


if __name__ == "__main__":
    if sys.platform == "win32":
        import multiprocessing
        multiprocessing.freeze_support()
    main()
'@
Write-Utf8NoBom $LauncherFile $launcher

Write-Host '[4/6] Building Vue frontend...' -ForegroundColor Cyan
Push-Location $Frontend
try {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
} finally {
    Pop-Location
}
if (!(Test-Path (Join-Path $FrontendDist 'index.html'))) {
    throw 'frontend/dist/index.html was not produced.'
}

Write-Host '[5/6] Downloading/installing PyInstaller with uv...' -ForegroundColor Cyan
& $Uv pip install --python $Python pyinstaller
if ($LASTEXITCODE -ne 0) { throw 'uv failed to install PyInstaller.' }

Write-Host '[6/6] Packaging Trade.exe...' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $ReleaseDir, $BuildDir | Out-Null
$addData = "$FrontendDist;frontend/dist"
$pyinstallerArgs = @(
    '-m', 'PyInstaller',
    '--noconfirm',
    '--clean',
    '--onefile',
    '--console',
    '--name', 'Trade',
    '--distpath', $ReleaseDir,
    '--workpath', (Join-Path $BuildDir 'work'),
    '--specpath', $BuildDir,
    '--add-data', $addData,
    '--collect-submodules', 'app',
    '--collect-all', 'django',
    '--collect-all', 'fastapi',
    '--collect-all', 'starlette',
    '--collect-all', 'uvicorn',
    '--collect-all', 'websockets',
    '--collect-all', 'pydantic',
    '--collect-all', 'pydantic_settings',
    '--collect-all', 'dotenv',
    '--hidden-import', 'asgiref',
    '--hidden-import', 'django.db.backends.sqlite3',
    '--hidden-import', 'uvicorn.protocols.websockets.websockets_impl',
    'launcher.py'
)
Push-Location $Backend
try {
    & $Python @pyinstallerArgs
    if ($LASTEXITCODE -ne 0) { throw 'PyInstaller packaging failed.' }
} finally {
    Pop-Location
}

$Exe = Join-Path $ReleaseDir 'Trade.exe'
if (!(Test-Path $Exe)) { throw 'Build finished without producing release/Trade.exe.' }

Write-Host ''
Write-Host 'BUILD SUCCESSFUL' -ForegroundColor Green
Write-Host "Executable: $Exe" -ForegroundColor Green
Write-Host 'Distribute only Trade.exe. The SQLite database will be created separately under %LOCALAPPDATA%\Trade.' -ForegroundColor Yellow
Write-Host "Backup of patched source files: $BackupDir" -ForegroundColor DarkGray
