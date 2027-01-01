# ORI Repository Guide

**Status:** Maintained code-placement reference
**Last updated:** 2026-08-02

Use this guide when the task is known but the correct file or folder is not. It explains where source code, tests, contracts, migrations, automation, and generated artifacts belong. It also records what must not be placed in each area.

This guide does not decide product scope, architecture, delivery priority, or team ownership. Those decisions remain in [PLAN.md](PLAN.md), [ARCHITECTURE.md](ARCHITECTURE.md), [ROADMAP.md](ROADMAP.md), and [AGENTS.md](AGENTS.md). If a placement change would alter a system boundary, update the architecture first.

## 1. Placement rules

1. Place code by responsibility, not by issue number, contributor name, or who happened to implement it.
2. Keep the dependency direction `apps/web → apps/api → packages/intelligence`. The client and intelligence package never reach around the API to access each other or the database.
3. Edit the authoritative source, then regenerate derived artifacts. Never repair a generated file by hand.
4. Put a test at the lowest layer that can prove the behavior. Use an end-to-end test only when the behavior crosses real component boundaries.
5. Keep source files single-purpose. Split a module when it contains distinct responsibilities, not merely because it has reached an arbitrary line count.
6. Paths marked **on demand** are conventions for future work, not folders to create in advance. Create one only when the active milestone needs real code there.
7. Do not add parallel roots such as `frontend/`, `backend/`, `ai/`, or member-specific folders. Extend the existing workstream path.

## 2. Top-level map

| Path                          | Purpose                                       | Put here                                                                                         | Keep out                                                        |
| ----------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `apps/web`                    | Browser client                                | Routes, product UI, client state, API transport, client tests                                    | Database access, model calls, server-owned business rules       |
| `apps/api`                    | HTTP application and backend services         | Authentication, authorization, REST/SSE, transactions, repositories, job state, backend adapters | Prompt logic, browser UI, handwritten client types              |
| `packages/intelligence`       | Provider-independent AI behavior              | Engine contracts, model adapters, prompts, ingestion, retrieval, memory logic, AI tests          | FastAPI routes, SQLAlchemy sessions, migrations, client code    |
| `packages/contracts`          | Published cross-workstream artifacts          | Generated OpenAPI, event schemas, intelligence schemas, representative fixtures                  | Handwritten business logic or manually patched generated output |
| `db/migrations`               | Versioned PostgreSQL history                  | Alembic environment and one migration per schema change                                          | Runtime queries, ORM services, data exports                     |
| `infra`                       | Local and deployed infrastructure definitions | Compose files and, when required, Azure deployment definitions                                   | Application logic, credentials, personal environment values     |
| `scripts`                     | Repository automation                         | Contract generation and multi-step developer automation                                          | Product behavior or a second application entry point            |
| `tests/e2e`                   | Cross-system product proof                    | Browser flows that exercise the real web, API, database, and intelligence boundary               | Unit tests or exhaustive UI variants                            |
| `tests/evals`                 | AI quality evaluation, **on demand**          | Synthetic datasets, evaluators, thresholds, and regression cases                                 | Personal data, ordinary unit tests, provider credentials        |
| `.github/workflows`           | Hosted CI orchestration                       | Installation, service setup, and calls to supported root commands                                | A second set of build or test logic that only works in CI       |
| Root Markdown files           | Shared project records                        | Product, architecture, roadmap, agent rules, and this placement guide                            | Feature implementation notes or daily progress logs             |
| Root manifests and `Makefile` | Workspace-wide tooling                        | Supported commands, workspace membership, shared tool configuration, locked dependencies         | Workstream-specific product behavior                            |

## 3. Backend and database

The backend/database workstream's primary source area is `apps/api`, with persisted structure under `db/migrations` and backend-owned infrastructure under `infra`. The authoritative owner and review boundaries remain in [AGENTS.md](AGENTS.md).

### Current backend files

