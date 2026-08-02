# ORI Architecture

**Status:** Baseline for the first release  
**Last updated:** 2026-08-02

This file is the technical contract between the AI, backend, and frontend workstreams. An implementation may differ internally, but it may not cross an ownership boundary or change a shared contract without updating the affected consumer.

## 1. Chosen architecture

ORI starts as a monorepo and a modular monolith, not a set of networked microservices.

| Concern | Choice for the first release |
|---|---|
| Client | Next.js with TypeScript |
| HTTP application | FastAPI with Python |
| Intelligence | Python package loaded by the FastAPI application and worker |
| Structured data | PostgreSQL |
| Vector search | `pgvector` in the same PostgreSQL database |
| File storage | Azure Blob Storage; Azurite or an equivalent local adapter in development |
| Models and embeddings | Azure AI Foundry through internal provider adapters |
| Background work | A worker consuming durable jobs recorded by the backend |
| Client updates | REST for commands and queries; SSE for turn and processing events |
| Authentication | OIDC/JWT; Entra External ID in deployed environments |
| Deployment | Azure Container Apps, managed PostgreSQL, Blob Storage, and Application Insights |

Azure AI Search, Service Bus, Content Understanding, Voice Live, microservices, and a graph database are not first-release dependencies. They may be introduced later behind the boundaries defined here.

## 2. Runtime shape

```mermaid
flowchart LR
    Web[Next.js client] -->|REST + SSE| API[FastAPI application]
    API --> PG[(PostgreSQL + pgvector)]
    API --> Blob[Azure Blob Storage]
    API --> Engine[Intelligence package]
    Worker[Background worker] --> PG
    Worker --> Blob
    Worker --> Engine
    Engine --> Foundry[Azure AI Foundry]
```

There are three deployable processes at most for the first release: web, API, and worker. The intelligence package is shared code, not a separate HTTP service.

## 3. Repository layout and ownership

The initial scaffold must follow this layout unless the team records a replacement here:

```text
apps/
  web/                       # Nikhil: Next.js client
  api/                       # Krishna: FastAPI, auth, repositories, REST/SSE
packages/
  intelligence/              # Soma: model, ingestion, retrieval and memory logic
  contracts/                 # Shared published API, event and engine schemas
db/
  migrations/                # Krishna: PostgreSQL migrations
infra/                       # Krishna: local and Azure deployment definitions
tests/
  e2e/                       # Shared end-to-end scenarios
  evals/                     # Soma: retrieval and response quality cases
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

These rules let each member work in a separate directory while keeping integration explicit.

## 4. Shared contracts

### Contract ownership

| Contract | Publisher | Consumers |
|---|---|---|
| REST/OpenAPI | Krishna | Nikhil; Soma for AI-triggering operations |
| SSE event envelope | Krishna | Nikhil |
| Intelligence engine request/result | Soma | Krishna |
| Document processor result | Soma | Krishna |
| Retrieval port request/result | Soma defines required semantics; Krishna implements storage adapter | Soma and Krishna |
| Database schema | Krishna | Soma reviews fields used for retrieval, chunks, memory, and evaluation |
| End-to-end fixtures | Relevant feature owner | All affected workstreams |
| Architecture baseline and integrated release path | Soma | Krishna and Nikhil for their owned systems |

The publisher may change an implementation without approval. Changing a field name, type, meaning, status, event order, or error behavior requires the consumer to be updated in the same change or against an agreed versioned contract. Soma keeps these contracts aligned with the overall architecture and integration sequence without taking implementation ownership away from their publishers.

### Public API source of truth

FastAPI models are authoritative for REST. The generated OpenAPI document is committed under `packages/contracts` once scaffolding exists. The frontend generates or derives TypeScript types from that document; it must not maintain a second handwritten version of the same payload.

### Intelligence source of truth

Pydantic models in `packages/intelligence` are authoritative for engine and document-processing results. Their JSON schemas are published under `packages/contracts/intelligence` for backend tests and review.

## 5. Core application interfaces

The names below define behavior, not required Python syntax.

```text
AssistantEngine.run_turn(TurnRequest, RetrievalPort) -> stream[EngineEvent]
DocumentProcessor.process(DocumentInput) -> ProcessedDocument
EmbeddingProvider.embed(list[str]) -> list[Vector]
ModelProvider.generate(ModelRequest) -> ModelResult
RetrievalPort.search(RetrievalQuery) -> ContextBundle
```

`TurnRequest` contains stable IDs, the new user message, conversation metadata, and approved attachment IDs. It does not contain credentials or raw database objects.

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

A completed engine result contains:

```json
{
  "answer": "final assistant text",
  "citations": [
    { "source_id": "opaque-id", "start": 42, "end": 96 }
  ],
  "model": "deployment-name",
  "prompt_version": "answer-v1",
  "usage": { "input_tokens": 0, "output_tokens": 0 }
}
```

The backend rejects citations whose `source_id` was not present in the supplied context bundle.

## 6. Public API for the first release

Exact payload schemas are defined in OpenAPI, but the resource surface is fixed here so the client and backend do not build different products.

```text
POST   /v1/conversations
GET    /v1/conversations
GET    /v1/conversations/{conversation_id}

