# ORI Engineering Roadmap

**Status:** Active delivery order  
**Last updated:** 2026-08-02

This file tells each workstream what can be built independently, what it depends on, and where integration must occur. It does not duplicate product requirements or architecture.

## 1. Delivery rule

The current release is Milestones 0–2:

```text
M0 Contracts and scaffold
          ↓
M1 Persistent text conversation
          ↓
M2 Documents and grounded RAG
          ↓
Release 0.1
```

Milestone 3 adds long-term memory after retrieval and deletion are trustworthy. Milestones 4–6 are later product work.

Within a milestone, Soma, Krishna, and Nikhil may work in parallel after the named contracts are published. Soma maintains the technical direction across milestones and brings the three systems together at each integration gate. Krishna and Nikhil own the design and delivery of their backend/database and frontend/client areas. A milestone is not complete because three isolated branches work; the integration gate must pass through all three areas.

## 2. Milestone 0 — Contracts and scaffold

**Outcome:** All three members can develop against the same repository shape and typed boundaries.

### Soma — AI Systems, Intelligence & Integration

- Scaffold `packages/intelligence` as an importable Python package.
- Define `AssistantEngine`, `DocumentProcessor`, `RetrievalPort`, and provider interfaces from [ARCHITECTURE.md](ARCHITECTURE.md).
- Publish initial Pydantic/JSON schemas for turn and processing results.
- Add a deterministic fake model provider for integration tests.
- Add the first synthetic evaluation fixtures and runner shape.
- Maintain the shared technical baseline and assemble the milestone integration path across the client, backend, and intelligence boundaries.

### Krishna — Backend & Database

- Scaffold `apps/api`, `db/migrations`, and `infra`.
- Configure the Python workspace so the API and worker import the intelligence package.
- Bring up local PostgreSQL with `pgvector` and local Blob-compatible storage.
- Create initial user, conversation, message, turn, AI-run, and job migrations.
- Publish the initial REST error envelope, turn endpoints, SSE envelope, and generated OpenAPI contract.
- Add local authentication fixtures and the deployed OIDC configuration boundary.

### Nikhil — Frontend & Client Application

- Scaffold `apps/web` with the application shell and route structure.
- Generate or consume the initial OpenAPI client types.
- Build a development-only fake API/event adapter matching the real contract.
- Implement shared loading, empty, retry, and error patterns.
- Establish responsive layout and basic accessibility checks.

### Integration gate

A browser submits a text turn to the real API, the API calls the fake `AssistantEngine`, persists both messages, and the browser receives the result through the defined event contract. One documented local command starts each required process.

**Related issues:** #1 Project Initialization, #2 System Architecture Design, #3 Database Design, #14 Azure Infrastructure.

## 3. Milestone 1 — Persistent text conversation

**Depends on:** Milestone 0 contracts and working vertical path.

**Outcome:** A signed-in user can have a real text conversation, refresh, and continue it without losing state.

### Soma

- Implement the Foundry model adapter behind `ModelProvider`.
- Build the first versioned system prompt and structured completion path.
- Stream engine delta/completion events without exposing provider-specific payloads.
- Record model and prompt version, usage, latency, and typed failures.
- Add cases for normal response, insufficient context, provider timeout, and invalid structured output.

### Krishna

- Complete authenticated conversation, message, and turn repositories.
- Enforce per-user ownership on every read and write.
- Implement turn creation, event streaming, completion persistence, retry, and idempotency.
- Store AI-run metadata and expose safe failure codes.
- Add repository, API contract, cross-user, and reconnect tests.

### Nikhil

- Build one conversation experience for issues #8 and #17; do not create duplicate chat implementations.
- Implement conversation list, new/resume flow, message composer, stream rendering, and history.
- Handle reconnect, duplicate events, failed turns, retry, empty state, and disabled-send state.
- Keep partial deltas temporary and replace them with the persisted completed message.

### Integration gate

Two test users can create separate conversations. Each can stream a response, refresh, and resume history. Replaying a request or reconnecting does not duplicate messages. One user's IDs cannot retrieve the other user's data.

**Related issues:** #4 Authentication System, #8 Chat Interface, #15 Experience & Navigation, #17 AI Chat Interface.

## 4. Milestone 2 — Documents and grounded RAG

**Depends on:** Stable conversations, user isolation, durable jobs, and the published document contracts.

**Outcome:** A user uploads a PDF or text file and receives an answer grounded in exact passages from that file.

### Contract checkpoint before parallel work

Freeze the first versions of:

- Document upload request/result
- Document status and failure codes
- `ProcessedDocument` and chunk/source-locator schemas
- `RetrievalQuery` and `ContextBundle`
- Citation payload rendered by the client

