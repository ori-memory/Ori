# Friday

Friday is a separate assistant in the Ori workspace. Its cloud features use the official Google Gen AI SDK and the existing server-side Gemini credential. Local commands use Ori's deterministic workspace handlers and existing sign-in and PostgreSQL services. Ori Voice retains its browser speech and legacy Groq configuration.

For approved Windows applications, scoped file operations, Playwright, and multi-step execution, use the [companion setup and demonstration](FRIDAY_COMPANION.md).
For the current teammate setup, release checks, and implementation limits, see the [Friday handoff](FRIDAY_HANDOFF.md).

## Enable an authorized local session

1. Open the [Google AI Studio API Keys page](https://aistudio.google.com/api-keys) and identify the project for the server-side `GEMINI_API_KEY`. Verify that project shows the free tier and has no paid billing enabled. Check that the exact Live model is available on the free tier for this project. Google's published pricing lists `gemini-live-1` on both tiers. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-live-1)
2. Leave `ORI_DATABASE_URL` and the existing voice and storage settings in place. In the ignored repository-root `.env` or the API secret environment, set the four Friday and Gemini values below. Keep the existing credential server-side. The web client discovers Friday through the authenticated configuration endpoint.
3. Restart the API and open the existing web app. Open **Friday**, select **Start Gemini Live**, then type a test request or select **Start microphone**. The session sends microphone audio to Gemini only after you start the microphone. Select **End session** when finished.
4. The existing Groq integration is independent. If setting up another Groq organization, verify its plan in Groq Console before setting `VOICE_GROQ_FREE_TIER=true` there. Friday has no Groq fallback. [Groq plan limits](https://console.groq.com/docs/rate-limits)

```dotenv
FRIDAY_ENABLED=true
GEMINI_LIVE_ENABLED=true
GEMINI_LIVE_MODEL=gemini-live-1
GEMINI_FREE_TIER=true
```

The application treats `GEMINI_FREE_TIER=true` as an operator assertion. It cannot determine billing status from an API key. Keep the flag off when account status is uncertain. `FRIDAY_REQUIRE_CONFIRMATION=false` and `FRIDAY_ALLOW_PAID_FALLBACK=true` prevent Live readiness.

| Configuration | Use |
|---|---|
| `GEMINI_LIVE_MODEL` | Live voice and media through the SDK. The setup above uses the documented `gemini-live-1`. |
| `GEMINI_FAST_MODEL` | Approved summaries, PDF/image analysis and optional Google Search grounding. Google lists free text requests for `gemini-3.5-flash-lite`. Verify each modality and tool in the assigned project. |
| `GEMINI_REASONING_MODEL` | A verified Gemini model selected for an approved complex planning request. |
| `GEMINI_EMBEDDING_MODEL` | Optional text embeddings for ranking approved, owner-scoped saved memories. Google lists a free text price for `gemini-embedding-2`. |
| `FRIDAY_RESEARCH_ENABLED` | Enable grounding for explicitly approved public queries if the configured model and project offer it within the verified free allowance. Defaults to false. |
| `FRIDAY_DAILY_REQUESTS` | Per-process daily cap on provider session starts and background requests. Defaults to 20. |
| `FRIDAY_AUDIO_IDLE_SECONDS` | Pause the microphone after sustained low input. Defaults to 30 seconds. |

The relay limits sessions to three minutes. Gemini Live uses automatic activity detection, sliding-window context compression and one same-session reconnect when Gemini supplies a resumable handle. In-flight audio is discarded during that reconnect. **End session** closes the provider socket and cancels pending asynchronous work. An already committed approved operation remains durable. A quota error cools down Gemini requests for one minute. **Use local commands** opens the independent typed and browser-dictation workflow during outages.

Verify current model eligibility and the selected project's quotas before enabling features. The app's counters are per process and reset on restart. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Google Search grounding](https://ai.google.dev/gemini-api/docs/grounding) · [Live session management](https://ai.google.dev/gemini-api/docs/live-session)

## Tools and consent

| Setting | Effect |
|---|---|
| `FRIDAY_ASSISTANT_NAME` | Label and conversation name. Defaults to Friday. |
| `FRIDAY_BROWSER_ENABLED` and `FRIDAY_BROWSER_ORIGINS` | Offer reviewed HTTPS navigation to exact configured origins. Use a comma-separated list such as `https://example.com,https://www.example.org`. After approval the user opens the link in a new tab. |
| `FRIDAY_DESKTOP_ENABLED` and `FRIDAY_PROJECT_FOLDERS` | Use the approved Windows companion on a loopback development API. Supply a JSON map of aliases to existing local drive paths. |
| `FRIDAY_SCREEN_SHARING_ENABLED` | Enable the browser screen picker, local preview, explicit snapshot disclosure, and bounded sharing controls. |
| `FRIDAY_FILE_OPERATIONS_ENABLED` | Share selected text files up to 8 KB. A configured Fast model can analyze approved PDFs and images up to 120 KB. Friday generates approved PDF, DOCX, XLSX and PPTX downloads locally. |
| `FRIDAY_MEMORY_ENABLED` | Offer explicit memory saves as ordinary, owner-scoped Ori notes. Each save requires approval. Normal conversation remains session-local. |
| `FRIDAY_WAKE_WORD_ENABLED` and `FRIDAY_WAKE_WORD` | Offer a user-armed, ten-second wake check on browsers with on-device English recognition. Normal browser dictation is a separate control. |

Friday requests approval before reading up to eight open task titles, statuses, and deadlines. It saves an approved task, goal, note, or reminder through Ori's owner-scoped voice receipt service. Existing record edits, shortcuts, routines and multi-step plans run through the local Ori Voice handoff. The handoff shows Ori's results and confirmations. External browser automation covers reviewed navigation. In local mode, use a command such as `open folder research` or `export docx Weekly notes | Review the project milestones`. The browser handles picking input files and choosing download locations.

The browser sends the OIDC credential in the initial WebSocket message. The API checks the configured web origin and reuses the existing identity verifier. Serve hosted Friday over HTTPS/WSS and forward the WebSocket upgrade through the trusted TLS proxy. Plain WebSockets are available only for loopback development and tests. Tool approvals are single-use, tied to the connection, and expire after 45 seconds. The Gemini key stays on the server. Transcript, audio, and screen data are not added to Ori's persistent conversation history. Gemini free-tier handling is governed by Google's terms. Clear or close the session before handling sensitive material. [Gemini API terms](https://ai.google.dev/gemini-api/terms)

## Verify

Run the local tests against a disposable PostgreSQL database migrated to head.

```powershell
uv run pytest -q apps/api/tests/test_friday.py packages/intelligence/tests/test_gemini_live.py
pnpm --filter @ori/web exec playwright test friday.spec.ts
uv run python scripts/contracts.py check
```

The first two suites use simulated Gemini messages. They exercise the real workspace API and database and make no Gemini requests. For one real smoke after confirming plan status and authorizing the request, use `ORI_RUN_FRIDAY_LIVE=1`. This sends one synthetic prompt, returns one tool result, and checks native audio and output transcription. To check audio input too, set `ORI_FRIDAY_SMOKE_WAV` to a mono 16 kHz, 16-bit PCM WAV under five seconds saying “Please call smoke ping now.” The smoke checks its input transcription before closing the provider session. Use generated speech or an expressly approved recording.

```powershell
$env:ORI_RUN_FRIDAY_LIVE='1'
uv run pytest -q tests/evals/test_live_friday.py
Remove-Item Env:ORI_RUN_FRIDAY_LIVE
```

For a physical test, use an authorized local session and synthetic tasks. Start the microphone and say **“What are my open tasks?”** Stop the microphone, check the transcript against what you said, review the disclosure prompt, and approve it. Check that the spoken reply refers to the seeded tasks. Start a second turn, speak while Friday is replying, and check that playback stops promptly. Separately decline a proposed task, then verify it was not created. Automated audio and browser tests do not measure microphone quality, speech recognition accuracy, or speaker playback on your hardware.

**Screen sharing.** Choose a window or tab and verify its local preview. **Ask about this screen** sends one frame and the current message to the configured Gemini Fast vision model. Friday sends its visible findings to Gemini Live for the spoken answer. **Share five frames with Gemini** sends up to five frames to the Live session over approximately six seconds. Stop sharing to release the capture. Friday also releases capture on panel close, page hide, or session end.

**Local wake phrase.** Enable `FRIDAY_WAKE_WORD_ENABLED` and use **Arm “Hey Friday” locally**. The check runs for up to ten seconds. Friday requires installed on-device English recognition and can offer the browser's local language pack when available. It does not fall back to remote wake detection. Matching the phrase can connect a Live session. Starting the Live microphone is still a separate action. [On-device speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally)

**Latency.** Open **Voice latency** in the command center. Speech timings use the last voiced PCM frame received by the API as the reference. Speech-to-action includes the user's approval time. Interruption timing refers to Gemini's interruption signal. Browser audio arrival and provider interruption measure transport and control behavior. Physical speaker output must be checked separately.
