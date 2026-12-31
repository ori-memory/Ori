# Ori Voice completion evidence

The [generalization follow-up](ORI_VOICE_GENERALIZATION.md) records the later control audit, language improvements, and physical-device observations.

Branch `nikhil/ori-universal-voice`, base commit `e7941b4`. The evidence covers the working tree on this branch. The local workspace on ports 43200 and 43201 was restarted against its existing PostgreSQL database and storage directory. The API migrated from `0005_voice_actions` to `0006_voice_shortcuts`. Web returned HTTP 200, API health and readiness returned healthy, and OpenAPI exposed the shortcut and stale-edit contracts. Voice, Groq transcription, and Groq reply were enabled on that workspace. Tests that write records use a separate native PostgreSQL database.

**Release decision:** ready for continued local and staging verification. Production sign-off remains open because the reserved-language results are weak, the per-control browser audit is incomplete, and physical speech and production identity have yet to be verified.

## Requirement traceability

| Phase | Delivered and verified | Remaining evidence or functionality |
| --- | --- | --- |
| 1. Startup | Restarted the original workspace. Verified web, API, database migration, feature configuration, and the public contract. | Physical input on the user's device and the deployment identity provider. |
| 2. Voice controls | Added four registered controls across shortcuts and focus suggestions. Instrumented Chromium evidence covers passing voice-generated clicks, field input and changes. | Per-control test evidence is incomplete. Dedicated commands and numbers were exercised on selected controls and cases. |
| 3. Conversation | Added polite request framing, conversational task and note queries, numbered choices, deadline corrections and cancellation phrasing. Preserved receipt validation and the existing productivity routes. | The held-out result shows limited generalization. Groq replies remain advisory. |
| 4. Planning | Preparation drafts draw on owned notes and tasks. Existing deadlines and priority feed the current daily scheduler. It requires availability and estimates. Recovery and approved saves use the existing preview flow. | Multi-day availability, calendar conflict feeds, and conversational scheduling of multiple suggested reminders. |
| 5. Shortcuts | Account storage is opt-in. Session storage is the default. Allowed actions open a workspace section, briefing, or plan. Account writes use owner isolation, deduplication, bounds and revision checks. | Arbitrary actions and recursive shortcuts are outside the supported action set. |
| 6. Personal knowledge | Added natural owner-scoped note queries, extractive summaries, open-work filtering, a last-edit view of goals and a revision task preview from a selected note. | Goal edit age is a proxy for progress. A revision task preview uses one authorized note. Search uses lightweight list data and stored note text. |
| 7. Proactive assistance | Session opt-in enables on-demand focus suggestions with an explanation and dismissal. Ranking uses actual task status, priority, deadlines and linked goals. | Automatic notifications, schedule-insufficiency suggestions, and goal and commitment suggestion workflows remain open. |
| 8. Activity | The session timeline shows the request, selected route, outcome, provider category, duration, record identifier when observed, and server receipt state when known. Eligible completion changes still use the existing revision-aware undo. | Per-parameter audit history and uniform undo metadata are incomplete. |
| 9. Voice quality | Chromium exercises fallback from simulated no-speech, native API availability, scripted streaming, and interruption. | Physical speech capture, audio onset, echo and audible synthesis need a device session. Experimental automatic interruption is off. |
| 10. Multilingual | The existing suite covers six typed language groups. The earlier live smoke includes one synthetic en-IN WAV and a Telugu-English structured reply. | Physical word error rates, natural conversation and spoken quality per language. |
| 11. Hallmark | Rendered five viewport captures. Zero mandatory failures and zero reflex findings. The audit reported seven advisory warnings and seven differences in the saved handler inventory. | A full independent visual accessibility audit of every state and browser. |
| 12. Evaluation | Frozen completion and reserved corpora, unchanged original corpus and reproducible scoring. | External blind evaluation and manual scoring of deferred scenarios. |
| 13. Performance | Measured Chromium navigation, panel startup, workspace latency, CPU/network simulation, offline recovery and heap growth. | Measurements on physical laptops or phones, actual audible onset and matched bundle cost attribution. |
| 14. Security | Reviewed feature gates, identity boundaries and ownership. Native tests cover owner isolation, strict actions, capacity races and stale revisions. Browser journeys cover stale previews, cancelled writes, literal prompt-injection text, retry after disconnect and safe status restoration. | Live deployment identity, extended account quota observation and physical privacy testing. |
| 15. Regression | Native test and build commands are given below. | Coverage gaps are counted as unverified. |

