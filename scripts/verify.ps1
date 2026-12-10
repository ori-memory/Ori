#requires -Version 7.0
[CmdletBinding()]
param([switch]$SkipBrowser)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path $PSScriptRoot)
if (-not $env:ORI_TEST_DATABASE_URL) { throw "Set ORI_TEST_DATABASE_URL to a disposable PostgreSQL database." }
if ($env:ORI_DATABASE_URL -and $env:ORI_DATABASE_URL -eq $env:ORI_TEST_DATABASE_URL) {
    throw "Use a separate database for tests."
}
$env:ORI_DATABASE_URL = $env:ORI_TEST_DATABASE_URL
$env:ORI_ENV = "test"
$env:ORI_AUTH_PROVIDER = "development"
$env:ORI_LOCAL_STORAGE_ROOT = Join-Path ([IO.Path]::GetTempPath()) "ori-test-$([guid]::NewGuid())"
$env:ORI_AZURE_STORAGE_CONNECTION_STRING = ""

function Invoke-Check([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE) { throw "$Executable $($Arguments -join ' ') failed with exit code $LASTEXITCODE" }
}

Invoke-Check uv @("sync", "--all-packages", "--group", "dev", "--frozen")
Invoke-Check pnpm @("install", "--frozen-lockfile")
Invoke-Check uv @("run", "alembic", "-c", "apps/api/alembic.ini", "upgrade", "head")
Invoke-Check uv @("run", "python", "scripts/contracts.py", "check")
Invoke-Check uv @("run", "ruff", "format", "--check", ".")
Invoke-Check uv @("run", "ruff", "check", ".")
Invoke-Check uv @("run", "mypy")
Invoke-Check uv @("run", "pytest", "-q", "--tb=short")
foreach ($check in @("format:check", "lint", "typecheck", "test", "build")) {
    Invoke-Check pnpm @("--filter", "@ori/web", $check)
}
if ($SkipBrowser) {
    Write-Output "Playwright skipped by explicit request."
} else {
    Invoke-Check pnpm @("--filter", "@ori/web", "e2e")
}
Invoke-Check uvx @("--from", "pip-audit", "pip-audit", "--path", ".venv/Lib/site-packages", "--skip-editable", "--desc", "off", "--progress-spinner", "off")
Invoke-Check pnpm @("audit", "--prod")
