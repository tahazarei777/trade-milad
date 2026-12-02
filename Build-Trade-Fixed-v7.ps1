
[CmdletBinding()]
param(
    [string]$PythonVersion = '3.13'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# =============================================================================
# TRADE MILAD - WINDOWS SINGLE FILE BUILDER
#
# Backend  : FastAPI + Django + SQLite
# Frontend : Vue 3 + Vite
# Installer: uv
# Packaging: PyInstaller
#
# The script does not modify project source files.
# =============================================================================

$ProjectRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path

$BackendDir = Join-Path $ProjectRoot 'backend'
$FrontendDir = Join-Path $ProjectRoot 'frontend'

$PyProjectFile = Join-Path $BackendDir 'pyproject.toml'
$UvLockFile = Join-Path $BackendDir 'uv.lock'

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

$ExecutableName = 'Trade'
$ExecutablePath = Join-Path $ReleaseDir "$ExecutableName.exe"

# -----------------------------------------------------------------------------
# Helper functions
# -----------------------------------------------------------------------------

function Write-Step {
    param(
        [Parameter(Mandatory)]
        [string]$Message
    )

    Write-Host "`n$Message" -ForegroundColor Cyan
}

function Invoke-CheckedCommand {
    param(
        [Parameter(Mandatory)]
        [string]$Command,

        [Parameter(Mandatory)]
        [string[]]$Arguments,

        [Parameter(Mandatory)]
        [string]$FailureMessage
    )

    & $Command @Arguments

    $ExitCode = $LASTEXITCODE

    if ($ExitCode -ne 0) {
        throw "$FailureMessage (exit code: $ExitCode)"
    }
}

function Assert-Path {
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Required project path was not found: $Path"
    }
}

function Get-FileText {
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    return Get-Content -LiteralPath $Path -Raw -Encoding UTF8
}

# -----------------------------------------------------------------------------
# Header
# -----------------------------------------------------------------------------

Write-Host '========================================' -ForegroundColor DarkCyan
Write-Host '       TRADE MILAD WINDOWS BUILDER' -ForegroundColor Green
Write-Host '========================================' -ForegroundColor DarkCyan

Write-Host "Project : $ProjectRoot"
Write-Host "Backend : $BackendDir"
Write-Host "Frontend: $FrontendDir"
Write-Host "Python  : $PythonVersion"

# =============================================================================
# 1. Validate repository structure
# =============================================================================

Write-Step '[1/7] Validating repository structure...'

$RequiredPaths = @(
    $BackendDir,
    $FrontendDir,
    $PyProjectFile,
    $UvLockFile,
    $SettingsFile,
    $MainFile,
    $LauncherFile,
    $FrontendPackageFile,
    $FrontendLockFile
)

foreach ($Path in $RequiredPaths) {
    Assert-Path -Path $Path
}

Write-Host 'Project structure: OK' -ForegroundColor Green

# Check required tools.

foreach ($ToolName in @('uv', 'node', 'npm')) {
    if (-not (Get-Command $ToolName -ErrorAction SilentlyContinue)) {
        throw "$ToolName was not found in PATH. Install it and reopen PowerShell."
    }
}

Invoke-CheckedCommand `
    -Command 'uv' `
    -Arguments @('--version') `
    -FailureMessage 'Could not execute uv.'

Invoke-CheckedCommand `
    -Command 'node' `
    -Arguments @('--version') `
    -FailureMessage 'Could not execute Node.js.'

