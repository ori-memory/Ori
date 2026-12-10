# Local verification report

**Run date:** December 10, 2026. **Branch:** `nikhil/ori-production-ready`. **Platform:** native Windows, PowerShell 7, Python 3.12.8, uv 0.13.13, Node.js 22.23.5, pnpm 10.28.1, PostgreSQL 17.10, pgvector 0.8.7, Playwright Chromium. No Docker was used. Tests used a disposable local database and loopback identity issuer; unrelated processes were left alone.

## Baseline and final suites

| Suite | Exact command | Collected | Passed | Failed | Skipped | Duration | Exit |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
| Baseline intelligence | `.venv\Scripts\pytest.exe packages/intelligence/tests -q --tb=short` | 28 | 28 | 0 | 0 | 10.44s | 0 |
| Baseline API | `.venv\Scripts\pytest.exe apps/api/tests -q --tb=short` | 82 | 82 | 0 | 0 | 10.10s | 0 |
| Baseline web | `pnpm --filter @ori/web test` | 35 | 35 | 0 | 0 | 26.37s | 0 |
| Final Python application tests | `uv run pytest -q --tb=short` (final security rerun) | 117 | 117 | 0 | 0 | 13.09s | 0 |
| Final Python coverage run | `uv run --with coverage coverage run --source=ori_api,ori_intelligence -m pytest -q` | 117 | 117 | 0 | 0 | 24.15s | 0 |
| Final web units | `pnpm --filter @ori/web test` (final security rerun) | 58 | 58 | 0 | 0 | 23.38s | 0 |
| Web coverage | `pnpm --filter @ori/web test:coverage` | 58 | 58 | 0 | 0 | 28.19s | 0 |
| Native browser integration | `pnpm --filter @ori/web e2e` (final security rerun) | 8 | 8 | 0 | 0 | 50.6s | 0 |
| Production web with loopback OIDC | `pnpm --filter @ori/web e2e` with `ORI_E2E_OIDC=1` and `ORI_E2E_PRODUCTION_BUILD=1` after the production build | 1 | 1 | 0 | 0 | 38.8s | 0 |
| Live Gemini smoke | `uv run pytest tests/evals/test_live_gemini.py -q -rs` | 1 | 0 | 0 | 1 | 2.80s | 0 |

Python coverage measured 85% statements over the API and intelligence packages; it excludes coverage from the separately launched worker. The Vitest V8 report measured 63.59% statements, 57.42% branches, 61.00% functions, and 64.85% lines (683/1074 statements). These figures are baselines, not release thresholds. Python emitted Pydantic and Starlette warnings; pytest also reported AnyIO and `CallSpec2` deprecations.

The live Gemini test skipped as designed: live calls require explicit opt-in and authorized provider credentials. This is not evidence of live-model behavior. The isolated OIDC fixture proves the local authorization-code/PKCE browser path and API token validation, not an actual Entra tenant.

## Native setup, startup, and performance

| Check | Exact command or flow | Result | Exit |
| --- | --- | --- | ---: |
| Native setup doctor | `$env:ORI_DATABASE_URL='postgresql+psycopg://ori:ori@127.0.0.1:54329/ori_test_verification'; pwsh -File scripts/setup.ps1 -SkipDependencyInstall` | Runtime pins, Python workspace imports, PostgreSQL connection, pgvector extension/distance operator, and local storage passed | 0 |
| Native launcher | `pwsh -NoProfile -File scripts/dev.ps1 -WebPort 43210 -ApiPort 43211` | API, worker, and web started; `/health` returned `200 {"status":"ok"}`, `/ready` returned `200 {"status":"ready"}`; launcher was deliberately interrupted after smoke checks | 1 (Ctrl+C) |
| Loopback HTTP benchmark | `uv run python scripts/measure_http.py --origin http://127.0.0.1:43211` | 720 requests across `/health` and `/ready`, concurrency 1/5/20; zero failures | 0 |
| Synthetic retrieval evaluation | `uv run python tests/evals/run_retrieval.py` with separate `ORI_DATABASE_URL` and `ORI_TEST_DATABASE_URL` | Held-out hybrid recall@5 1.000 and MRR@5 1.000; full table in [RAG evaluation](../evaluation/RAG_EVALUATION.md) | 0 |

