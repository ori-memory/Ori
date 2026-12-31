# Ori Voice integrated release evidence

See the [completion follow-up](ORI_VOICE_COMPLETION.md) for the existing-workspace restart, saved shortcuts, preparation and focus journeys, and the expanded evaluation.

Branch `nikhil/ori-universal-voice` starts at `e7941b4` with local universal voice work preserved. This report is for the integrated working tree. See the [requirements matrix](ORI_VOICE_TRACEABILITY.md) and [original control inventory](VOICE_FEATURE_INVENTORY.md).

## Integrated behavior

- The existing six workspace tabs, microphone fallback, registered controls, form dictation and confirmation flow carry forward.
- Workspace search reads owner-scoped tasks, goals, notes, reminders, conversations and document metadata. Results identify their source collection and stable record. Note excerpts remain extractive. Full-text document grounding continues through text chat and its citation API.
- Daily and recovery proposals rank actual pending work and use user-supplied availability and estimates. They surface missed deadlines and avoid crossing reminder time points. Ori offers no assumed task durations. Accepting a draft is session-local. Saving a plan note shows a fresh authenticated preview.
- Morning and evening briefings use real task, goal and reminder records. Completion is reported as current status because the task schema has no authoritative completion timestamp.
- Voice can select a numbered result and correct a task deadline in its existing edit form. The selected stable ID and visible form values gate confirmation. Ordinary workspace ownership checks still apply.
- The shortcut editor supports named, enabled or disabled operations from a fixed list. A shortcut can be tested, edited, removed or invoked during the open voice session. The activity view reports operation time, local/API/model route, receipt results where available, and explicitly submitted UI actions.
- Ordered plans support bounded reminder series and tasks linked to a preceding confirmed goal. Goal ownership is checked when the task is previewed and rechecked on confirmation. A retry uses the same receipt. Pending plans can be edited before execution.
- A shared dark palette uses the existing workbench system. The only browser preference persisted by the new features is the selected color theme.

## Evaluation design

The frozen corpus contains 260 authored requests. Its SHA-256 is `54b4dcf023378a8ded15df771149cfe5dc2f65a553c7572596aae14041e79eef`. The router scores 250 requests against the expected intent and checks one expected parameter for 110 of those requests. The ten scenario prompts require browser or API evidence. They are included in the fixture and excluded from router accuracy. The benchmark is visible to its implementer and should be interpreted as a regression corpus, with separate external validation needed for generalization.

| Measure | Starting snapshot | Integrated routing |
| --- | ---: | ---: |
| Correct intent and exact routing label | 150/250 | 250/250 |
| Explicit parameter cases correct including intent | 74/110 | 110/110 |
| Routed without an AI fallback | 159/250 | 250/250 |
| Mean routing time | 0.530 ms | 0.902 ms |
| P95 routing time | 0.961 ms | 1.009 ms |

Run the identical corpus from the repository root. Results contain case-by-case labels, timing and errors from the classifier. Timing excludes end-to-end application work, browser speech and Groq.

```powershell
$env:ORI_VOICE_EVAL = Join-Path $env:TEMP 'ori-voice-evaluation.json'
pnpm --filter @ori/web test --pool=threads --environment=node --maxWorkers=1 tests/voice-productivity-eval.test.ts
```

## Bounded live provider evidence

The authorized free-plan smoke run made four Groq reasoning attempts and one synthetic transcription. It left the application's configuration in place. Three streaming calls returned HTTP 200, including one closed by the client after its first visible delta. The first visible deltas arrived in 1,971.76–2,266.43 ms. A Telugu-English read-only structured response returned HTTP 200 and passed its schema check. Three completed reasoning responses reported 1,020 prompt and 585 completion tokens. Usage was unavailable for the cancelled stream.

