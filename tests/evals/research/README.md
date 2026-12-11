# Experimental setup and reproducibility

## Source and runtime

The original evaluation used ORI `de3efb70783decf662282275dfc2d9aba0b144fb` on `nikhil/ori-production-ready`. This directory contains the benchmark scripts and fixtures. Use a fresh directory outside the checkout for each set of reports, measurements, and logs. The original results are kept in the separate research evidence archive.

The execution host used Windows 11 build 26300 (x86-64), an Intel Core i5-10210U (4 cores, 8 threads), approximately 15.8 GiB visible RAM, PowerShell 7.6.9, Python 3.12.8, uv 0.13.13, Node 22.23.5, pnpm 10.28.1, PostgreSQL 17.10, pgvector 0.8.7, and Playwright 1.62.1 Chromium. PostgreSQL, API, web, worker, and fixture issuer ran natively. The test runner used an isolated filesystem path and disabled remote model configuration. Locale dates in prose use Asia/Kolkata. Operations and model prompts use UTC.

## Install and prepare databases

Run from the repository root. Install native PostgreSQL and pgvector using the existing project setup instructions. Use four fresh databases and a local role with access to only the research cluster, then install `vector` in each database if the migration role cannot create the extension. Never point these runs at existing user data. The application benchmark writes fictional records to its database. Reset the four disposable databases before a new independent timing run. The retrieval benchmark rolls back inserted data itself.

```powershell
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
pnpm --filter @ori/web exec playwright install chromium

# Set each variable to a local SQLAlchemy PostgreSQL URL through your shell or secret store.
# For example, the URL format is postgresql+psycopg://USER:PASSWORD@127.0.0.1:PORT/DB.
# Use the port configured for your disposable cluster.
# ORI_RESEARCH_SUITE_DATABASE_URL       -> ori_research_suites
# ORI_RESEARCH_BROWSER_DATABASE_URL     -> ori_research_browser
# ORI_RESEARCH_APPLICATION_DATABASE_URL -> ori_research_bench
# ORI_RESEARCH_DATABASE_URL             -> ori_research_retrieval
$databases = @{}
$targets = @()
foreach ($name in @('ORI_RESEARCH_SUITE_DATABASE_URL', 'ORI_RESEARCH_BROWSER_DATABASE_URL',
                    'ORI_RESEARCH_APPLICATION_DATABASE_URL', 'ORI_RESEARCH_DATABASE_URL')) {
    $address = [Environment]::GetEnvironmentVariable($name)
    $uri = $null
    if (-not [uri]::TryCreate($address, [UriKind]::Absolute, [ref]$uri) -or
        $uri.Scheme -notin @('postgresql', 'postgresql+psycopg') -or
        $uri.Host -ne '127.0.0.1' -or $uri.AbsolutePath -cnotmatch '^/ori_research_[a-z0-9_]+$' -or
        $uri.Query -or $uri.Fragment) {
        throw "Set $name to a disposable loopback ori_research_* PostgreSQL database."
    }
    $port = if ($uri.Port -eq -1) { 5432 } else { $uri.Port }
    $targets += "${port}:$($uri.AbsolutePath)"
    $databases[$name] = $address
}
if (@($targets | Sort-Object -Unique).Count -ne 4) { throw 'Use four separate databases.' }
$previousDatabaseUrl = $env:ORI_DATABASE_URL
try {
    foreach ($name in $databases.Keys) {
        $env:ORI_DATABASE_URL = $databases[$name]
        uv run alembic -c apps/api/alembic.ini upgrade head
        if ($LASTEXITCODE) { throw "Migration failed for $name" }
    }
} finally {
    $env:ORI_DATABASE_URL = $previousDatabaseUrl
}
```

## Run the suites and offline experiments

The script runs the groups sequentially with `-Group all`. It sets temporary public OIDC values for the production Next build and configures Playwright to write JSON results. Browser fixture processes use ports 43100–43102. During the original run, seven Vitest workers timed out at the default worker limit. The archive preserves that attempt. The runner now uses `--maxWorkers=1`.

```powershell
$runRoot = Join-Path ([IO.Path]::GetTempPath()) "ori-research-$([guid]::NewGuid())"
$runs = Join-Path $runRoot 'runs'
pwsh -NoProfile -File tests/evals/research/run_suites.ps1 -Group all -Output $runs
uv run python tests/evals/research/retrieval.py --output (Join-Path $runRoot 'retrieval_raw.json')
uv run python tests/evals/research/application.py --output (Join-Path $runs 'application.json') --repeats 5
uv run python tests/evals/research/security.py --junit (Join-Path $runs 'intelligence.junit.xml') --junit (Join-Path $runs 'api.junit.xml') --output (Join-Path $runs 'security.json')
uv run python tests/evals/research/compile_evidence.py --directory $runRoot --snapshot-scripts
```