The six workspace sections share the root route. The audit counted 84 unique registered IDs, including 78 voice-eligible controls and six reserved for direct gestures or identity/security settings. Passing Chromium journeys produced direct events for 67 of the 78 eligible IDs (85.9%). Eleven lack direct passing evidence. Controls that share an ID across forms or have conditional instances need additional instance-level tests. [Per-control observations](ORI_VOICE_CONTROL_RESULTS.csv).

## Routing evaluation

Typed transcripts went through the application’s deterministic parser and local planners. An exact match requires the expected intent and its annotated target when present. The runner records intent, parameter matches, deterministic routing rate and per-request classifier latency. It makes no provider or persistence calls.

| Corpus | Exact | Parameters | Without model routing | Mean / P95 |
| --- | ---: | ---: | ---: | ---: |
| Original productivity regression | 250/250 | 110/110 | 250/250 | 0.554 / 1.340 ms |
| Completion baseline | 56/320 (17.5%) | 40/160 | 112/320 | 0.133 / 0.093 ms |
| Completion final | 312/320 (97.5%) | 160/160 | 320/320 | 0.285 / 0.253 ms |
| Reserved final set | 10/34 (29.4%) | 2/11 | 11/34 | 2.344 / 12.613 ms |

The completion test grouped 320 labeled requests into eight families with repeated templates and reserved 40 stateful cases for runtime evaluation. Eight completion labels expect `read` for “what is pending for my [topic]”. The preserved original corpus classifies that wording as `search` and passes the topic to the existing pending-task search. The frozen labels remain unchanged. The 40-item reserved set has six deferred cases. Its author also implemented the parser. It was scored without per-case tuning and is not an external blind test. The results demonstrate improvement on the authored benchmark and weak generalization to the reserved utterances. Classifier time includes initialization and varies with concurrent workload. [Completion corpus](../tests/evals/voice/completion-cases.json) · [Reserved corpus](../tests/evals/voice/completion-holdout.json).

Completion SHA-256 `74de3a25ba80992a78e510b5c45047c2c028beda5003e1925cccf2c02b7e4793`. Reserved SHA-256 `77ce95e1d567c2edba0342997d63799f6dd881da44e095bb08014adb2db22f44`. The pre-edit result was captured from the original in-progress working tree, whose full source snapshot is not in the branch head. Raw synthetic results were left under `%LOCALAPPDATA%\OriVoiceCompletion`.

## Chromium performance

The final enabled production run loaded the workspace in 939.14 ms. Panel startup averaged 80.31 ms with a 92.73 ms P95. The browser made five workspace reads in each profile and 30 in the sustained run.

| Profile | Mean response | Median | P95 |
| --- | ---: | ---: | ---: |
| Normal | 64.48 ms | 65.94 ms | 73.10 ms |
| 4× CPU throttle | 125.50 ms | 119.24 ms | 173.88 ms |
| 6× CPU throttle | 292.84 ms | 286.04 ms | 389.88 ms |
| Slow network | 899.25 ms | 898.31 ms | 923.31 ms |
| Sustained | 75.47 ms | 66.73 ms | 108.60 ms |

The offline error surfaced in 96.39 ms and the first response after reconnection took 69.63 ms. Chromium recorded 228,042 transferred Next.js script bytes and heap growth of 1,387,328 bytes. In the separate simulated-speech development run, transcript arrival was 26 ms mean and 28 ms P95. Scripted first delta was 29.8 ms mean and 34 ms P95, browser playback callback onset was 26.2 ms mean and 31 ms P95, and simulated interruption was 44.4 ms. The speech measurements used synthetic browser callbacks and a scripted reply stream. Physical microphone latency and audible onset remain unmeasured.

