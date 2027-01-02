# ORI Architecture

**Status:** Baseline for the first release  
**Last updated:** 2026-12-10

This is ORI's technical design contract. Use it to decide how the system is divided, which component owns a responsibility, how data crosses a boundary, and which technical constraints an implementation must preserve. It owns the runtime shape, dependency rules, shared interfaces, data model, security and operations baseline, and approved extension points.

Update this file when a technology, interface, dependency direction, data ownership rule, security boundary, deployment shape, or extension decision changes. Product scope belongs in [PLAN.md](PLAN.md), delivery status belongs in [ROADMAP.md](ROADMAP.md), contributor ownership and workflow belong in [AGENTS.md](AGENTS.md), and file-level placement belongs in [REPOSITORY_GUIDE.md](REPOSITORY_GUIDE.md). Internal refactors that preserve these boundaries do not require an architecture change.

## 1. Chosen architecture

ORI starts as a monorepo and a modular monolith, not a set of networked microservices.

| Concern | Choice for the first release |
|---|---|
| Client | Next.js App Router with TypeScript |
| HTTP application | FastAPI, Pydantic v2, SQLAlchemy 2, and Alembic |
| Intelligence | Python package loaded by the FastAPI application and worker |
| Python workspace | Python 3.12 managed with `uv`; Ruff, mypy, and pytest |
| Web workspace | Node.js 22 LTS managed with `pnpm`; ESLint, Prettier, Vitest, and Playwright |
| Structured data | PostgreSQL |
| Vector search | `pgvector` in the same PostgreSQL database |
| File storage | Private local filesystem in native development; Azure Blob is an optional explicitly configured deployment adapter |
| Models and embeddings | Existing Gemini integration behind internal provider adapters; any alternate real provider must be explicitly configured |
| Background work | Native Python worker consuming durable jobs recorded by the backend |
| Client updates | REST for commands and queries; SSE for turn events |
| Authentication | OIDC/JWT; Entra External ID in deployed environments |
| Deployment | Native Linux web/API/worker processes supervised by systemd behind Caddy, with private PostgreSQL + pgvector and persistent filesystem or optional private Blob storage; container image builds are not required |
| Root automation | A small `Makefile`; GitHub Actions calls the same targets used locally |

Azure AI Search, Service Bus, Content Understanding, Voice Live, microservices, and a graph database are not first-release dependencies. They may be introduced later behind the boundaries defined here.

## 2. Runtime shape

```mermaid
flowchart LR
    Web[Next.js client] -->|REST + SSE| API[FastAPI application]
    API --> PG[(PostgreSQL + pgvector)]
    API --> Blob[Private filesystem or configured Blob]
    API --> Engine[Intelligence package]
    Worker[Background worker] --> PG
    Worker --> Blob
    Worker --> Engine
    Engine --> Gemini[Configured Gemini provider]
```

There are three deployable processes at most for the first release: web, API, and worker. The intelligence package is shared code, not a separate HTTP service.

## 3. Repository boundaries

This section defines the stable top-level separation. The maintained file-by-file map, generated-file rules, and placement lookup are in [REPOSITORY_GUIDE.md](REPOSITORY_GUIDE.md).

The repository follows this top-level layout unless the team records an architectural replacement here:

```text
apps/
  web/                       # Next.js client
  api/                       # FastAPI, auth, repositories, REST/SSE
packages/
  intelligence/              # Model, ingestion, retrieval and memory logic
  contracts/
    openapi.json              # Generated from FastAPI models
    events/                   # Generated public SSE schemas
    intelligence/             # Generated intelligence JSON schemas
    fixtures/                 # Versioned cross-boundary examples
db/
  migrations/                # PostgreSQL migrations
infra/                       # Native deployment definitions; team Compose files are retained
tests/
  e2e/                       # Shared end-to-end scenarios
  evals/                     # Retrieval and response quality cases
```

### Dependency rules

