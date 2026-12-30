# Add Ori Voice to the authenticated workspace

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