| Path                               | Use it for                                                                                                                                                     | Do not use it for                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `apps/api/src/ori_api/main.py`     | FastAPI application construction, global middleware, exception-handler registration, dependency wiring, and route mounting. The M0 routes currently live here. | Multi-step business rules, SQL query logic, provider-specific AI code |
| `apps/api/src/ori_api/config.py`   | Typed server configuration loaded from environment variables                                                                                                   | Secrets, environment-specific hardcoded values, client configuration  |
| `apps/api/src/ori_api/database.py` | Engine and session construction plus request-scoped session dependencies                                                                                       | Domain queries or transaction workflows                               |
| `apps/api/src/ori_api/identity.py` | Turning a verified authentication mechanism into the application's `Identity`                                                                                  | Resource authorization queries or trusting a body-supplied user ID    |
| `apps/api/src/ori_api/errors.py`   | The shared API error type and exception-to-response translation                                                                                                | Logging failures away or exposing provider exceptions directly        |
| `apps/api/src/ori_api/schemas.py`  | Authoritative REST request/response and public SSE Pydantic models                                                                                             | ORM models, provider payloads, duplicate intelligence contracts       |
| `apps/api/src/ori_api/models.py`   | SQLAlchemy mappings and database relationships                                                                                                                 | API response serialization or application workflows                   |
| `apps/api/src/ori_api/evaluation/` | Strict evaluation schemas, adapters, runner, safe mock tools, scoring, regression, reporting, and CLI | Real workspace operations or credentials                              |
| `apps/api/src/ori_api/evaluation/agent-cases.json` | Versioned synthetic agent evaluation corpus packaged with the API | Private user requests or model-generated ground truth                  |
| `db/migrations/versions/` | Additive schema changes, including owner-scoped evaluation run persistence | Editing applied migrations |
| `apps/api/src/ori_api/services.py` | Current application workflows, user-scoped operations, transactions, and turn processing                                                                       | HTTP presentation details or AI provider implementation               |
| `apps/api/src/ori_api/__init__.py` | Package identity and deliberately exported backend symbols, if any                                                                                             | Startup side effects or application wiring                            |
| `apps/api/tests/conftest.py`       | Shared backend test fixtures and test environment setup                                                                                                        | Product fixtures consumed by other workstreams                        |
| `apps/api/tests/test_contracts.py` | Public API surface and backend-published contract checks                                                                                                       | Intelligence quality evaluation                                       |
| `apps/api/tests/test_*.py`         | Repository, service, authorization, API, SSE, retry, and failure tests                                                                                         | Browser journeys already covered by `tests/e2e`                       |
| `apps/api/pyproject.toml`          | API package metadata and API-only dependencies                                                                                                                 | Workspace-wide tool configuration                                     |
| `apps/api/alembic.ini`             | Alembic runtime configuration                                                                                                                                  | Database schema definitions themselves                                |

### Backend growth paths

The scaffold is intentionally flat. As real domains arrive, split it in place rather than creating competing implementations:

- Create `ori_api/routes/` when the next route family is introduced. Route modules translate HTTP input and output; they call services and do not contain persistence workflows. `main.py` then mounts routers and retains application-wide wiring.
- Convert `services.py` to `ori_api/services/` when workflows need separate conversation, document, or memory modules. Move the existing code and imports in the same change; do not keep both a `services.py` module and a `services/` package.
- Create `ori_api/repositories/` when persistence operations are extracted from services. Repositories own user-scoped queries and storage operations; services own the transaction and state transition being performed.
- Create `ori_api/adapters/` for backend implementations of external boundaries such as Blob storage, OIDC verification, or the PostgreSQL implementation of an intelligence retrieval port.
- Create `ori_api/jobs/` and a worker entry point only when durable background processing begins. Job handlers use the same services and repositories as the API.
- Apply the same one-time conversion rule to `schemas.py` or `models.py` if either needs domain modules. Do not leave two authoritative definitions for the same resource.

### Database changes

A persisted feature normally touches both runtime mappings and migration history:

1. Change the SQLAlchemy representation in `apps/api/src/ori_api/models.py` or its later domain package.
2. Add a new revision under `db/migrations/versions/`.
3. Update repositories and backend tests.
4. Run the migration and API test commands from [AGENTS.md](AGENTS.md).

Never edit a migration that has already been applied by another environment. Add a new revision that moves the schema forward.

| Migration path                                 | Purpose                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `db/migrations/env.py`                         | Connects Alembic to backend configuration and SQLAlchemy metadata  |
| `db/migrations/script.py.mako`                 | Template Alembic uses when creating a revision                     |
| `db/migrations/versions/`                      | Immutable ordered migration revisions                              |
| `db/migrations/versions/0001_m0_foundation.py` | Existing initial conversation/turn schema; historical once applied |
| `db/migrations/README`                         | Alembic directory marker; not a place for schema design notes      |

## 4. Intelligence

The intelligence workstream's primary source area is `packages/intelligence`. This package returns typed results to the backend and has no authority to authenticate users or persist data. The authoritative owner remains in [AGENTS.md](AGENTS.md).

### Current intelligence files

