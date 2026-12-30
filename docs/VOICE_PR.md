# Stabilize opt-in Ori Voice in the authenticated workspace

Base branch `nikhil/ori-production-ready`. Head branch `nikhil/ori-voice-agent`. Original base `00b545e4e9e731d9b06e7504e482779fff7974ba`.

- Add a feature-flagged voice panel, typed fallback, browser speech, keyboard controls and bounded transcript history.
- Route controls locally and structured reads through current authenticated workspace APIs. Require a typed preview and explicit confirmation for create operations.
- Add optional server-side Groq transcription and read-only replies, duration limits, timeouts, quotas and backoff. Groq calls require explicit opt-in and a configured free-plan key.
- Add a confirmation migration, generated OpenAPI and client contracts, playback and routing tests, and an enabled/disabled browser fixture.
- Repair upstream type/build blockers discovered in the baseline, and update affected PDF-parser and semver dependencies.

## Follow-up from `f728fdf`

- Collect missing titles, times and dictated note text in transient drafts. Cancel the prior receipt before previewing a schedule correction. Use local timezone for relative dates and report goal status from existing records.
- Match common Hindi, Telugu, Hinglish and Telugu-English commands deterministically. Add system voice selection, preview, rate and pitch, concise sentence playback, and development diagnostics.
- Keep hands-free and the experimental local interruption monitor behind separate opt-ins. Add explicit stop controls and bounded capture.
- Close upstream streams on interruption. Exercise expired receipts, concurrent confirmation, provider timeouts, and microphone track revocation.
- Add a 120-prompt text corpus, authenticated Chromium workflows, a multi-engine browser matrix, and a reproducible throttling and offline benchmark.

See [VOICE_TESTING.md](VOICE_TESTING.md), [VOICE_PERFORMANCE.md](VOICE_PERFORMANCE.md) and [VOICE_SETUP.md](VOICE_SETUP.md) for results, reproduction and setup. Real microphone recognition, live Groq, physical low-end devices and automatic interruption reliability remain open verification items.

## Integration recommendation

Merge with voice disabled by default. The production-ready base remains `00b545e4e` and the merge simulation reported no conflicts. The stabilized branch preserves the pending preview's local day during a time correction, supports explicit cancellations and numbered task follow-ups, and preserves the whole dictated note body. A same-receipt retry after a lost response returns the already committed record. Browser speech, direct workspace operations and provider fallback stay independent of paid services.

Apply migration `0005_voice_actions` before enabling voice. Keep the browser build flag and server runtime switch off until rollout. The optional Groq credential belongs in the API environment on an authorized free-plan project. Keep experimental interruption off while physical testing is pending. For rollback, use the two voice switches and retain the compatible migration and temporary receipt cleanup. [Setup and rollback](VOICE_SETUP.md)

## Live verification follow-up

The authorized Free-plan run verified both Groq models, streaming, explicit cancellation, structured advice, and exact synthetic transcription. Chromium's synthetic microphone exercised live transcription and deterministic authorized reads without a chat call. Narrative prompts now prefer concrete advice, and an eligible complete coaching sentence can play before the stream ends. The missing-terminal test still rejects incomplete streams.

The merge recommendation remains **ready with production voice disabled by default**. Physical microphone recognition, audible latency and automatic interruption in realistic noise remain open. [Live and regression evidence](VOICE_TESTING.md) · [Performance measurements](VOICE_PERFORMANCE.md)
