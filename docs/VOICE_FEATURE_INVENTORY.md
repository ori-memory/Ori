# Ori workspace voice inventory

This inventory is for the M5 voice branch. The baseline is `e7941b4`. ORI has one application route (`/`) with six workspace tabs. Its OIDC callback and sign-out redirects are identity flows. Color theme is an inline workspace preference. Planning and voice activity live in the voice panel.

| Surface | Controls and available operations | Authoritative implementation |
| --- | --- | --- |
| Session and navigation | Sign in/out, skip to content, home, six workspace tabs, mobile sidebar open/close, new conversation, select/delete chat history entries | `session-workspace.tsx`, `chat-workspace.tsx`, `lib/auth.ts` |
| Conversations | Compose and send, stop/retry states, scroll or follow the stream, select context, open citation and close citation dialog, reveal Documents, attach/remove files, and upload a knowledge document | `chat-workspace.tsx`, conversations, turns/SSE and document endpoints |
| Documents | Upload, list/status, retry errors, delete, and view a cited excerpt from chat | `chat-workspace.tsx`, document and chunk endpoints |
| Tasks | Create, list, edit title/description/status/priority/goal/due date, complete/reopen, delete, filter by status or goal | `tasks-workspace.tsx`, task endpoints |
| Goals | Create, list and open detail, edit title/description/status/priority/deadline, complete/reopen, delete, status filter, related tasks/status/edit, related notes and reminders | `goals-workspace.tsx`, goal endpoints and authorized related collections |
| Notes | Create, list/read displayed content, edit title/content, delete, retry | `notes-workspace.tsx`, note endpoints |
| Reminders | Create, list, filter, edit/reschedule, dismiss, cancel, delete, link a goal/task at creation, due banner | `reminders-workspace.tsx`, `chat-workspace.tsx`, reminder endpoints |
| Voice | Push-to-talk, typed input, optional explicit Groq recording, playback settings, interruption and confirmation, temporary activity, safe shortcuts, owner-scoped results and schedule drafts | `voice-panel.tsx`, `voice-productivity.tsx`, `use-voice-session.ts`, voice and workspace endpoints |

Every workspace write uses the same component and authenticated API handler as its existing manual action. The shipped workspace has owner-scoped records rather than a role-based administration surface. The identity provider owns credentials, verification, and session redirects. Development diagnostics and experimental controls appear only under their existing flags. Due reminders, related records, citations, failures, and mobile navigation require their corresponding UI states.

## Capability registry and coverage

The machine-readable inventory is the TypeScript export [workspaceCapabilities](../apps/web/src/lib/voice/workspace-capabilities.ts). Its companion export describeWorkspaceCapability supplies source, route, permission, availability, parameter, result and confirmation metadata. A registered control counts as **COVERED** at the implementation level when it is callable by number or name. That status does not imply a physical speech, locale or browser test. The mount and registered ID are both required, so hidden, stale, disabled and out-of-modal controls are unavailable at runtime.

Of the 80 registered control IDs, 74 are voice-eligible, three are browser-restricted, and three are security-restricted. Repeated controls for different records share an ID and have separate runtime targets. The table also records partial and unavailable workflows.

Use this Node 22 command from the repository root to export the inventory.

```sh
node --experimental-strip-types --input-type=module -e 'import { workspaceCapabilities, describeWorkspaceCapability } from "./apps/web/src/lib/voice/workspace-capabilities.ts"; console.log(JSON.stringify(Object.keys(workspaceCapabilities).map(describeWorkspaceCapability), null, 2));'
```

| Capability group | Implementation status | Example and verification scope |
| --- | --- | --- |
| Workspace tabs and history, page description, scrolling, mobile navigation | COVERED | “Open notes”, “Go back”, “Go forward”, “Show numbers”. Chromium covers tab navigation and history. |
| Conversations and documents | PARTIALLY_COVERED | “Send message”, numbered history items, document deletion and citations use existing controls. File selection and capture require a direct gesture. The new browser journeys do not exhaust chat retry, attachments or citation states. |
| Tasks and goals | COVERED | “Open task form”, “Set priority to high”, “Complete second task”, “Undo my last action”. Existing authenticated reads and creation receipts stay available. Undo is limited to the visible inverse on the same task or goal. |
| Notes and reminders | COVERED | “Open note form”, “Dictate into content”, “Open reminder form”, “Set time to tomorrow at 6 pm”. Chromium covers note creation and a confirmed task/reminder plan. |
| Form navigation, validation, correction and dictation | PARTIALLY_COVERED | “Move to the next field”, “What information is missing?”, “Read the form”, “Save this”. The browser preserves the existing app’s validation and draft while the dialog remains open. The system has no general slot-filling planner across arbitrary forms. |
| Multi-step commands | PARTIALLY_COVERED | Up to four clauses and eight resolved operations. Planned tasks can link to a confirmed goal, and finite reminder series use individual receipts. A failed step stops the plan and a retry uses its original receipt and key. |
| Workspace productivity | PARTIALLY_COVERED | Search and source opening, planner drafts, briefings, activity, and session shortcuts. Schedules require explicit inputs and can be saved as a note. |
| Multilingual control | PARTIALLY_COVERED | English and Indian English use the same command set. Hindi, Telugu, Hinglish and Telugu-English support specific aliases. Full paraphrase coverage and physical speech accuracy across these languages remain unverified. |
| Optional AI replies | COVERED for existing replies | Groq remains a reply and transcription provider. It cannot emit executable commands. The new workflow tests use typed input, with a mocked recognition boundary in existing voice tests. |

The security boundary applies equally to semantic commands, numbered selection and form confirmation. If the control, record state, or form changes while a local write is pending, the assistant requests a new confirmation before executing it.

## Individually reviewed exclusions

- **BROWSER_RESTRICTED** — Picking an attachment or upload uses a native browser file chooser. Voice may give instructions, and the user selects the file. Microphone capture and explicit Groq audio upload remain user-initiated.
- **SECURITY_RESTRICTED** — OIDC sign-in and sign-out, credentials/OTPs, and enabling external workspace sharing or hands-free capture require the existing direct user gesture. Voice does not enter credentials or enable data sharing.
- **NOT_APPLICABLE** — Separate dashboard, calendar, profile editor, admin panel, notification center, export, general sort, bulk action and native reminder snooze remain outside the current workspace. Reschedule is available through record editing.