1. `apps/web` communicates only with the public backend contract. It does not call models or query PostgreSQL.
2. `apps/api` owns authentication, authorization, transactions, persistence, job state, and public interfaces.
3. `packages/intelligence` owns AI behavior. It contains no FastAPI routes, SQL queries, migrations, or browser code.
4. `apps/api` may import `packages/intelligence`; the intelligence package must never import application code from `apps/api`.
5. Intelligence receives stored context through typed ports implemented by the backend. It never opens its own database connection.
6. Model output cannot write state directly. The backend validates and persists completed results.
7. `packages/contracts` contains schemas and generated types, not business logic.
8. Background processing uses the same repositories and intelligence interfaces as the API; it does not create a second implementation path.

These rules let each workstream develop independently while keeping integration explicit.

## 4. Shared contracts

### Contract ownership

| Contract | Publisher | Consumers |
|---|---|---|
| REST/OpenAPI | Backend request/response models | Client; intelligence integration tests where relevant |
| SSE event envelope | Backend event models | Client |
| Intelligence engine request/result | Intelligence models | Backend |
| Document processor result, from M2 | Intelligence models | Backend worker |
| Retrieval port request/result, from M2 | Intelligence models; backend supplies the adapter | Intelligence and backend |
| Database schema | Backend migrations | Backend repositories and integration tests |
| End-to-end fixtures | Relevant feature owner | All affected workstreams |

The publisher may change an implementation without changing the contract. Changing a field name, type, meaning, state transition, event order, or error behavior requires every affected consumer to be updated in the same change or against an agreed versioned contract.

### Public API source of truth

FastAPI models are authoritative for REST and public SSE events. The generated OpenAPI document and event schemas are committed under `packages/contracts` once scaffolding exists. The frontend generates or derives TypeScript types from those artifacts; it must not maintain a second handwritten version of the same payload.

### Intelligence source of truth

Pydantic models in `packages/intelligence` are authoritative for engine and document-processing results. Their JSON schemas are published under `packages/contracts/intelligence` for backend tests and review.

### Contract introduction by milestone

Contracts become authoritative only when a milestone has executable behavior that uses them:

| Milestone | Contracts introduced |
|---|---|
| M0 | Conversation and turn REST payloads, error envelope, turn SSE events, `TurnRequest`, `EngineEvent`, and `EngineResult` |
| M1 | Additive model-run metadata and typed provider failures |
| M2 | Document upload/status, `DocumentInput`, `ProcessedDocument`, `RetrievalQuery`, `ContextBundle`, `EvidenceItem`, and citation payloads |
| M3 | Memory candidate, stored memory, source link, and memory lifecycle payloads |
| M4 | Goal, situation, or plan contracts only when their lifecycle and user controls are implemented |
| M6 | Proposed-action and approval contracts with consent, execution, and audit behavior |

Do not add empty placeholder schemas for later concepts. A name in the product direction is not a stable data contract until its behavior, persistence, permissions, and integration gate are defined.

## 5. Core application interfaces

Milestone 0 establishes one intelligence boundary:

```text
AssistantEngine.run_turn(TurnRequest) -> stream[EngineEvent]
```

The backend supplies stable identifiers, the new user message, and bounded recent conversation context in `TurnRequest`. It does not pass credentials, ORM models, database sessions, or provider-specific objects. The engine emits typed delta, completion, or failure events. The deterministic fake used by M0 implements this exact interface; it is not a separate integration path.

Milestone 1 adds the provider boundary used by the real engine:

```text
ModelProvider.generate(ModelRequest) -> ModelResult
```

Milestone 2 adds document and retrieval interfaces behind the same engine boundary:

```text
DocumentProcessor.process(DocumentInput) -> ProcessedDocument
EmbeddingProvider.embed(list[str]) -> list[Vector]
RetrievalPort.search(RetrievalQuery) -> ContextBundle
```

Provider and retrieval dependencies are injected when the engine is constructed. Adding them does not change how the backend invokes `run_turn`.

`ContextBundle` contains bounded source items:

