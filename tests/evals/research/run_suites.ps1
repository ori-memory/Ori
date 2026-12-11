#requires -Version 7.0
param([ValidateSet('python', 'web', 'browser', 'all')][string]$Group = 'all',
      [Parameter(Mandatory)][string]$Output)

$ErrorActionPreference = 'Stop'
$root = git rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or -not $root) { throw 'Run this script from the ORI checkout.' }
Set-Location -LiteralPath $root
$outputPath = [IO.Path]::GetFullPath($Output, (Get-Location).Path)
$relativeOutput = [IO.Path]::GetRelativePath($root, $outputPath)
if (-not [IO.Path]::IsPathRooted($relativeOutput) -and $relativeOutput -ne '..' -and
    -not $relativeOutput.StartsWith("..$([IO.Path]::DirectorySeparatorChar)")) {
    throw 'Choose an evidence output directory outside the ORI checkout.'
}
$receipt = Join-Path $outputPath "suite-$Group.json"
if (Test-Path -LiteralPath $receipt) { throw 'Choose a fresh run directory to preserve evidence.' }
New-Item -ItemType Directory -Force $outputPath | Out-Null
$env:ORI_ENV = 'test'
$env:ORI_AUTH_PROVIDER = 'development'
$env:ORI_EMBEDDING_PROVIDER = 'fake'
$env:GEMINI_API_KEY = ''
$env:ORI_GEMINI_API_KEY = ''
$env:ORI_AZURE_STORAGE_CONNECTION_STRING = ''
$env:ORI_RUN_LIVE_GEMINI = '0'
$env:ORI_LOCAL_STORAGE_ROOT = Join-Path ([IO.Path]::GetTempPath()) "ori-research-$([guid]::NewGuid())"
$runs = @()

function Get-ResearchDatabase([string]$Variable) {
    $value = [Environment]::GetEnvironmentVariable($Variable)
    if (-not $value) { throw "Set $Variable to a disposable local database." }
    $uri = $null
    if (-not [uri]::TryCreate($value, [UriKind]::Absolute, [ref]$uri) -or
        $uri.Scheme -notin @('postgresql', 'postgresql+psycopg') -or
        $uri.Host -ne '127.0.0.1' -or $uri.AbsolutePath -cnotmatch '^/ori_research_[a-z0-9_]+$' -or
        $uri.Query -or $uri.Fragment) {
        throw "$Variable must reference a loopback ori_research_* database."
    }
    $port = if ($uri.Port -eq -1) { 5432 } else { $uri.Port }
    return @{Url=$value; Key="${port}:$($uri.AbsolutePath)"}
}

$suite = $null
$browser = $null
if ($Group -in 'all','python' -or $env:ORI_RESEARCH_SUITE_DATABASE_URL) {
    $suite = Get-ResearchDatabase 'ORI_RESEARCH_SUITE_DATABASE_URL'
}
if ($Group -in 'all','browser' -or $env:ORI_RESEARCH_BROWSER_DATABASE_URL) {
    $browser = Get-ResearchDatabase 'ORI_RESEARCH_BROWSER_DATABASE_URL'
}
if ($suite -and $browser -and $suite.Key -eq $browser.Key) {
    throw 'Use separate disposable databases for Python and browser suites.'
}

function Run([string]$Name, [string]$Exe, [string[]]$Arguments) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $log = Join-Path $outputPath "$Name.log"
    if (Test-Path -LiteralPath $log) { throw 'Choose a fresh run directory to preserve evidence.' }
    Write-Host "Running $Name"
    & $Exe @Arguments *> $log
    $exitCode = $LASTEXITCODE
    $watch.Stop()
    $script:runs += @{name=$Name; command=@($Exe) + $Arguments; exit_code=$exitCode;
                      wall_seconds=[Math]::Round($watch.Elapsed.TotalSeconds, 3)}
    Write-Host "$Name exited $exitCode in $($watch.Elapsed.TotalSeconds.ToString('F2')) s"
}

if ($Group -in 'all','python') {
    $env:ORI_DATABASE_URL = $suite.Url
    Run 'migration' 'uv' @('run','alembic','-c','apps/api/alembic.ini','upgrade','head')
    Run 'intelligence' 'uv' @('run','pytest','packages/intelligence/tests','-q','--tb=short',"--junitxml=$outputPath/intelligence.junit.xml")
    Run 'api' 'uv' @('run','pytest','apps/api/tests','-q','--tb=short',"--junitxml=$outputPath/api.junit.xml")
    Run 'live-smoke-gate' 'uv' @('run','pytest','tests/evals/test_live_gemini.py','-q','-rs',"--junitxml=$outputPath/live-smoke-gate.junit.xml")
}
if ($Group -in 'all','web') {
    Run 'web' 'pnpm' @('--filter','@ori/web','test','--maxWorkers=1','--reporter=default','--reporter=junit',"--outputFile.junit=$outputPath/web.junit.xml")
}
if ($Group -in 'all','browser') {
    $env:ORI_DATABASE_URL = $browser.Url
    Run 'browser-migration' 'uv' @('run','alembic','-c','apps/api/alembic.ini','upgrade','head')
    $env:ORI_E2E_OIDC = '0'
    $env:ORI_E2E_PRODUCTION_BUILD = '0'
    $env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $outputPath 'browser.json'
    Run 'browser' 'pnpm' @('--filter','@ori/web','e2e','--reporter=list,json')
    $env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43101'
    $env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'oidc'
    $env:NEXT_PUBLIC_ORI_OIDC_AUTHORITY = 'http://127.0.0.1:43102'
    $env:NEXT_PUBLIC_ORI_OIDC_CLIENT_ID = 'ori-browser-test'
    $env:NEXT_PUBLIC_ORI_OIDC_API_SCOPE = 'access_as_user'
    Run 'oidc-production-build' 'pnpm' @('--filter','@ori/web','build')
    if ($runs[-1].exit_code -eq 0) {
        $env:ORI_E2E_OIDC = '1'
        $env:ORI_E2E_PRODUCTION_BUILD = '1'
        $env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $outputPath 'browser-oidc.json'
        Run 'browser-oidc' 'pnpm' @('--filter','@ori/web','e2e','--reporter=list,json')
    }
}
$runs | ConvertTo-Json -Depth 5 -AsArray | Set-Content -Encoding utf8 $receipt
if ($runs.exit_code | Where-Object { $_ -ne 0 }) { exit 1 }