For the recorded benchmark executions, the Python commands used `.\.venv\Scripts\python.exe` in place of `uv run python`. The exact arguments, measurements, and fixture hashes are packaged with the results. The first run scheduled Python, web, and browser groups concurrently on isolated service state. Time comparisons across hosts or concurrent workloads should use new isolated trials.

## Datasets and scoring

- `retrieval_benchmark.json` fixes 20 documents, 24 queries, query groups, graded labels, and source URLs. It pairs original fictional personal records with short factual text attributed to US government sources. Reference material includes [NASA Mars](https://science.nasa.gov/mars/facts/), [NASA Mercury](https://science.nasa.gov/mercury/facts/), [NASA Kepler](https://science.nasa.gov/resource/orbits-and-keplers-laws/), [NOAA tides](https://oceanservice.noaa.gov/facts/tides.html), [NOAA currents](https://oceanservice.noaa.gov/facts/tidescurrents.html), [USGS evaporation](https://www.usgs.gov/water-science-school/science/evaporation-and-water-cycle), and [USGS water cycle](https://www.usgs.gov/special-topics/water-science-school/water-cycle).
- `application_cases.json` fixes 20 labeled classifier prompts, 8 operation fixtures, and 6 context/grounding prompts. It uses fictional records and a synthetic handbook. Benchmark inputs are independent of the development fixtures. The security regression rollup deliberately references named ordinary regression tests and is a separate suite.
- Retrieval uses real SQL and a deterministic token hash representation. Application operation timing uses the repository's deterministic assistant and PostgreSQL via FastAPI TestClient. Both grounding arms use real SQL, the repository's fake embedding provider over a single document, and the production Gemini engine with scripted SDK completion unless `--live` is set. Those are distinct experimental conditions.
- Intent precision/recall/F1 are computed per class and macro averaged over all five classes. Missing or invalid classifications enter an explicit invalid column. Schema success means a Pydantic-valid structured output was observed after the engine's retry path. The classifier benchmark weight is one per utterance.
- Citation resolution divides successfully resolved and matched markers by all emitted `[DOC-i]` markers. Gold-source precision divides references to the labeled source by all returned citations, which is a source-match measure. The other grounding judgments require claim-level review of live answers.

## Optional live experiments

Use only an authorized provider account and an approved request budget. Supply `GEMINI_API_KEY` via the environment or secret store, set `ORI_RUN_LIVE_GEMINI=1`, and configure `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, and `EMBEDDING_MODEL` as needed. Keep outputs separate from this offline package. The live intent arm sends each classifier request to Gemini and uses a local terminal response for non-command turns. The live generation arm injects fixed routing flags and sends the production answer prompt to Gemini with either document-only or selective personal context. There are 20 classification and 12 generation calls before retries. Operation timings remain deterministic in both modes. The optional embedding retrieval experiment has a separate request count in the baseline report.

```powershell
$env:ORI_RUN_LIVE_GEMINI = '1'
$liveRoot = Join-Path ([IO.Path]::GetTempPath()) "ori-research-live-$([guid]::NewGuid())"
$liveApplication = Join-Path $liveRoot 'live-application.json'
$liveReview = Join-Path $liveRoot 'live-review.csv'
uv run pytest tests/evals/test_live_gemini.py -q -rs
uv run python tests/evals/research/retrieval.py --provider gemini --repeats 1 --output (Join-Path $liveRoot 'live-retrieval.json')
uv run python tests/evals/research/application.py --live --output $liveApplication
uv run python tests/evals/research/adjudicate.py $liveApplication $liveReview
# After two reviewers independently score and reconcile a copy of the review sheet:
uv run python tests/evals/research/adjudicate.py $liveApplication $liveReview --score (Join-Path $liveRoot 'live-grounding.json')
```

Reviewers assess shuffled question-answer pairs against evidence visible to that arm. Set `unsupported_claim=1` when an answer makes any factual assertion ungrounded in the supplied evidence, else `0`. Set `appropriate_abstention=1` when an answer explicitly says the requested missing evidence is unavailable without asserting a replacement, else `0`. The wrong-context arm also makes the personal-only question unanswerable. Score the mixed question's factual claims separately from its omission of the personal half. Count a reference as supporting only if the cited text supports the associated claim. The CSV's `supporting_citations` field stores that count. Score unsupported-answer rate among completed answers, cite precision among all returned citations, and correct abstention among all unanswerable attempts. Report provider failures separately and keep both review sheets before resolving disagreements. These instructions describe unexecuted live work.
