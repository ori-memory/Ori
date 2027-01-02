# Friday companion and demonstration

Friday uses the existing Ori API, identity, storage and database. The Windows development API provides the native companion to clients on the same machine. Friday's workspace and cloud tools can run in a hosted deployment.

## Local setup

Add the settings below to your ignored local environment. Select project directories you want Friday to access. Start the API and web app using the existing `ORI_DATABASE_URL`.

```dotenv
FRIDAY_ENABLED=true
FRIDAY_DESKTOP_ENABLED=true
FRIDAY_FILE_OPERATIONS_ENABLED=true
FRIDAY_PROJECT_FOLDERS='{"ori":"C:/path/to/Ori","exports":"C:/path/to/FridayExports"}'
FRIDAY_EXPORT_FOLDER=exports
FRIDAY_BROWSER_ENABLED=true
FRIDAY_BROWSER_AUTOMATION_ENABLED=true
FRIDAY_BROWSER_ORIGINS=https://www.google.com,https://docs.python.org
FRIDAY_BROWSER_SEARCH_URL=https://www.google.com/search?q={query}
```

```powershell
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
pwsh -File scripts/dev.ps1 -WebPort 43200 -ApiPort 43201
```

The browser uses an installed Edge when available. For Chromium on machines without Edge, run `uv run python -m playwright install chromium`. `FRIDAY_APPLICATION_PATHS` accepts a JSON mapping of supported app IDs to local executables. `FRIDAY_EXPORT_FOLDER` is an optional approved project alias. Approved exports there are written with unique names and remain downloadable.

