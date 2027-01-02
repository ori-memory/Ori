# ORI Engineering Roadmap

**Status:** Active delivery order

**Current milestone:** Release 0.1 stabilization for `nikhil/ori-production-ready`; M1/M2 local integration evidence is recorded in the [implementation tracker](docs/development/IMPLEMENTATION_TRACKER.md).

**Last updated:** 2026-12-10

This is ORI's delivery coordination record. Use it to see what is active, what comes next, what each workstream must deliver, which dependencies block parallel work, and what end-to-end evidence completes a milestone. It owns milestone order, status, outcomes, assignments, contract checkpoints, and integration gates.

Update this file when a milestone's status, order, dependency, outcome, assignment, or integration gate changes. Detailed implementation discussion and daily progress stay in the relevant issue or pull request. Product scope belongs in [PLAN.md](PLAN.md), technical decisions belong in [ARCHITECTURE.md](ARCHITECTURE.md), and repository workflow belongs in [AGENTS.md](AGENTS.md).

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

The production-readiness branch starts at the merged M2 ingestion and productivity implementation. Its acceptance checks cover M1 conversation reliability, M2 document grounding, and the inherited productivity workflows listed in PLAN.md. Local integration is verified on the branch; real identity/model configuration and staging acceptance remain pending. Record branch evidence in `docs/development/IMPLEMENTATION_TRACKER.md`.

Ownership and collaboration rules are defined in [AGENTS.md](AGENTS.md). This roadmap assigns outcomes, dependencies, and integration gates. Work may proceed in parallel only after the contracts named for that milestone are published. Three isolated implementations do not complete a milestone; its integration gate must pass through the client, backend, and intelligence boundaries.

## 2. Milestone 0 — Contracts and scaffold

**Status:** Complete

**Outcome:** All three members can develop against the same repository shape and typed boundaries.

### Contract checkpoint

M0 defines only what its deterministic text flow uses:

- Conversation and turn request/response payloads
- The shared error envelope
- The versioned SSE envelope and turn event payloads
- `TurnRequest`, `EngineEvent`, and `EngineResult`

Document evidence arrives in M2, memory in M3, goal/situation/plan structures in M4 if required, and proposed-action/approval structures in M6. They are not placeholder contracts in M0.

### Soma — AI Systems, Intelligence & Integration

- Scaffold `packages/intelligence` as an importable Python package.
- Define `AssistantEngine`, `TurnRequest`, `EngineEvent`, and `EngineResult` from [ARCHITECTURE.md](ARCHITECTURE.md).
- Publish their JSON schemas and a deterministic fake engine with representative success and failure fixtures.
- Establish the shared contract-generation and contract-check path with the backend owner.
- Coordinate pinned toolchain versions, the root task runner, `.env.example`, repository exclusions, and CI; each owner supplies and maintains the commands for their workspace.
- Maintain the root technical baseline and assemble the integration path without implementing the backend or client internals.

### Krishna — Backend & Database

- Scaffold `apps/api`, `db/migrations`, and `infra`.
- Configure the Python workspace so the API imports the intelligence package through its public interface.
- Bring up local PostgreSQL; the image may include `pgvector`, but vector and Blob behavior are not part of M0.
- Create initial user, conversation, message, turn, and turn-event migrations.
- Publish the conversation/turn endpoints, REST error envelope, SSE models, and generated OpenAPI contract.
- Add a clearly development-only identity adapter; deployed OIDC integration remains M1 work.

### Nikhil — Frontend & Client Application

- Scaffold `apps/web` with the application shell and route structure.
- Generate the API client types from the committed OpenAPI document.
- Use committed contract fixtures at the transport boundary for isolated client development; do not create a second domain model.
- Implement the minimum conversation route, composer, streamed response, completion, and failure states used by the vertical slice.
- Establish responsive layout, keyboard behavior, and basic accessibility checks for that path.

### Integration gate

A browser submits a known text turn to the real API. The API persists the user message and turn, invokes the deterministic fake through the real `AssistantEngine` boundary, stores ordered turn events and the assistant message, and streams the result to the browser. Refreshing the conversation reads the persisted result. Root commands install, run, check contracts, test each workstream, and execute this browser flow; CI calls the same checks.

