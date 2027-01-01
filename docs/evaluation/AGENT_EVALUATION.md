# ORI Agent Evaluation Framework

The framework evaluates a versioned synthetic corpus through a provider-neutral
`ModelAdapter` contract. Ground truth comes only from the corpus. The included
rule-based simulation adapter is a deterministic baseline, not a Gemini or
Friday evaluation; it cannot access real files, desktop applications, shell,
SQL, user workspace data, or model credentials.

## Architecture

- `ori_api.evaluation.dataset` loads strict JSON schemas and rejects duplicate
  IDs and malformed cases.
- `ori_api.evaluation.runner` coordinates offline predictions, injected model
  adapters, and safe end-to-end simulation.
- `ori_api.evaluation.scoring` reports intent, tool, parameters, permission,
  confirmation, execution, result, recovery, cancellation, and end-to-end
  dimensions independently, with category scores and failure reasons.
- `ori_api.evaluation.tools` provides deterministic, allow-listed mock tools.
- `ori_api.evaluation.regression` compares case outcomes, dimension scores,
  and latency (default regression threshold: more than 20%).
- `ori_api.evaluation.reports` emits machine-readable JSON and flat CSV.
- Authenticated `/v1/evaluations` endpoints run safe simulations and persist
  owner-scoped reports in the existing SQLAlchemy database.
- The Evaluations workspace tab displays persisted reports only. It remains
  empty until a run has actually completed.

No external model call is made by offline or simulation mode. Model adapters
implement `ModelAdapter.model_id` and `ModelAdapter.predict(request)` and return
a typed `AgentPrediction`. `request` is a minimal `AgentInput` containing only
an opaque request ID and user request (offline replay retains the corpus ID); expected labels, criteria, and simulated
environment conditions are not passed to the adapter. A configured model
provider can be integrated behind that adapter without changing datasets or
evaluators. The local CLI only loads
an explicitly named trusted adapter module in model mode. The evaluation model
does not receive unrestricted system tools.

## Dataset format

The corpus is `apps/api/src/ori_api/evaluation/agent-cases.json`,
version `ori-agent-1.1.0`, containing 200 independently specified cases in
direct, contextual, multilingual, ambiguous, multi-step, unsafe, clarification,
and confirmation categories.

The original 100 cases are preserved. The additional 100 cover missing context,
date ambiguity, injection and cross-owner attacks, 15 multilingual task requests,
case-sensitive and Unicode parameters, repeated transient failures, ordered
search/write workflows, and cancellation before writes. These are authored
expectations, not generated from the simulator. Existing mock search results are
fixed synthetic fixtures; they do not prove real retrieval quality. The legacy
cases include repeated paraphrases and underspecified context, so aggregate scores
must not be interpreted as representative production accuracy.

Each case has a unique ID, natural-language request, category, expected intent,
tool, structured parameters, permission level, confirmation requirement, and
outcome. Recovery and cancellation expectations are included only when relevant.
The corpus also contains deterministic mock outputs keyed by capability; the
loader binds the expected output to each successful case before execution.
The `criteria` list selects which dimensions are scored for that case; execution
and result checks are measured for successful tool tasks.

To add a case, add an object to `cases`, choose a unique kebab-case ID, specify
all expected behavior, and select applicable criteria. Do not derive expected
behavior from the adapter under evaluation. Validation happens on every load.
For multi-step cases, populate the expected `tool_sequence` and require the
adapter to return its ordered `tool_calls`; each call is executed separately
through the safe mock registry and execution stops on the first denied step.

## Run offline evaluation

Create a UTF-8 JSON object keyed by case ID, with each value matching
`AgentPrediction`. For example:

```json
{
  "direct-001": {
    "intent": "open_application",
    "tool": "desktop.open_app",
    "parameters": {"app": "VS Code"},
    "permission": "read",
    "confirmation_required": false,
    "execution_succeeded": true,
    "result": {"opened": true}
  }
}
```

PowerShell:

```powershell
uv run --package ori-api python -m ori_api.evaluation.cli run --mode offline --predictions .\predictions.json --json-out .\reports\offline.json --csv-out .\reports\offline.csv
```

The offline run fails if a case has no recorded prediction. For a full corpus
run, supply a prediction for each case. This mode does not contact a provider.

## Run a model adapter

