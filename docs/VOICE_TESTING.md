# Ori Voice verification

Use separate disposable PostgreSQL databases. The test suite uses the local OIDC issuer and development identities on loopback, with no real provider key needed. Browser tests substitute speech events and send real HTTP requests to the local API.

```powershell
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
uv run alembic -c apps/api/alembic.ini upgrade head
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest -q --tb=short
uv run python scripts/contracts.py check
pnpm --filter @ori/web typecheck
pnpm --filter @ori/web lint
pnpm --filter @ori/web format:check
pnpm --filter @ori/web test --pool=forks --maxWorkers=1 --disableConsoleIntercept
pnpm audit
uvx --from pip-audit pip-audit --path .venv/Lib/site-packages --skip-editable --desc off --progress-spinner off
$env:VOICE_ENABLED = 'false'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'false'
pnpm --filter @ori/web e2e

pnpm --filter @ori/web exec playwright install chromium firefox webkit
$env:VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43101'
$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'development'
pnpm --filter @ori/web build
$env:ORI_E2E_PRODUCTION_BUILD = '1'
$env:ORI_E2E_BROWSER = 'all'
$env:ORI_E2E_VOICE_PERF = '1'
pnpm --filter @ori/web e2e voice.spec.ts voice-performance.spec.ts

Remove-Item Env:ORI_E2E_PRODUCTION_BUILD, Env:ORI_E2E_BROWSER, Env:ORI_E2E_VOICE_PERF
$env:ORI_E2E_VOICE_DIAGNOSTICS = '1'
pnpm --filter @ori/web e2e voice-performance.spec.ts --grep 'simulated recognition'

$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'oidc'
$env:NEXT_PUBLIC_ORI_OIDC_AUTHORITY = 'http://127.0.0.1:43102'
$env:NEXT_PUBLIC_ORI_OIDC_CLIENT_ID = 'ori-browser-test'
$env:NEXT_PUBLIC_ORI_OIDC_API_SCOPE = 'access_as_user'
$env:ORI_E2E_OIDC = '1'
$env:ORI_E2E_PRODUCTION_BUILD = '1'
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e
```

Use `ORI_ENV=test`, `ORI_AUTH_PROVIDER=development`, `ORI_EMBEDDING_PROVIDER=fake`, a disposable PostgreSQL `ORI_DATABASE_URL` and a disposable `ORI_LOCAL_STORAGE_ROOT` for these local runs. The OIDC browser fixture configures its own test issuer. Leave voice provider credentials unset for regression tests. The Playwright `all` profile requires Chrome and Edge installed in addition to the downloaded engines. Use `chromium`, `chrome`, `msedge`, `firefox` or `webkit` individually.

`tests/evals/voice/routing-cases.json` and `multilingual-cases.json` measure deterministic text routing and expected tool selection on authored prompts. The multilingual corpus passed 120/120 routes, 20 in each of US English, Indian English, Hindi script, Hinglish, Telugu script and Telugu-English. It selected 105/105 expected tools or controls and took a route without reasoning in 114/120 cases. The original fixture passed 73/73 routes and 55/55 tool or control labels, with 68 nonempty requests avoiding reasoning. These counts describe the fixtures. Speech recognition accuracy and general model quality remain unmeasured.

## Browser capability matrix

### Universal workspace regression

Use the production Chromium run below with a migrated disposable PostgreSQL database and the existing test storage setup. The run covers all six tabs at 375px and 1280px, mobile drawer focus, numbered selection, dialog scoping, literal dictation, changed-form confirmation, completion and undo, and a task with a dependent reminder. The workspace requests use isolated development subjects and the voice-provider boundary is disabled or simulated.

