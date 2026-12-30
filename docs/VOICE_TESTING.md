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