Invoke-CheckedCommand `
    -Command 'npm' `
    -Arguments @('--version') `
    -FailureMessage 'Could not execute npm.'

# =============================================================================
# 2. Validate backend configuration
# =============================================================================

Write-Step '[2/7] Validating backend configuration...'

$SettingsText = Get-FileText -Path $SettingsFile
$MainText = Get-FileText -Path $MainFile
$LauncherText = Get-FileText -Path $LauncherFile
$PyProjectText = Get-FileText -Path $PyProjectFile

# Dependency configuration.

if ($PyProjectText -notmatch '\[project\]') {
    throw 'backend/pyproject.toml does not contain a valid [project] section.'
}

if ($PyProjectText -notmatch 'django') {
    throw 'Django dependency is missing from backend/pyproject.toml.'
}

if ($PyProjectText -notmatch 'fastapi') {
    throw 'FastAPI dependency is missing from backend/pyproject.toml.'
}

if ($PyProjectText -notmatch 'uvicorn') {
    throw 'Uvicorn dependency is missing from backend/pyproject.toml.'
}

# Django settings.

if ($SettingsText -notmatch '(?m)^\s*DATA_DIR\s*=') {
    throw 'django_settings.py must define DATA_DIR.'
}

if ($SettingsText -notmatch 'django\.db\.backends\.sqlite3') {
    throw 'Django must use SQLite.'
}

if ($SettingsText -notmatch 'trade\.sqlite3') {
    throw 'Django database must be named trade.sqlite3.'
}

if ($SettingsText -notmatch 'sys\.executable') {
    throw 'Django settings must support the frozen executable.'
}

# FastAPI configuration.

if ($MainText -notmatch 'async def health_check') {
    throw 'FastAPI /health endpoint is missing.'
}

if ($MainText -notmatch 'TRADE_DESKTOP_STATIC_BEGIN' -or
    $MainText -notmatch 'TRADE_DESKTOP_STATIC_END') {

    throw 'Frontend static serving configuration is missing.'
}

# Launcher configuration.

if ($LauncherText -notmatch 'TRADE_FRONTEND_DIST') {
    throw 'Launcher must configure TRADE_FRONTEND_DIST.'
}

if ($LauncherText -notmatch 'call_command') {
    throw 'Launcher must execute Django management commands.'
}

if ($LauncherText -notmatch 'migrate') {
    throw 'Launcher must run Django migrations.'
}

if ($LauncherText -notmatch 'uvicorn\.run') {
    throw 'Launcher must start the Uvicorn server.'
}

if ($LauncherText -notmatch 'trade\.sqlite3') {
    throw 'Launcher must use trade.sqlite3.'
}

Write-Host 'Backend configuration: OK' -ForegroundColor Green

# =============================================================================
# 3. Prepare Python environment and install dependencies
# =============================================================================

Write-Step '[3/7] Preparing Python environment with uv...'

# Create virtual environment if necessary.

if (-not (Test-Path -LiteralPath $PythonExe)) {

    if (Test-Path -LiteralPath $VenvDir) {
        throw @"
The virtual environment exists but Python is missing.

Expected:
$PythonExe

Rename or remove the incomplete .venv directory and retry.
"@
    }

    Invoke-CheckedCommand `
        -Command 'uv' `
        -Arguments @(
            'venv',
            '--python',
            $PythonVersion,
            $VenvDir
        ) `
        -FailureMessage 'Could not create Python virtual environment.'
}

Assert-Path -Path $PythonExe

# Validate Python version.

$DetectedPythonVersion = (
    & $PythonExe -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
).Trim()

if ($LASTEXITCODE -ne 0) {
    throw 'Could not determine Python version.'
}

if ($DetectedPythonVersion -ne $PythonVersion) {
    throw @"
Python version mismatch.

Requested : $PythonVersion
Detected  : $DetectedPythonVersion

Use the correct Python environment or recreate .venv.
"@
}

Write-Host "Python version: $DetectedPythonVersion" -ForegroundColor Green

# IMPORTANT:
# The project's pyproject.toml uses uv_build.
# The src/trade_milad package is not present.
# Therefore, install dependencies without installing the project itself.

$PreviousProjectEnvironment = $env:UV_PROJECT_ENVIRONMENT

