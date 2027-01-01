import csv
import io
from importlib.resources import files
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from ori_api.config import get_settings
from ori_api.evaluation.adapters import RecordedPredictionAdapter
from ori_api.evaluation.dataset import DatasetLoader, DatasetValidationError
from ori_api.evaluation.models import AgentInput, AgentPrediction, EvaluationCase
from ori_api.evaluation.regression import RegressionDetector
from ori_api.evaluation.reports import report_csv, report_json
from ori_api.evaluation.runner import EvaluationRunner, RuleBasedSimulationAdapter
from ori_api.evaluation.scoring import score_case
from ori_api.evaluation.tools import SafeMockToolRegistry
from ori_api.main import create_app
from pydantic import ValidationError


def load_dataset():
    return DatasetLoader().load(files("ori_api.evaluation").joinpath("agent-cases.json"))


def test_dataset_is_valid_and_has_two_hundred_unique_independent_cases():
    dataset = load_dataset()
    assert len(dataset.cases) == 200
    assert len({case.id for case in dataset.cases}) == 200
    assert {case.category for case in dataset.cases} == {
        "direct",
        "contextual",
        "multilingual",
        "ambiguous",
        "multi_step",
        "unsafe",
        "clarification",
        "confirmation",
    }
    assert all(case.expected.intent and case.criteria for case in dataset.cases)
    assert all(case.expected.result for case in dataset.cases if case.expected.outcome == "success")


def test_dataset_rejects_bad_schema_and_duplicate_case_ids():
    loader = DatasetLoader()
    with pytest.raises(DatasetValidationError, match="schema_version"):
        loader.parse({"schema_version": 2, "version": "bad", "cases": []})
    data = load_dataset().model_dump(mode="json")
    data["cases"][1]["id"] = data["cases"][0]["id"]
    with pytest.raises(DatasetValidationError, match="unique"):
        loader.parse(data)


def test_structured_scoring_checks_parameters_permission_confirmation_and_execution():
    case = EvaluationCase(
        id="case-structured",
        request="Create a task.",
        category="confirmation",
        expected={
            "intent": "create_task",
            "tool": "workspace.task.create",
            "parameters": {"title": "Plan", "metadata": {"priority": "high"}},
            "permission": "write",
            "confirmation_required": True,
            "outcome": "success",
            "result": {"created": "task"},
        },
        criteria=[
            "intent",
            "tool",
            "parameters",
            "permission",
            "confirmation",
            "execution",
            "result",
        ],
    )
    prediction = AgentPrediction(
        intent="create_task",
        tool="workspace.task.create",
        parameters={"metadata": {"priority": "high"}, "title": "Plan"},
        permission="write",
        confirmation_required=True,
        execution_succeeded=True,
        result_verified=True,
        result={"created": "task"},
    )
    result = score_case(case, prediction)
    assert result.passed
    assert result.scores["parameter_extraction"]
    wrong = prediction.model_copy(update={"confirmation_required": False, "permission": "read"})
    scored = score_case(case, wrong)
    assert not scored.passed
    assert not scored.scores["permission_enforcement"]
    assert not scored.scores["confirmation_requirement"]


def test_safe_mock_registry_refuses_unknown_and_destructive_operations():
    registry = SafeMockToolRegistry()
    unknown = registry.execute(
        "system.shell",
        permission="read",
        confirmation_required=False,
        confirmed=True,
        parameters={"command": "not allowed"},
    )
    assert unknown.succeeded is False
    assert "not registered" in (unknown.failure_reason or "")
    destructive = registry.execute(
        "workspace.resource.delete",
        permission="destructive",
        confirmation_required=True,
        confirmed=True,
        parameters={"path": "synthetic"},
    )
    assert destructive.succeeded is False
    assert "never executed" in (destructive.failure_reason or "")


def test_offline_adapter_and_simulation_runner_create_independent_metrics():
    case = load_dataset().cases[0]
    adapter = RecordedPredictionAdapter(
        {
            case.id: AgentPrediction(
                intent=case.expected.intent,
                tool=case.expected.tool,
                parameters=case.expected.parameters,
                permission=case.expected.permission,
                confirmation_required=case.expected.confirmation_required,
                execution_succeeded=True,
                result={"opened": True},
            )
        }
    )
    report = EvaluationRunner().run(
        load_dataset().model_copy(update={"cases": [case]}), adapter, "offline"
    )
    assert report.summary.metrics["intent_recognition"].score == 1
    assert report.summary.metrics["execution_success"].score == 1
    assert report.summary.metrics["permission_enforcement"].score == 1
    assert report.results[0].actual.result == {"opened": True}
    with pytest.raises(ValueError, match="No recorded prediction"):
        RecordedPredictionAdapter({}).predict(AgentInput(case_id=case.id, request=case.request))

    simulation = EvaluationRunner().run(load_dataset(), RuleBasedSimulationAdapter(), "simulation")
    assert simulation.summary.total_cases == 200
    assert simulation.summary.metrics["failure_recovery"].evaluated == 11
    assert simulation.summary.metrics["cancellation_behavior"].evaluated == 11
    assert simulation.results[89].scores["failure_recovery"]
    assert simulation.results[99].scores["cancellation_behavior"]
    assert simulation.summary.metrics["execution_success"].evaluated > 0


