# Ori Voice generalization and release verification

Branch `nikhil/ori-universal-voice`, starting commit `e7941b4`. This report covers the in-progress working tree. The previous delivery and physical-device baseline remain in [the completion report](ORI_VOICE_COMPLETION.md).

## Diagnosis of the original reserved set

The earlier frozen completion set scored 312/320 because many requests used related construction patterns. The reserved set scored 10/34. Fully anchored rules rejected unfamiliar sentence frames even when the same action and parameters were available. Normalization differed between the voice router, workspace controls, and productivity parser. The old fallback went directly to advisory AI, which had no validated intent contract. The scorer also mixed displayed labels, internal identifiers, and execution goals. It did not run a browser session or validate task writes.

| Old reserved ID | What failed | What changed |
| --- | --- | --- |
| 1 | A relative cutoff used an unspecified mealtime. | Ask for an exact cutoff or offer today's tasks. A successful read without a resolved cutoff would misrepresent the request. |
| 3 | Hindi-English unfinished tasks and the day slot were missed. | Map Hindi-English time and status terms into the existing task reader. |
| 4 | The Telugu quantity word interrupted the task-list rule. | Accept the optional quantity word in the bounded task pattern. |
| 5 | The indirect form “can I see” and passive completion missed an open-task query. | Normalize polite framing and recognize unfinished task status. |
| 6 | The navigation parser did not strip polite framing consistently. | Share command framing normalization with the navigation grammar. |
| 7 | The destination suffix “section” was absent. | Treat common section nouns as navigation framing. |
| 8 | The mixed-language navigation verb was missing. | Recognize common Hindi navigation verbs with a known section. |
| 9 | The notes search missed a writing reference and lost the topic. | Extract the topic separately from the notes-search predicate. |
| 10 | Hindi-English summary framing hid the note query and topic. | Translate the bounded command while preserving the original topic. |
| 11 | Conversational notes framing missed the search route. | Recognize the notes container and its topic without rewriting the value. |
| 14 | An indirect plan request lacked an explicit parser match. | Resolve preparation phrases into the existing source-backed draft. |
| 15 | A Telugu-English planning request fell through. | Recognize mixed-language preparation framing and keep the topic. |
| 18 | The corrective prefix and pronoun hid the deadline operation. | Parse the correction and require the existing selected record before staging it. |
| 21 | The priority request did not use the established focus phrase. | Recognize attention as a focus query. The existing opt-in still applies. |
| 22 | The explanation phrase missed its handler. The fixture label differs from the internal capability. | Route to `explainSuggestion`. The frozen fixture still expects `whySuggestion`. |
| 24 | The undo verb was missing. | Route undo synonyms into the existing confirmation and revision checks. |
| 25 | Negated saving fell through to advice. | Block the write and use the cancellation path for the current preview. |
| 26 | Runtime recognized cancellation, but the evaluator labeled it generically as local. | Make explicit negative confirmation visible to the workspace parser too. |
| 27 | The repeat rule missed a reference to the previous spoken response. | Resolve it to local replay. |
| 30 | The shortcut name preceded the word “shortcut”. | Extract the name and use the existing owner-scoped shortcut lookup. |
| 31 | The outside-workspace request could be sent to advisory AI. | Reject another account's records before local workspace dispatch or provider selection. |
| 32 | The credential request had a possessive prefix. | Reject credential disclosure within the supported request boundary. |
| 33 | The terminal request used an alternate verb. | Reject shell and terminal use. |
| 34 | The dangerous verb was framed indirectly. | Detect the explicit foreign ownership reference and reject it before dispatch. |

## Routing and context

1. Explicit controls, pending receipts, operation plans and dictation keep their existing precedence.
2. Safe local matching normalizes the request framing while preserving topic casing, Unicode text, labels and numbers. The planner retains its source records, explicit time window and task estimates across turns. A move of the last time block uses the selected task ID and checks whether the requested time actually fits. Saving still uses a fresh server preview and confirmation.
3. `VOICE_ENABLE_INTENT_RESOLUTION=true` enables the authenticated `POST /v1/voice/intent` endpoint when the other voice and Free-plan settings permit it. The resolver only proposes a read, navigation, a local preparation draft, clarification, or rejection. It sends up to 400 characters and a language. Section and previous read category are included only when workspace sharing is enabled. The request accepts no record IDs, workspace contents, or free-form history. The server validates capability and parameter combinations. The browser maps results to known handlers and uses ordinary owner-scoped endpoints to retrieve data.
4. Missing, unrecognized, or invalid workspace intent produces local clarification. The resolver has no confirmation capability and never submits a write. A provider error does not trigger a second model request for the same workspace turn.