Detailed timings are in [performance report](../performance/PERFORMANCE_REPORT.md). The loopback run is not production capacity evidence.

## Integrated quality and security gates

- `pwsh -File scripts/verify.ps1` completed with exit 0 on the final security rerun when `ORI_DATABASE_URL` and `ORI_TEST_DATABASE_URL` pointed to separate local databases. It ran locked dependency installs, migrations, generated contract checking, Python formatting/lint/type checks, 117 Python tests, frontend formatting/lint/type checks, 58 web tests, production web build, eight native Playwright flows, and full Python/pnpm dependency audits.
- `uv sync --all-packages --group dev --frozen` and `pnpm install --frozen-lockfile` passed.
- `uv run alembic -c apps/api/alembic.ini upgrade head` passed on the disposable database; current revision is `0004_lexical_search`.
- `uv run python scripts/contracts.py check`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy`, `pnpm --filter @ori/web format:check`, `pnpm --filter @ori/web lint`, `pnpm --filter @ori/web typecheck`, and `pnpm --filter @ori/web build` passed.
- Local OIDC production-client browser flow passed against the isolated issuer. A real Entra registration and tenant remain unverified.
- `uvx --from pip-audit pip-audit --path .venv/Lib/site-packages --skip-editable --desc off --progress-spinner off` reported zero known vulnerabilities in scanned registry Python packages. The full `pnpm audit` and `pnpm audit --prod` both exit 0 with zero advisories after the parser-scoped `minimatch@11.0.10` override.
- `uvx --from detect-secrets detect-secrets scan` completed on the final staged tree: 576 candidates across 13 files, all reviewed as lockfile hashes, migration identifiers, local-only database examples, or synthetic/test patterns; no live provider credentials were configured or found.
- `actionlint .github/workflows/ci.yml` and `caddy validate --config infra/native/Caddyfile --adapter caddyfile` passed with `ORI_WEB_HOST=web.ori.invalid` and `ORI_API_HOST=api.ori.invalid`. The first Caddy invocation without those placeholders failed because the Caddyfile then parsed as a global block; the corrected validation and staging environment instructions are documented in [deployment decision](../deployment/DEPLOYMENT_DECISION.md). Hosted GitHub Actions and Linux `systemd-analyze` were not run.
- A local backup rehearsal restored a PostgreSQL archive and synthetic file objects as recorded in [operations runbook](../operations/RUNBOOK.md). No managed-cloud restore was performed.

## Browser and feature evidence

| Feature | Unit/integration evidence | Browser evidence | External verification |
| --- | --- | --- | --- |
| Login, logout, and isolation | Signed RSA/JWKS tests cover scope, wrong subjects, expiry, and key rotation | Production web build against local OIDC issuer with two subjects | Real Entra tenant pending |
| Conversation and SSE | HTTP failures, event validation/replay, selection races, concurrency, and idempotency | Interrupted stream replay and persisted history across refresh | Staging TLS proxy pending |
| Documents | Bounded uploads, PDF page extraction, ownership, durable jobs, retries, recovery, and deletion races | Text upload, processing, refresh, and deletion | Managed Blob and live tenant pending |
| Retrieval and citations | Synthetic ranking, scoped retrieval, citation validation, deletion exclusion | Citation rendering and native ingestion flow | Real-model grounding journey pending |
| Tasks, goals, notes, reminders | API ownership and service tests plus web component tests | Create, refresh, persist, and second-user isolation | Staging account verification pending |
| Keyboard and responsive layout | Accessible component tests | Keyboard and 375/768/1024/1440 px browser viewports without overflow | Full independent WCAG audit pending |

The first full browser run found an obsolete landing-page assertion and initially reused an unrelated process on port 3000. The suite now uses dedicated ports and the current workspace flow. An early integrated run also caught reminder assertion timing and coverage files being scanned by Prettier; those were corrected, and the final commands above pass.

## Not verified

Live Entra authentication, Gemini requests, managed Blob, the hosted CI run, a public staging host, TLS/proxy behavior, deployment on Linux/systemd, live-model grounding/unsupported-answer quality, production request/resource limits, and coordinated cloud recovery still require authorized external configuration. See [release audit](../audit/FINAL_AUDIT.md) and [identity setup](../deployment/IDENTITY.md).