## Regression results

| Check | Outcome |
| --- | --- |
| Native Python with PostgreSQL | 145 passed in 12.76 s. Three framework or schema-generation warnings. |
| Native migration lifecycle | Clean upgrade to `0006_voice_shortcuts`, downgrade to `0005_voice_actions`, and re-upgrade verified on a disposable database. |
| Frontend | 296 passed, one opt-in evaluation test skipped, in 64.26 s. All three corpus runs were also run explicitly. |
| Multilingual typed suite | 129 tests passed, including all 120 typed utterance cases and the suite’s aggregate checks. Physical accuracy remains pending. |
| Voice-enabled Chromium production profile | 41 passed, two expected profile skips, in 1.6 minutes. |
| Voice-disabled Chromium production profile | Nine passed, 34 expected profile skips, in 32.3 s. |
| Loopback OIDC Chromium production profile | Two passed in 31.9 s. A request to the shortcut endpoint carrying only a development identity header returned HTTP 401. |
| Simulated speech development profile | One passed in 8.9 s. |
| Contracts, builds and static checks | Generated contracts matched. The enabled, disabled, and loopback OIDC builds compiled. Ruff, mypy, frontend lint, and Prettier passed. Frontend lint reported two existing image advisories. |
| Dependencies | pnpm audit found no advisories. pip-audit found no advisories in installed third-party packages and skipped the two editable local packages. |

Earlier verification attempts found a stale OpenAPI allowlist, a select-field label contaminated by its option text, and a typed command clearing the search draft filled by the control it activated. The fixes were rerun. Several initial browser assertions also needed more precise UI labels or checks against the persisted API result. The earlier completion run that scored 320/320 changed the route used by an existing productivity case. Restoring the existing path brought the original set back to 250/250 and the frozen completion set to 312/320.

## Verification commands

Run from the repository root with Node 22, pnpm 10, the locked Python environment, and a disposable native PostgreSQL database with pgvector. Set `ORI_DATABASE_URL` and `ORI_LOCAL_STORAGE_ROOT` to that test workspace. The regression run used `ORI_ENV=test`, `ORI_AUTH_PROVIDER=development`, `ORI_EMBEDDING_PROVIDER=fake`, `VOICE_ENABLED=false`, `VOICE_GROQ_FREE_TIER=false`, `VOICE_LLM_PROVIDER=groq`, and `VOICE_STT_FALLBACK=none`.

```powershell
.venv/Scripts/python.exe -m alembic -c apps/api/alembic.ini upgrade head
.venv/Scripts/python.exe -m pytest -q --tb=short
.venv/Scripts/python.exe -m ruff check .
.venv/Scripts/python.exe -m ruff format --check .
.venv/Scripts/python.exe -m mypy
.venv/Scripts/python.exe scripts/contracts.py check
pnpm --filter @ori/web lint
pnpm --filter @ori/web format:check
pnpm --filter @ori/web test --pool=threads --maxWorkers=1
pnpm audit --json
uvx --from pip-audit pip-audit --path .venv/Lib/site-packages --skip-editable --desc off
```

Run the evaluator with a separate output file for each corpus.

```powershell
$voiceEvidence = Join-Path $env:LOCALAPPDATA 'OriVoiceCompletion/reproduction'
New-Item -ItemType Directory -Path $voiceEvidence -Force | Out-Null
foreach ($voiceCorpus in 'productivity', 'completion', 'holdout') {
    $env:ORI_VOICE_CORPUS = $voiceCorpus
    $env:ORI_VOICE_EVAL = Join-Path $voiceEvidence "$voiceCorpus.json"
    pnpm --filter @ori/web test --pool=threads --environment=node --maxWorkers=1 tests/voice-productivity-eval.test.ts
    if ($LASTEXITCODE) { throw "Voice evaluation did not complete for $voiceCorpus." }
}
Remove-Item Env:ORI_VOICE_CORPUS, Env:ORI_VOICE_EVAL
```