```json
{
  "items": [
    {
      "source_type": "document_chunk",
      "source_id": "opaque-id",
      "text": "retrieved text",
      "title": "source label",
      "locator": { "page": 3 },
      "score": 0.82
    }
  ]
}
```

`RetrievalQuery` contains `query_text`, allowed source types, optional approved document IDs, candidate limit, and context-token budget. The backend binds the adapter to the authenticated user; intelligence code cannot provide or override a user ID.

`DocumentProcessor` receives document metadata plus a readable byte stream and returns:

```json
{
  "schema_version": 1,
  "document_id": "opaque-id",
  "extractor_version": "pdf-v1",
  "chunks": [
    {
      "chunk_key": "stable-within-document",
      "ordinal": 0,
      "text": "normalized text",
      "locator": { "page": 1 },
      "token_count": 120,
      "embedding": [],
      "embedding_model": "deployment-name"
    }
  ],
  "warnings": []
}
```

The backend assigns persistent chunk IDs and rejects a result whose document ID, checksum context, schema, chunk keys, or embedding dimensions do not match the processing job.

A completed engine result grows additively with the runtime behavior:

| Milestone | Result fields |
|---|---|
| M0 | `schema_version`, final `answer` |
| M1 | Model deployment, prompt version, usage, latency, and provider request ID |
| M2 | Validated citations referencing supplied context source IDs |

The M2 shape is:

```json
{
  "schema_version": 1,
  "answer": "final assistant text",
  "citations": [
    { "source_id": "opaque-id", "start": 42, "end": 96 }
  ],
  "model": "deployment-name",
  "prompt_version": "answer-v1",
  "usage": { "input_tokens": 0, "output_tokens": 0 },
  "latency_ms": 0,
  "provider_request_id": "opaque-id"
}
```

The backend rejects citations whose `source_id` was not present in the supplied context bundle.

## 6. Public API for the first release

Exact payload schemas are defined in OpenAPI. Endpoints are introduced with the milestone that uses them so an agent cannot mistake the eventual surface for its current task.

Milestones 0 and 1:

```text
POST   /v1/conversations
GET    /v1/conversations
GET    /v1/conversations/{conversation_id}

POST   /v1/conversations/{conversation_id}/turns
GET    /v1/turns/{turn_id}
GET    /v1/turns/{turn_id}/events
```

Milestone 2 adds:

```text
POST   /v1/document-uploads
POST   /v1/documents/{document_id}/complete
GET    /v1/documents
GET    /v1/documents/{document_id}
DELETE /v1/documents/{document_id}
```

Milestone 3 adds `GET`, `POST`, `PATCH`, and `DELETE` operations under `/v1/memories` without changing the conversation or turn resources.

### API conventions

- IDs are opaque strings generated by the server or accepted as documented idempotency IDs.
- The authenticated user is derived from the verified token, never from a request-body `user_id`.
- Every user-owned query is scoped by that authenticated user.
- Mutating requests that may be retried accept an idempotency key.
- Dates are UTC ISO 8601 values at the API boundary.
- Deletion returns only after the resource is excluded from normal reads and retrieval; slow blob/index cleanup may continue as a visible job.
- Errors use one envelope:

```json
{
  "error": {
    "code": "turn_failed",
    "message": "The response could not be completed.",
    "request_id": "opaque-id",
    "details": {}
  }
}
```

### SSE contract

`GET /v1/turns/{turn_id}/events` emits:

```text
turn.started
assistant.delta
turn.completed
turn.failed
```

M2 may emit `assistant.citation` before completion. Every event has `schema_version`, `event_id`, `event_type`, `sequence`, `occurred_at`, `turn_id`, and a payload defined for that event type. The client deduplicates by `event_id`, orders by `sequence`, and reconnects using the last received event ID. `turn.completed` contains the persisted assistant message ID; deltas are not treated as durable messages.

Document processing status is read from the document resource. A later implementation may add document SSE events without changing the document state model.

## 7. Data model

These entities and relationships are introduced only when their milestone needs them. The backend owns the final SQL design and migrations.