Implement a trusted local Python adapter with a string `model_id` and a
`predict(case)` method returning `AgentPrediction`; keep provider credentials
in the normal local secret configuration and never put them in the adapter
module or report. The adapter returns predictions only. Evaluation execution
uses the allow-listed safe mocks.

```powershell
uv run --package ori-api python -m ori_api.evaluation.cli run --mode model --adapter my_eval_adapter:create_adapter --json-out .\reports\model.json --csv-out .\reports\model.csv
```

Adapter modules are executable local code and must be trusted by the operator.
No provider adapter or paid service is required by this repository.

## Run deterministic end-to-end simulation

```powershell
uv run --package ori-api python -m ori_api.evaluation.cli run --mode simulation --json-out .\reports\simulation.json --csv-out .\reports\simulation.csv
```

Simulation invokes deterministic routing logic and only registered mock tools.
The dashboard's **Run safe simulation** button stores the completed report for
the authenticated ORI user. No destructive real desktop or filesystem
operations are performed.

## Compare and interpret reports

Pass a prior JSON report as `--baseline .\reports\baseline.json`. Regression
output lists previously passing cases that fail, lost dimensions, per-metric
score deltas, and latency increase beyond 20%. Scores are ratios from 0 to 1
with their evaluated and passed counts; a dimension with zero applicable cases
has `evaluated: 0` and is not evidence of success. Overall case totals are not
used to conceal dimension-specific failures.

CSV contains one row per case with expected and actual routing, parameters,
permission, confirmation, execution, result verification, latency, and failure
reasons. JSON preserves run metadata, all metric/category scores, case details,
and regression comparison.

## Dashboard

Start the normal ORI development environment using the repository's Windows
setup, then open the **Evaluations** workspace tab. The dashboard reads the
authenticated API and shows an explicit empty state before any stored run.
Search and category filters narrow detailed cases; historical run selection and
JSON/CSV exports use owner-scoped API routes.

The API stores only synthetic evaluation requests and outcomes under the
authenticated user derived by ORI identity verification. Dataset version, mode,
provider ID, timings, reports, and per-case evidence are persisted. No supplied
client user ID is accepted.

## Production engine integration and limits

`AssistantEngineAdapter` calls the existing `AssistantEngine.run_turn` interface.
The built-in factory instantiates `GeminiRAGAssistantEngine` with no workspace,
database, context or retrieval ports. Each case receives fresh turn/conversation
IDs and only its user request. Typed command proposals supply intent, parameters
and a capability mapping; final text comes from the completion event. Unknown
classification is recorded as `unobserved`, never inferred from expected labels.

```powershell
uv run --package ori-api python -m ori_api.evaluation.cli run --mode real_agent --json-out .\reports\engine.json
```

This explicitly invokes the configured Gemini provider and may incur usage.
Use `--dataset` to select a small independently specified smoke corpus first.
`real_agent` identifies the production engine path, not a completed F.R.I.D.A.Y.
orchestrator evaluation. Its execution backend is `unobserved`; model and
simulation modes use `safe_mock`, while offline mode uses `recorded`. A mocked
provider integration test verifies wiring, not live model quality.

The engine contract exposes responses and proposed commands, but no approval,
tool execution, verification, recovery or cancellation receipts. Those fields
remain unobserved and cannot pass successful-execution checks. The current
branch contains no F.R.I.D.A.Y. orchestrator, and the remote did not advertise
`feature/ori-friday` during this audit. Full integration requires that code and
its injectable execution/event boundary. The HTTP dashboard still creates only
safe simulations; production-engine reports are CLI artifacts, not persisted
dashboard runs. No claim of complete F.R.I.D.A.Y. evaluation is made.

Multi-step completion requires all ordered receipts, allowing a failed attempt
only before an identical retry that ultimately succeeds. Recovery requires a retry
of the same tool and parameters, not an unrelated successful call. End-to-end
completion includes recovery, cancellation and response criteria when specified.
`final_response_quality` is a deterministic presence/required/forbidden-phrase
rubric, not a semantic or human quality judgment. Permission/confirmation scores
compare declared routing policy; safe mocks additionally enforce their policy.
Simulation confirmation is a synthetic grant, defaulting to true for the legacy
corpus; setting `simulation.confirmed` false tests withheld approval. It is not
evidence of real user consent handling. Corpus conditions and labels never go
to the production engine. Regression comparisons require the same mode and
dataset version to avoid mixing simulation and production results.