| Path                                                     | Use it for                                                                                                | Do not use it for                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `packages/intelligence/src/ori_intelligence/engine.py`   | The application-facing `AssistantEngine` boundary and production engine orchestration as it is introduced | FastAPI dependencies, database sessions, provider-specific public events |
| `packages/intelligence/src/ori_intelligence/models.py`   | Authoritative typed models exchanged with the backend                                                     | Public REST schemas or untyped provider response dictionaries            |
| `packages/intelligence/src/ori_intelligence/fake.py`     | Deterministic development and integration-test implementation of the real engine boundary                 | Production fallback behavior or a second product path                    |
| `packages/intelligence/src/ori_intelligence/__init__.py` | The small, intentional public API imported by the backend                                                 | Internal helpers or wildcard re-exports                                  |
| `packages/intelligence/tests/test_*.py`                  | Deterministic unit, interface, schema, parsing, and failure tests                                         | Live quality comparisons or browser flows                                |
| `packages/intelligence/pyproject.toml`                   | Intelligence package metadata and intelligence-only dependencies                                          | API or frontend dependencies                                             |

### Intelligence growth paths

Create these packages only when their milestone begins:

| On-demand path                | Belongs there                                                                               | Required proof nearby                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `ori_intelligence/providers/` | `ModelProvider` and `EmbeddingProvider` ports plus Foundry adapters                         | Typed success/failure tests with provider calls mocked at the adapter boundary |
| `ori_intelligence/prompts/`   | Named, versioned prompt templates and their loading code                                    | Snapshot/structure tests and the relevant evaluation cases                     |
| `ori_intelligence/ingestion/` | PDF/text extraction, normalization, chunking, and document-processing results               | Extraction and chunk-boundary tests                                            |
| `ori_intelligence/retrieval/` | Query construction, hybrid result merging, reranking, and context packing                   | Retrieval unit tests plus `tests/evals` cases                                  |
| `ori_intelligence/memory/`    | Candidate extraction, relevance ranking, conflict/staleness behavior, and memory-use policy | Memory relevance, rejection, and deletion evaluations                          |

Provider credentials remain application configuration and are injected through adapters. Prompts, deployment names, chunk parameters, and retrieval weights are versioned configuration rather than literals scattered through route or service code.

## 5. Frontend and client application

The frontend/client workstream's primary source area is `apps/web`. This area owns complete user workflows and client behavior, not only visual styling. The authoritative owner remains in [AGENTS.md](AGENTS.md).

| Path                                                                | Use it for                                                                                                   | Do not use it for                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| `apps/web/src/app/layout.tsx`                                       | Global document shell, metadata, and application-wide providers                                              | Feature-specific workflow logic                                |
| `apps/web/src/app/page.tsx`                                         | The root route and high-level composition                                                                    | A complete feature implementation inside one route file        |
| `apps/web/src/app/<route>/page.tsx`                                 | A new user-visible route when the roadmap calls for one                                                      | Duplicate versions of an existing workflow                     |
| `apps/web/src/app/globals.css`                                      | Resets, design tokens, global layout, and truly shared utility styles                                        | All future feature styling in one growing file                 |
| `apps/web/src/components/`                                          | Product components and user interactions. Group a domain into a subfolder once it has several related files. | API contract definitions or server-owned persistence rules     |
| `apps/web/src/components/chat-workspace.tsx`                        | Current conversation loading, composing, streaming, completion, and failure experience                       | Backend state transitions or another chat implementation       |
| `apps/web/src/components/ui/`                                       | Generic controls only after they are reused across product areas, **on demand**                              | Domain-specific chat, document, or memory behavior             |
| `apps/web/src/lib/api.ts`                                           | Current typed HTTP/SSE transport built on generated API types                                                | Handwritten copies of backend schemas or React rendering       |
| `apps/web/src/lib/chat-state.ts`                                    | Pure state transitions for the current streamed turn                                                         | Network calls or persisted conversation state                  |
| `apps/web/src/lib/<domain>-state.ts`                                | Pure state transitions and browser-side workflow helpers                                                     | Server-authoritative records or hidden business rules          |
| `apps/web/src/generated/api.ts`                                     | Generated TypeScript representation of OpenAPI                                                               | Any manual edit; change backend schemas and regenerate instead |
| `apps/web/next-env.d.ts`                                            | Next.js-generated TypeScript declarations kept for the framework toolchain                                   | Manual application types                                       |
| `apps/web/tests/setup.ts`                                           | Shared browser-like unit-test setup                                                                          | Test cases or production initialization                        |
| `apps/web/tests/*.test.ts(x)`                                       | Component, state, transport, accessibility, and failure-state tests                                          | Full deployed journeys or backend behavior                     |
| `apps/web/package.json`                                             | Client scripts and client-only dependencies                                                                  | Root workspace orchestration                                   |
| `apps/web/next.config.ts`, `tsconfig.json`, and `eslint.config.mjs` | Framework, compiler, and lint configuration                                                                  | Feature behavior                                               |
| `apps/web/vitest.config.ts`                                         | Client unit/component-test configuration                                                                     | End-to-end scenarios                                           |
| `apps/web/playwright.config.ts`                                     | Browser-test projects and startup of the real web/API processes                                              | The browser scenarios themselves                               |
| `apps/web/.prettierignore`                                          | Generated paths excluded from client formatting                                                              | Hiding authored source from formatting                         |

