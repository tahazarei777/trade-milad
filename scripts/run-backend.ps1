$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BackendRoot = Join-Path $ProjectRoot 'backend'

if (-not (Test-Path (Join-Path $BackendRoot 'app\main.py'))) {
    throw "Backend entry point was not found: $BackendRoot\app\main.py"
}

Set-Location $BackendRoot

$PythonCandidates = @()
if ($env:VIRTUAL_ENV) {
    $PythonCandidates += Join-Path $env:VIRTUAL_ENV 'Scripts\python.exe'
}
$PythonCandidates += @(
    (Join-Path $ProjectRoot '.venv\Scripts\python.exe'),
    (Join-Path $BackendRoot '.venv\Scripts\python.exe'),
    (Join-Path $ProjectRoot 'venv\Scripts\python.exe')
)

$PythonExe = $PythonCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($PythonExe) {
    & $PythonExe -c 'import uvicorn' 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw "uvicorn is not installed in $PythonExe. Activate the project's environment and install the backend dependencies first."
    }
    Write-Host "Starting FastAPI with $PythonExe" -ForegroundColor Cyan
    & $PythonExe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
    exit $LASTEXITCODE
}

if (Get-Command py -ErrorAction SilentlyContinue) {
    py -c 'import uvicorn' 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw 'uvicorn was not found in the Python launcher environment. Activate the project .venv or install the backend dependencies.'
    }
    Write-Host 'Starting FastAPI with py' -ForegroundColor Cyan
    py -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
    exit $LASTEXITCODE
}

if (Get-Command python -ErrorAction SilentlyContinue) {
    python -c 'import uvicorn' 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw 'uvicorn was not found. Activate the project .venv or install the backend dependencies.'
    }
    Write-Host 'Starting FastAPI with python' -ForegroundColor Cyan
    python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
    exit $LASTEXITCODE
}

throw 'Python was not found. Install Python or activate the project virtual environment.'