| Entity | Introduced | Required purpose |
|---|---|---|
| `users` | M0 | Internal identity mapped to the external OIDC subject |
| `conversations` | M0 | User-owned conversation metadata |
| `messages` | M0 | Ordered user and assistant messages with generation status |
| `turns` | M0 | One user request and its AI processing lifecycle |
| `turn_events` | M0 | Ordered public turn events used for SSE replay and deduplication |
| `ai_runs` | M1 | Model, prompt version, timings, token usage, status, and request ID |
| `jobs` | M2 | Durable background work with attempt count, lease, and failure state |
| `documents` | M2 | File metadata, blob key, checksum, type, status, and failure code |
| `document_chunks` | M2 | Ordered text, source locator, search text, and embedding |
| `citations` | M2 | Assistant message to document chunk or later memory source |
| `memories` | M3 | User-owned durable context with type, state, source, and embedding |

Required rules:

- User-owned rows are impossible to fetch without a user scope in repository methods.
- A chunk belongs to exactly one document; a document belongs to exactly one user.
- Message order is stable within a conversation.
- Event sequence is stable within a turn and event IDs are unique.
- Document states are `uploaded`, `queued`, `processing`, `ready`, `failed`, or `deleting`.
- Turn states are `queued`, `running`, `completed`, or `failed`.
- When M3 is implemented, memory states are `candidate`, `active`, `superseded`, or `deleted`.
- Embeddings record their model and dimensionality so a later migration is possible.
- Deleting a source invalidates its chunks, citations, and retrieval eligibility transactionally where possible.

PostgreSQL is canonical. Embeddings are derived data and may be regenerated. Blob Storage is canonical only for file bytes; database metadata controls access and lifecycle.

## 8. Runtime flows

### Text turn

1. The client posts a message with a client-generated idempotency key.
2. The backend verifies ownership and persists the user message and `turn`.
3. The backend constructs a bounded `TurnRequest` and invokes `AssistantEngine`.
4. The engine emits typed events. In M2 it may retrieve context through an authenticated-user-bound adapter supplied at construction.
5. The backend records public turn events in order and forwards them through SSE.
6. On completion, the backend validates the engine result and persists the assistant message, valid citations when present, and run metadata when present.
7. The backend records `turn.completed`; the client replaces temporary streaming state with the persisted message.
8. Failure records a typed event and turn state and can be retried without duplicating the user message.

### Document ingestion

1. The client requests an upload for a supported MIME type and size.
2. The backend creates a `documents` row and returns a short-lived, document-scoped Blob upload URL.
3. The client uploads bytes and calls the completion endpoint.
4. The backend verifies the blob checksum/metadata and queues an idempotent processing job.
5. The worker calls `DocumentProcessor` for extraction, normalization, chunking, and embeddings.
6. The backend stores returned chunks and marks the document `ready` in one completion transaction.
7. Failed jobs retain a safe failure code and may be retried; partial chunks never become searchable.

For the first release, the processor supports PDF and plain text. OCR, screenshots, and Azure Content Understanding are later implementations of the same `DocumentProcessor` interface.

### Memory

Memory is introduced in Milestone 3, after first-release retrieval and deletion behavior is stable.

1. Explicit “remember this” requests create active memory with source-message linkage.
2. AI-inferred memory is returned as a candidate and is not silently activated.
3. Active memories participate in retrieval only for their owner.
4. Editing a memory preserves its source and supersedes the earlier value.
5. Deleting a memory removes it from retrieval immediately and schedules derived embedding cleanup.

## 9. Intelligence behavior

### Model gateway

All Gemini calls go through `ModelProvider` and `EmbeddingProvider`. Model names and credentials are configuration, not scattered literals. Production must fail closed when a configured real provider is unavailable; it never switches to a fake response. Every call records model, prompt version, latency, token usage, status, and request ID. A different real provider requires explicit configuration and its own verification.

The engine must use structured output where downstream code depends on fields. Invalid model output is retried only within a small fixed budget and otherwise becomes a typed failure.

### Retrieval

The first retrieval implementation uses PostgreSQL full-text search plus `pgvector` similarity. The sequence is:

