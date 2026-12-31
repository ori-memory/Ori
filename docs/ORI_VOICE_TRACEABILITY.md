# Ori Voice requirement traceability

The source brief available in this workspace contains original phases 0–10 and a separate list of product ideas. The follow-up supplies 17 numbered phases and refers to a 27-phase version. A search of the supplied attachments found no phases 26 or 27. The matrix maps all visible requirements. The unavailable original text remains an evidence gap.

## Starting point

Base commit `e7941b4` plus the uncommitted universal voice implementation on `nikhil/ori-universal-voice`. The earlier run recorded 293 web tests, 65 targeted API and identity tests, and 18 enabled Chromium journeys. Those counts describe the earlier run. The [capability inventory](VOICE_FEATURE_INVENTORY.md) lists the six application sections, conditional controls and reviewed exclusions.

| Follow-up / original phase | Objective | Starting implementation and evidence | Gap and required improvement | Starting status |
| --- | --- | --- | --- | --- |
| 1 / 0–1 | Preserve the branch and verify the requirement scope | Universal branch exists and the local changes are present. The capability inventory and browser suite cover the known surfaces. | Map the follow-up and the available earlier requirements. Obtain the missing original text for any further traceability. | PARTIALLY IMPLEMENTED |
| 2 / 2–6 | Navigate and operate every eligible control | The typed registry and workspace hook cover numbered controls, forms, six tabs, visible record actions, and modal scoping. `universal-voice.spec.ts` verifies navigation, forms and task completion. | Exercise more independent controls. Add verified search, contextual selection and preference support. Distinguish registration counts from executed workflows. | PARTIALLY IMPLEMENTED |
| 3 / 7, 9–10 | Understand paraphrases with a safe routing boundary | `routing.ts`, `locale.ts` and `dialogue.ts` route selected phrases. Optional Groq replies have no executor. Existing routing corpora cover scripted phrases. | Add natural and mixed-language intents. Keep important mutations behind deterministic validation and explicit confirmation. | PARTIALLY IMPLEMENTED |
| 4 / 7 | Resolve live records, fields, pending writes and previous results | The workspace hook tracks rendered record identity, and the dialogue engine retains prior task results and receipt corrections. Chromium verifies task ordinal reads and time corrections. | Connect captured result IDs to opened records and make follow-ups carry the selected identity. Verify mismatches and stale references. | PARTIALLY IMPLEMENTED |
| 5 / product ideas | Plan a day using real tasks and time | Existing workspace APIs expose priorities and due dates. There is no schedule model. | Ask for available time and estimates. Use reminders as existing time points. Preview and edit a deterministic schedule, with explicit save. | MISSING |
| 6 / product ideas | Recover from unfinished work | Existing task status and due date are available. | Recommend feasible follow-up using actual overdue records. Require approval before a deadline edit. | MISSING |
| 7 / 6, product ideas | Search across owner records and show references | Document RAG and citations work in text chat. Voice read requests search one collection at a time. | Add cross-collection owner-scoped search, references and opening. Distinguish document metadata from full-text retrieval. | PARTIALLY IMPLEMENTED |
| 8 / product ideas | Create and manage safe voice shortcuts | The existing workspace plan uses a fixed set of operations, confirmations and receipts. | Add a shortcut editor with bounded allowed operations, safe names, enable/disable, preview and test. Define persistence scope. | MISSING |
| 9 / product ideas | Explain and replay previous operations safely | The voice transcript has local responses and a limited completion toggle undo. Chromium covers its inverse action. | Add an activity timeline, distinguish submitted operations from verified responses, and preserve fresh confirmation when replaying a write. | PARTIALLY IMPLEMENTED |
| 10 / product ideas | Morning and evening summary from actual records | Direct read summaries are available. There is no briefing view. | Combine task, reminder and goal data. Use defensible temporal evidence for completed work. | MISSING |
| 11 / 8 | Plan mixed operations and handle partial failure | `workspace-plan.ts` previews up to four creation and navigation steps with receipt-based retries. Chromium tests a task and a reminder 30 minutes before it. | Add supported dependencies, editable previews, clear limitations for recurrence and safe recovery. | PARTIALLY IMPLEMENTED |
| 12 / 9 | Accept natural Hindi, Telugu, Hinglish and mixed requests | Existing normalization and synthetic fixture suites cover targeted forms. | Measure broader typed prompts separately from physical speech recognition. Preserve dictated names and dates. | PARTIALLY IMPLEMENTED |
| 13 / Hallmark | Extend the design across seven requested widths | Shared light palette and core app shell passed previous Hallmark required checks. | Integrate new panels and theme preferences, then run actual viewport and preservation checks. | PARTIALLY IMPLEMENTED |
| 14 / 10 | Verify live provider and physical microphone | Earlier free-plan tests exercised Groq on synthetic speech and model prompts. Chromium exercises simulated capture. | Repeat only a bounded approved free-plan check. Keep physical hardware verification separate. | PARTIALLY IMPLEMENTED |
| 15 / product quality | Measure startup, voice timing, latency, memory and cost | Existing voice diagnostics and performance Playwright scenarios can measure scripted timings. | Collect a branch-specific baseline and final sample under comparable conditions. Separate browser callbacks from audible speech. | PARTIALLY IMPLEMENTED |
| 16 / verification | Keep at least 250 frozen independent evaluation requests | Earlier corpora exist in `tests/evals/voice`. | Freeze a fresh corpus before product changes, run the same cases before and after, and disclose metric denominators. | MISSING |
| 17 / verification | Verify both feature configurations and release readiness | Existing API, identity, contract and browser suites are available. | Run applicable Windows-native checks and record test outcomes and blockers. | PARTIALLY IMPLEMENTED |
| Across phases / safety | Preserve file chooser, authentication and protected gestures | Browser and security restrictions are separate registry classifications. | Retain identity-provider-owned sign-in and direct opt-in to capture or provider sharing. | INTENTIONALLY EXCLUDED |
| Across phases / architecture | Execute only validated, authorized operations | Server determines ownership and uses an existing receipt lock for voice creations. | Preserve the boundary for new workflows. Model text remains inert advice. | FULLY IMPLEMENTED for the existing receipt boundary |

