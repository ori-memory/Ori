# Ori Voice architecture

The feature starts from `origin/nikhil/ori-production-ready` at `00b545e4e9e731d9b06e7504e482779fff7974ba`. ORI is a personal workspace with text conversations, documents and citations, goals, tasks, notes, and reminders. The Next.js workspace lives in `apps/web/src/components/chat-workspace.tsx`, the FastAPI boundary in `apps/api/src/ori_api/main.py`, and the owner-scoped workspace services in `apps/api/src/ori_api/services`. PostgreSQL stores records and persists text conversations. Existing Gemini inference and the document worker continue independently.

```mermaid
flowchart LR
  M[Microphone or typed input] --> V[Voice panel and session]
  V --> R[Deterministic router]
  R --> L[Local controls and navigation]
  R --> A[Existing authenticated workspace reads]
  R --> P[Authenticated preview and confirmation]
  P --> D[(PostgreSQL workspace and action receipts)]
  R --> G[Optional server Groq reply]
  M -. explicit cloud recording .-> W[Validated in-memory PCM upload]
  W -. optional .-> G
  L --> O[Visual answer and browser playback]
  A --> O
  P --> O
  G --> O
```

| Responsibility | Implementation |
| --- | --- |
| Speech APIs and WAV capture | `apps/web/src/lib/voice/speech.ts` and `apps/web/public/ori-voice-pcm.js` |
| Panel, controls, transient transcript and lifecycle | `apps/web/src/components/voice-panel.tsx` and `apps/web/src/lib/voice/use-voice-session.ts` |
| Intent and authorized workspace reads | `routing.ts` uses the shared API client. `locale.ts` matches supported Hindi and Telugu phrases and transliteration. |
| Follow-ups and dates | `dialogue.ts` resolves references to the current draft, receipt, or last direct read. `schedule.ts` parses date expressions and emits ISO timestamps. |
| Synthesis and optional interruption | `playback.ts` prepares bounded sentences. `activity.ts` detects sustained voice-band energy for the experimental analyzer. |
| Config, transcription, replies, previews, and confirmation | `apps/api/src/ori_api/voice_routes.py` |
| Provider bounds, quotas, workspace snapshot and prompt | `apps/api/src/ori_api/services/voice_provider.py` |
| Typed mutations, cancellation and receipt replay | `apps/api/src/ori_api/services/voice_actions.py` and migration `0005_voice_actions` |

Each push-to-talk activation listens for one utterance. Optional hands-free mode starts with Talk, stops after eight seconds without speech, and handles at most six turns per activation. It pauses at a preview and stops on interruption, mute, close, sign-out, or tab hide. Up to 30 display entries and six recent AI entries are kept in panel memory. The external provider receives at most four recent bounded entries. Completed workspace writes are durable. The panel transcript is temporary, and existing persisted text chats remain available in the main workspace.

The router first matches local controls and navigation, then calls existing services for structured reads. Creation requests are validated and rendered as previews. Confirmation uses a signed-in user's existing identity and a DB transaction over the preview and the new record. Ambiguous conversational prompts go to the optional Groq model, which returns one bounded text reply. User-authored record titles and statuses are included in those requests only if the user explicitly opts in. Document retrieval in the existing text workspace is separate from optional voice reasoning.

Universal controls use a client-owned capability registry and explicit registrations on workspace components. Focus and numbered targets are scoped to the active modal when one is open. Navigation history is an in-memory list of workspace tabs, and result selection resolves to the matching control in the current view. Numbered overlays carry no click handlers. Form dictation takes precedence over command parsing and writes only into the chosen text field. A local write preview saves the exact target and visible form values and rechecks them on confirmation. Multi-step creation plans keep per-step receipt IDs and idempotency keys and stop at the first failure. Direct client UI writes use the existing workspace handlers and their API semantics. See [the feature inventory](VOICE_FEATURE_INVENTORY.md).

Missing fields are collected in a panel-local draft with a two-minute inactivity expiry. Relative dates use the browser timezone. Ambiguous times prompt a follow-up, and explicit offsets are honored. A time-only correction uses the pending preview's local calendar day. A correction first cancels the previous server receipt, then requests a new preview. Confirmation serializes competing writes in PostgreSQL. A task ordinal refers to a numbered result from the last task list in this panel. Details are fetched through the existing owner-scoped task endpoint. Goal progress uses recorded statuses from the existing Goals API.

The panel requests a bounded SSE reply. It presents deltas and commits only completed replies to local history. It can play one complete English coaching sentence while streaming, then serializes the remaining speech. Other replies wait for completion. The model has no workspace tools. The panel filters common confirmation wording from model speech, and application confirmations come from authenticated API receipts. A disconnect closes the upstream request. The default path releases capture before playback. Experimental barge-in requires a build flag, a per-session opt-in for headphones, a track with echo cancellation, and supported browser recognition. The analyzer starts on the first regular synthesis callback and releases its microphone before opening recognition. Background noise or echo can still trigger it on some hardware. Manual Interrupt is available during playback and generation.
