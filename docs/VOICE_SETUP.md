# Set up Ori Voice

Use the normal ORI setup from the root README. Apply `uv run alembic -c apps/api/alembic.ini upgrade head` before enabling the feature. Start native services with `pwsh -File scripts/dev.ps1` or follow the repo's Make workflow. The browser needs a secure context such as HTTPS or localhost for microphone capture.

| Setting | Default | Scope |
| --- | --- | --- |
| `VOICE_ENABLED` / `NEXT_PUBLIC_VOICE_ENABLED` | `false` | Server access and web launcher. Rebuild the web bundle when its switch changes. |
| `VOICE_DEFAULT_LANGUAGE` | `en-IN` | `en-IN`, `en-US`, `hi-IN` or `te-IN` |
| `VOICE_MAX_AUDIO_SECONDS` | `30` | 1 to 30 seconds before capture ends |
| `VOICE_ENABLE_CONTINUOUS_MODE` | `false` | Makes the optional client setting available |
| `VOICE_ENABLE_LOCAL_COMMANDS` | `true` | Local shortcuts. Confirmation, cancellation and stop remain explicit controls. |
| `VOICE_STT_FALLBACK` / `VOICE_LLM_PROVIDER` | `groq` | Use `none` to disable the relevant optional call |
| `VOICE_STT_MODEL` / `VOICE_LLM_MODEL` | `whisper-large-v3-turbo` / `openai/gpt-oss-20b` | Server model IDs |
| `VOICE_MAX_COMPLETION_TOKENS` | `400` | Bounded provider reply budget |
| `VOICE_GROQ_FREE_TIER` / `GROQ_API_KEY` | `false` / empty | Server-only opt-in and credential |

Set `VOICE_ENABLED=true` in the API/worker environment and `NEXT_PUBLIC_VOICE_ENABLED=true` in `apps/web/.env.local` or the build environment. Browser speech, typed input, direct workspace commands, and confirmation work without a Groq key. Browser recognition and playback depend on installed browser/system support. If unavailable, use the panel's text input; an enabled Groq recording option requires separate consent each time.

The deterministic workspace command phrases are English. Selecting Hindi or Telugu requests that speech locale and reply language, but deterministic command translations and mixed-language recognition have not been validated. The text panel and English shortcuts remain available.

For optional Groq access, verify your account remains on the free plan with billing disabled, confirm the model IDs, store the key on the server, and set `VOICE_GROQ_FREE_TIER=true`. The application cannot verify your billing plan through that key. The documented free-plan allowances are account-specific and can change. [Groq supported models](https://console.groq.com/docs/models) · [Groq rate limits](https://console.groq.com/docs/rate-limits)

On a deployment, apply the migration, configure the API and worker environment, and rebuild the web application with the public flag. For rollback, turn off the API and web flags and rebuild the web bundle. Keep the migration and leave worker cleanup enabled for at least 24 hours after disabling the API, then turn off the worker flag. Roll back the schema only after confirming that dropping temporary confirmation records is acceptable. Production voice and text both require the existing OIDC setup.
