# ORI Product Plan

**Status:** Working product contract  
**Last updated:** 2026-08-02

This is ORI's product contract. Use it to decide whether a capability belongs in ORI, whether it belongs in the current release, and what user-visible outcome must be true. It owns the product definition, release scope, user journeys, trust rules, quality bar, and later product direction.

Update this file when a user-visible capability, release commitment, success condition, or trust rule changes. Technical design belongs in [ARCHITECTURE.md](ARCHITECTURE.md), delivery status belongs in [ROADMAP.md](ROADMAP.md), and contributor workflow belongs in [AGENTS.md](AGENTS.md). An internal refactor that preserves product behavior does not require a product-plan change.

## 1. Product

ORI is a private personal AI workspace that uses a user's conversations, documents, and approved memories to help with real situations.

The product is not a collection of small assistants. A study plan, travel choice, work decision, family commitment, or document question should use the same underlying context instead of becoming a separate feature with separate memory.

The core loop is:

```text
User explains or asks
        ↓
ORI retrieves relevant personal context and sources
        ↓
ORI answers, compares, or proposes a next step
        ↓
User can inspect sources and correct the context
        ↓
Useful context is available in a later conversation
```

## 2. First useful release

The first release is text-first and proves one complete path:

1. A user signs in and starts or resumes a conversation.
2. The conversation is stored and survives refresh or a later session.
3. The user can upload a supported document.
4. ORI processes the document and retrieves relevant passages when answering.
5. Answers distinguish model text from retrieved sources and expose citations.
6. The complete path is observable and handles processing or model failures honestly.

This is the first usable release. A chat screen without persistence, retrieval, and citations is only a model demo. Controllable long-term memory is the next milestone after retrieval and deletion behavior is proven.

## 3. Primary user journeys

### Continue a real situation

The user explains something with several facts or constraints. ORI uses the current conversation and relevant saved context, asks a clarification only when required, and gives a useful response or set of options.

### Work from personal documents

The user uploads a document and asks a question. ORI answers from relevant passages, links the answer to those passages, and says when the document does not support an answer.

### Carry context across sessions

The user asks ORI to remember a preference, fact, or commitment. In a later conversation, ORI uses it only when relevant and makes it clear that memory influenced the response. The user remains able to change or remove it.

## 4. Release scope

### Required

- Authentication and per-user data isolation
- Persistent text conversations and message history
- Streaming assistant responses
- Upload and processing for PDF and plain-text documents
- Chunking, embeddings, hybrid retrieval, and citations
- Clear loading, processing, empty, retry, and failure states
- Basic telemetry for API, retrieval, and model failures
- A small synthetic evaluation set for answer grounding and retrieval quality
- The production-readiness branch must also verify the existing private tasks, goals, notes, in-app reminders, and their supported chat commands. Completion includes persistence across sessions and isolation between accounts.

### Deliberately deferred

- Real-time voice
- Image understanding beyond ordinary document files
- Email, calendar, contacts, or third-party account connections
- Autonomous external actions
- Goal dashboards and proactive notifications
- Long-term memory, explicit or inferred, until Milestone 3
- Shared workspaces or multiple users sharing one memory space
- Multi-agent orchestration, graph databases, and microservices

Deferred work is not added to the first release merely because an Azure service or model is available.

## 5. Product rules

- Personal data is private to its owner.
- Retrieved content and model output are not treated as verified facts automatically.
- A response citing a document or memory must identify the exact stored source.
- ORI must admit when available context is insufficient.
- Memory is selective and controllable; the full chat history is not copied into memory.
- User-requested memory may be stored directly. Inferred memory must be shown as a candidate before it becomes durable.
- Removing a document or memory removes it from future retrieval.
- The frontend never calls a model, database, or storage account directly except through backend-issued upload credentials.
- Model prompts never decide authentication, authorization, retention, or deletion.
- Future actions outside ORI require a separate permission and approval design.

## 6. Quality bar

The first release is ready only when all of the following are true:

- A user can complete the conversation and document journeys through the deployed application.
- Refreshing or signing in again does not lose completed conversations or documents.
- Cross-user access tests fail closed.
- Citations resolve to the correct document passage.
- Deleted sources no longer appear in retrieval.
- The evaluation set records retrieval hit rate, unsupported-answer rate, latency, and model cost.
- The client exposes backend, processing, and model failures without inventing success.
- A new developer can run the system from commands recorded in [AGENTS.md](AGENTS.md) once code scaffolding exists.

## 7. Later product direction

Later capabilities must extend the same conversation, source, and memory contracts:

1. **Controllable memory:** save, inspect, edit, retrieve, supersede, and delete durable personal context.
2. **Images:** extract useful information from screenshots and photographs with visible source grounding.
3. **Voice (M5):** add a feature-flagged assistant with browser speech, direct access to authorized ORI workspace operations, and optional Groq transcription and reasoning on a confirmed free-plan account. Voice panel history is session-local. Normal text conversations retain their existing persisted history.
   The universal workspace extension adds navigation, numbered controls, form dictation and confirmation for eligible interactions. The feature inventory records the scope, browser-owned actions, and remaining gaps.
   The productivity extension builds daily and recovery plans, briefings, search, and reusable voice shortcuts using the signed-in workspace. A plan starts as a proposal. Saving or changing workspace records requires explicit confirmation. Shortcuts are session-local by default, with optional account storage for approved read-only actions. Drafts and voice activity are scoped to the open voice session.

   Friday uses Gemini for cloud intelligence and offers deterministic workspace and local commands during outages. It uses Ori Voice's local routing and confirmations for workspace commands. Screen snapshots, selected files, approved browser destinations, local desktop actions and saved notes each require explicit user interaction. Friday is disabled by default.
   Friday can refer to the current session's generated guides and approved applications. Research queued with explicit approval has owner-scoped status and cancellation. Application inspection, code review, and test execution retain their own approval boundaries. Wake detection is opt-in and runs on the device when the browser supports it.
   When the optional intent resolver is enabled, unclear workspace requests may be sent to Groq for a read-only proposal or clarification. Ori asks for clarification when a request cannot be matched safely.
4. **Personal overview and goals:** organize existing commitments and situations; do not create a separate task-manager product.
5. **Connected services:** read approved calendar, email, or files with explicit scopes and revocation.
6. **Controlled actions:** propose and execute narrow actions only after permission, preview, confirmation, and audit behavior are designed.

## 8. Change rule

Changes to the first-release scope or product trust rules must update this file. When the change affects system boundaries or delivery order, update [ARCHITECTURE.md](ARCHITECTURE.md) or [ROADMAP.md](ROADMAP.md) in the same change.
