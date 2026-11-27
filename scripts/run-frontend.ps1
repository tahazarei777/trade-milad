$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$FrontendRoot = Join-Path $ProjectRoot 'frontend'

if (-not (Test-Path (Join-Path $FrontendRoot 'package.json'))) {
    throw "Frontend package.json was not found: $FrontendRoot\package.json"
}
if (-not (Test-Path (Join-Path $FrontendRoot 'node_modules'))) {
    throw 'frontend/node_modules is missing. Open a terminal in frontend, run npm install, then run start-dev.ps1 again.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Install Node.js and npm first.'
}

Set-Location $FrontendRoot
Write-Host 'Starting Vite on http://localhost:5173' -ForegroundColor Cyan
npm run dev