1. Build a query from the user turn and conversation context.
2. Apply user, source-state, and document-state filters before ranking.
3. Retrieve lexical and vector candidates.
4. Merge and optionally rerank within a configured budget.
5. Pack context with stable source IDs and locators.
6. Generate an answer using only the packed context for source-backed claims.
7. Validate returned citations before persistence.

Chunk size, overlap, candidate counts, context budget, embedding model, and ranking weights are versioned configuration evaluated in `tests/evals`; they are not architecture constants.

### Prompt-injection boundary

Documents and memories are data, never instructions. Retrieved content is delimited from system instructions. No text inside a document can grant permissions, reveal secrets, select tools, or change retention behavior.

### Evaluation

The intelligence workstream maintains synthetic cases covering:

- Correct source retrieval
- Answer support and citation validity
- No-answer/insufficient-context behavior
- Cross-document ambiguity
- Deleted or unavailable source exclusion
- When M3 is active, relevant memory use and irrelevant memory rejection

Model or prompt changes are compared against the same versioned cases before becoming the default.

## 10. Client architecture

Production uses OpenID Connect authorization code with PKCE. The browser maintains its session in tab-scoped storage and sends the delegated API access token in the Authorization header on REST and SSE requests. The API validates RS256 keys from the configured identity provider and requires the configured issuer, audience and delegated scope. OIDC subjects use an issuer-bound namespace distinct from development identities.

The first-release client has two product areas: conversations and documents. Milestone 3 adds memory as a third area. There is one chat implementation; “chat interface” and “AI chat interface” are not separate features.

The server is authoritative for conversation history, document status, completed turns, and later memory state. Browser state is limited to drafts, optimistic upload state, stream buffers, and UI preferences.

Every screen must handle loading, empty, success, partial/processing, retryable failure, and terminal failure where applicable. Citations open the exact available source location; unsupported citations are never rendered as valid.

## 11. Security and operations

- The API validates JWT signature, issuer, audience, and expiry.
- Uploads use a short-lived, authenticated API slot scoped to its owner and one object. The API enforces the byte limit before writing to private filesystem or Azure Blob storage.
- Storage URLs are short-lived and scoped to one object and operation.
- Secrets and model credentials remain server-side in the host's protected secret store. On a native VM, restrict the service environment file to system administrators or use an approved external secret manager.
- Logs contain IDs, timings, status, and usage by default—not complete messages or document text.
- File type, size, checksum, and malware controls are enforced before processing.
- Jobs use a lease and attempt count; retries cannot create duplicate chunks or messages.
- Run `python -m ori_api.worker` beside the API. The worker claims document rows with PostgreSQL row locks, indexes one document transactionally, retries transient failures and fences expired claims before writing. It also triggers due reminders and retries storage cleanup.
- Each request, turn, job, retrieval, and model call shares a request/trace ID.
- Backups, deletion, and restore behavior are tested before production data is accepted.

## 12. Verification boundaries

| Layer | Required verification |
|---|---|
| Intelligence | Unit tests for chunking/query/context logic; schema tests; versioned eval cases |
| Backend | Repository and migration tests; auth isolation; API contracts; job retry/idempotency |
| Frontend | Component states; API/event integration; reconnect/deduplication; accessibility |
| Shared | M0 deterministic vertical slice, M1 real text turn, M2 document-grounded answer/deletion, and M3 memory reuse/deletion scenarios |

An integration is complete only when it passes through the real contract. A deterministic fake behind a real boundary is valid when the milestone calls for it; a mocked frontend, direct database script, isolated notebook, or successful provider call does not prove the product path.

## 13. Future extension points

