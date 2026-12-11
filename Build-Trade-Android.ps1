param(
    [string]$SdkRoot = $env:ANDROID_HOME,
    [string]$Gradle = 'gradle',
    [string]$Python = '',
    [string]$NdkRoot = $env:ANDROID_NDK_HOME
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot

function Invoke-BuildTool {
    param([string]$Command, [string[]]$Arguments)

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Command failed with exit code $LASTEXITCODE."
    }
}

if (-not $SdkRoot) {
    $SdkRoot = $env:ANDROID_SDK_ROOT
}
if (-not $SdkRoot) {
    $SdkRoot = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
}
$env:ANDROID_HOME = (Resolve-Path -LiteralPath $SdkRoot).Path
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
if (-not $env:ANDROID_USER_HOME) {
    $env:ANDROID_USER_HOME = Join-Path $Root '.trade-android-build\android-user'
}

if (-not $NdkRoot) {
    $NdkRoot = Join-Path $env:ANDROID_HOME 'ndk\27.2.12479018'
}

$PythonArguments = @()
if (-not $Python) {
    $Python = Join-Path $Root 'backend\.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $Python -PathType Leaf)) {
        $Python = 'py.exe'
        $PythonArguments = @('-3.13')
    }
}
$PythonPath = & $Python @PythonArguments -c 'import sys; print(sys.executable) if sys.version_info[:2] == (3, 13) else sys.exit(1)'
if ($LASTEXITCODE -ne 0) {
    throw 'Use Python 3.13 or pass its executable with -Python.'
}
$env:TRADE_ANDROID_BUILD_PYTHON = $PythonPath.Trim()

Push-Location (Join-Path $Root 'frontend')
try {
    if (-not (Test-Path -LiteralPath 'node_modules\.package-lock.json' -PathType Leaf)) {
        Invoke-BuildTool 'npm.cmd' @('ci', '--no-audit', '--no-fund')
    }
    Invoke-BuildTool 'npm.cmd' @('run', 'build')
} finally {
    Pop-Location
}

Invoke-BuildTool $env:TRADE_ANDROID_BUILD_PYTHON @(
    (Join-Path $Root 'android\prepare_requirements.py'), $NdkRoot
)
Invoke-BuildTool $Gradle @('-p', (Join-Path $Root 'android'), ':app:assembleRelease', '--no-daemon')

$BuildApk = Join-Path $Root 'android\app\build\outputs\apk\release\app-release.apk'
$ReleaseApk = Join-Path $Root 'release\Trade.apk'
Copy-Item -LiteralPath $BuildApk -Destination $ReleaseApk -Force
Write-Host "APK saved to $ReleaseApk"
