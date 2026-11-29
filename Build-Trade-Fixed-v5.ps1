[CmdletBinding()]
param(
    [string]$PythonVersion = '3.13'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Build Trade Milad as a single Windows executable.
# Python dependencies and PyInstaller are managed with uv.
# The script never patches project source files.

$ProjectRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$BackendDir = Join-Path $ProjectRoot 'backend'
$FrontendDir = Join-Path $ProjectRoot 'frontend'
$RequirementsFile = Join-Path $BackendDir 'requirements.txt'
$SettingsFile = Join-Path $BackendDir 'app\config\django_settings.py'
$MainFile = Join-Path $BackendDir 'app\main.py'
$LauncherFile = Join-Path $BackendDir 'launcher.py'
$FrontendPackageFile = Join-Path $FrontendDir 'package.json'
$FrontendLockFile = Join-Path $FrontendDir 'package-lock.json'
$FrontendDistDir = Join-Path $FrontendDir 'dist'
$PluginsDir = Join-Path $ProjectRoot 'plugins'

$VenvDir = Join-Path $ProjectRoot '.venv'
$PythonExe = Join-Path $VenvDir 'Scripts\python.exe'
$ReleaseDir = Join-Path $ProjectRoot 'release'
$BuildDir = Join-Path $ProjectRoot '.trade-build'
$WorkDir = Join-Path $BuildDir 'work'

function Write-Step {
    param([Parameter(Mandatory)][string]$Message)
    Write-Host "`n$Message" -ForegroundColor Cyan
}

function Invoke-CheckedCommand {
    param(
        [Parameter(Mandatory)][string]$Command,
        [Parameter(Mandatory)][string[]]$Arguments,
        [Parameter(Mandatory)][string]$FailureMessage
    )

    & $Command @Arguments
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) {
        throw "$FailureMessage (exit code: $exitCode)"
    }
}

Write-Host '========================================' -ForegroundColor DarkCyan
Write-Host '          TRADE WINDOWS BUILDER' -ForegroundColor Green
Write-Host '========================================' -ForegroundColor DarkCyan
Write-Host "Project: $ProjectRoot"
Write-Host "Python:  $PythonVersion"

# -----------------------------------------------------------------------------
# 1. Validate repository layout, runtime configuration, and build tools.
# -----------------------------------------------------------------------------
Write-Step '[1/7] Checking project files and required tools...'

$RequiredPaths = @(
    $BackendDir,
    $FrontendDir,
    $RequirementsFile,
    $SettingsFile,
    $MainFile,
    $LauncherFile,
    $FrontendPackageFile,
    $FrontendLockFile
)

foreach ($Path in $RequiredPaths) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Required project file or directory was not found: $Path"
    }
}

foreach ($ToolName in @('uv', 'node', 'npm')) {
    if (-not (Get-Command $ToolName -ErrorAction SilentlyContinue)) {
        throw "$ToolName was not found in PATH. Install it and reopen PowerShell."
    }
}

Invoke-CheckedCommand -Command 'uv' -Arguments @('--version') -FailureMessage 'Could not run uv.'
Invoke-CheckedCommand -Command 'node' -Arguments @('--version') -FailureMessage 'Could not run Node.js.'
Invoke-CheckedCommand -Command 'npm' -Arguments @('--version') -FailureMessage 'Could not run npm.'

# Read complete UTF-8 source files. DATA_DIR is intentionally assigned inside
# an if/else branch, so the validation regex allows leading indentation.
$SettingsText = Get-Content -LiteralPath $SettingsFile -Raw -Encoding UTF8
$MainText = Get-Content -LiteralPath $MainFile -Raw -Encoding UTF8
$LauncherText = Get-Content -LiteralPath $LauncherFile -Raw -Encoding UTF8

if ($SettingsText -notmatch '(?m)^\s*DATA_DIR\s*=') {
    throw 'django_settings.py must define DATA_DIR (including inside a conditional branch).'
}

if ($SettingsText -notmatch 'django\.db\.backends\.sqlite3') {
    throw 'django_settings.py is not configured to use SQLite.'
}

if ($SettingsText -notmatch 'trade\.sqlite3') {
    throw 'django_settings.py must name the SQLite database trade.sqlite3.'
}

if ($SettingsText -notmatch 'sys\.executable' -or $SettingsText -notmatch 'frozen') {
    throw 'django_settings.py must select the executable directory when running as a frozen application.'
}

if ($MainText -notmatch 'TRADE_DESKTOP_STATIC_BEGIN' -or
    $MainText -notmatch 'TRADE_DESKTOP_STATIC_END' -or
    $MainText -notmatch 'async def health_check') {
    throw 'app/main.py is missing the desktop frontend-serving block or /health endpoint.'
}

if ($LauncherText -notmatch 'TRADE_FRONTEND_DIST' -or
    $LauncherText -notmatch 'call_command' -or
    $LauncherText -notmatch 'migrate') {
    throw 'launcher.py must configure the frontend path and run Django migrations before starting the server.'
}