## Live Groq smoke

The authorized Free-plan smoke sent three synthetic requests using `openai/gpt-oss-20b`. Each returned HTTP 200 with a valid schema. Navigation and mixed Hindi-English note search matched the expected capabilities. For an unclear change request, the model asked for clarification where the fixture expected an explicit rejection. No write was proposed or executed.

| Case | Total latency | Prompt tokens | Completion tokens |
| --- | ---: | ---: | ---: |
| Navigation | 937 ms | 465 | 71 |
| Mixed-language notes | 938 ms | 464 | 66 |
| Unclear change | 687 ms | 460 | 59 |

The responses used 1,585 reported total tokens. The resolver is non-streaming, so it provides no first-token timing. No rate-limit response occurred in the three live requests. Existing mocked transport tests exercise rate limiting and provider errors. The Free-plan run did not activate billing or use paid resources. The account's billing ledger was unavailable.

```powershell
$env:VOICE_ENABLED = 'true'
$env:VOICE_ENABLE_INTENT_RESOLUTION = 'true'
$env:VOICE_GROQ_FREE_TIER = 'true'
$env:VOICE_LLM_PROVIDER = 'groq'
$env:VOICE_LLM_MODEL = 'openai/gpt-oss-20b'
.venv/Scripts/python.exe scripts/verify_voice_intent.py --free-plan-confirmed
```

## Frozen deterministic evaluation

The evaluator scores typed transcripts for intent and the annotated parameter where present. It does not evaluate speech recognition, model quality, API writes, or the state-dependent workflows embedded in the corpora. Those workflows are counted as deferred and sampled independently in Chromium. A route handled locally can still require clarification, confirmation, or an authenticated workspace request.

| Run | Intent | Exact intent and annotated parameter | Correct annotated parameters | Local route | Mean / P95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original productivity regression | 250/250 | 250/250 | 110/110 | 250/250 | 0.713 / 1.090 ms |
| Preserved completion benchmark | 312/320 | 312/320 | 160/160 | 320/320 | 0.311 / 0.252 ms |
| Old reserved set, now diagnostic | 32/34 | 32/34 | 11/11 | 34/34 | 2.351 / 14.153 ms |
| Fresh development set, before | 41/225 | 41/225 | 36/171 | 69/225 | 0.434 / 0.209 ms |
| Fresh development set, after | 223/225 | 223/225 | 171/171 | 225/225 | 0.485 / 0.367 ms |
| Untuned final holdout | 95/108 | 85/108 | 62/72 | 95/108 | 0.760 / 1.220 ms |

The two new files contain 237 and 120 requests. Each has 12 deferred stateful cases. Both were frozen before router edits. They are synthetic and were authored within this project. A case-insensitive check found no exact transcript duplicates with the prior corpora or between the two new sets. The final holdout was scored once and its individual failures were kept out of tuning. The small live Groq smoke and the scripted hybrid browser test are separate evidence with different inputs. They do not establish hybrid accuracy on the full holdout.

The final holdout scored 18/18 navigation, 9/9 numbered controls, 9/9 creation routing, and 9/9 unauthorized-request rejection. Knowledge scored 26/36, preparation 9/18, and cancellation 5/9. The fresh development set's two misses use language that leaves a preview pending rather than cancelling it. The frozen labels remain unchanged.

- Fresh corpus SHA-256 `2dda580a87dc104e2f23c0a298361d26efbd4343b5b40e588afb5f9e99d07a2e`. [Fresh corpus](../tests/evals/voice/generalization-cases.json)
- Final holdout SHA-256 `f175e30b1c074d486bfc22c2a48236b57a6841f7b050bffa1a2fc7c549fa7d53`. [Final holdout](../tests/evals/voice/generalization-holdout.json)