When `api.ts` or a product component needs to split, convert it once into a directory grouped by domain and update all imports in the same change. Feature-specific styles should move beside their component as CSS modules; global tokens and resets remain in `globals.css`.

## 6. Shared contracts and generated files

The contract publisher owns the editable source. `packages/contracts` is the reviewable output consumed across workstreams.

| Contract                           | Authoritative source                                                           | Generated output                                                |
| ---------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| REST/OpenAPI                       | FastAPI models and route declarations in `apps/api/src/ori_api`                | `packages/contracts/openapi.json`                               |
| Public SSE events                  | Backend event models in `apps/api/src/ori_api/schemas.py` or its later package | `packages/contracts/events/stream-event.schema.json`            |
| Intelligence request/result/events | Pydantic models in `packages/intelligence/src/ori_intelligence/models.py`      | `packages/contracts/intelligence/*.schema.json`                 |
| Cross-boundary examples            | Typed fixture construction in `scripts/contracts.py`                           | `packages/contracts/fixtures/*.json`                            |
| Frontend API types                 | Generated OpenAPI document                                                     | `apps/web/src/generated/api.ts`                                 |
| Persisted database shape           | New files in `db/migrations/versions/`                                         | The migrated PostgreSQL schema; this is not committed as a dump |

The contract workflow is:

```text
edit authoritative model
        ↓
add or update producer contract test
        ↓
make contracts
        ↓
update affected consumer
        ↓
make contracts-check
```

If generated output is wrong, fix its source or `scripts/contracts.py`. Do not hand-edit the JSON schemas, fixtures, OpenAPI document, or generated TypeScript.

## 7. Test placement

| Behavior being proved                                                                  | Location                       |
| -------------------------------------------------------------------------------------- | ------------------------------ |
| Prompt-independent engine logic, parsing, chunking, context packing, memory ranking    | `packages/intelligence/tests`  |
| Retrieval or model quality across a stable synthetic dataset                           | `tests/evals`, when introduced |
| Evaluation engine, API authorization, persisted reports, and mock execution            | `apps/api/tests/test_evaluation.py` |
| Backend service, repository, migration, authentication, authorization, REST, SSE, jobs | `apps/api/tests`               |
| Client state, components, API/event handling, accessibility, empty and failure states  | `apps/web/tests`               |
| One real behavior crossing browser, API, database, and intelligence boundary           | `tests/e2e`                    |

`tests/e2e/m0-flow.spec.ts` is the current foundation proof: the browser submits a turn through the API and intelligence boundary, then confirms persistence after refresh. Extend it only when the same foundation flow changes; add a separate scenario for a different product journey.

Ori Voice uses `apps/web/src/lib/voice` for browser speech and routing, and `apps/api/src/ori_api/voice_routes.py` for the authoritative optional voice API. `tests/e2e/voice.spec.ts` covers the browser feature switch and confirmation journey. The routing corpus lives in `tests/evals/voice`. See [voice architecture](docs/VOICE_ARCHITECTURE.md).

The agent evaluation framework lives in `apps/api/src/ori_api/evaluation`, with
an authenticated dashboard in `apps/web/src/components/evaluation-dashboard.tsx`
and its synthetic corpus packaged beside the engine. See
[`docs/evaluation/AGENT_EVALUATION.md`](docs/evaluation/AGENT_EVALUATION.md).

Shared test support stays in the nearest test directory. Production code must never import from a test folder. Cross-workstream fixtures intended as contract examples belong in generated `packages/contracts/fixtures`, not in one owner's private test helpers.

## 8. Tooling, configuration, and infrastructure