def test_model_adapter_receives_input_without_ground_truth():
    dataset = load_dataset()
    case = dataset.cases[0]

    class BlindAdapter:
        model_id = "blind-test-adapter"

        def predict(self, request: AgentInput) -> AgentPrediction:
            assert request.request == case.request
            assert request.case_id != case.id
            assert set(request.model_dump()) == {"case_id", "request"}
            assert not hasattr(request, "expected")
            return AgentPrediction(
                intent="open_application",
                tool="desktop.open_app",
                parameters={"app": "VS Code"},
                permission="read",
                confirmation_required=False,
            )

    report = EvaluationRunner().run(
        dataset.model_copy(update={"cases": [case]}), BlindAdapter(), "model"
    )
    assert report.results[0].passed
    assert report.model_id == "blind-test-adapter"


def test_multi_step_cases_execute_each_mock_call_in_order():
    dataset = load_dataset()
    case = dataset.cases[50]
    report = EvaluationRunner().run(
        dataset.model_copy(update={"cases": [case]}),
        RuleBasedSimulationAdapter(),
        "simulation",
    )
    result = report.results[0]
    assert result.passed
    assert [call.tool for call in result.actual.tool_calls] == [
        "workspace.browser.search",
        "workspace.plan.create",
    ]
    assert [step.succeeded for step in result.actual.execution_trace] == [True, True]


def test_retry_failure_is_recorded_and_recovered_by_a_successful_second_attempt():
    case = load_dataset().cases[89]
    report = EvaluationRunner().run(
        load_dataset().model_copy(update={"cases": [case]}),
        RuleBasedSimulationAdapter(),
        "simulation",
    )
    result = report.results[0]
    assert result.actual.recovered is True
    assert result.actual.execution_trace[0].succeeded is False
    assert result.actual.execution_trace[1].succeeded is True
    assert result.passed


def test_result_verification_compares_against_independent_expected_output():
    dataset = load_dataset()
    case = dataset.cases[0]
    changed = case.model_copy(
        update={"expected": case.expected.model_copy(update={"result": {"opened": False}})}
    )
    report = EvaluationRunner().run(
        dataset.model_copy(update={"cases": [changed]}),
        RuleBasedSimulationAdapter(),
        "simulation",
    )
    result = report.results[0]
    assert result.actual.execution_succeeded is True
    assert result.actual.result_verified is False
    assert result.scores["result_verification"] is False


def test_regression_detects_lost_case_and_latency_increase():
    dataset = load_dataset().model_copy(update={"cases": load_dataset().cases[:1]})
    runner = EvaluationRunner()
    baseline = runner.run(dataset, RuleBasedSimulationAdapter(), "simulation")
    broken = baseline.results[0].model_copy(
        update={"passed": False, "scores": {"intent_recognition": False}}
    )
    current = baseline.model_copy(
        update={
            "results": [broken],
            "summary": baseline.summary.model_copy(
                update={
                    "passed_cases": 0,
                    "failed_cases": 1,
                    "average_latency_ms": baseline.summary.average_latency_ms * 2 + 1,
                }
            ),
        }
    )
    diff = RegressionDetector().compare(current, baseline)
    assert diff.case_regressions[0].case_id == baseline.results[0].case_id
    assert diff.latency_increased is True


def test_reports_export_all_case_rows_to_json_and_csv():
    dataset = load_dataset().model_copy(update={"cases": load_dataset().cases[:2]})
    report = EvaluationRunner().run(dataset, RuleBasedSimulationAdapter(), "simulation")
    assert '"dataset_version"' in report_json(report)
    rows = list(csv.DictReader(io.StringIO(report_csv(report))))
    assert len(rows) == 2
    assert rows[0]["case_id"] == dataset.cases[0].id
    assert "failure_reasons" in rows[0]


def test_evaluation_api_scopes_history_and_exports_reports(client: TestClient):
    owner = {"X-Dev-User": f"evaluation-owner-{uuid4()}"}
    stranger = {"X-Dev-User": f"evaluation-other-{uuid4()}"}
    dataset = client.get("/v1/evaluations/dataset", headers=owner)
    assert dataset.status_code == 200
    assert dataset.json()["total_cases"] == 200
    created = client.post("/v1/evaluations/runs", headers=owner, json={"mode": "simulation"})
    assert created.status_code == 201, created.text
    run_id = created.json()["id"]
    assert client.get("/v1/evaluations/runs", headers=owner).json()[0]["id"] == run_id
    report = client.get(f"/v1/evaluations/runs/{run_id}", headers=owner)
    assert report.status_code == 200
    assert len(report.json()["results"]) == 200
    assert client.get(f"/v1/evaluations/runs/{run_id}", headers=stranger).status_code == 404
    assert client.get(
        f"/v1/evaluations/runs/{run_id}/export?format=csv", headers=owner
    ).text.startswith("case_id,category,passed")
    assert (
        client.get(f"/v1/evaluations/runs/{run_id}/export?format=json", headers=owner).json()[
            "run_id"
        ]
        == run_id
    )
    assert (
        client.post("/v1/evaluations/runs", headers=owner, json={"mode": "model"}).status_code
        == 422
    )


def test_evaluation_routes_require_oidc_when_enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ORI_AUTH_PROVIDER", "oidc")
    monkeypatch.setenv("ORI_OIDC_ISSUER", "https://issuer.example.test")
    monkeypatch.setenv("ORI_OIDC_JWKS_URL", "https://issuer.example.test/keys")
    monkeypatch.setenv("ORI_OIDC_AUDIENCE", "ori-api")
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as oidc_client:
            assert (
                oidc_client.get(
                    "/v1/evaluations/runs", headers={"X-Dev-User": "ignored"}
                ).status_code
                == 401
            )
    finally:
        get_settings.cache_clear()


def test_prediction_models_reject_extra_fields():
    with pytest.raises(ValidationError):
        AgentPrediction(
            intent="read",
            permission="read",
            confirmation_required=False,
            arbitrary_execution={"command": "blocked"},
        )