The browser build profiles and Hallmark render command are in the earlier delivery report. The per-control report uses the passing Chromium output directory. Each row records observed voice-generated DOM activity, which is narrower than successful routing through a direct API and does not imply both command variants passed. [Browser setup](ORI_VOICE_DELIVERY.md#coverage-and-verification).

```powershell
$env:VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_ORI_AUTH_PROVIDER = 'development'
$env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43101'
$env:ORI_E2E_PRODUCTION_BUILD = '1'
$env:ORI_E2E_VOICE_PERF = '1'
$voiceBrowserOutput = Join-Path $voiceEvidence 'chromium'
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e --output $voiceBrowserOutput
.venv/Scripts/python.exe tests/evals/voice/control_report.py (Join-Path $voiceEvidence 'controls.csv') $voiceBrowserOutput
```

For the simulated speech run, use the existing development workspace as Playwright's `baseURL` with a Chromium project named `chromium` and no Playwright-managed servers. Set `ORI_E2E_PRODUCTION_BUILD=0`, `ORI_E2E_VOICE_DIAGNOSTICS=1`, and `NEXT_PUBLIC_VOICE_ENABLED=true`. Run `pnpm --filter @ori/web e2e --config <local-development-config> voice-performance.spec.ts --grep 'simulated recognition'`. The fixture overrides browser recognition and synthesis in its own page and intercepts the reply request.

The earlier confirmed Free-plan run succeeded on five of five authorized Groq requests. Three streaming calls produced visible deltas in 1,972–2,266 ms. The synthetic WAV matched the expected transcript exactly in 2,054 ms. This completion run made zero new live provider requests and incurred ₹0 in new provider charges. The earlier account ledger was unavailable to inspect. [Prior provider evidence](ORI_VOICE_DELIVERY.md#bounded-live-provider-evidence).

Production sign-off requires an authorized OIDC issuer, API scope, SPA registration, and two test identities. Supply the issuer, JWKS endpoint, API audience, and scope to the API, and the authority, SPA client ID, scope, and API origin to the web build. Apply the migration on authorized staging. Verify no-token rejection, both owners' shortcut and record isolation, and session sign-out. Keep the provider credentials in the deployment secret store. [Production configuration and sign-in checklist](deployment/IDENTITY.md).

## Demonstration

1. Open [the running workspace](http://127.0.0.1:43200/). For another native local setup, point `ORI_DATABASE_URL` and `ORI_LOCAL_STORAGE_ROOT` at your authorized workspace, use both voice flags, then run `pwsh -File scripts/dev.ps1 -WebPort 43200 -ApiPort 43201`. The script applies migrations before starting the web, API and worker.
2. Open Ori Voice. Type “What have I got left today?” then “Show numbers”. Choose a visible control. Switch to Settings and try “Set language to English (US)”.
3. Create synthetic interview tasks and a note. Ask “Help me prepare for my interview”. Provide available minutes and one estimate. Inspect a source, then accept the draft and preview the note. Cancel once, verify no note, then stage and confirm a save.
4. Open shortcuts. Name one “Placement preparation”, select an approved action and opt in to account storage. Reload and say “Start my placement preparation”. Disable it, verify the run fails, then enable or delete it with a fresh confirmation.
5. In settings, enable focus suggestions for the session. Ask “What should I focus on?”, “Why are you recommending this?” and “Dismiss this suggestion”.
6. Use the device's selected microphone and open Development diagnostics. Say “Show my pending tasks” with **Talk**, then check the final transcript and whether playback was audible. Browser recognition does not expose a level meter. For the consented Groq recorder, check the recording level before pressing **Done listening**. A zero meter while speaking calls for checking the device input selection and mute state. Record physical results separately from simulated timings. [Device worksheet](VOICE_TESTING.md).
