#requires -Version 7.0
[CmdletBinding()]
param([switch]$Production, [int]$WebPort = 3000, [int]$ApiPort = 8000)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot
Set-Location -LiteralPath $root
$python = Join-Path $root ".venv/Scripts/python.exe"
if (-not (Test-Path -LiteralPath $python)) { throw "Run uv sync --all-packages --group dev --frozen first." }
$node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
if ($Production) { $env:ORI_ENV = "production" }
if (-not $env:ORI_WEB_ORIGIN) { $env:ORI_WEB_ORIGIN = "http://127.0.0.1:$WebPort" }
if (-not $env:NEXT_PUBLIC_API_URL) { $env:NEXT_PUBLIC_API_URL = "http://127.0.0.1:$ApiPort" }
& $python -c "from sqlalchemy import text; from ori_api.config import get_settings; from ori_api.database import engine; get_settings().validate_runtime(); c=engine.connect(); c.execute(text('select 1')); c.close()"
if ($LASTEXITCODE) { throw "Runtime configuration or database connectivity check failed." }
& $python -m alembic -c apps/api/alembic.ini upgrade head
if ($LASTEXITCODE) { throw "Database migrations failed." }

$logDir = New-Item -ItemType Directory -Path (Join-Path $root "data/logs/$([guid]::NewGuid())")
$children = [Collections.Generic.List[Diagnostics.Process]]::new()
function Start-OriProcess([string]$Name, [string]$File, [string[]]$Arguments, [string]$Directory) {
    $options = @{
        FilePath = $File
        ArgumentList = $Arguments
        WorkingDirectory = $Directory
        WindowStyle = "Hidden"
        PassThru = $true
        RedirectStandardOutput = Join-Path $logDir "$Name.out.log"
        RedirectStandardError = Join-Path $logDir "$Name.err.log"
    }
    $children.Add((Start-Process @options))
}

try {
    $mode = if ($Production) { "start" } else { "dev" }
    Start-OriProcess api $python @("-m", "uvicorn", "ori_api.main:app", "--host", "127.0.0.1", "--port", "$ApiPort") $root
    Start-OriProcess worker $python @("-m", "ori_api.worker") $root
    Start-OriProcess web $node @("node_modules/next/dist/bin/next", $mode, "--hostname", "127.0.0.1", "--port", "$WebPort") (Join-Path $root "apps/web")
    Write-Output "ORI web http://127.0.0.1:$WebPort, API http://127.0.0.1:$ApiPort. Logs $logDir"
    while ($true) {
        foreach ($child in $children) {
            if ($child.HasExited) { throw "Service process $($child.Id) exited with code $($child.ExitCode). See $logDir." }
        }
        Start-Sleep -Milliseconds 500
    }
} finally {
    foreach ($child in $children) {
        if (-not $child.HasExited) { $child.Kill($true) }
        $child.Dispose()
    }
}
