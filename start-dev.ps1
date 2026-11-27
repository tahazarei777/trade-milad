$ErrorActionPreference = 'Stop'
$ProjectRoot = $PSScriptRoot
$BackendLauncher = Join-Path $ProjectRoot 'scripts\run-backend.ps1'
$FrontendLauncher = Join-Path $ProjectRoot 'scripts\run-frontend.ps1'
$HealthUrl = 'http://127.0.0.1:8000/health'

if (-not (Test-Path $BackendLauncher) -or -not (Test-Path $FrontendLauncher)) {
    throw 'The scripts folder is incomplete. Extract the complete ZIP into the project root.'
}

function Test-BackendHealth {
    try {
        $health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
        return ($health.status -eq 'ok')
    } catch {
        return $false
    }
}

if (Test-BackendHealth) {
    Write-Host 'Backend is already responding at http://127.0.0.1:8000' -ForegroundColor Green
} else {
    Write-Host 'Backend is not responding. Opening the backend terminal...' -ForegroundColor Yellow
    $backendArgs = "-NoExit -ExecutionPolicy Bypass -File `"$BackendLauncher`""
    Start-Process -FilePath 'powershell.exe' -ArgumentList $backendArgs -WorkingDirectory $ProjectRoot

    $backendReady = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        Start-Sleep -Seconds 1
        if (Test-BackendHealth) {
            $backendReady = $true
            break
        }
    }

    if (-not $backendReady) {
        Write-Host ''
        Write-Host 'Backend did not become healthy at 127.0.0.1:8000.' -ForegroundColor Red
        Write-Host 'Check the backend terminal for import errors, missing packages, or a port conflict.' -ForegroundColor Yellow
        Write-Host 'The Vite frontend was not started by this script.' -ForegroundColor Yellow
        exit 1
    }

    Write-Host 'Backend health check passed.' -ForegroundColor Green
}

$frontendAlreadyRunning = $false
try {
    $frontendAlreadyRunning = Test-NetConnection -ComputerName '127.0.0.1' -Port 5173 -InformationLevel Quiet -WarningAction SilentlyContinue
} catch {
    $frontendAlreadyRunning = $false
}

if ($frontendAlreadyRunning) {
    Write-Host 'Vite is already listening on port 5173. It was not started a second time.' -ForegroundColor Green
    Write-Host 'The existing Vite proxy should now be able to reach the backend.' -ForegroundColor Green
} else {
    Write-Host 'Backend is ready. Opening the frontend terminal...' -ForegroundColor Cyan
    $frontendArgs = "-NoExit -ExecutionPolicy Bypass -File `"$FrontendLauncher`""
    Start-Process -FilePath 'powershell.exe' -ArgumentList $frontendArgs -WorkingDirectory $ProjectRoot
}

Write-Host ''
Write-Host 'API health: http://127.0.0.1:8000/health' -ForegroundColor Green
Write-Host 'Frontend:   http://localhost:5173/' -ForegroundColor Green
