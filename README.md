# ORI

ORI is a private workspace with persistent conversations, streamed assistant responses, PDF and text uploads, indexed document retrieval, and private tasks, goals, notes and reminders. Gemini-backed chat can use document passages and supported productivity commands. The browser uses FastAPI for application data. A separate process claims jobs and triggers reminders against PostgreSQL with pgvector. [Architecture](ARCHITECTURE.md)

In the existing contribution checkout, select `git switch nikhil/ori-production-ready`. After publication is authorized and the branch exists remotely, clone it with `git clone --branch nikhil/ori-production-ready https://github.com/sreeshanth-soma/Ori.git`.

## Native Windows setup

Install PowerShell 7, Git, uv 0.13.13, Python 3.12.8 via uv, Node.js 22 and pnpm 10.28.1. Use native PostgreSQL with pgvector. Version 17 with pgvector 0.8.7 was used for local verification and CI targets PostgreSQL 16. The pgvector project documents building the extension using the Visual Studio x64 toolchain. Run tests against a separate database. [pgvector installation](https://github.com/pgvector/pgvector#windows)

Install PostgreSQL and pgvector for your Windows architecture, start the service, and create the development and test databases. Install the vector extension in each database as its owner or an administrator. Add the PostgreSQL bin directory to `PATH` if `psql` is not discoverable.

The `ori:ori` URLs shown below are local-only examples for loopback development and disposable CI. Set a unique database password and restrict network access for any database reachable beyond `127.0.0.1`.

From the repository root after selecting the contribution branch, run setup. It checks the pinned runtimes, installs locked dependencies, connects to the configured PostgreSQL database, verifies pgvector operations, and prepares the local storage directory. It does not install or modify a system service.

```powershell
uv python install 3.12.8
$env:ORI_DATABASE_URL = 'postgresql+psycopg://ori:ori@127.0.0.1:54329/ori'
$env:ORI_ENV = 'test'
pwsh -File scripts/setup.ps1
pwsh -File scripts/dev.ps1
```

The launcher migrates the development database, starts the API, frontend and worker, and reports the loopback URLs and log directory. Stop with Ctrl+C. Use `-WebPort 43200 -ApiPort 43201` when the default ports are occupied. Test mode uses a deterministic model and embeddings for synthetic data. Set `ORI_ENV=development` and configure a real provider for model-backed local development.

Run comprehensive local verification from a separate PowerShell process.

```powershell
$env:ORI_TEST_DATABASE_URL = 'postgresql+psycopg://ori:ori@127.0.0.1:54329/ori_test'
pnpm --filter @ori/web exec playwright install chromium
pwsh -File scripts/verify.ps1
uv run python tests/evals/run_retrieval.py
```

The browser tests use dedicated ports and native processes. Run the browser identity fixture with `ORI_E2E_OIDC=1` and `ORI_DATABASE_URL` set to your disposable database. Configure both values in your active PowerShell environment before `pnpm --filter @ori/web e2e`.

## Native Linux or macOS setup

Use the same pinned runtimes, install PostgreSQL with pgvector from your package manager, and create a local role and databases. Then run from the repository root.

```sh
export ORI_DATABASE_URL='postgresql+psycopg://ori:ori@127.0.0.1:54329/ori'
export ORI_ENV=test
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
uv run alembic -c apps/api/alembic.ini upgrade head
sh scripts/dev.sh
```

For the disposable test database, set `ORI_DATABASE_URL` to its URL and run `make check build e2e-ci` after installing Chromium. The team Compose configuration remains available under `infra/compose.yaml`.

## Release configuration

Use the environment-variable template in `.env.example`. Store production secrets in the target service configuration. Filesystem uploads should use a service-owned persistent directory outside the checkout. Azure Blob support uses an existing private container. The client build receives public API and identity metadata only.

Production uses real Gemini and OIDC. Configure the installed provider models explicitly with `GEMINI_MODEL` and `EMBEDDING_MODEL`. Use a new collection or reindex safely before switching embedding spaces. Configure browser public values before running `pnpm --filter @ori/web build`; the native web startup command is `pnpm --filter @ori/web start`. The opt-in remote check is `uv run pytest tests/evals/test_live_gemini.py -q -rs` with `ORI_RUN_LIVE_GEMINI=1` and authorized provider settings. [Identity and model setup](docs/deployment/IDENTITY.md)

Uploads are limited to 20 MiB. PDF indexing extracts text by page, rejects encrypted PDFs and reports an empty-text failure for scanned PDFs. Background job recovery is covered by local integration tests. Live Entra, Gemini grounding, staging proxy behavior, and the production security gate require separate evidence. [Release tracker](docs/development/IMPLEMENTATION_TRACKER.md) · [Native deployment](docs/deployment/DEPLOYMENT_DECISION.md)

## Verification and contribution reports

The verified local release state is `LOCAL_PRODUCTION_BUILD_VERIFIED`; live identity, live Gemini, managed storage, hosted CI, and staging are still pending. See the [baseline tests](docs/testing/BASELINE_TEST_REPORT.md), [final tests](docs/testing/TEST_REPORT.md), [security audit](docs/security/SECURITY_AUDIT.md), [retrieval evaluation](docs/evaluation/RAG_EVALUATION.md), [performance measurements](docs/performance/PERFORMANCE_REPORT.md), [release audit](docs/audit/FINAL_AUDIT.md), and [personal contribution history](docs/development/CONTRIBUTION_REPORT.md).

For this feature branch, [set up Ori Voice](docs/VOICE_SETUP.md) to use browser speech or type in the panel, open workspaces, read your records, and create records after confirmation. Optional Groq transcription and reasoning are configured separately from text chat.

The reusable agent evaluation framework, its 100-case synthetic corpus, offline/model/simulation commands, and dashboard workflow are documented in [Agent Evaluation](docs/evaluation/AGENT_EVALUATION.md).