`whisper-large-v3-turbo` returned HTTP 200 and exactly matched the normalized reference “Show my pending tasks” for a 2.33-second synthetic WAV. The request took 2,054.43 ms. This is a provider/transport check. Physical speech and hearing remain unverified. No paid resources or billing changes were made. The provider account ledger was unavailable for inspection. [Groq rate limits](https://console.groq.com/docs/rate-limits) and [billing tiers](https://console.groq.com/docs/billing-faqs).

```powershell
$env:ORI_RUN_LIVE_VOICE = '1'
$env:VOICE_ENABLED = 'true'
$env:VOICE_GROQ_FREE_TIER = 'true'
$env:VOICE_LLM_PROVIDER = 'groq'
$env:VOICE_STT_FALLBACK = 'groq'
uv run python scripts/verify_voice_provider.py --free-plan-confirmed --wav <synthetic-wav> --reference 'Show my pending tasks' --language en-IN
```

## Coverage and verification

- **Registry:** 74 voice-eligible IDs and six restricted IDs across the inventoried controls. The browser operates all six tabs on the single workspace route.
- **Observed control coverage:** instrumented Chromium journeys saw voice-generated DOM input or activation for 11 of the 74 eligible IDs (14.9%). The IDs were content, date, title and submit fields, section and sidebar navigation, new note, task edit/delete/toggle, and color theme. Direct semantic calls to workspace APIs and backend receipts are tracked by separate scenario assertions. This is a measured lower bound, with no claim that every control has an independent end-to-end pass.
- **Python and contracts:** 143 tests passed, including isolated identity, owner-scoped search foundations, linked-task authorization and replay, and stale task and goal revision rejection. OpenAPI and generated client checks passed. Mypy passed for 47 source files. Python lint passed.
- **Frontend and browser:** 296 frontend tests passed and the opt-in evaluation test passed separately. Chromium passed 34 enabled journeys (two expected skips), nine disabled journeys (27 expected skips), and two loopback OIDC journeys. The development diagnostics scenario passed separately with six simulated hands-free turns and 64 ms software interruption. The enabled, disabled and OIDC production builds succeeded.
- **Visual:** Hallmark rendered five viewport screenshots and reported zero required failures and zero reflex findings, with seven advisories. Preservation reported both original links, all 12 named fields and all 27 test hooks. The seven changed callback signatures still invoke the original handlers with explicit confirmation or revision data. The productivity panel and dark theme passed viewport checks at 360, 390, 768, 1024, 1366, 1440 and 1920 px.
- **Dependency checks:** `pnpm audit` and `pip-audit` reported zero known findings in the inspected dependency sets. Web lint retained two image optimization advisories.

The established multilingual suite passed 120/120 typed prompts and 105/105 expected tool labels, with 20 prompts each for US English, Indian English, Hindi script, Hinglish, Telugu script and mixed Telugu-English. This evidence concerns text routing, not speech recognition.

Run these from the repository root. For Playwright, set a disposable native PostgreSQL database and storage directory as described in [VOICE_TESTING.md](VOICE_TESTING.md). Each profile requires a build using its own public environment variables. Regression runs use `ORI_ENV=test`, fake embeddings, and Groq disabled.

```powershell
uv run pytest -q --tb=short
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run python scripts/contracts.py check
pnpm --filter @ori/web lint
pnpm --filter @ori/web format:check
pnpm --filter @ori/web test --pool=threads --maxWorkers=1
pnpm audit
uvx --from pip-audit pip-audit --path .venv/Lib/site-packages --skip-editable --desc off

$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'development'
$env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43101'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
$env:VOICE_ENABLED = 'true'
$env:ORI_E2E_PRODUCTION_BUILD = '1'
$env:ORI_E2E_VOICE_PERF = '1'
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e

$env:NEXT_PUBLIC_VOICE_ENABLED = 'false'
$env:VOICE_ENABLED = 'false'
$env:ORI_E2E_VOICE_PERF = '0'
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e

$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
$env:VOICE_ENABLED = 'true'
$env:ORI_E2E_OIDC = '1'
$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'oidc'
$env:NEXT_PUBLIC_ORI_OIDC_AUTHORITY = 'http://127.0.0.1:43102'
$env:NEXT_PUBLIC_ORI_OIDC_CLIENT_ID = 'ori-browser-test'
$env:NEXT_PUBLIC_ORI_OIDC_API_SCOPE = 'access_as_user'
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e oidc.spec.ts
```

The Hallmark preservation command was `node <Hallmark skill>/scripts/sloplint.mjs <repository>/apps/web/src --scope app --genre modern-minimal --kept --render --url http://127.0.0.1:43200`, with local Puppeteer and Chromium configured.

## Native startup and demonstration

Use an isolated test database and existing authorized development settings. This starts both services without Docker. Configure application binaries, storage and OIDC per the root [setup](../README.md) and [voice setup](VOICE_SETUP.md).

The running workspace on ports 43200 and 43201 was preserved. Its API is the earlier process and needs a restart before testing linked tasks or revision-checked edits on that instance. Both new API capabilities passed on the isolated browser test servers. The automatic approval check blocked a separate demo web server launch on port 43210. Use the native startup below for an interactive run with the current API.

```powershell
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
uv run alembic -c apps/api/alembic.ini upgrade head
$env:VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
pwsh -File scripts/dev.ps1 -WebPort 43200 -ApiPort 43201
```

1. Open the workspace at `http://127.0.0.1:43200/`. Open **Ori Voice** and try **What can I do on this page?** and **Show numbers**.
2. With a synthetic task present, say **What do I still need to finish?** followed by **Open the first one**. Stage a deadline correction and inspect the resulting form before confirming.
3. Say **Plan my day**, **I have 90 minutes**, and **Give task one 25 minutes**. Accept the schedule, request **Save the plan as a note**, and review the preview before confirming.
4. With a synthetic note present, say **Search my workspace for Kubernetes**, then open a result. Try the morning and evening briefings.
5. Create a shortcut through **Shortcuts**, test it, then disable it. Open **Activity** and review the recorded outcomes.
6. With a quiet room and a known microphone selected, follow the physical-device checklist in [VOICE_TESTING.md](VOICE_TESTING.md). Start with the spoken reference used for the synthetic WAV. Check the browser permission, transcript, and whether you heard playback. If browser speech times out, select the explicit Groq recording option, watch the input meter while speaking, and click **Done listening** only when ready to send the audio.

## Remaining limits

Native file selection, credential entry and microphone or cloud capture consent require the appropriate direct interaction. Voice does not control any separate role-based admin surfaces. Shortcut and activity persistence across sessions remains open. There is no connected calendar or indefinite recurring reminder service. Recovery proposals leave saved dates in place until a selected task is edited and confirmed. Long-tail multilingual accuracy, audible first response, real headset echo prevention and physical handset performance still require device validation.

**Release verdict** — Candidate for local and staging acceptance. A production sign-off still needs authorized deployment identity and physical-device checks.

## Performance sample

The first integrated production Chromium benchmark used five observations per profile and 30 sustained workspace reads. It measured browser navigation to the app at 462.58 ms and observed 224,688 bytes of transferred Next.js scripts during the scenario. The heap increased from 4,223,984 to 5,713,360 bytes over the run. The transfer measurement includes the baseline application scripts. For the added bundle delta, a matched pre-change production capture is still needed.

| Profile | Voice panel mean / P95 | Workspace response mean / P95 |
| --- | ---: | ---: |
| Normal | 93.64 / 115.73 ms | 112.17 / 130.22 ms |
| CPU throttled 4× | 311.39 / 382.47 ms | 393.59 / 643.50 ms |
| CPU throttled 6× | 487.64 / 610.25 ms | 636.74 / 1,152.91 ms |
| Simulated slow network | 919.45 / 965.93 ms | 740.20 / 1,048.75 ms |
| Sustained reads | — | 122.59 / 148.10 ms |

The test surfaced offline failure at 80.40 ms and recovered after reconnection in 113.36 ms. These local browser measurements do not estimate handset or physical audio performance. [Command and configuration](VOICE_TESTING.md)

The final revision-aware production run measured 712.93 ms cold browser load, 99.68/122.62 ms normal panel activation and 121.39/138.30 ms normal workspace mean/P95. At 6× CPU throttling the workspace mean/P95 was 717.98/1,241.24 ms. The slow-network profile was 737.55/1,051.84 ms. Offline failure appeared at 112.38 ms and post-reconnection recovery took 98.97 ms. Observed Next.js transfer was 225,046 bytes and heap growth was 1,499,392 bytes over the benchmark.

The development speech fixture measured synthetic recognition mean/P95 at 40.6/47 ms, scripted first delta at 45.2/54 ms, synthetic playback startup at 44.8/75 ms and synthetic round trip at 166/291 ms. Audible response time depends on a separate physical measurement.