try {
    $env:UV_PROJECT_ENVIRONMENT = $VenvDir

    Invoke-CheckedCommand `
        -Command 'uv' `
        -Arguments @(
            'sync',
            '--project',
            $BackendDir,
            '--python',
            $PythonVersion,
            '--locked',
            '--no-install-project',
            '--no-dev'
        ) `
        -FailureMessage 'Installing backend dependencies with uv failed.'

} finally {
    $env:UV_PROJECT_ENVIRONMENT = $PreviousProjectEnvironment
}

# Install PyInstaller separately.

Invoke-CheckedCommand `
    -Command 'uv' `
    -Arguments @(
        'pip',
        'install',
        '--python',
        $PythonExe,
        '--upgrade',
        'pyinstaller'
    ) `
    -FailureMessage 'Installing PyInstaller failed.'

# Check installed dependency consistency.

Invoke-CheckedCommand `
    -Command 'uv' `
    -Arguments @(
        'pip',
        'check',
        '--python',
        $PythonExe
    ) `
    -FailureMessage 'Python dependency check failed.'

Write-Host 'Python dependencies: OK' -ForegroundColor Green

# =============================================================================
# 4. Validate Django, SQLite and FastAPI
# =============================================================================

Write-Step '[4/7] Running backend validation...'

New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null

$ValidationScriptPath = Join-Path $BuildDir 'validate_build.py'

$ValidationScript = @'
import os
import sys
from pathlib import Path

if len(sys.argv) < 2:
    raise SystemExit("Backend directory argument is required.")

backend_dir = Path(sys.argv[1]).resolve()

if not backend_dir.is_dir():
    raise SystemExit("Backend directory does not exist.")

sys.path.insert(0, str(backend_dir))

os.environ.setdefault(
    "DJANGO_SETTINGS_MODULE",
    "app.config.django_settings",
)

import django

django.setup()

from django.conf import settings

database = settings.DATABASES["default"]

assert (
    database["ENGINE"] == "django.db.backends.sqlite3"
), database["ENGINE"]

assert (
    Path(database["NAME"]).name == "trade.sqlite3"
), database["NAME"]

print("Django configuration: OK")
print("SQLite configuration: OK")

from app.main import app

registered_paths = [
    getattr(route, "path", None)
    for route in app.routes
]

assert "/health" in registered_paths, (
    "FastAPI health endpoint is missing."
)

print("FastAPI application import: OK")
print("Health endpoint: OK")
'@

$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

[System.IO.File]::WriteAllText(
    $ValidationScriptPath,
    $ValidationScript,
    $Utf8NoBom
)

Push-Location $BackendDir

try {
    Invoke-CheckedCommand `
        -Command $PythonExe `
        -Arguments @(
            '-m',
            'django',
            'check',
            '--settings=app.config.django_settings'
        ) `
        -FailureMessage 'Django system checks failed.'

    Invoke-CheckedCommand `
        -Command $PythonExe `
        -Arguments @(
            $ValidationScriptPath,
            $BackendDir
        ) `
        -FailureMessage 'Backend validation failed.'

} finally {
    Pop-Location
}

# =============================================================================
# 5. Build Vue frontend
# =============================================================================

Write-Step '[5/7] Building Vue frontend...'

Push-Location $FrontendDir

try {
    Invoke-CheckedCommand `
        -Command 'npm' `
        -Arguments @(
            'ci',
            '--no-audit',
            '--no-fund'
        ) `
        -FailureMessage 'Frontend npm ci failed.'

    Invoke-CheckedCommand `
        -Command 'npm' `
        -Arguments @('run', 'build') `
        -FailureMessage 'Vue production build failed.'

} finally {
    Pop-Location
}

$FrontendIndex = Join-Path $FrontendDistDir 'index.html'

Assert-Path -Path $FrontendIndex

Write-Host 'Vue production build: OK' -ForegroundColor Green

# =============================================================================
# 6. Package everything into Trade.exe
# =============================================================================

Write-Step '[6/7] Packaging Trade.exe with PyInstaller...'

# Prepare clean build directories.

if (Test-Path -LiteralPath $BuildDir) {
    Remove-Item -LiteralPath $BuildDir -Recurse -Force
}

New-Item -ItemType Directory -Force -Path @(
    $ReleaseDir,
    $BuildDir,
    $WorkDir
) | Out-Null

# PyInstaller Windows data syntax:
# source;destination

$FrontendData = "$FrontendDistDir;frontend/dist"

$PyInstallerArguments = @(
    '-m',
    'PyInstaller',

    '--noconfirm',
    '--clean',
    '--onefile',
    '--console',

    '--name',
    $ExecutableName,

    '--distpath',
    $ReleaseDir,

    '--workpath',
    $WorkDir,

    '--specpath',
    $BuildDir,

    '--paths',
    $BackendDir,

    '--add-data',
    $FrontendData,

    '--collect-submodules',
    'app',

    '--collect-all',
    'django',

    '--collect-all',
    'fastapi',

    '--collect-all',
    'starlette',

    '--collect-all',
    'uvicorn',

    '--collect-all',
    'websockets',

    '--collect-all',
    'pydantic',

    '--collect-all',
    'pydantic_core',

    '--collect-all',
    'pydantic_settings',

    '--collect-all',
    'httpx',

    '--collect-all',
    'openpyxl',

    '--collect-all',
    'dotenv',

    '--hidden-import',
    'uvicorn.logging',

    '--hidden-import',
    'uvicorn.loops.auto',

    '--hidden-import',
    'uvicorn.protocols.http.auto',

    '--hidden-import',
    'uvicorn.protocols.websockets.auto',

    '--hidden-import',
    'uvicorn.protocols.websockets.websockets_impl',

    '--hidden-import',
    'sqlite3',

    '--hidden-import',
    '_sqlite3',

    'launcher.py'
)

# Include optional plugins.

if (Test-Path -LiteralPath $PluginsDir) {

    $PluginsData = "$PluginsDir;plugins"

    $PyInstallerArguments += @(
        '--add-data',
        $PluginsData
    )

    Write-Host 'Plugins directory found.' -ForegroundColor Green

} else {

    Write-Host 'No plugins directory found.' -ForegroundColor Yellow
}

# Run PyInstaller from backend directory.

Push-Location $BackendDir

try {
    Invoke-CheckedCommand `
        -Command $PythonExe `
        -Arguments $PyInstallerArguments `
        -FailureMessage 'PyInstaller packaging failed.'

} finally {
    Pop-Location
}

