# Friday handoff

The handoff branch is [`feature/FRIDAY`](https://github.com/ori-memory/Ori/tree/feature/FRIDAY)
in the `ori-memory/Ori` organization repository. It carries the verified Friday work
from `feature/ori-friday`. The organization default branch has a separate Supabase
migration. This handoff uses Ori's existing PostgreSQL and storage configuration.
Review the two workstreams together before integrating either branch.

## Start here

Use PowerShell 7, Python 3.12.8 through `uv`, Node.js 22, pnpm 10.28.1, and a
local PostgreSQL instance with pgvector. The [native setup](../README.md#native-windows-setup)
covers PostgreSQL and disposable test databases. The desktop companion requires
an interactive Windows session. The web, database, and Gemini paths can also be
developed without the companion.

```powershell
git clone --branch feature/FRIDAY https://github.com/ori-memory/Ori.git
Set-Location Ori
uv python install 3.12.8
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
Copy-Item .env.example .env
```

Set your own `ORI_DATABASE_URL` in the ignored root `.env`. Use
`ORI_ENV=development` and `ORI_AUTH_PROVIDER=development` for the loopback
desktop session. Configure your own local storage root if needed. Keep the
development identity on loopback. Production uses the existing OIDC issuer,
audience, JWKS, and client settings from [Ori's setup](../README.md#release-configuration).

```powershell
uv run alembic -c apps/api/alembic.ini upgrade head
pwsh -File scripts/dev.ps1 -WebPort 43200 -ApiPort 43201
```

Open [the web app](http://127.0.0.1:43200/) and check
[API readiness](http://127.0.0.1:43201/ready). The development script starts
the frontend, API, and Ori worker. Start PostgreSQL first. The worker processes
document jobs, reminders, and enabled background research.

## Gemini and Windows configuration

Use a server-side `GEMINI_API_KEY` from your own authorized project. Verify the
exact project's Free tier, billing status, and model access before setting
`GEMINI_FREE_TIER=true`. The handoff verified `gemini-live-1` for Live and
`gemini-3.5-flash-lite` for structured synthesis and screen snapshots.
Model availability and free quotas can change. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)

| Setting | Use |
| --- | --- |
| `FRIDAY_ENABLED=true`, `GEMINI_LIVE_ENABLED=true`, `GEMINI_LIVE_MODEL`, `GEMINI_FREE_TIER=true`, `GEMINI_API_KEY` | Enable the Live entry point on a verified free-plan project. |
| `FRIDAY_REQUIRE_CONFIRMATION=true`, `FRIDAY_ALLOW_PAID_FALLBACK=false` | Required settings for Live readiness. |
| `GEMINI_FAST_MODEL` | Structured study guides, revisions, approved screen questions, and background synthesis. Keep optional reasoning, embedding, and Google Search grounding off unless separately verified. |
| `ORI_WEB_ORIGIN`, `NEXT_PUBLIC_API_URL` | Set the web and API origins if using addresses different from the development script's defaults. |
| `VOICE_ENABLED=true`, `NEXT_PUBLIC_VOICE_ENABLED=true` | Enable the existing Ori Voice panel and Friday's reviewed workspace handoff. Friday uses Gemini; Ori Voice retains its separate provider settings. |
| `FRIDAY_DESKTOP_ENABLED=true`, `FRIDAY_FILE_OPERATIONS_ENABLED=true` | Enable the native Windows companion on the loopback development API. |
| `FRIDAY_PROJECT_FOLDERS`, `FRIDAY_EXPORT_FOLDER` | Set a JSON object mapping aliases to existing local directories. Choose an approved alias for durable local guide files. Use a dedicated exports directory. |
| `FRIDAY_APPLICATION_PATHS` | Optionally map supported app IDs to executables if discovery cannot find an installed app. |
| `FRIDAY_BROWSER_ENABLED=true`, `FRIDAY_BROWSER_AUTOMATION_ENABLED=true`, `FRIDAY_BROWSER_ORIGINS` | Enable controlled browsing on explicitly configured HTTPS origins. Include `https://kubernetes.io` for the verified study-guide workflow. |
| `FRIDAY_TEST_PROJECTS` | Comma-separated aliases for trusted test projects. The configured interpreter runs the fixed recipe below. |
| `FRIDAY_BACKGROUND_ENABLED`, `FRIDAY_SCREEN_SHARING_ENABLED`, `FRIDAY_MEMORY_ENABLED`, `FRIDAY_WAKE_WORD_ENABLED` | Opt in to these features individually. Use disposable fixtures and expressly selected screens when testing. |

For local folder settings, set an `exports` alias to an existing directory and
add a separate alias for each project you intend Friday to access. On Windows,
Edge can provide the isolated browser. If needed, install Chromium with
`uv run python -m playwright install chromium`. Use an available Telugu font
such as Nirmala UI for the translated PDF. See the [companion setup](FRIDAY_COMPANION.md)
and [Gemini setup](FRIDAY_SETUP.md) for additional toggles and examples.

## Architecture and implemented capabilities

- **Voice and approvals.** The Next.js command center connects to FastAPI over
  an authenticated, origin-checked WebSocket. The official Google SDK relays
  Live audio, transcription, structured calls, and one provider resumption
  where supported. Proposed effects require a single-use, session-bound
  approval. Emergency stop releases session media and cancels pending session
  work. Explicit background jobs have their own cancellation control.
- **Workspace.** Friday uses Ori's existing owner-scoped services for tasks,
  notes, goals, and reminders. Its Ori Voice handoff uses the existing
  workspace confirmations and records. Optional saved preferences use
  owner-scoped notes.
- **Windows and coding.** The companion discovers and launches supported apps,
  inspects accessible controls in approved windows, activates a selected window,
  focuses an observed control, and opens scoped project files. It lists and
  reads source, reports Python syntax errors, and produces reviewable diffs.
  Its opt-in test recipe is `python -I -m pytest -q --maxfail=1 tests` in an
  approved project with dependencies installed.
- **Browser and screen.** The isolated Playwright browser permits only
  configured destinations and supported interactions. The user controls screen
  capture and disclosure. A snapshot question uses Gemini Fast to identify
  visible evidence before Gemini Live speaks the result.
- **Guides and jobs.** Friday retrieves approved sources, validates structured
  citations, and renders verified PDFs. It can explain a numbered answer,
  extend a guide, add questions, translate into Telugu, and reopen the
  owner’s latest guide after reconnect. A study-material request that omits
  an editor launch produces a document-only proposal. Approved research jobs
  use the existing worker and persist queue, running, terminal, and cancellation
  status independently of the Live connection.

## Persistence and API contracts

Run Alembic to head on the assigned database. Migration `0007_friday_jobs`
adds owner-scoped research receipts and generated PDF results.
`0008_friday_guides` adds the latest verified local guide reference per user.
Retain the configured export directory for a guide to remain reopenable.
Microphone recordings and screen frames are not stored as conversation history.

| Contract | Purpose |
| --- | --- |
| `GET /v1/friday/config` | Authenticated capabilities and feature availability. |
| `WS /v1/friday/live` | Initial identity and mode, audio and screen input, transcript and audio output, proposals, decisions, results, activity, and voice timings. |
| `GET /v1/friday/jobs` | List the signed-in owner's recent background job statuses. |
| `POST /v1/friday/jobs/{job_id}/cancel` | Cancel an owned queued or running job. |
| `GET /v1/friday/jobs/{job_id}/artifact` | Download an owned completed PDF. |

The API wire sources are
[`friday_models.py`](../apps/api/src/ori_api/friday_models.py) and
[`friday_routes.py`](../apps/api/src/ori_api/friday_routes.py).
The published contracts are [OpenAPI](../packages/contracts/openapi.json) and
the [Friday WebSocket schemas](../packages/contracts/events). Run
`uv run python scripts/contracts.py generate` after changing an authoritative schema.

## Reproduce the acceptance checks

Use a separate PostgreSQL database with pgvector and put its URL in
`ORI_DATABASE_URL` for these commands. Migrate it before running tests.
Do not run the integration suite against a teammate's development or production
database. The automated suite uses provider fixtures unless explicitly opted in.

```powershell
uv run alembic -c apps/api/alembic.ini upgrade head
uv run pytest -q --tb=short apps/api/tests packages/intelligence/tests tests/evals
uv run mypy
uv run python scripts/contracts.py check
pnpm --filter @ori/web test
pnpm --filter @ori/web lint
pnpm --filter @ori/web typecheck
$env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43101'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'development'
pnpm --filter @ori/web build
$env:VOICE_ENABLED = 'true'
$env:ORI_E2E_PRODUCTION_BUILD = '1'
$env:ORI_E2E_BROWSER = 'chrome'
pnpm --filter @ori/web e2e
```

Use an installed Chrome for that profile. `ORI_E2E_BROWSER=chromium` is
available after `pnpm --filter @ori/web exec playwright install chromium`.

### Handoff regression results

The native Windows release run applied the full migration chain on disposable
PostgreSQL databases and completed these checks with live model requests disabled.

| Check | Observed result |
| --- | --- |
| Python API, intelligence, and evaluations | 186 passed in 22.00 s. The two credential-gated Live tests were skipped. |
| Frontend tests | 299 passed in 19.66 s. One optional suite was skipped. |
| Chrome end-to-end on the production build | 52 passed in 2.3 minutes. Three profile-specific checks were skipped. |
| Type, lint, and contract checks | Python and TypeScript types passed. Web lint reported two existing image-element warnings and zero errors. Generated contracts matched their producers. |
| Production web build | Passed. |

## Previous physical and live evidence

The physical Windows demonstration launched VS Code when explicitly asked,
read four official Kubernetes sources, generated a verified six-answer PDF,
opened it, and returned native Gemini Live audio. The approval-to-result time
was 19.7 seconds. A separate physical reconnect test asked Friday to explain
the second answer. Friday restored the existing guide and explained what a Pod
is. In that run the proposal arrived 1.14 seconds after the last voiced frame,
and native audio began about 0.49 seconds after approval.

Separate real-provider fixture checks generated a document-only study guide
without launching VS Code, added five questions, rendered a Telugu PDF, and
explained a synthetic IDE error. A real background job produced a verified PDF
in 8.9 seconds. The PDF remained downloadable after restart. A different owner
received HTTP 404. The previous command center Hallmark render found zero
required failures. Those provider calls used the confirmed free project and
incurred zero paid expenditure.

## Next phase and limits

1. Verify physical display selection, consent, session interruption, and
   direct Gemini Live interpretation of a bounded frame stream. The verified
   question path uses a selected frame and Gemini Fast.
2. Extend Windows UI Automation to more approved controls and applications.
   Expand context-aware coding analysis and multi-application workflows within
   the current approval and scoped-file boundary.
3. Evaluate offline **Hey Friday** wake activation with an installed language
   pack and a supported device. The tested browser profile reported on-device
   recognition unavailable.
4. Improve durable background execution, cancellation, recovery evidence,
   and context and memory selection. The current worker marks interrupted work
   instead of replaying a provider request automatically.
5. Integrate and verify the organization's Supabase migration separately.
   Run hosted OIDC, storage authorization, security, and performance checks on
   the integrated branch. Treat the local fixture timings as measurements
   from one host and use repeatable distributions for broader claims.
