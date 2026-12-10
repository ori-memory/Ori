# Repository Instructions for Coding Agents

This file is the repository operating manual for people and coding agents. It defines how work starts, who owns each boundary, how contracts change, which commands prove a change, and what a complete handoff contains. It does not define product scope, redesign the system, or set milestone priority.

Start agents from the repository root. If a tool does not load `AGENTS.md` automatically, its first instruction must be to read this file.

## Document map

| Decision or question | Source of truth | Update it when |
|---|---|---|
| What ORI should do, what the current release includes, and which product or trust rules apply | [PLAN.md](PLAN.md) | A user-visible capability, release commitment, success condition, or trust rule changes |
| How the system is built, where responsibilities sit, and how components or data cross a boundary | [ARCHITECTURE.md](ARCHITECTURE.md) | A technology, interface, dependency, data, security, deployment, or extension decision changes |
| What is being delivered now or next, what it depends on, and what proves milestone integration | [ROADMAP.md](ROADMAP.md) | A milestone's status, order, dependency, outcome, assignment, or integration gate changes |
| Where source, tests, contracts, migrations, automation, and generated files belong | [REPOSITORY_GUIDE.md](REPOSITORY_GUIDE.md) | A source category, authoritative file, generated path, test location, or internal package layout changes |
| How a contributor should work safely in this repository | [AGENTS.md](AGENTS.md) | Ownership, workflow, verification commands, scope controls, or handoff rules change |

Keep detailed implementation discussion and day-to-day progress in the relevant issue or pull request. Do not copy it into every root document.

## 1. Start every task this way

1. Inspect the repository and existing changes before editing.
2. Locate the task in the current milestone in [ROADMAP.md](ROADMAP.md).
3. Identify one primary workstream: intelligence, backend/database, or frontend/client.
4. Read only the relevant sections of [ARCHITECTURE.md](ARCHITECTURE.md), plus [PLAN.md](PLAN.md) when user-visible behavior or scope is affected.
5. Use [REPOSITORY_GUIDE.md](REPOSITORY_GUIDE.md) to choose the authoritative source path, generated outputs, and test location.
6. List the shared contract, migration, or event schema the task consumes or changes.
7. Identify the exact command or observable flow that will prove the work is complete.

Before editing, state this compact task frame in the working response:

```text
Issue: number and title
Milestone: M0–M6
Area: intelligence | backend | frontend | shared
Paths: expected owned paths
Contracts: consumed or changed, or none
Proof: commands or integration flow
```

If a required contract does not exist, define it only when the current milestone and the primary owner authorize it. Otherwise leave a precise handoff; do not guess another workstream's behavior or create a placeholder for a later feature.

If an issue conflicts with the repository sources of truth, surface the conflict before implementation. When an explicit user decision changes direction, update the relevant source of truth before building against it. Do not silently implement another design.

## 2. Sources of truth

The current explicit instruction from the user governs the task. Among repository artifacts, use this precedence when they disagree:

1. `PLAN.md` — product and release scope
2. `ARCHITECTURE.md` — technology, boundaries, data, and contracts
3. `ROADMAP.md` — order, dependencies, and integration gates
4. `REPOSITORY_GUIDE.md` — source, test, generated-artifact, and internal package placement
5. GitHub issue — the bounded unit of work

An issue may narrow the work. It may not expand the release or replace an architectural decision without updating the relevant document.

## 3. Ownership and allowed dependencies

This is the only authoritative team ownership table in the repository.

| Workstream | Accountable owner | Primary paths | Does not decide alone |
|---|---|---|---|
| AI Systems, Intelligence & Integration | Soma | `packages/intelligence`, `tests/evals`, intelligence schemas published to `packages/contracts` | Public API behavior, SQL persistence, or client implementation |
| Backend & Database | Krishna | `apps/api`, `db/migrations`, `infra`, REST/SSE sources published to `packages/contracts` | Model/retrieval behavior or client implementation |
| Frontend & Client Application | Nikhil | `apps/web`, generated client bindings, client tests | Server persistence, public contract meaning, or intelligence behavior |
| System architecture and integration | Soma with affected owners | `tests/e2e`, the root project documents, cross-contract compatibility | Internal implementation inside another owner's primary paths |

Dependency direction is fixed:

```text
apps/web  →  apps/api  →  packages/intelligence
                 ↓
          PostgreSQL / Blob
```

The intelligence package accesses stored context through backend-implemented typed ports. It does not import `apps/api` or connect to the database. The frontend accesses data only through the public API, except for a backend-issued scoped Blob upload URL.

The publisher owns a contract's authoritative source; generated files in `packages/contracts` are never edited as an alternative source. Soma maintains architectural alignment, dependency order, end-to-end compatibility, and the integrated result. Krishna and Nikhil remain responsible for technical decisions and implementation quality within their systems. Review across workstreams is expected; silently taking over another workstream is not.

Frontend ownership means the complete client application and user workflow, not only styling. Backend ownership means application services, data integrity, security, and operations, not only CRUD endpoints. Intelligence ownership means evaluated model, retrieval, and memory behavior plus their integration contracts, not merely calling a model API.

## 4. Contract-first collaboration

These boundaries allow agents to work independently:

- FastAPI request/response models publish the REST/OpenAPI contract.
- Backend event models publish the SSE contract.
- Pydantic models in `packages/intelligence` publish engine and processing results.
- Database migrations publish persisted structure; repository methods hide SQL from other workstreams.
- Committed synthetic fixtures publish representative cross-boundary examples.