# =============================================================================
# 7. Verify executable
# =============================================================================

Write-Step '[7/7] Verifying executable...'

Assert-Path -Path $ExecutablePath

$ExecutableInfo = Get-Item -LiteralPath $ExecutablePath

$ExecutableSizeMB = [Math]::Round(
    $ExecutableInfo.Length / 1MB,
    2
)

if ($ExecutableInfo.Length -le 0) {
    throw 'Generated executable is empty.'
}

# =============================================================================
# SUCCESS
# =============================================================================

Write-Host ''
Write-Host '========================================' -ForegroundColor DarkCyan
Write-Host '           BUILD SUCCESSFUL' -ForegroundColor Green
Write-Host '========================================' -ForegroundColor DarkCyan

Write-Host ''
Write-Host "Executable : $ExecutablePath" -ForegroundColor Green
Write-Host "File size  : $ExecutableSizeMB MB"
Write-Host ''
Write-Host 'Database   : trade.sqlite3'
Write-Host 'Database location: Next to Trade.exe'
Write-Host ''
Write-Host 'Run release\Trade.exe to start Trade Milad.' -ForegroundColor Yellow
Write-Host 'Keep the console window open while using the application.' -ForegroundColor Yellow
Write-Host 'Press Ctrl+C to stop the application.' -ForegroundColor Yellow
Write-Host ''