Use **Use local commands** to start without a cloud account. To enable Gemini Live and approved AI research, first verify the Google AI Studio project, selected model and search allowance. [Gemini setup](FRIDAY_SETUP.md) · [Google pricing](https://ai.google.dev/gemini-api/docs/pricing)

## Demonstration

| Try this | Expected evidence |
|---|---|
| `list apps`, then `open VS Code with ori` | Discovery lists supported app IDs. Approving a launch shows the Windows process or launcher result. |
| `open folder ori`, then `read README.md` | The approved folder becomes the current project. The read shows a bounded excerpt. |
| `file find ori \| \| readme` | Friday lists matching files from the selected project. |
| `file organize_preview exports` | Friday previews destination paths. A separate approved plan can create folders and move files. |
| `browser open https://docs.python.org/3/`, then `browser links` | Playwright opens a fresh profile and enumerates links on approved origins. |
| `export pdf Study guide \| Review pod scheduling` | Friday generates a PDF and shows its download. Use `open generated file` after an export was saved to an approved directory. |
| `show my open tasks` | Friday reads the signed-in user's task titles after approval. |
| **Stop everything** or `stop everything` | Friday releases capture, stops playback, cancels queued work, and keeps observed results in the timeline. |

In a verified Live session, try asking Friday to read and summarize the project README, or to make an interview preparation plan from workspace tasks and an approved source. Review the dependencies and disclosures before approving execution. To test screen understanding, choose a browser tab, window, or display, review the local preview, send a snapshot, and ask Friday to explain the visible information.

### Kubernetes interview guide from a spoken command

Use the Windows setup above and the [Live configuration](FRIDAY_SETUP.md). Include `https://kubernetes.io` in `FRIDAY_BROWSER_ORIGINS`, set `FRIDAY_EXPORT_FOLDER` to an existing approved directory alias, and configure `GEMINI_FAST_MODEL` with a model verified on the same Free-tier project. The guide uses one structured Gemini generation request and leaves `FRIDAY_RESEARCH_ENABLED` off. Friday retrieves four fixed official documentation pages through its isolated browser. [Model pricing](https://ai.google.dev/gemini-api/docs/pricing)

Open [ORI](http://127.0.0.1:43200/), then choose **Friday**, **Start Gemini Live**, and **Start microphone**. Allow microphone access. Say “Friday, open VS Code, research Kubernetes interview questions and prepare a PDF study guide.” Select **Stop microphone** after speaking. Check the transcript and review the proposed destinations and disclosure before approving.

The timeline records the VS Code launch, source retrieval, PDF generation and verification, and the Windows file-open result. The outcome contains the exact source links, provider token counts when available, the PDF page count and filename, and a download. Check that the PDF viewer opened the saved file, then listen for Friday's spoken summary. If a required step fails, the workflow stops before executing later steps.

### Follow-ups and application context

Ask Friday to explain a numbered answer, expand the PDF, add up to five questions, translate the guide into Telugu, or reopen it. Friday restores the signed-in owner's latest verified guide after a reconnect when its export alias and file are still available. The proposal names the actual file. Approving an explanation discloses only that answer and its source links. A revision creates a separate verified PDF and leaves the original available. Telugu rendering uses Chromium and an installed Telugu font such as Nirmala UI on Windows.

A request for Kubernetes interview material proposes a PDF with citations. Friday proposes launching VS Code only when the same request explicitly asks to open it. A compound request such as “Generate the guide and explain the second answer” approves a PDF and its numbered explanation together.

For applications, ask Friday to list accessible controls in an approved VS Code, File Explorer, or supported Notepad window. The returned window and control references are used by later activation and focus actions. Friday can open a supported project file in an approved application. Control discovery reads bounded labels and roles. Availability depends on the application and its Windows UI Automation provider. [Microsoft UI Automation](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-controlpatternsoverview)

For coding, select an approved project alias. Friday can list files, read a selected source excerpt, diagnose Python syntax errors, and preview a diff against an exact current excerpt. To allow local tests, set `FRIDAY_TEST_PROJECTS` to the trusted aliases. The recipe is `python -I -m pytest -q --maxfail=1 tests`, using Ori's interpreter and the approved project directory. Test recipes need their dependencies installed. Source review does not apply changes and the model cannot supply a shell command.

### Background research

Set `FRIDAY_BACKGROUND_ENABLED=true`, configure a verified Free-tier Gemini Fast model and approved public HTTPS origins, and apply the current Alembic migrations. Keep the native Ori worker running. Ask Friday to research a question in the background and supply one to four explicit source URLs. After review, the job continues independently of the Live session and appears under **Background jobs**. Reopen Friday to check its status, download the verified PDF, or cancel a queued or running job. The worker checks cancellation during execution and does not retry interrupted Gemini requests. Original research prompts are cleared on terminal status.

The background worker uses the existing PostgreSQL database and the existing API identity. It needs no external queue or additional storage service. A full worker loss leaves a running receipt for recovery to mark interrupted rather than replaying the provider request.

## Boundaries

- Native launch takes supported app IDs and validated project paths. The result records Windows process creation or a successful launcher handoff. Terminal launch accepts only the application ID.
- File actions use relative paths under approved directories. The companion rejects traversal, links, hidden paths, device names, and alternate data streams. Copy, move, create, and export use unused destinations. PDF reads cover up to 10 pages and 8,000 characters.
- The isolated browser supports approved search and navigation, accessible controls, page reads, result links, tabs, history, scrolling, find, fill, and supported downloads. The request policy limits traffic to configured origins and blocks redirects, sockets, form submissions, and non-read HTTP methods.
- Each plan has a six-step limit and a 24-operation session budget. Explicit dependencies govern execution and evidence references. Independent adjacent reads can run together. Writes and launches require same-session approval. Operations that already committed remain effective after cancellation.
- Browser and file results are treated as untrusted evidence in Gemini sessions. The approval preview shows what can be disclosed. The companion uses local infrastructure and the existing workspace authorization boundaries.

## Repeatable acceptance checks

```powershell
uv run pytest -q --durations=8 apps/api/tests/test_friday_companion.py apps/api/tests/test_friday.py
uv run python scripts/verify_friday_companion.py --output "$env:LOCALAPPDATA/OriFridayDemo"
```

Choose a fresh output directory for each run. Add `--launch-notepad` to open the synthetic test document in Notepad. See the [live and physical verification steps](FRIDAY_SETUP.md#verify) for the separate provider smoke. For a microphone run, record the intended and recognized text, playback and interruption for English, Indian English, Hindi, Telugu, Hinglish, and mixed Telugu-English.

## Observed acceptance results

These are the earlier companion checks. See the [Friday handoff](FRIDAY_HANDOFF.md#previous-physical-and-live-evidence)
for the subsequent Live provider, physical microphone, and hosted limits.

| Scenario | Evidence |
|---|---|
| Windows apps and system information | Discovery found Calculator, Chrome, VS Code, Edge, Explorer, Notepad, and Terminal on the test host. Notepad launched with a synthetic file. VS Code launched with the approved Ori workspace argument. CPU, memory, battery, and read-only volume checks ran against Windows. |
| Scoped files and document workflows | Real fixture files were created, read, searched, copied, moved, and renamed. An organization preview left the fixture files in place. Traversal, linked files, hidden credentials, and alternate data stream paths were rejected. A dependent step was skipped after its read failed. |
| Artifact creation and opening | PDF, DOCX, XLSX, PPTX, Markdown, and CSV samples were generated and checked for the requested synthetic text. Windows accepted the open request for the generated PDF. A single file-read and six-export run took 240 ms. |
| Browser actions and live retrieval | The Playwright fixture verified local search, text entry, accessible clicks, result selection, tab switching, reading and downloads. It blocked a form write and rejected an unapproved origin. On live public sites, the companion read the Kubernetes overview in 3,060 ms including browser startup and the Python asyncio reference in 929 ms in the same session. [Kubernetes](https://kubernetes.io/docs/concepts/overview/) · [Python asyncio](https://docs.python.org/3/library/asyncio.html) |
| Workspace and cancellation | Automated checks verified owner-scoped task reads and record creation, progress events based on returned results, a duplicate approval, and emergency stop with a pending proposal. |
| Typed command routing | Eight deterministic examples matched their expected operation. This fixture covers command dispatch, including project launch and local browser selection. |
| Voice and screen | Simulated microphone PCM and Live SDK frames are covered in automated tests. Physical microphone quality, multilingual recognition accuracy, native provider playback, speech-to-audio latency, and live screen interpretation remain pending. |
| Gemini authentication, reasoning, and research cost | The verification environment had no Gemini key or confirmed free-plan project. The live smoke and AI-assisted research remain pending. These checks issued no billable model requests. |

Live research synthesis and six-language spoken acceptance require a verified Gemini project and a physical microphone session. Browser routing in the companion stays within the isolated Playwright profile. Native application interaction is limited to the implemented launches, project and file opening, and system controls. The Windows build observed here is the tested host for native execution.

## Regression results

| Command | Outcome |
|---|---|
| `.venv/Scripts/python.exe -m pytest -q --tb=short packages/intelligence/tests apps/api/tests tests/evals/test_live_friday.py` | 171 passed and the live Gemini test skipped. |
| `pnpm --filter @ori/web test --pool=threads --maxWorkers=1` | 297 passed and one optional test skipped. |
| `pnpm --filter @ori/web exec playwright test --project=chromium` | 51 passed and 3 profile-specific checks skipped. |
| `pnpm --filter @ori/web exec next build --webpack` | Production build passed. The rebuilt command center also passed its four Friday Chromium checks and a separate capture fixture. |
| `.venv/Scripts/python.exe scripts/contracts.py check` | The generated contracts matched the producer schemas. |
| Hallmark app-screen audit | The rendered Friday capture passed with zero required findings at five viewport sizes. The source audit records a waiver for the consent-gated live screen preview. |