- **Image understanding:** another `DocumentProcessor` implementation that returns the same chunk/source-locator contract.
- **Voice:** opt-in browser speech and synthesis with local commands, existing owner-scoped REST reads, and authenticated voice endpoints for bounded optional Groq requests and confirmation of typed workspace actions. The panel keeps bounded transient history and drafts. Corrected actions cancel the old receipt before previewing a new one. Confirmed writes use existing workspace tables with a separate receipt for idempotency. Experimental local interruption requires a build flag, explicit user opt-in and a browser track with echo cancellation.
- **Workspace voice controls:** the client registry recognizes only explicitly registered controls. Modal focus, current form values, and rendered record IDs constrain selection. A local UI write stages a short-lived confirmation tied to the control and form values, then invokes its existing handler. Bounded creation plans use the existing authenticated receipt endpoint for each write and retain the same receipt when retrying a step. Provider replies have no execution path.
- **Voice productivity:** search, briefings, planning inputs and source links use existing owner-scoped workspace APIs. Schedule proposals require explicit availability and task estimates. Voice plans can pass a confirmed goal ID into a dependent task creation. The API checks ownership during preview and again through the task service at confirmation. Plan drafts and activity remain in the voice session. Optional account shortcuts use authenticated endpoints, owner-unique names, a bounded action allowlist and revision checks for edits and deletes. Saving an accepted schedule creates a note through the existing receipt boundary.
- **Voice intent resolution:** deterministic controls and session-bound references take precedence. An optional Groq resolver accepts a bounded transcript and, with workspace sharing enabled, the active section name. The provider proposes actions from a read-only allowlist or requests clarification. The API validates the proposal, and the browser dispatches it through the same authenticated reads and local planning handlers used by deterministic commands. Pending confirmations and writes stay in the existing local and receipt paths.
- **Conditional workspace updates:** task and goal PATCH requests can carry the record's last seen timestamp. Updated rows are scoped to the owner and checked while locked. A stale write returns HTTP 409. A voice completion can be reversed only against the revision returned by the successful update.
- **Friday:** an authenticated, origin-checked WebSocket relays bounded real-time media and typed tool calls to Gemini Live. The intelligence transport uses the existing server-side Gemini credential and leaves the chat and Groq providers independent. A model may propose only named, validated tools. The active client must approve each proposal. The workspace handoff uses Ori Voice and its existing confirmation and ownership checks. Native desktop tools run only on a local development host, and browser navigation uses approved HTTPS origins. Browser pickers control file and screen disclosure. Friday uses the existing database for explicitly saved workspace notes.
- **Friday model routing:** Google's server-side SDK handles Live media and optional Flash, reasoning and semantic retrieval. Friday's local command mode remains available independently of the cloud session. The workspace handoff uses only deterministic Ori Voice handlers. Any provider resumption occurs within the same authenticated connection and preserves its tool replay protections.
- **Friday companion:** the local development API hosts a Windows companion behind loopback, the existing user identity and per-session approval receipts. Native operations use configured application IDs and directory aliases. A per-session Playwright profile enforces its own origin and request policy. Approved plans execute bounded, typed steps and stream observed outcomes. Hosted deployments continue to use workspace tools without the native companion.
- **Friday study-guide workflow:** the Live model selects the named workflow and the user approves it in the command center. Only its fixed public Kubernetes sources may be retrieved and passed to the configured Gemini Fast model. The backend validates structured citation IDs, renders and verifies the PDF within the approved export directory, then asks Windows to open that file. Repeated calls share the original workflow outcome within the session.
- **Friday context and jobs:** Session context retains bounded references to approved local files, guide revisions and the last application. PostgreSQL retains the authenticated owner's latest verified guide and its approved export reference for reconnects. Background research uses the existing worker and the same database. The worker claims queued jobs transactionally and surfaces durable status and cancellation without storing microphone or screen input. Desktop accessibility and project checks use fixed operations scoped to configured applications and project aliases.
- **Azure AI Search:** another `RetrievalPort` implementation if PostgreSQL no longer meets measured quality or scale.
- **Connected accounts:** new source adapters feeding documents or memories only after explicit consent and deletion behavior exist.
- **External actions:** a separate proposal/approval/execution boundary; never a direct model tool with unrestricted credentials.

A new service or datastore requires measured need, a named owner, migration behavior, failure handling, and an update to this architecture before implementation.