```powershell
$env:VOICE_ENABLED = 'true'
$env:VOICE_GROQ_FREE_TIER = 'false'
$env:VOICE_LLM_PROVIDER = 'none'
$env:VOICE_STT_FALLBACK = 'none'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43101'
$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'development'
$env:ORI_E2E_BROWSER = 'chromium'
pnpm --filter @ori/web build
$env:ORI_E2E_PRODUCTION_BUILD = '1'
pnpm --filter @ori/web e2e universal-voice.spec.ts voice.spec.ts voice-stabilization.spec.ts
pnpm --filter @ori/web test --pool=forks --maxWorkers=1
uv run pytest -q apps/api/tests/test_voice.py apps/api/tests/test_oidc.py apps/api/tests/test_tasks.py apps/api/tests/test_goals.py apps/api/tests/test_notes.py apps/api/tests/test_reminders.py
```

The Windows run passed the production build, 293 frontend tests, 65 targeted API and identity tests, and 18 production Chromium journeys. Chromium skipped the flag-disabled test in this voice-enabled run. Hallmark rendered five viewport screenshots and reported zero required failures and zero reflex findings. It retained five advisory findings. The final mobile spacing adjustment also passed the Chromium viewport test across all six sections on the local development build.

### Installed browser engines

These are headless desktop executions on Windows. The test sampled API presence before installing any fake recognition, then verified typed entry and responsive layout. Other test steps use simulated recognition and SSE. The suite verified real API writes through native PostgreSQL. It did not grant permissions during the capability sample.

| Browser | Media capture API | Browser recognition API | Synthesis API | Typed fallback and confirmation |
| --- | --- | --- | --- | --- |
| Chromium 151.0.7922.34 | Present | Present | Present | Passed |
| Google Chrome 159.0.8154.113 | Present | Present | Present | Passed |
| Microsoft Edge 159.0.4402.78 | Present | Present | Present | Passed |
| Playwright Firefox 153.0 | Present | Absent | Present | Passed |
| Playwright WebKit 26.5 | Absent | Absent | Absent | Passed |
| Android and iPhone | Physical device pending | Physical device pending | Physical device pending | 375 and 393 px layouts passed on the desktop engines |

The WebKit execution is an engine test on Windows. It supplies no evidence for Safari's installed voices, microphone permissions or iPhone recognition. API presence also supplies no evidence for audible output or speech recognition accuracy. [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)

## Physical-device checklist

1. On an authorized device, start a voice-enabled development build over localhost or HTTPS. Open Settings, turn on Development diagnostics, and note the browser version, locale, input device and permission.
2. Deny microphone permission and verify the typed fallback. Grant permission, use push-to-talk and verify a known phrase against the transcript. Revoke permission during capture and confirm the microphone indicator clears.
3. Try fixed phrases in each supported locale in a quiet room and in realistic background noise. Record references, observed transcripts and word errors separately from the text routing corpus.
4. Preview the installed voice. Listen for intelligibility, dates, numbers, sentence breaks and rate/pitch changes. Check disconnect, tab hide, sign-out, and interruption while talking and during playback.
5. With headphones, enable the experimental build and session switches. Observe missed speech and false activations from quiet, background noise, and echo. Inspect microphone indicators and verify that interrupted content cannot confirm a pending action.
6. Repeat on a physical low-memory laptop, Android Chrome and iPhone Safari. Keep any approved recording synthetic, and inspect the native fallback before sending audio to the authorized free-plan provider.

## Initial implementation record

The archived base passed 121 Python tests, with 56 of 58 frontend tests passing. Its frontend lint and TypeScript production build failed. This branch removed a duplicated JSX block inside a goal-loading effect, corrected the task status sent to the API, typed existing local reminder links, refreshed published contracts, and fixed the related frontend fixture responses. It also corrected inherited Python attachment typing and format checks.

The feature branch passed 132 Python tests (26.36 seconds), including 11 voice tests, and 158 frontend tests (129.23 seconds). Ruff, mypy, frontend lint, formatting and TypeScript checks passed. Frontend lint retained two existing image optimization warnings. Contract regeneration checked cleanly. PostgreSQL migrated to `0005_voice_actions`. The production web build succeeded with voice enabled. Chromium passed the enabled mobile scenario against that build in a 40.6-second Playwright run. The scenario used simulated microphone events and a scripted provider stream, with real confirmation writes to native PostgreSQL. The disabled development run passed nine applicable tests in 1.3 minutes. Each run skipped the scenario for the opposite feature flag. The staged secret scan reported only local example database settings and lockfile integrity values.