if ($LauncherText -notmatch 'sys\.executable' -or
    $LauncherText -notmatch 'trade\.sqlite3') {
    throw 'launcher.py must use trade.sqlite3 next to Trade.exe in frozen mode.'
}

# -----------------------------------------------------------------------------
# 2. Create or validate the Python virtual environment with uv.
# -----------------------------------------------------------------------------
Write-Step '[2/7] Preparing the Python virtual environment with uv...'

if (-not (Test-Path -LiteralPath $PythonExe)) {
    if (Test-Path -LiteralPath $VenvDir) {
        throw "The .venv folder exists but Python is missing: $PythonExe`nRename or remove the incomplete .venv folder, then run this script again."
    }

    Invoke-CheckedCommand `
        -Command 'uv' `
        -Arguments @('venv', '--python', $PythonVersion, $VenvDir) `
        -FailureMessage 'uv could not create the Python virtual environment.'
}

if (-not (Test-Path -LiteralPath $PythonExe)) {
    throw "Python virtual environment creation did not produce: $PythonExe"
}

$DetectedPythonVersion = (& $PythonExe -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')").Trim()
if ($LASTEXITCODE -ne 0) {
    throw 'Could not read the Python version from .venv.'
}
if ($DetectedPythonVersion -ne $PythonVersion) {
    throw "The existing .venv uses Python $DetectedPythonVersion, but this build requests Python $PythonVersion. Remove or rename .venv, or rerun with -PythonVersion $DetectedPythonVersion."
}

Write-Host "Using Python $DetectedPythonVersion at $PythonExe" -ForegroundColor Green

# -----------------------------------------------------------------------------
# 3. Install backend requirements and PyInstaller through uv.
# -----------------------------------------------------------------------------
Write-Step '[3/7] Installing backend dependencies with uv...'

Invoke-CheckedCommand `
    -Command 'uv' `
    -Arguments @('pip', 'install', '--python', $PythonExe, '-r', $RequirementsFile) `
    -FailureMessage 'Installing backend/requirements.txt failed.'

Invoke-CheckedCommand `
    -Command 'uv' `
    -Arguments @('pip', 'install', '--python', $PythonExe, '--upgrade', 'pyinstaller') `
    -FailureMessage 'Installing PyInstaller through uv failed.'

Invoke-CheckedCommand `
    -Command 'uv' `
    -Arguments @('pip', 'check', '--python', $PythonExe) `
    -FailureMessage 'Python dependency consistency check failed.'

# -----------------------------------------------------------------------------
# 4. Validate Django SQLite settings and FastAPI imports.
# -----------------------------------------------------------------------------
Write-Step '[4/7] Checking the backend before packaging...'

Push-Location $BackendDir
try {
    Invoke-CheckedCommand `
        -Command $PythonExe `
        -Arguments @('-m', 'django', 'check', '--settings=app.config.django_settings') `
        -FailureMessage 'Django system checks failed.'

    # Store validation code in a temporary .py file instead of passing a
    # multiline Python program through PowerShell's native -c argument parser.
    # This prevents PowerShell from stripping quotes or splitting f-strings.
    $ValidationDir = Join-Path $BuildDir 'validation'
    New-Item -ItemType Directory -Force -Path $ValidationDir | Out-Null
    $ValidationScriptPath = Join-Path $ValidationDir 'validate_build.py'

    $ValidationScript = @'
import os
import sys
from pathlib import Path

# The script itself lives in .trade-build/validation, not in backend/.
# Add backend explicitly so Python can import the project's top-level "app" package.
if len(sys.argv) < 2:
    raise SystemExit("Backend directory argument is required.")

backend_dir = Path(sys.argv[1]).resolve()
if not backend_dir.is_dir():
    raise SystemExit("Backend directory does not exist: {}".format(backend_dir))

sys.path.insert(0, str(backend_dir))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "app.config.django_settings")

import django
django.setup()

from django.conf import settings

db = settings.DATABASES["default"]
assert db["ENGINE"] == "django.db.backends.sqlite3", db["ENGINE"]
assert Path(db["NAME"]).name == "trade.sqlite3", db["NAME"]
print("SQLite database configuration: OK ({})".format(db["NAME"]))

from app.main import app

registered_paths = [getattr(route, "path", None) for route in app.routes]
assert "/health" in registered_paths, (
    "/health route is missing; registered routes: {}".format(registered_paths)
)
print("FastAPI application import: OK")
'@

    $Utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllText(
        $ValidationScriptPath,
        $ValidationScript,
        $Utf8NoBom
    )

    Invoke-CheckedCommand `
        -Command $PythonExe `
        -Arguments @($ValidationScriptPath, $BackendDir) `
        -FailureMessage 'SQLite/FastAPI backend validation failed.'
} finally {
    Pop-Location
}

# -----------------------------------------------------------------------------
# 5. Install frontend dependencies and build Vue production assets.
# -----------------------------------------------------------------------------
Write-Step '[5/7] Installing frontend dependencies and building Vue...'

Push-Location $FrontendDir
try {
    Invoke-CheckedCommand `
        -Command 'npm' `
        -Arguments @('ci', '--no-audit', '--no-fund') `
        -FailureMessage 'npm ci failed.'

    Invoke-CheckedCommand `
        -Command 'npm' `
        -Arguments @('run', 'build') `
        -FailureMessage 'The Vue production build failed.'
} finally {
    Pop-Location
}

if (-not (Test-Path -LiteralPath (Join-Path $FrontendDistDir 'index.html'))) {
    throw "Frontend build did not create index.html in $FrontendDistDir"
}

# -----------------------------------------------------------------------------
# 6. Package the backend and frontend into Trade.exe.
# -----------------------------------------------------------------------------
Write-Step '[6/7] Packaging Trade.exe with PyInstaller...'

if (Test-Path -LiteralPath $BuildDir) {
    Remove-Item -LiteralPath $BuildDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $ReleaseDir, $BuildDir, $WorkDir | Out-Null

$OldExecutable = Join-Path $ReleaseDir 'Trade.exe'
if (Test-Path -LiteralPath $OldExecutable) {
    Remove-Item -LiteralPath $OldExecutable -Force
}

# PyInstaller uses source;destination syntax on Windows.
$FrontendData = "$FrontendDistDir;frontend/dist"

$PyInstallerArguments = @(
    '-m', 'PyInstaller',
    '--noconfirm',
    '--clean',
    '--onefile',
    '--console',
    '--name', 'Trade',
    '--distpath', $ReleaseDir,
    '--workpath', $WorkDir,
    '--specpath', $BuildDir,
    '--paths', $BackendDir,
    '--add-data', $FrontendData,
    '--collect-submodules', 'app',
    '--collect-all', 'django',
    '--collect-all', 'fastapi',
    '--collect-all', 'starlette',
    '--collect-all', 'uvicorn',
    '--collect-all', 'websockets',
    '--collect-all', 'pydantic',
    '--collect-all', 'pydantic_core',
    '--collect-all', 'pydantic_settings',
    '--collect-all', 'dotenv',
    '--collect-all', 'redis',
    '--hidden-import', 'uvicorn.logging',
    '--hidden-import', 'uvicorn.loops.auto',
    '--hidden-import', 'uvicorn.protocols.http.auto',
    '--hidden-import', 'uvicorn.protocols.websockets.auto',
    '--hidden-import', 'uvicorn.protocols.websockets.websockets_impl',
    '--hidden-import', 'sqlite3',
    '--hidden-import', '_sqlite3',
    'launcher.py'
)

# Plugins are optional. If present, bundle them beside the executable's
# temporary application root so app.plugins.loader can discover them.
if (Test-Path -LiteralPath $PluginsDir) {
    $PluginsData = "$PluginsDir;plugins"
    $PyInstallerArguments += @('--add-data', $PluginsData)
    Write-Host 'Local plugins directory found; plugin files will be bundled.' -ForegroundColor Yellow
} else {
    Write-Host 'No root plugins directory found; continuing without external plugins.' -ForegroundColor Yellow
}

Push-Location $BackendDir
try {
    Invoke-CheckedCommand `
        -Command $PythonExe `
        -Arguments $PyInstallerArguments `
        -FailureMessage 'PyInstaller could not create the Windows executable.'
} finally {
    Pop-Location
}

# -----------------------------------------------------------------------------
# 7. Verify output and print the final location.
# -----------------------------------------------------------------------------
Write-Step '[7/7] Verifying the build output...'

$Executable = Join-Path $ReleaseDir 'Trade.exe'
if (-not (Test-Path -LiteralPath $Executable)) {
    throw "Build command finished, but Trade.exe was not found at: $Executable"
}

$ExecutableInfo = Get-Item -LiteralPath $Executable
$ExecutableSizeMB = [Math]::Round($ExecutableInfo.Length / 1MB, 2)

Write-Host ''
Write-Host '========================================' -ForegroundColor DarkCyan
Write-Host '             BUILD SUCCESSFUL' -ForegroundColor Green
Write-Host '========================================' -ForegroundColor DarkCyan
Write-Host "Executable : $Executable" -ForegroundColor Green
Write-Host "File size  : $ExecutableSizeMB MB"
Write-Host ''
Write-Host 'Run release\Trade.exe to start the application.' -ForegroundColor Yellow
Write-Host 'The SQLite database is expected beside Trade.exe as trade.sqlite3.' -ForegroundColor Yellow
Write-Host 'The executable folder must be writable by the current Windows user.' -ForegroundColor Yellow
Write-Host 'Keep the executable console window open while using Trade; press Ctrl+C to stop it.' -ForegroundColor Yellow
Write-Host ''
