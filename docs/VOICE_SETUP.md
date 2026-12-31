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
| `VOICE_ENABLE_INTENT_RESOLUTION` | `false` | Optional Groq classification for unclear workspace requests on the supported GPT-OSS models. Explicit writes still use local previews and confirmation. |
| `VOICE_STT_FALLBACK` / `VOICE_LLM_PROVIDER` | `groq` | Use `none` to disable the relevant optional call |
| `VOICE_STT_MODEL` / `VOICE_LLM_MODEL` | `whisper-large-v3-turbo` / `openai/gpt-oss-20b` | Server model IDs |
| `VOICE_MAX_COMPLETION_TOKENS` | `400` | Bounded provider reply budget |
| `VOICE_GROQ_FREE_TIER` / `GROQ_API_KEY` | `false` / empty | Server-only opt-in and credential |

Set `VOICE_ENABLED=true` in the API/worker environment and `NEXT_PUBLIC_VOICE_ENABLED=true` in `apps/web/.env.local` or the build environment. Browser speech, typed input, direct workspace commands, and confirmation work without a Groq key. Browser recognition and playback depend on installed browser/system support. If unavailable, use the panel's text input; an enabled Groq recording option requires separate consent each time.

To retain a shortcut across sessions, select **Save to my account** while creating it. The account can have up to 12 saved shortcuts. These store an approved action, name and enabled state. A release rollback can disable Voice with the web and API flags and retain the shortcut table. Downgrading migration `0006_voice_shortcuts` drops saved shortcuts.

Common commands accept English, Hindi, Telugu, and documented mixed-language phrases. For example, type **Kal subah 9 baje meeting ka reminder lagao**, **Repu morning 9 ki meeting reminder pettu**, or **Ee week goals enti?** Relative dates use the browser's local timezone. Choose the recognition language in Settings. Selected reads and preview instructions use localized text. For unavailable synthesis voices, keep the text visible and select an installed voice or switch off playback. Goal status summaries and some clarification messages are in English.

Use **What can I do here?** for the current view. **Show numbers** labels visible registered controls. Say **Choose number three** to select one. In a form, use commands such as **Set priority to high**, **Read the form**, and **Save this**. **Dictate into content** directs later speech into that field until **Finish dictation**. Submissions and destructive operations require **Confirm action**. The [feature inventory](VOICE_FEATURE_INVENTORY.md) lists available commands and exclusions.

For optional Groq access, verify your account remains on the free plan with billing disabled, confirm the model IDs, store the key on the server, and set `VOICE_GROQ_FREE_TIER=true`. The application cannot verify your billing plan through that key. The documented free-plan allowances are account-specific and can change. [Groq supported models](https://console.groq.com/docs/models) · [Groq rate limits](https://console.groq.com/docs/rate-limits)

1. In an authorized free-plan Groq project, confirm access to `openai/gpt-oss-20b` for replies and `whisper-large-v3-turbo` for transcription.
2. Set `GROQ_API_KEY` in the API server environment, the local secret store, or the ignored repository-root `.env` loaded by the API. Leave the value blank in the tracked `.env.example`. Set `VOICE_ENABLED=true`, `VOICE_GROQ_FREE_TIER=true`, `VOICE_LLM_PROVIDER=groq` and `VOICE_STT_FALLBACK=groq` in the authorized development environment. Set a provider to `none` to disable it individually. Restart the API after changes.
3. From the repository root, opt in with `$env:ORI_RUN_LIVE_VOICE = '1'`, then run `uv run python scripts/verify_voice_provider.py --free-plan-confirmed`. This makes three streaming requests with synthetic prompts and stops the third stream after its first visible delta. A fourth request tests a strict JSON schema with a synthetic Telugu-English prompt. The script reports statuses, latency and provider metadata when returned. The Groq billing page remains authoritative for account-wide expenditure. [Groq latency and request metrics](https://console.groq.com/docs/production-readiness/optimizing-latency) · [Groq quota headers](https://console.groq.com/docs/rate-limits)
4. To verify transcription, optionally add `--wav path/to/synthetic.wav --reference "The authorized fixture phrase" --language en-IN`. Use mono 16 kHz signed 16-bit PCM WAV within the duration limit. The check reports word count and normalized exact match. [VOICE_TESTING.md](VOICE_TESTING.md) includes a local Windows fixture generator.
5. Start the local API and the voice-enabled web build and sign in with an authorized test identity. Check that typing **Show my pending tasks** makes only a workspace API request. Ask a general question to exercise streaming and Interrupt. Use **Record and send audio to Groq** only with consent.

For microphone errors, check the site's permission and selected OS input. Use localhost or HTTPS. Retry with push-to-talk or type if recognition fails. Development builds offer **Development diagnostics** in Settings. If the provider returns a rate limit or times out, wait for the visible retry guidance and keep using deterministic workspace commands.

On a deployment, apply the migration, configure the API and worker environment, and rebuild the web application with the public flag. For rollback, turn off the API and web flags and rebuild the web bundle. Keep the migration and leave worker cleanup enabled for at least 24 hours after disabling the API, then turn off the worker flag. Roll back the schema only after confirming that dropping temporary confirmation records is acceptable. Production voice and text both require the existing OIDC setup.

## Guided microphone session

Use an isolated database and an authorized browser session. In a native development shell, set `VOICE_ENABLED=true`, `NEXT_PUBLIC_VOICE_ENABLED=true` and `VOICE_GROQ_FREE_TIER=false`, then run `pwsh -File scripts/dev.ps1 -WebPort 43200 -ApiPort 43201`. Open [the local workspace](http://127.0.0.1:43200), expand **Ori Voice**, then enable **Settings → Development diagnostics**. The browser's recognizer may use its own service. [MDN microphone capture and permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

Verify permission denial, then grant it and use Talk. Use the same synthetic utterance at ordinary volume, quickly, slowly, with pauses, and with background noise. Try a one-word cancellation, a long note, a time correction, and two consecutive commands. Unplug or switch a removable microphone during capture and check that capture stops or an error appears. Record the final transcript and preview separately from what you heard from playback. Repeat permission changes only on the isolated test origin.

When browser recognition times out, the optional **Record and send audio to Groq** button appears beside the error. The microphone level is measured during Groq recording. Click **Done listening** to send that recording to Groq for transcription.

Use the worksheet in [VOICE_TESTING.md](VOICE_TESTING.md) for the six language groups. To test manual interruption, enable **Speak responses**, ask for available commands, click **Interrupt** while playback is audible, then give a new command. Test experimental automatic interruption only with the separate build switch, explicit in-session opt-in and headphones. Record false activations and missed interruptions separately. The diagnostics measure browser callbacks. Audible onset requires a physical observation.

Start physical testing with the ordinary-volume push-to-talk group. In English (India), say **Hi Ori, what can you do?** and **Show my pending tasks.** For each utterance, record the final transcript, intent, tool, speech-end-to-transcript time, whether playback was audible, and any permission or capture error. Use synthetic task names and share no credential or personal workspace contents. Continue to other speaking conditions once that group is recorded.