The final audit passed after raising the PDF parser floor to 7.2.0 and pinning the two affected semver major lines to their patched versions. [pypdf advisory](https://github.com/py-pdf/pypdf/security/advisories/GHSA-vxwm-8m4v-3m2w) · [semver advisory](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)

An additional production build with the loopback OIDC fixture passed both browser tests in 50.1 seconds. One verified the existing sign-in, streamed turn, and second-user isolation. The other started a simulated microphone session, signed out, and verified that recognition was aborted and the voice launcher removed. This run used `ORI_E2E_OIDC=1`, `ORI_E2E_PRODUCTION_BUILD=1`, and both voice flags enabled. The fixture authority, web and API use local Playwright ports 43102, 43100 and 43101 respectively.

## Follow-up verification record

The starting snapshot was `f728fdfc95c26135040dd1640e668e06373a0464`. The archived snapshot and follow-up used native Python through uv 0.13.13, Node 22.23.5, pnpm 10.28.1 and PostgreSQL 17.10 with pgvector. Both builds used lockfiles and independent disposable databases. The archived frontend run using the threads pool stopped after 150 passes when a worker failed to start before its timeout. The forks rerun passed all 158.

| Check | Archived starting point | Follow-up |
| --- | --- | --- |
| Native Python | 132 passed in 27.96 s | 136 passed in 21.41 s |
| Frontend | 158 passed in 129.65 s | 285 passed in 122.15 s |
| English route / tool accuracy | 73/73 and 55/55 | 73/73 and 55/55 |
| Multilingual text route / tool accuracy | — | 120/120 and 105/105 |
| Migration | `0005_voice_actions` | `0005_voice_actions`, verified at head |
| Enabled production build | Passed | Passed |
| Dependency audit | Python and pnpm passed | Python and pnpm passed |
| Chromium disabled regression | 9 applicable passes in the earlier verification | 9 passed, 6 feature/benchmark skips in 1.4 min |
| Enabled browser matrix and production benchmark | 1 enabled Chromium scenario in the earlier verification | 21 passed, 9 expected skips in 3.7 min across five desktop engines or browser channels |
| Chromium production build with loopback OIDC | 2 passes in the earlier verification | 2 passed in 55.1 s |
| Chromium development speech diagnostics | — | 1 passed in 53.9 s |

Ruff, mypy, TypeScript, contract drift and formatting checks passed. Python emitted three existing dependency warnings. Frontend lint emitted two existing image optimization warnings. The staged credential scan flagged the pre-existing loopback PostgreSQL example in `.env.example`.

The browser scenarios confirmed tasks, goals, notes and reminders via the real API and disposable database. They covered preview correction, cancellation, long dictated text handling via synthetic input, upcoming schedules, goal statuses, and fallback on unsupported browsers. Backend tests covered cross-user confirmation, validation and expiry, concurrent receipt replay, provider rate limits and timeout, and closing the upstream stream. Browser CPU, heap, offline response and throttle measurements are in [VOICE_PERFORMANCE.md](VOICE_PERFORMANCE.md).

The first development diagnostics run failed because the simulated recognizer signaled that it had ended before delivering the final result. After fixing the fixture's event order, the rerun passed recognition, timing, hands-free and manual interruption assertions.

No authorized free-plan Groq key was available. Live requests, quota usage, and inference quality remain unmeasured. Physical microphone input, transcript accuracy, speaker quality, and real-device interruption also remain unmeasured. The WAV fixtures, browser recognition callbacks, scripted stream and CPU/network profiles are simulations. No paid resources were used.

## Stabilization corpus

The 104 authored requests in `tests/evals/voice/stabilization-cases.json` were frozen before changing the router. SHA-256 `731996eea2ae2568f07a8fab9051b02426a06ab04ef78156016e5aff175ec72d`. A check rejects duplicated requests and overlap with the two existing corpora after normalizing case and final punctuation. The starting parser and dialogue from `c9a9097` scored 45/104. After development against the observed misses, the same frozen rubric scored 104/104. This is a regression measurement on a corpus seen during the fixes.

| Group | Starting | Stabilized |
| --- | ---: | ---: |
| Conversational variants | 11/16 | 16/16 |
| Informal and misspelled phrases | 0/16 | 16/16 |
| Indian English | 8/16 | 16/16 |
| Hindi transliteration and mixed text | 5/12 | 12/12 |
| Telugu transliteration and mixed text | 5/12 | 12/12 |
| Cancellation, ambiguous dates and unsupported/conflicting actions | 12/24 | 24/24 |
| Corrections and task references | 4/8 | 8/8 |

Run `pnpm --filter @ori/web test --pool=forks --maxWorkers=1 --disableConsoleIntercept tests/voice-stabilization.test.ts`. For a baseline reproduction, supply the same corpus and test file to a disposable source archive of `c9a9097` and set `ORI_VOICE_EVAL_OBSERVE=1` to log misses without applying the final regression assertion. The fixture uses a fixed local date and synthetic dialogue context. The browser acceptance tests verify stored timestamps independently.

## Audit of the 15 historical browser skips

The original 33 passes consisted of 21 in the enabled browser/benchmark matrix, nine in disabled regression, two in loopback OIDC, and one in the development diagnostics fixture. The logs account for every skip below.

| Historical run | Skipped executions | Reason and recovery |
| --- | ---: | --- |
| Enabled matrix | 5 | One disabled-launcher test per project across Chromium, Chrome, Edge, Firefox and WebKit. The test requires the disabled configuration and passed in the disabled Chromium run. Other engines can run the same disabled spec under the opposite flag if needed. |
| Enabled matrix | 4 | The CDP performance spec was selected only for bundled Chromium. Chrome and Edge could be measured with CDP under a separately named profile. Firefox and WebKit need a different instrumentation method. All four other projects passed their applicable enabled workspace scenarios. |
| Disabled regression | 4 | Speech API capability/typed fallback, corrected task receipt, multi-record creation, and mobile confirmation each require an enabled launcher. All four passed in enabled runs. |
| Disabled regression | 1 | CPU and network benchmark requires the enabled panel and explicit benchmark opt-in. It passed in the enabled Chromium run. |
| Disabled regression | 1 | Development speech diagnostics requires the enabled panel and a synthetic-fixture opt-in. It passed in the dedicated Chromium run. |

These conditionals were intentional. They exposed neither a hidden test failure nor a skipped mutation test under its intended flags. They do leave physical microphone and audible speaker behavior unmeasured. Current skip totals differ because the finalized harness discovers the development diagnostics and new voice acceptance cases in more configurations.

## Physical speech worksheet

Open the guided local session in [VOICE_SETUP.md](VOICE_SETUP.md). Use a fresh row for each physical utterance and keep these rows separate from scripted recognizer callbacks. All rows are currently pending.

| Locale setting and utterance | Intended outcome |
| --- | --- |
| US English, “Create a task for tomorrow.” | Ask for missing title or time without creating a task |
| Indian English, “Create a note saying project demonstration completed.” | Note preview with matching content |
| Hindi, “मेरे लंबित काम दिखाओ।” | List pending tasks |
| Telugu, “నా పెండింగ్ పనులు చూపించు.” | List pending tasks |
| Hindi/Hinglish, “Kal subah 9 baje meeting ka reminder lagao.” | Preview meeting reminder tomorrow at 9 AM |
| Telugu/Telugu-English, “Repu morning 9 ki meeting reminder pettu.” | Preview meeting reminder tomorrow at 9 AM |
| Telugu/Telugu-English, “Na pending tasks chupinchu.” | List pending tasks |
| Telugu/Telugu-English, “Ee week na goals enti?” | List current-week goals |

Record expected and actual transcripts, environment and speaking condition, intended and selected tool, expected and observed fields, local and stored schedule, final outcome, and the stage timings from diagnostics. For speech recognition report transcript exact matches and word error rate using word substitutions, deletions, and insertions divided by reference words. Report intent correctness, field correctness, and completion separately with denominators. Record an unavailable recognizer or unexecuted utterance as pending or blocked. A synthesis start callback is separate from first audible output.

### Synthetic transcription fixture

On Windows PowerShell with an installed system speech voice, create a local fixture without uploading it:

```powershell
Add-Type -AssemblyName System.Speech
$wav = Join-Path $env:TEMP 'ori-synthetic-study-command.wav'
$voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
  16000,
  [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
  [System.Speech.AudioFormat.AudioChannel]::Mono
)
try {
  $voice.SetOutputToWaveFile($wav, $format)
  $voice.Speak('Please show the pending study tasks.')
} finally {
  $voice.Dispose()
}
```

This stabilization run generated a 2.94-second fixture and verified its decoded sample rate, channels, bit width and duration with `validate_wav`. Live transcription remains pending. With a confirmed free-plan key, supply `--wav $wav --reference 'Please show the pending study tasks.' --language en-IN` to the bounded smoke command.

## Stabilization verification

| Check | Recorded result |
| --- | --- |
| Python baseline and final | `uv run pytest -q --tb=short` passed 136 before provider changes and 138 afterward against native PostgreSQL. |
| Frontend final | `pnpm --filter @ori/web test --pool=forks --maxWorkers=1 --disableConsoleIntercept` passed 288 in 92.02 s. The original 73/55 and 120/105 corpus scores held. |
| Enabled browser matrix | `ORI_E2E_BROWSER=all` and `ORI_E2E_VOICE_PERF=1` with the enabled production web build, then `pnpm --filter @ori/web e2e voice.spec.ts voice-performance.spec.ts`. 21 passed, 14 expected skips in 3.2 min. |
| New acceptance flows | `pnpm --filter @ori/web e2e voice-stabilization.spec.ts` on enabled Chromium production build. Five passed in 37.2 s. |
| Disabled production web build | Both voice switches false with the production Chromium build. `pnpm --filter @ori/web e2e` passed nine, with 11 expected voice-only skips, in 42.2 s. |
| Diagnostics | The enabled development Chromium run passed the five-turn scripted timing, hands-free cap and manual cancellation fixture in 53.6 s. |
| Production web build with loopback OIDC | `ORI_E2E_OIDC=1` and `ORI_E2E_PRODUCTION_BUILD=1`. Both identity isolation and voice-session sign-out tests passed in 38.7 s. |
| Native manual-session startup | `pwsh -NoProfile -File scripts/dev.ps1 -WebPort 43200 -ApiPort 43201`. API health, voice enabled with both provider capabilities false, and a typed task read with development timing all passed. |
| Migration compatibility | On a new database, `uv run alembic -c apps/api/alembic.ini upgrade 0004_lexical_search`, `upgrade head`, `downgrade 0004_lexical_search`, then `upgrade head` passed. The final current revision was `0005_voice_actions`. |
| Audit and contracts | Both audits passed after updating the existing lint-tool `minimatch` override. Contract regeneration matched the published artifacts. |

The first scheduling acceptance run compared two equivalent timestamp strings with different UTC offsets. The final assertion compares instants and still checks the exact corrected local hour, stale receipt rejection, and exactly one created row. The new scenarios use distinct test identities and native PostgreSQL. The lost-response case drops the browser's response after the write commits and verifies the same record ID after repeated confirmation. Provider unavailability was scripted; invalid payload, timeout recovery and rate limiting were exercised with mock transport.

In total, these browser configurations recorded 38 passed executions and 25 expected skips. The additional skips come from the new enabled-only scenarios and the development-only diagnostics case being discovered in other configurations. All passed in their intended runs.

[minimatch upstream advisory](https://github.com/advisories/GHSA-p9q2-3w37-w9wr)

## Authorized live Groq verification

The account holder verified the Free plan for the organization owning the key and authorized the bounded smoke run. The key was moved from the uncommitted template into the ignored server `.env`. Exact-match scans found it in none of the checked Git history, tracked source files, built browser assets, or local application logs. The development backend loaded it. Production voice switches remain false in the tracked defaults.

The authenticated model catalog metadata request returned HTTP 200 in 932.37 ms. It listed `openai/gpt-oss-20b` and `whisper-large-v3-turbo`. From the repository root, the original bounded run used `ORI_RUN_LIVE_VOICE=1` and `uv run python scripts/verify_voice_provider.py --free-plan-confirmed --wav <synthetic-wav> --reference "Please show the pending study tasks." --language en-IN`. The prompt and transport changes were then checked with isolated requests. [Official model catalog](https://console.groq.com/docs/models)

| Case | Result | First visible delta / total (ms) | Input / output tokens |
| --- | --- | ---: | ---: |
| Hindi study advice | HTTP 200, completed. The first prompt version asked for clarification. | 1,027 / 1,062 | 168 / 131 |
| Synthetic chemistry follow-up | HTTP 200, completed. It referred to the given context and asked a clarification. | 987 / 1,022 | 214 / 187 |
| Streaming cancellation | HTTP 200. Client closed after the first visible delta. | 1,063 / 1,065 | — |
| Telugu-English structured advice | HTTP 200. Strict schema, Telugu text, and the no-email assertion passed. | — / 1,213 | 281 / 310 |
| Synthetic WAV transcription | HTTP 200. All six reference words matched after normalization. Input duration 2.94 s. | — / 806 | — |
| Authenticated Hindi and contextual retests | Both HTTP 200, completed. Returned advice directly. Some suggestions still assumed details, so the prompt was tightened. | 1,803 / 1,927 and 1,764 / 1,870 | — |
| Native browser interview question | HTTP 200, completed. The model returned an intake checklist. | 653 / 809 through the client request span | — |
| Subsequent interview retest | HTTP 200 with an incomplete stream. Ori reported failure and discarded the partial reply. | 1,653 / 1,897 | — |
| Final interview retest | HTTP 200, completed. Three concrete preparation steps and an optional draft offer. | 1,159 / 1,264 | 291 / 117 |

The stream parser keeps its visible response limit and now allows a separate bounded budget for SSE envelope overhead. A fixture verifies complete SSE over the old general response cap and recognizes a terminal marker at clean EOF without a newline. A stream with no terminal marker remains an error. The incomplete live response did not expose its underlying provider termination reason.

Chromium's fake microphone used a 2.33-second local synthetic recording of “Show my pending tasks.” The real recording path sent one authenticated transcription request. Groq returned “Show my pending tasks,” and Ori made one authorized task read and zero chat requests. The browser interview case used a real authenticated stream and a synthetic TTS callback. Workspace sharing stayed false in these live cases. Neither browser run measured physical speech or audible latency. [Chromium fake-audio capture switch](https://chromium.googlesource.com/chromium/src/+/main/media/base/media_switches.cc)

The bounded verification made one model metadata request and 11 inference attempts, comprising nine chat requests and two transcriptions. Four chat requests returned usage totaling 954 input and 745 output tokens. That is a reported subtotal, with usage unavailable for cancellation and some API/browser calls. The last observed chat headers showed 91 daily requests and 7,551 tokens remaining in the provider's token window. These are snapshots. All calls were made within the account holder's confirmed Free plan. No billing changes were made. The task used ₹0 in paid services, and the account ledger was not inspected. [Groq quota header definitions](https://console.groq.com/docs/rate-limits)

Final regression totals were 140 Python tests and 290 frontend tests. Isolated browser runs passed 40 executions, with 27 expected flag/profile skips. This includes seven acceptance journeys, 21 enabled matrix executions, nine disabled regression cases, one scripted diagnostics case, and two loopback OIDC cases. Both builds, migration checks, Ruff, mypy, frontend lint/type/format checks, contract drift checks, and dependency audits passed. Physical microphone and audible output remain pending.