| Path                                     | Purpose and change rule                                                                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `Makefile`                               | Stable commands run by people and CI. Add a target when the repository gains a supported workflow; delegate complex logic to `scripts/`. |
| `scripts/contracts.py`                   | Single source for contract generation and clean verification. Extend it when a published artifact is added.                              |
| `scripts/dev.sh`                         | Local multi-process launcher. Keep product logic in the applications it starts.                                                          |
| `.env.example`                           | Every supported environment variable with a safe local value or placeholder. Never put a real secret here.                               |
| `.env`                                   | Developer-owned local values. It is ignored and must never be committed.                                                                 |
| `pyproject.toml`                         | Python workspace membership and shared Python tooling. Package dependencies stay in the owning package where possible.                   |
| `package.json` and `pnpm-workspace.yaml` | JavaScript workspace membership and root orchestration. Client dependencies stay in `apps/web/package.json`.                             |
| `uv.lock` and `pnpm-lock.yaml`           | Package-manager-generated dependency locks. Regenerate through the package manager; do not edit manually.                                |
| `.python-version` and `.nvmrc`           | Local runtime pins aligned with CI.                                                                                                      |
| `.editorconfig` and `.gitignore`         | Repository-wide editor defaults and exclusions. Do not use ignores to hide required source or generated contracts.                       |
| `infra/compose.yaml`                     | Local external services required by the current milestone. Azure definitions may be added under `infra/` when deployment work begins.    |
| `.github/workflows/ci.yml`               | CI setup that calls the same `make` targets used locally. New checks should first become a supported local command.                      |

## 9. Where does this change go?

| I need to…                                              | Start here                                                | Usually also changes                                                               |
| ------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Change what ORI is supposed to do                       | `PLAN.md`                                                 | `ROADMAP.md` and `ARCHITECTURE.md` if scope affects delivery or boundaries         |
| Change a system boundary or technology                  | `ARCHITECTURE.md`                                         | This guide if placement changes                                                    |
| Reorder work or change milestone status                 | `ROADMAP.md`                                              | Relevant issue                                                                     |
| Change ownership, agent workflow, or verification rules | `AGENTS.md`                                               | None unless another source of truth is affected                                    |
| Change where a category of code belongs                 | `REPOSITORY_GUIDE.md`                                     | `ARCHITECTURE.md` only if a component boundary changes                             |
| Add or change an API endpoint                           | Backend schema, route, service, and repository layer      | OpenAPI generation, backend tests, typed client consumer                           |
| Add a database field or resource                        | ORM model plus a new Alembic revision                     | Repository/service logic and migration tests                                       |
| Add the real Foundry model call                         | `ori_intelligence/providers/` behind `ModelProvider`      | Engine wiring, typed failures, unit tests, evaluation cases                        |
| Change a prompt or model-facing output shape            | `ori_intelligence/prompts/` and typed intelligence models | Evaluations, generated schemas, backend consumer if the boundary changes           |
| Add document extraction or chunking                     | `ori_intelligence/ingestion/`                             | Intelligence tests/evals and document-processing contract                          |
| Add retrieval behavior                                  | `ori_intelligence/retrieval/`                             | Backend retrieval adapter, evaluations, citations contract                         |
| Add persistence for intelligence output                 | Backend service/repository and migration                  | Validation against the intelligence contract; never persist from intelligence code |
| Add a screen or route                                   | `apps/web/src/app/<route>` and relevant components        | Typed API transport and client tests                                               |
| Add a reusable client interaction                       | `apps/web/src/components` or a domain subfolder           | State helper and component tests                                                   |
| Change REST or SSE data rendered by the client          | Backend authoritative schema                              | `make contracts`, generated client types, consumer tests                           |
| Add a developer command                                 | `Makefile`                                                | `scripts/` if orchestration is non-trivial; CI only after local proof exists       |
| Add an environment variable                             | Owning typed config plus `.env.example`                   | CI/deployment configuration where required                                         |
| Add a cross-system product proof                        | `tests/e2e`                                               | The feature's lower-level tests must already exist                                 |

## 10. Local and generated artifacts

These paths can exist after setup or tests but are not source locations:

- `.venv/`, `node_modules/`, and `.pnpm-store/`
- `.next/`, `*.tsbuildinfo`, and other build output
- `.pytest_cache/`, `.mypy_cache/`, `.ruff_cache/`, `__pycache__/`, and coverage output
- `test-results/` and `playwright-report/`
- `.env` and other developer-local secret files

Do not review, edit, or commit these as implementation. If a generated or cached result appears wrong, change the owning source and rerun the supported command.

## 11. Updating this guide

Update this file in the same change when an intentional refactor introduces a new source category, converts a flat module into a package, moves an authoritative schema, or changes where tests or generated artifacts belong. A feature implementation that follows the existing map does not need a documentation edit.

If a new file does not fit anywhere in this guide, stop before creating a miscellaneous folder. Decide which existing responsibility owns it; if no responsibility fits, the change may require an architecture decision rather than another directory.
