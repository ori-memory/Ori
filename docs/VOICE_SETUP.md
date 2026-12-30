# Set up Ori Voice

Use the normal ORI setup from the root README. Apply `uv run alembic -c apps/api/alembic.ini upgrade head` before enabling the feature. Start native services with `pwsh -File scripts/dev.ps1` or follow the repo's Make workflow. The browser needs a secure context such as HTTPS or localhost for microphone capture.

| Setting | Default | Scope |
| --- | --- | --- |
| `VOICE_ENABLED` / `NEXT_PUBLIC_VOICE_ENABLED` | `false` | Server access and web launcher. Rebuild the web bundle when its switch changes. |
| `VOICE_DEFAULT_LANGUAGE` | `en-IN` | `en-IN`, `en-US`, `hi-IN` or `te-IN` |
| `VOICE_MAX_AUDIO_SECONDS` | `30` | 1 to 30 seconds before capture ends |
| `VOICE_ENABLE_CONTINUOUS_MODE` | `false` | Makes the optional hands-free setting available |
| `NEXT_PUBLIC_VOICE_EXPERIMENTAL_BARGE_IN` | `false` | Exposes a per-session, headphones-only interruption experiment. Rebuild the web bundle after changing it. |
| `VOICE_ENABLE_LOCAL_COMMANDS` | `true` | Local shortcuts. Confirmation, cancellation and stop remain explicit controls. |
| `VOICE_STT_FALLBACK` / `VOICE_LLM_PROVIDER` | `groq` | Use `none` to disable the relevant optional call |
| `VOICE_STT_MODEL` / `VOICE_LLM_MODEL` | `whisper-large-v3-turbo` / `openai/gpt-oss-20b` | Server model IDs |
| `VOICE_MAX_COMPLETION_TOKENS` | `400` | Bounded provider reply budget |
| `VOICE_GROQ_FREE_TIER` / `GROQ_API_KEY` | `false` / empty | Server-only opt-in and credential |

Set `VOICE_ENABLED=true` in the API/worker environment and `NEXT_PUBLIC_VOICE_ENABLED=true` in `apps/web/.env.local` or the build environment. Browser speech, typed input, direct workspace commands, and confirmation work without a Groq key. Browser recognition and playback depend on installed browser/system support. If unavailable, use the panel's text input; an enabled Groq recording option requires separate consent each time.

Common commands accept English, Hindi, Telugu, and documented mixed-language phrases. For example, type **Kal subah 9 baje meeting ka reminder lagao**, **Repu morning 9 ki meeting reminder pettu**, or **Ee week goals enti?** Relative dates use the browser's local timezone. Choose the recognition language in Settings. Selected reads and preview instructions use localized text. For unavailable synthesis voices, keep the text visible and select an installed voice or switch off playback. Goal status summaries and some clarification messages are in English.

For optional Groq access, verify your account remains on the free plan with billing disabled, confirm the model IDs, store the key on the server, and set `VOICE_GROQ_FREE_TIER=true`. The application cannot verify your billing plan through that key. The documented free-plan allowances are account-specific and can change. [Groq supported models](https://console.groq.com/docs/models) · [Groq rate limits](https://console.groq.com/docs/rate-limits)

1. In an authorized free-plan Groq project, confirm access to `openai/gpt-oss-20b` for replies and `whisper-large-v3-turbo` for transcription.
2. Set `GROQ_API_KEY` in the local secret store or API server environment. Keep it out of Git, browser configuration and command history. Set `VOICE_ENABLED=true`, `VOICE_GROQ_FREE_TIER=true`, `VOICE_LLM_PROVIDER=groq` and `VOICE_STT_FALLBACK=groq`. Set a provider to `none` to disable it individually.
3. From the repository root, opt in with `$env:ORI_RUN_LIVE_VOICE = '1'`, then run `uv run python scripts/verify_voice_provider.py --free-plan-confirmed`. This uses four synthetic streaming prompts and ends the fourth stream after its first visible delta. It reports timings and reply lengths.
4. To verify transcription, optionally add `--wav path/to/synthetic.wav --reference "The authorized fixture phrase" --language en-IN`. Use mono 16 kHz PCM WAV and a short synthetic phrase. The check reports word count and normalized exact match without displaying the transcript.
5. Start the local API and the voice-enabled web build and sign in with an authorized test identity. Check that typing **Show my pending tasks** makes only a workspace API request. Ask a general question to exercise streaming and Interrupt. Use **Record and send audio to Groq** only with consent.

For microphone errors, check the site's permission and selected OS input. Use localhost or HTTPS. Retry with push-to-talk or type if recognition fails. Development builds offer **Development diagnostics** in Settings. If the provider returns a rate limit or times out, wait for the visible retry guidance and keep using deterministic workspace commands.

On a deployment, apply the migration, configure the API and worker environment, and rebuild the web application with the public flag. For rollback, turn off the API and web flags and rebuild the web bundle. Keep the migration and leave worker cleanup enabled for at least 24 hours after disabling the API, then turn off the worker flag. Roll back the schema only after confirming that dropping temporary confirmation records is acceptable. Production voice and text both require the existing OIDC setup.