## After this work

| Phase | Integrated evidence | Completion status |
| --- | --- | --- |
| 1 | Visible original requirements and all 17 follow-up phases traced here. The separate 27-phase source remains unavailable. | PARTIALLY IMPLEMENTED |
| 2 | Six-tab browsing, real controls, forms and theme tested. Static registry has 74 eligible IDs. Individual execution coverage is reported separately. | PARTIALLY IMPLEMENTED |
| 3 | Frozen text routing comparison and natural paraphrases. Groq replies cannot execute commands. Generalization beyond authored cases remains open. | PARTIALLY IMPLEMENTED |
| 4 | Browser verifies captured task and note IDs, corrections, and result opening. Optional PATCH revision prevents stale task and goal writes. Opened display state and previous results are session-scoped. | PARTIALLY IMPLEMENTED |
| 5 | Explicit time and duration inputs constrain blocks. Browser confirms save as a note. Calendar and non-reminder commitments remain outside this release. | PARTIALLY IMPLEMENTED |
| 6 | Overdue, priority, and timing warnings use actual records. Any requested reschedule uses a selected edit and confirmation. Broader recovery recommendations require more evidence. | PARTIALLY IMPLEMENTED |
| 7 | Owner-scoped search, extractive note excerpts and stable references. Existing document RAG remains separate from the metadata search. | PARTIALLY IMPLEMENTED |
| 8 | Session shortcut creation, testing and execution verified in Chromium. Editor also supports updating, disabling and deleting. Cross-session storage remains open. | PARTIALLY IMPLEMENTED |
| 9 | Session timeline, safe replay of an eligible read or creation draft, exact prior status restoration, and stale edit protection. Some UI handlers report submission until the workspace verifies the result. | PARTIALLY IMPLEMENTED |
| 10 | Morning and evening summaries use owner data. Today-only completions and missed external calendar appointments require additional authoritative data. | PARTIALLY IMPLEMENTED |
| 11 | Browser verifies dependent goal tasks, and native tests verify owner validation and receipt replay. Finite reminder runs use individual receipts. Arbitrary conditional or bulk workflows remain outside the approved plan grammar. | PARTIALLY IMPLEMENTED |
| 12 | Six language groups exercised with prior and new typed corpora. The live structured Telugu-English provider smoke passed. Physical multilingual input requires device testing. | PARTIALLY IMPLEMENTED |
| 13 | Light/dark layout checks at seven widths and Hallmark browser/preservation checks. Existing visual screen scope and advisory findings are in the delivery report. | FULLY IMPLEMENTED for audited surfaces |
| 14 | Live Groq synthetic transcription and reasoning passed. Browser simulation exercises the six-turn cap and interruption. Physical speech and echo performance remain open. | PARTIALLY IMPLEMENTED |
| 15 | Measured cold load, panel startup, CPU and network conditions, offline recovery, heap, script transfer, simulated speech and provider first delta. Physical audio and a paired pre-change bundle delta remain unverified. | PARTIALLY IMPLEMENTED |
| 16 | 260 frozen authored cases, with 250 scored in the text router and ten requiring runtime verification. The experiment does not establish open-world or physical-speech accuracy. | PARTIALLY IMPLEMENTED |
| 17 | Native Python, web, both Chromium feature configurations, loopback identity, browser diagnostics, build, dependency and contract verification completed. | FULLY IMPLEMENTED for the recorded automated scope |

See [startup, demonstration and verification](ORI_VOICE_DELIVERY.md) for the complete branch evidence.