**Related issue:** #1 Project Setup and Shared Contracts.

## 3. Milestone 1 — Persistent text conversation

**Depends on:** Milestone 0 contracts and working vertical path.

**Outcome:** A signed-in user can have a real text conversation, refresh, and continue it without losing state.

### Soma

- Preserve the existing Gemini model adapter behind `ModelProvider`; use only an explicitly configured real provider in production.
- Build the first versioned system prompt and structured completion path.
- Stream engine delta/completion events without exposing provider-specific payloads.
- Record model and prompt version, usage, latency, and typed failures.
- Add cases for normal response, insufficient context, provider timeout, and invalid structured output.

### Krishna

- Add the AI-run migration and deployed OIDC/JWT integration.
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
- `EvidenceItem` and the citation payload rendered by the client

### Soma

- Implement text/PDF extraction and normalized document output.
- Define and version chunking rules.
- Preserve the existing Gemini embedding adapter and batching behind `EmbeddingProvider`.
- Implement query construction, hybrid result merging, context packing, and grounded answer generation.
- Return citations only against supplied context source IDs.
- Add an evaluation set for retrieval, unsupported questions, ambiguous sources, and deleted-source exclusion.

### Krishna

- Add document, chunk, citation, and job migrations plus the native filesystem adapter; use private Blob only when that deployment adapter is explicitly configured.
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
- Authorized environment using the configured real model provider, PostgreSQL/pgvector, and persistent filesystem or private Blob storage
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

Before implementation, decide from observed use whether a goal, situation, or plan needs its own persisted lifecycle or is only a view over existing context. Do not create all three resources by default.

| Workstream | Work |
|---|---|
| Soma | Extract or interpret goal-related context, detect conflicts, and use goals during relevant answers |
| Krishna | Goal and progress schema, APIs, ownership, history, and links to source conversations/documents |
| Nikhil | Overview and goal views using the same client design and source/memory controls |

**Related issues:** #10 Dashboard, #11 Goal Management.

## 8. Milestone 5 — Images and real-time voice

**Starts after:** The text, source, and memory contracts are stable.

- Image processing implements `DocumentProcessor` and produces the same source-locator contract.
- Ori Voice uses browser recognition and synthesis, typed workspace operations, and optional Groq on an explicitly configured free-plan account. Voice panel history stays in the current browser session. Existing text conversation persistence remains available in the chat workspace.
- Soma owns Content Understanding/vision and the voice reasoning provider boundary.
- Krishna owns upload/session authorization, persistence, limits, and operational status.
- Nikhil owns image capture/preview and voice permission, listening, speaking, interruption, and fallback states.

Voice and image work must not create separate persistent memory or conversation stores. Voice action confirmations reuse the application's database and business services.

The M5 voice follow-up uses existing authenticated reads for workspace search, briefings, and schedules. Its local proposals take explicit time budgets and estimates. Existing confirmation receipts remain the persistence boundary for new workspace records. Optional saved voice shortcuts store only an approved action and user-supplied label. See [voice requirement traceability](docs/ORI_VOICE_TRACEABILITY.md) for the verification scope.

The Friday follow-on adds an opt-in Live conversation and approved tool calls. Its integration gate covers microphone and playback, the workspace handoff, tool approval and cancellation, and isolation from existing Ori Voice configuration.

The local Friday companion gate covers approved applications, scoped files, isolated browser actions and bounded multi-step execution on the same authentication and approval boundary.

The context-aware Friday gate verifies document revisions, approved Windows interaction and project checks, owner-scoped background jobs, explicitly shared screen evidence, local wake detection, and separately reported physical and automated latency measurements.

The conversational follow-up adds bounded read-only intent resolution and verifies registered controls independently of model quality and physical speech. [Generalization evidence](docs/ORI_VOICE_GENERALIZATION.md)

## 9. Milestone 6 — Connected services and controlled actions

This work requires new contracts for consent, provider tokens, synchronization, preview, approval, idempotency, and audit. Calendar or email reading comes before any write capability. External actions remain prohibited until the team records those contracts in [ARCHITECTURE.md](ARCHITECTURE.md).
