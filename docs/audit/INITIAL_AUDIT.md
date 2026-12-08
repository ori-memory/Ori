# ORI release baseline

Upstream `master` at `4c7b443a33851c4137d5b35a9278bb7e1ab1ad24` includes PR #21. Conversation management, ingestion, citations, Gemini, tasks, goals, notes and reminders are inherited. The table records source inspection at that commit. Runtime and provider claims require separate evidence.

| ID | Severity | File and evidence | Root cause and impact | Resolution and required regression | Baseline status |
| --- | --- | --- | --- | --- | --- |
| D1 | P1 | `apps/web/src/components/chat-workspace.tsx`, stream error callback | A transient disconnect closes the source and drops the in-flight view. | Replay from the accepted cursor, bound retries and reconcile persisted history. Disconnect mid-delta. | Source-confirmed |
| D2 | P1 | Same component, asynchronous send and navigation handlers | Pending work can outlive its selected conversation. | Bind requests and streams to a selection generation. Resolve A after selecting B. | Source-confirmed, timing test pending |
| D3 | P1 | `apps/web/src/lib/api.ts`, parseStreamEvent | Type assertion accepts incomplete payloads. | Validate the published envelope and event-specific fields. Test malformed and mismatched event IDs. | Source-confirmed |
| D4 | P1 | Same file, requestJson | Parsing JSON before checking status loses HTTP status for empty and HTML responses. Network failures also escape the error type. | Normalize transport, status and parsing failures. Exercise each through a public client call. | Source-confirmed |
| D5 | P1 | Same file, createTurn | Each invocation creates a new key, including an ambiguous retry. | Retain the key across retries of one logical send. Test lost acknowledgements and distinct sends. | Source-confirmed on client |
| D6 | P1 | `tests/e2e/m0-flow.spec.ts` | The startup assertion expects historical copy. A valid application can fail before the persistence proof. | Assert current workspace readiness and retain persisted user and assistant checks. | Source-confirmed |
| D7 | P0 | `apps/api/src/ori_api/identity.py`, get_identity | All production identities receive HTTP 501. Users cannot sign in. | Verify access tokens and exercise the browser session lifecycle with two subjects. | Source-confirmed |
| D8 | P0 | `apps/api/src/ori_api/main.py`, local upload handler, and `adapters/storage.py` | Handler accepts buffered input and delegates writes without verifying a pending upload grant. | Scope writes, bound bytes and prevent overwrite. Verify owner, expiry and limits. | Source-confirmed |
| D9 | P1 | `apps/api/src/ori_api/services/document.py`, complete_document_upload and process_document_job | Work is scheduled in the API process after commit. A restart can strand a queued document. Final writes lack a current claim check. | Use recoverable claims and conditional atomic completion. Restart workers and delete during processing. | Source-confirmed |
| D10 | P1 | `apps/api/src/ori_api/adapters/retrieval.py`, search | Query uses only vector distance, so exact identifiers have no independent lexical signal. | Retrieve and fuse owner-filtered lexical and semantic candidates. Compare on held-out queries. | Source-confirmed |

Dependency advisories, clean migrations, browser behavior, deployed identity, provider quality, recovery and load thresholds still require execution. This initial inspection grants no release gate.
