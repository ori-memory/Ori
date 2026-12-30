# Add Ori Voice to the authenticated workspace

Base branch `nikhil/ori-production-ready`. Head branch `nikhil/ori-voice-agent`. Original base `00b545e4e9e731d9b06e7504e482779fff7974ba`.

- Add a feature-flagged voice panel, typed fallback, browser speech, keyboard controls and bounded transcript history.
- Route controls locally and structured reads through current authenticated workspace APIs. Require a typed preview and explicit confirmation for create operations.
- Add optional server-side Groq transcription and read-only replies, duration limits, timeouts, quotas and backoff. Groq calls require explicit opt-in and a configured free-plan key.
- Add a confirmation migration, generated OpenAPI and client contracts, playback and routing tests, and an enabled/disabled browser fixture.
- Repair upstream type/build blockers discovered in the baseline, and update affected PDF-parser and semver dependencies.

Verification and reproduction commands are in [VOICE_TESTING.md](VOICE_TESTING.md). See [VOICE_SETUP.md](VOICE_SETUP.md) for migration, deployment and rollback. Real microphone and locale support, live Groq streaming and automatic full-duplex interruption remain review limits. Browser and provider simulation evidence is labeled separately.