### Soma

- Implement text/PDF extraction and normalized document output.
- Define and version chunking rules.
- Implement Foundry embedding adapter and batching.
- Implement query construction, hybrid result merging, context packing, and grounded answer generation.
- Return citations only against supplied context source IDs.
- Add an evaluation set for retrieval, unsupported questions, ambiguous sources, and deleted-source exclusion.

### Krishna

- Add document, chunk, citation, and required job migrations.
- Implement scoped upload URLs, completion verification, status, list, and delete APIs.
- Implement idempotent document-processing jobs and atomic publication of ready chunks.
- Implement the PostgreSQL full-text and `pgvector` retrieval adapter required by Soma's `RetrievalPort`.
- Exclude non-ready and deleted documents from retrieval.
- Add upload authorization, job retry, deletion, and retrieval-filter tests.

### Nikhil

- Build document list, upload, progress, ready, failure, retry, and delete flows.
- Integrate attachment selection into the existing conversation experience.
- Render citations beside the answer and open the exact source passage or page when available.
- Make processing state and unsupported-answer behavior understandable; never imply that an unprocessed file was used.

### Integration gate

Using committed synthetic fixtures, a user uploads a supported document, waits for `ready`, asks a supported question, and receives a correctly cited answer. An unsupported question says the source is insufficient. Deleting the document prevents it from appearing in a later answer.

**Related issues:** #5 Document Upload Pipeline, #6 Document Processing Pipeline, #7 Retrieval-Augmented Generation Pipeline, #16 Document Workspace.

## 5. Release 0.1 stabilization

No new feature begins until the current release passes these checks:

- Fresh local setup from documented commands
- Deployed development environment using real Foundry, PostgreSQL, and Blob adapters
- End-to-end text and document scenarios
- Cross-user isolation and deletion tests
- Retrieval and citation evaluation report
- Client accessibility and responsive checks
- Traceable API, job, retrieval, and model failures
- Known limits recorded in the relevant issue and roadmap milestone

## 6. Milestone 3 — Controllable long-term memory

**Starts after:** Release 0.1 retrieval and deletion behavior is reliable.

**Outcome:** A fact deliberately saved in one conversation can be used in another and remains inspectable, editable, and removable.

| Workstream | Work |
|---|---|
| Soma | Memory candidate schema, explicit-memory detection, memory retrieval/ranking, relevance and stale-memory evaluations |
| Krishna | Memory migrations, source links, CRUD/lifecycle API, embedding persistence, deletion and supersession behavior |
| Nikhil | Save-memory interaction, memory list/detail, source display, edit, delete, and “used in this answer” presentation |

**Integration gate:** Save, reuse, edit, and delete a memory across separate conversations. Irrelevant or deleted memory does not appear.

**Related issue:** #9 Memory System.

## 7. Milestone 4 — Personal overview and goals

**Starts after:** Real use shows that conversations, documents, and memory need an overview surface.

Goals are structured context connected to conversations and memory, not a separate generic task manager.

| Workstream | Work |
|---|---|
| Soma | Extract or interpret goal-related context, detect conflicts, and use goals during relevant answers |
| Krishna | Goal and progress schema, APIs, ownership, history, and links to source conversations/documents |
| Nikhil | Overview and goal views using the same client design and source/memory controls |

**Related issues:** #10 Dashboard, #11 Goal Management.

## 8. Milestone 5 — Images and real-time voice

**Starts after:** The text, source, and memory contracts are stable.

- Image processing implements `DocumentProcessor` and produces the same source-locator contract.
- Voice produces the same persisted conversation messages and turn events as text.
- Soma owns Content Understanding/vision and Voice Live intelligence integration.
- Krishna owns upload/session authorization, persistence, limits, and operational status.
- Nikhil owns image capture/preview and voice permission, listening, speaking, interruption, and fallback states.

Voice and image work must not create separate memory or conversation stores.

## 9. Milestone 6 — Connected services and controlled actions

This work requires new contracts for consent, provider tokens, synchronization, preview, approval, idempotency, and audit. Calendar or email reading comes before any write capability. External actions remain prohibited until the team records those contracts in [ARCHITECTURE.md](ARCHITECTURE.md).

## 10. Work selection

When an agent starts a task:

1. Select only work from the current milestone unless the user explicitly requests future work.
2. Identify the owned directory and the shared contracts touched.
3. Confirm upstream contracts exist before implementing a consumer.
4. Keep the milestone's integration gate working while replacing fakes with real code.
5. Report downstream work created for another member instead of implementing silently across ownership boundaries.