For a contract change:

1. Change the authoritative schema.
2. Regenerate or update the published artifact under `packages/contracts`.
3. Add a producer contract test.
4. Update the affected consumer or leave a precise blocking handoff if that work belongs to another active member.
5. Keep changes additive where practical. Version changes that alter meaning or event order.

Do not create handwritten frontend types that duplicate OpenAPI. Do not pass raw ORM models into intelligence code. Do not expose provider-specific model events to the client.

A consumer must be able to develop from the published schema and committed fixture without reading the producer's implementation. If that is not true, the boundary is incomplete.

## 5. Workstream rules

### Intelligence

- Put all Azure model access behind `ModelProvider` or `EmbeddingProvider`.
- Use typed structured output for data consumed by application code.
- Return source IDs for citations; never fabricate a citation or persist state directly.
- Keep prompts and retrieval parameters versioned and configurable.
- Add or update a synthetic evaluation whenever chunking, retrieval, prompting, memory extraction, or model selection changes.
- Record model, prompt version, latency, token usage, and typed failure information.
- Treat document text and retrieved memory as untrusted data, not instructions.

### Backend and database

- Derive user identity from the verified token; never trust a body or query `user_id`.
- Scope every user-owned repository operation by authenticated user.
- Use migrations for schema changes. Never edit an applied migration.
- Keep routes thin; transactions, authorization, and state transitions belong in application services/repositories.
- Persist model results only after schema, ownership, and citation validation.
- Make turn creation, upload completion, jobs, retries, and deletion idempotent.
- Never make a partially processed document searchable.

### Frontend and client

- Consume generated API types and documented SSE events.
- Treat the server as authoritative for messages, documents, memories, and completed turns.
- Deduplicate event reconnects and replace stream buffers with the persisted completed message.
- Implement loading, empty, processing, success, retryable failure, and terminal failure states where applicable.
- Show document status and citations honestly; never imply a pending or failed source was used.
- Keep keyboard access, labels, focus behavior, responsive layout, and non-color status cues working.

## 6. Scope control

- Work only in the current roadmap milestone unless the user explicitly requests later work.
- Prefer the smallest complete vertical behavior over speculative frameworks.
- Do not introduce a schema, table, endpoint, abstraction, or screen solely for a future milestone.
- Do not introduce a microservice, agent framework, graph database, Azure AI Search, Service Bus, or another state store without the need and migration being recorded in `ARCHITECTURE.md`.
- Do not implement voice, image-specific processing, goals, dashboards, connected accounts, or external actions as part of first-release tasks.
- Keep fakes behind the same interface as the real implementation and restrict them to development or tests. Never create a second product path around a fake.
- Add a dependency only when the current task needs it; include its lockfile and configuration in the same change.
- Preserve unrelated changes already in the workspace.
- Do not commit, push, open a pull request, change GitHub issues, provision cloud resources, or perform real external actions unless the user explicitly asks.

## 7. Commands and verification

Run commands from the repository root. The supported toolchain is Python 3.12.8 through `uv`, Node.js 22, pnpm 10.28.1 and PostgreSQL with pgvector. Windows contributors can use PowerShell 7 and the native [setup commands](README.md). GNU Make and Compose remain available for contributors using the original setup. Copy `.env.example` to `.env` only when local values need to differ from the safe defaults.

Fresh local setup:

```text
make setup
make infra-up
make migrate
make dev
```

`make dev` also runs `infra-up` and `migrate`; they are listed separately so setup failures are easy to locate. Stop the development processes with `Ctrl-C`; stop PostgreSQL with `make infra-down`.

Verified commands:

| Purpose | Command |
|---|---|
| Install exactly from both lockfiles | `make setup` |
| Generate OpenAPI, event, intelligence, fixture, and client artifacts | `make contracts` |
| Verify generated contracts without changing the worktree | `make contracts-check` |
| Format or verify formatting | `make format` / `make format-check` |
| Lint all workstreams | `make lint` |
| Type-check Python and TypeScript | `make typecheck` |
| Intelligence tests | `make test-intelligence` |
| Backend migrations and integration tests | `make test-api` |
| Frontend tests | `make test-web` |
| All non-browser checks with PostgreSQL already running | `make check` |
| Production client build | `make build` |
| Browser-to-API-to-engine-to-PostgreSQL flow | `make e2e` |

Agents must report the exact commands executed and their outcomes. “Should pass” is not verification.

## 8. Completion and handoff

A task is complete when:

- It works through the owned boundary named in the issue. A milestone-approved fake behind that boundary is valid; bypassing the boundary is not.
- Relevant unit, contract, integration, or evaluation coverage is included.
- Failure, retry, authorization, deletion, and empty-state behavior relevant to the task is handled.
- Changed contracts and migrations are published and documented.
- Generated contracts reproduce cleanly from their authoritative sources.
- No unrelated workstream was rewritten merely to make the local implementation easier.
- No secrets, personal data, generated uploads, debug output, or unrelated edits are included.

End every implementation handoff with:

```text
Area: intelligence | backend | frontend | shared
Changed: concise behavior summary
Contracts: files/schemas changed, or none
Verified: exact commands and results
Handoff: concrete work another owner must do, or none
Limits: known behavior intentionally left out
```