POST   /v1/conversations/{conversation_id}/turns
GET    /v1/turns/{turn_id}
GET    /v1/turns/{turn_id}/events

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
    "code": "document_not_ready",
    "message": "The document is still being processed.",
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
assistant.citation
turn.completed
turn.failed
```

Every event has `event_id`, `event_type`, `sequence`, `occurred_at`, `turn_id`, and `payload`. The client deduplicates by `event_id`, orders by `sequence`, and reconnects using the last received event ID. `turn.completed` contains the persisted assistant message ID; deltas are not treated as durable messages.

Document processing status is read from the document resource. A later implementation may add document SSE events without changing the document state model.

## 7. Data model

Krishna owns the final SQL design and migrations. These entities and relationships are required for the shared behavior:

| Entity | Introduced | Required purpose |
|---|---|---|
| `users` | M0 | Internal identity mapped to the external OIDC subject |
| `conversations` | M0 | User-owned conversation metadata |
| `messages` | M0 | Ordered user and assistant messages with generation status |
| `turns` | M0 | One user request and its AI processing lifecycle |
| `ai_runs` | M0 | Model, prompt version, timings, token usage, status, and request ID |
| `jobs` | M0 | Durable background work with attempt count, lease, and failure state |
| `documents` | M2 | File metadata, blob key, checksum, type, status, and failure code |
| `document_chunks` | M2 | Ordered text, source locator, search text, and embedding |
| `citations` | M2 | Assistant message to document chunk or later memory source |
| `memories` | M3 | User-owned durable context with type, state, source, and embedding |

Required rules:

- User-owned rows are impossible to fetch without a user scope in repository methods.
- A chunk belongs to exactly one document; a document belongs to exactly one user.
- Message order is stable within a conversation.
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
3. The backend invokes `AssistantEngine` with a retrieval adapter bound to that user.
4. The intelligence package creates a retrieval query and receives a bounded context bundle.
5. The engine streams answer events and returns a completed structured result.
6. The backend validates source IDs and persists the assistant message, citations, and run metadata in a transaction.
7. The backend emits `turn.completed`; the client replaces temporary streaming state with persisted state.
8. Failure records a typed turn error and can be retried without duplicating the user message.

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

All Foundry calls go through `ModelProvider`. Prompts and model deployment names are configuration, not scattered literals. Every call records model, prompt version, latency, token usage, status, and request ID.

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

The first-release client has two product areas: conversations and documents. Milestone 3 adds memory as a third area. There is one chat implementation; “chat interface” and “AI chat interface” are not separate features.

The server is authoritative for conversation history, document status, completed turns, and later memory state. Browser state is limited to drafts, optimistic upload state, stream buffers, and UI preferences.

Every screen must handle loading, empty, success, partial/processing, retryable failure, and terminal failure where applicable. Citations open the exact available source location; unsupported citations are never rendered as valid.

## 11. Security and operations

- The API validates JWT signature, issuer, audience, and expiry.
- Storage URLs are short-lived and scoped to one object and operation.
- Secrets and model credentials remain server-side and move to Key Vault in deployed environments.
- Logs contain IDs, timings, status, and usage by default—not complete messages or document text.
- File type, size, checksum, and malware controls are enforced before processing.
- Jobs use a lease and attempt count; retries cannot create duplicate chunks or messages.
- Each request, turn, job, retrieval, and model call shares a request/trace ID.
- Backups, deletion, and restore behavior are tested before production data is accepted.

## 12. Verification boundaries

| Layer | Required verification |
|---|---|
| Intelligence | Unit tests for chunking/query/context logic; schema tests; versioned eval cases |
| Backend | Repository and migration tests; auth isolation; API contracts; job retry/idempotency |
| Frontend | Component states; API/event integration; reconnect/deduplication; accessibility |
| Shared | M1 text turn, M2 document-grounded answer/deletion, and M3 memory reuse/deletion scenarios |

An integration is complete only when it passes through the real contract. A mocked frontend, direct database script, isolated notebook, or successful model call does not prove the product path.

## 13. Future extension points

- **Image understanding:** another `DocumentProcessor` implementation that returns the same chunk/source-locator contract.
- **Voice:** another conversation transport producing the same persisted user and assistant messages.
- **Azure AI Search:** another `RetrievalPort` implementation if PostgreSQL no longer meets measured quality or scale.
- **Connected accounts:** new source adapters feeding documents or memories only after explicit consent and deletion behavior exist.
- **External actions:** a separate proposal/approval/execution boundary; never a direct model tool with unrestricted credentials.

A new service or datastore requires measured need, a named owner, migration behavior, failure handling, and an update to this architecture before implementation.