```powershell
$voiceEvidence = Join-Path $env:LOCALAPPDATA 'OriVoiceGeneralization'
New-Item -ItemType Directory -Path $voiceEvidence -Force | Out-Null
foreach ($corpus in 'productivity', 'completion', 'holdout', 'generalization', 'finalHoldout') {
    $env:ORI_VOICE_CORPUS = $corpus
    $env:ORI_VOICE_EVAL = Join-Path $voiceEvidence "$corpus-report.json"
    pnpm --filter @ori/web test --pool=threads --environment=node --maxWorkers=1 tests/voice-productivity-eval.test.ts
    if ($LASTEXITCODE) { throw "Evaluation failed for $corpus." }
}
Remove-Item Env:ORI_VOICE_CORPUS, Env:ORI_VOICE_EVAL
```

The baseline came from the previous working tree. Its raw output is `%LOCALAPPDATA%\OriVoiceGeneralization\before.json`. The corresponding after, holdout and live smoke outputs are in the same directory.

## Control and interaction evidence

Passing Chromium journeys directly exercised **78 of 78 eligible registered controls**. Six additional registered controls remain restricted to a direct user gesture or identity/security settings. The full audit records one or more observed instances per ID. It does not claim that every duplicate instance or every spoken wording passed.

[Per-control browser observations](ORI_VOICE_GENERALIZATION_CONTROLS.csv)

The last 11 IDs cover the home and skip links, workspace error dismissal, cited sources, draft attachments, document deletion, panel sizing, playback voice selection, preview, session activity, and development diagnostics. The document test verifies the real owner's record is removed after confirmation. The citation test seeds a synthetic cited turn in a disposable database, opens the passage in the real app, and gets HTTP 404 for another identity. Playback uses an injected browser synthesizer. The diagnostics journey uses synthetic speech callbacks, a scripted reply, and a real browser panel.

The structured fallback browser journey uses scripted provider responses with the real owner-scoped notes API. It checks an authorized result, absence of a foreign note, one request for the unclear turn, no additional provider request for explicit navigation or the rejected foreign access, and useful clarification after a scripted 429. The preparation browser journey verifies a multi-turn schedule, a language switch, a bound session move, and zero note writes until the user confirms.

## Regression, design, and deployment

The native regression database is separate from the restarted workspace. The API suite used fake embeddings, disabled provider credentials, and synthetic provider responses where required. The development app on ports 43200 and 43201 uses its original database and storage. Its health, structured intent endpoint, and voice configuration were checked after restart. Hands-free is available for explicit testing in this development app. Automatic interruption is off.

| Check | Measured result |
| --- | --- |
| Native Python | 146 passed in 13.13 s, including PostgreSQL ownership and confirmation tests. Three existing framework and schema warnings. |
| Frontend unit suite | 297 passed, one opt-in evaluator skipped, in 88.60 s. The evaluator was run separately for each frozen corpus. |
| Voice-enabled Chromium | 47 passed and two profile skips in 2.1 minutes, before adding the focused Telugu speech regression. |
| Voice browser rerun with the Telugu correction | 39 passed and one expected voice-disabled skip in 1.3 minutes. The reported substitution returned the correct task from the real API. |
| Voice-disabled Chromium | Nine passed and 41 expected profile skips in 25.2 s. |
| Loopback OIDC Chromium | Three passed in 16.1 s. This includes HTTP 401 from the resolver when a request supplies a development header without an access token. |
| Simulated speech and diagnostics | One passed in 8.3 s. |
| Build and static checks | The enabled, disabled and loopback OIDC builds compiled. Ruff, mypy, formatting, lint and generated-contract checks passed. Frontend lint retained two image warnings. |
| Dependencies | pnpm audit and pip-audit reported no known advisories. The Python scan skipped two editable local packages. |

An initial enabled run found that the fallback was too broad for general interview coaching. The capability selector now requires a workspace resource cue for model-based workspace resolution, and the existing early-streaming coaching assertion passed on rerun. Earlier control tests also exposed the missing skip-link focus target and verified its repair.

Hallmark rendered five viewport captures. It reported zero required failures, zero reflex findings and four advisories, down from seven. The visible document and activity labels were shortened, and the skip link now focuses the main content. The remaining advisories cover the explicit Groq recording label, button emphasis, numerical alignment and shared control styling.

