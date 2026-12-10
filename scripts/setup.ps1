#requires -Version 7.0
[CmdletBinding()]
param(
    [switch]$InstallPython,
    [switch]$SkipDependencyInstall,
    [switch]$SkipDatabaseCheck
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot
Set-Location -LiteralPath $root

function Get-RequiredCommand([string]$Name) {
    $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if (-not $command) {
        throw "Install $Name using the native Windows instructions in README.md, then rerun setup."
    }
    return $command.Source
}

function Invoke-RequiredCommand([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Executable $($Arguments -join ' ') failed with exit code $LASTEXITCODE."
    }
}

$pythonVersion = (Get-Content -Raw .python-version).Trim()
$nodeVersion = (Get-Content -Raw .nvmrc).Trim()
$workspace = Get-Content -Raw package.json | ConvertFrom-Json
$web = Get-Content -Raw apps/web/package.json | ConvertFrom-Json
$uv = Get-RequiredCommand uv
$node = Get-RequiredCommand node
$pnpm = Get-RequiredCommand pnpm
$psqlCommand = Get-Command psql -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1
if (-not $psqlCommand) {
    foreach ($base in @("$env:ProgramFiles\PostgreSQL", "${env:ProgramFiles(x86)}\PostgreSQL")) {
        if (-not (Test-Path -LiteralPath $base)) { continue }
        foreach ($installation in (Get-ChildItem -LiteralPath $base -Directory | Sort-Object Name -Descending)) {
            $candidate = Join-Path $installation.FullName "bin/psql.exe"
            if (Test-Path -LiteralPath $candidate) {
                $psqlCommand = [pscustomobject]@{ Source = $candidate }
                break
            }
        }
        if ($psqlCommand) { break }
    }
}
if (-not $psqlCommand) {
    throw "Install the PostgreSQL command-line tools or add their bin directory to PATH."
}
$psql = $psqlCommand.Source

$uvVersion = (& $uv --version).Trim().Split(" ")[1]
if ($uvVersion -ne "0.13.13") {
    throw "ORI requires uv 0.13.13. Found $uvVersion."
}
$nodeVersionInstalled = (& $node --version).Trim().TrimStart("v")
if (-not $nodeVersionInstalled.StartsWith("$nodeVersion.")) {
    throw "ORI requires Node.js $nodeVersion. Found $nodeVersionInstalled."
}
$pnpmVersion = (& $pnpm --version).Trim()
if ($pnpmVersion -ne "10.28.1" -or $workspace.packageManager -ne "pnpm@10.28.1") {
    throw "ORI requires pnpm 10.28.1."
}
$postgresVersion = (& $psql --version).Trim()
if ($postgresVersion -notmatch "PostgreSQL\)?\s+(16|17)\.") {
    throw "ORI is verified with PostgreSQL 16 or 17. Found $postgresVersion."
}
if ($web.engines.node -and [version]$nodeVersionInstalled -lt [version]"20.9") {
    throw "The installed Node.js version is below the frontend's declared minimum."
}

if (-not (Test-Path .env.example)) {
    throw "The repository's .env.example configuration template is missing."
}
Write-Output "Runtime versions are compatible. The local template is .env.example."
if (-not (Test-Path .env)) {
    Write-Output "No .env file exists. Defaults are safe for local development. Copy .env.example only when local values need to differ."
}

& $uv python find $pythonVersion *> $null
if ($LASTEXITCODE -ne 0 -and $InstallPython) {
    Invoke-RequiredCommand $uv @("python", "install", $pythonVersion)
}
& $uv python find $pythonVersion *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Python $pythonVersion is unavailable to uv. Run 'uv python install $pythonVersion' or rerun with -InstallPython."
}

if (-not $SkipDependencyInstall) {
    Invoke-RequiredCommand $uv @("sync", "--all-packages", "--group", "dev", "--frozen")
    Invoke-RequiredCommand $pnpm @("install", "--frozen-lockfile")
}
$python = Join-Path $root ".venv/Scripts/python.exe"
if (-not (Test-Path -LiteralPath $python)) {
    throw "The locked Python environment is missing. Run setup without -SkipDependencyInstall."
}
if (-not (Test-Path (Join-Path $root "apps/web/node_modules"))) {
    throw "The locked frontend dependencies are missing. Run setup without -SkipDependencyInstall."
}
Invoke-RequiredCommand $python @("-c", "import fastapi, ori_api, ori_intelligence; print('Python workspace imports passed.')")

$settingsProbe = @'
from pathlib import Path
from sqlalchemy import create_engine, text
from ori_api.config import get_settings

settings = get_settings()
engine = create_engine(settings.database_url, pool_pre_ping=True)
try:
    with engine.connect() as connection:
        server, database = connection.execute(
            text("select current_setting('server_version'), current_database()")
        ).one()
        available = connection.execute(
            text("select default_version from pg_available_extensions where name = 'vector'")
        ).scalar_one_or_none()
        vector = connection.execute(
            text("select extversion from pg_extension where extname = 'vector'")
        ).scalar_one_or_none()
    if not vector:
        raise RuntimeError("pgvector is not installed in the configured database.")
    if not available:
        raise RuntimeError("The PostgreSQL server cannot load the pgvector extension.")
    print(f"PostgreSQL {server}, database {database}, pgvector {vector} (available {available}).")
    with engine.connect() as connection:
        distance = connection.execute(
            text("select '[1,2]'::vector <=> '[1,0]'::vector")
        ).scalar_one()
    if distance <= 0:
        raise RuntimeError("The pgvector distance operator returned an invalid result.")
    storage = Path(settings.local_storage_root)
    storage = storage if storage.is_absolute() else Path.cwd() / storage
    storage.mkdir(parents=True, exist_ok=True)
    print(f"Local document directory is ready: {storage.resolve()}")
finally:
    engine.dispose()
'@
if (-not $SkipDatabaseCheck) {
    Invoke-RequiredCommand $python @("-c", $settingsProbe)
}
Write-Output "ORI native setup checks passed. Start the API, web application and worker with 'pwsh -File scripts/dev.ps1'."
