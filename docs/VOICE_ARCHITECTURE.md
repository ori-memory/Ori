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
| Intent and authorized workspace reads | `apps/web/src/lib/voice/routing.ts`, using the shared API client |
| Config, transcription, replies, previews, and confirmation | `apps/api/src/ori_api/voice_routes.py` |
| Provider bounds, quotas, workspace snapshot and prompt | `apps/api/src/ori_api/services/voice_provider.py` |
| Typed mutations, cancellation and receipt replay | `apps/api/src/ori_api/services/voice_actions.py` and migration `0005_voice_actions` |

Each activation listens for one utterance. Speech ends before playback. Optional continuous mode resumes only after a completed reply and has a finite turn budget. A new utterance or explicit interruption aborts stale requests. Closing, sign-out, and hiding the tab stop capture and playback. Up to 30 display entries and six recent AI entries are kept in panel memory. The external provider receives at most four recent bounded entries. Completed workspace writes are durable. The panel transcript is temporary, and existing persisted text chats remain available in the main workspace.

The router first matches local controls and navigation, then calls existing services for structured reads. Creation requests are validated and rendered as previews. Confirmation uses a signed-in user's existing identity and a DB transaction over the preview and the new record. Ambiguous conversational prompts go to the optional Groq model, which returns one bounded text reply. User-authored record titles and statuses are included in those requests only if the user explicitly opts in. Document retrieval in the existing text workspace is separate from optional voice reasoning.

The panel requests a bounded SSE reply. It presents text as deltas arrive, commits only a completed reply to its local history, and starts playback after completion. The panel stops recording during playback to avoid microphone feedback. Users can interrupt with the panel or start another push-to-talk capture, subject to an in-flight write being resolved. Automatic full-duplex barge-in is outside this release.