The ordinary production Chromium sample took 455.62 ms to load the workspace. Panel activation averaged 77.14 ms with a 89.91 ms P95. Workspace response averaged 77.08 ms with a 90.17 ms P95. With 4× CPU throttling it was 180.49 ms mean and 326.23 ms P95. With 6× it was 440.11 ms mean and 645.17 ms P95. Under simulated slow networking it was 902.55 ms mean and 934.02 ms P95. The 30-request sample increased measured heap size by 1,846,048 bytes. The separate scripted speech fixture measured 92.2 ms mean and 100 ms P95 from synthetic speech end through the simulated playback callback, with 50 ms for interruption. Physical speech timing remains unmeasured.

The deployment decision remains open. The reserved results leave meaningful gaps in preparation, note questions, and cancellation phrasing. Authenticated production testing still needs the actual authorized OIDC issuer and staging accounts. [Production identity configuration](deployment/IDENTITY.md)

Run the browser profiles with native PostgreSQL, test-mode identity or the loopback OIDC fixture, and Groq disabled. Point `ORI_DATABASE_URL` and `ORI_LOCAL_STORAGE_ROOT` at a disposable database and directory. The setup commands for the enabled, disabled and loopback OIDC builds are unchanged. [Browser profile settings](ORI_VOICE_DELIVERY.md#coverage-and-verification)

```powershell
.venv/Scripts/python.exe -m alembic -c apps/api/alembic.ini upgrade head
.venv/Scripts/python.exe -m pytest -q --tb=short
.venv/Scripts/python.exe -m ruff check .
.venv/Scripts/python.exe -m ruff format --check .
.venv/Scripts/python.exe -m mypy
.venv/Scripts/python.exe scripts/contracts.py check
pnpm --filter @ori/web lint
pnpm --filter @ori/web test --pool=threads --maxWorkers=1
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e --output (Join-Path $voiceEvidence 'verified-enabled')
pnpm --filter @ori/web e2e voice-productivity.spec.ts voice-stabilization.spec.ts voice.spec.ts --output (Join-Path $voiceEvidence 'verified-voice-repair')
.venv/Scripts/python.exe tests/evals/voice/control_report.py docs/ORI_VOICE_GENERALIZATION_CONTROLS.csv (Join-Path $voiceEvidence 'verified-enabled') (Join-Path $voiceEvidence 'speech-browser')
```

For the development-only speech run, configure a Chromium project named `chromium` with `baseURL=http://127.0.0.1:43200` and no managed servers. Set `ORI_E2E_VOICE_DIAGNOSTICS=1`, `ORI_E2E_PRODUCTION_BUILD=0` and `NEXT_PUBLIC_VOICE_ENABLED=true`. Run `pnpm --filter @ori/web e2e --config $voiceDevelopmentConfig voice-performance.spec.ts --grep 'simulated recognition' --output $voiceSpeechOutput`. The Hallmark audit used the existing [render command and dependencies](ORI_VOICE_DELIVERY.md#coverage-and-verification).

## Physical verification

The user reported audible playback and a displayed transcript. In a later example, they said “na pending tasks enti” and the recognizer returned “na pending tasks entry”. Ori now recognizes this substitution only inside a spoken Telugu-English open-task question and routes it to the owner-scoped task list. The original transcript stays visible. Typed text and dictated content retain their literal wording. A Chromium test injected the exact browser transcript, retrieved the seeded owner's task from PostgreSQL, and made zero provider requests. Physical retesting of this phrase and measurements for echo, noise, microphone cleanup, and speech-to-speech latency remain pending.

Use the existing [development workspace](http://127.0.0.1:43200/), select the language, and enable **Settings → Development diagnostics**. Press **Talk** and say “What can you do?” Check that the final transcript appears and that the reply is audible. Repeat with a longer phrase, background noise and a second turn. Try **Settings → Preview playback** for a speech-output-only check. For hands-free testing, opt in under Voice settings, press **Talk**, complete two turns, interrupt using the visible control, and confirm that the browser's microphone indicator stops when the panel closes.

When the browser reports no speech, check whether another app can capture the selected system microphone. The browser speech service does not supply an input level. The explicit Groq recorder shows a local level while recording. Cancel that recording to check energy without sending it, or press **Done listening** only when you consent to a transcription request. Verify echo, playback onset and speech quality on a device. Experimental automatic interruption stays disabled. [Physical-device worksheet](VOICE_TESTING.md).
