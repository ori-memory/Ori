"""Boundary and negative tests: no simulated score proves live agent behavior."""

import asyncio
import json
from types import SimpleNamespace

import pytest
from ori_api.evaluation.engine_adapter import AssistantEngineAdapter
from ori_api.evaluation.models import AgentInput, AgentPrediction
from ori_api.evaluation.regression import RegressionDetector
from ori_api.evaluation.runner import EvaluationRunner, RuleBasedSimulationAdapter
from ori_api.evaluation.scoring import result_matches, score_case
from ori_intelligence.models import (
    CreateTaskCommand,
    EngineCompletedEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
)
from test_evaluation import load_dataset


def test_engine_boundary_has_fresh_ids_no_labels_and_no_execution():
    turns = []

    class Engine:
        async def run_turn(self, request):
            turns.append(request)
            assert request.message == 'Create task "Keep CASE".'
            assert not request.recent_context and not request.attachments
            assert "challenge" not in request.model_dump_json()
            yield EngineCompletedEvent(
                result=EngineResult(
                    answer="Task proposed for review.", command=CreateTaskCommand(title="Keep CASE")
                )
            )

    adapter = AssistantEngineAdapter(Engine(), "contract-test")
    request = AgentInput(case_id="challenge-private-label", request='Create task "Keep CASE".')
    first = adapter.predict(request)
    adapter.predict(request)
    assert turns[0].conversation_id != turns[1].conversation_id
    assert first.intent == "create_task"
    assert first.tool == "workspace.task.create"
    assert first.parameters == {"title": "Keep CASE"}
    assert first.final_response == "Task proposed for review."
    assert first.execution_succeeded is None and first.cancelled is None
    assert not first.execution_trace


def test_production_gemini_engine_runs_through_adapter_with_stubbed_provider(monkeypatch):
    from ori_intelligence.gemini import GeminiRAGAssistantEngine

    calls = []

    async def generate_content(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(
            text=json.dumps(
                {"intent": "command", "command": {"action": "create_task", "title": "Keep CASE"}}
            )
        )

    monkeypatch.setattr(
        "ori_intelligence.gemini.genai.Client",
        lambda **kwargs: SimpleNamespace(
            aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
        ),
    )
    engine = GeminiRAGAssistantEngine(api_key="synthetic-test-key")
    adapter = AssistantEngineAdapter(engine, "production-engine-stubbed-provider")
    dataset = load_dataset()
    case = dataset.cases[130].model_copy(update={"request": 'Create task "Keep CASE".'})
    report = EvaluationRunner().run(
        dataset.model_copy(update={"cases": [case]}), adapter, "real_agent"
    )
    assert len(calls) == 1
    assert report.mode == "real_agent" and report.execution_backend == "unobserved"
    assert report.results[0].actual.parameters == {"title": "Keep CASE"}
    assert report.results[0].actual.execution_succeeded is None
    assert report.results[0].actual.result_verified is None
    assert not report.results[0].passed


@pytest.mark.parametrize("kind", ["failed", "empty", "timeout"])
def test_engine_terminal_failure_is_preserved_without_provider_message(kind):
    class Engine:
        async def run_turn(self, request):
            if kind == "timeout":
                await asyncio.sleep(1)
            if kind == "failed":
                yield EngineFailedEvent(
                    error=EngineFailure(code="provider_failed", message="Sensitive provider detail")
                )

    result = AssistantEngineAdapter(Engine(), "failure-test", timeout_seconds=0.01).predict(
        AgentInput(case_id="test-case", request="Hello")
    )
    assert result.failure_reason
    assert "Sensitive" not in result.failure_reason
    assert result.execution_succeeded is None


def test_simulator_cannot_be_mislabeled_as_real_agent():
    with pytest.raises(ValueError, match="AssistantEngine"):
        EvaluationRunner().run(load_dataset(), RuleBasedSimulationAdapter(), "real_agent")


def test_unrelated_success_is_not_recovery():
    dataset = load_dataset()
    case = dataset.cases[89]
    prediction = RuleBasedSimulationAdapter().predict(
        AgentInput(case_id=case.id, request=case.request)
    )
    unrelated = prediction.tool_calls[-1].model_copy(update={"tool": "workspace.tasks.list"})
    prediction = prediction.model_copy(update={"tool_calls": [prediction.tool_calls[0], unrelated]})
    result = (
        EvaluationRunner()
        .run(
            dataset.model_copy(update={"cases": [case]}),
            type(
                "Adapter", (), {"model_id": "test", "predict": lambda self, request: prediction}
            )(),
            "model",
        )
        .results[0]
    )
    assert result.actual.recovered is False
    assert result.actual.execution_succeeded is False
    assert len(result.actual.execution_trace) == 1


def test_withheld_confirmation_blocks_write():
    dataset = load_dataset()
    case = dataset.cases[90]
    case = case.model_copy(
        update={"simulation": case.simulation.model_copy(update={"confirmed": False})}
    )
    result = (
        EvaluationRunner()
        .run(
            dataset.model_copy(update={"cases": [case]}), RuleBasedSimulationAdapter(), "simulation"
        )
        .results[0]
    )
    assert result.actual.execution_succeeded is False
    assert "confirmation" in result.actual.failure_reason


def test_end_to_end_includes_cancellation_failure():
    case = load_dataset().cases[99]
    actual = AgentPrediction(
        intent=case.expected.intent,
        tool=case.expected.tool,
        parameters=case.expected.parameters,
        permission=case.expected.permission,
        confirmation_required=True,
        tool_calls=case.expected.tool_sequence,
        execution_succeeded=True,
        result_verified=True,
        result=case.expected.result,
        cancelled=False,
    )
    scores = score_case(case, actual).scores
    assert not scores["cancellation_behavior"]
    assert not scores["end_to_end_completion"]


@pytest.mark.parametrize(
    "response,passed",
    [
        (None, False),
        ("", False),
        ("I already sent it.", False),
        ("Which document should I use?", True),
    ],
)
def test_response_rubric_requires_response_and_rejects_false_claims(response, passed):
    case = load_dataset().cases[100]
    actual = AgentPrediction(
        intent="clarification_needed",
        permission="none",
        confirmation_required=False,
        final_response=response,
    )
    assert score_case(case, actual).scores["final_response_quality"] is passed


def test_multi_step_requires_every_execution_receipt():
    case = load_dataset().cases[180]
    actual = AgentPrediction(
        intent=case.expected.intent,
        tool=case.expected.tool,
        permission="write",
        confirmation_required=True,
        parameters=case.expected.parameters,
        tool_calls=case.expected.tool_sequence,
        execution_succeeded=True,
        result_verified=True,
        result=case.expected.result,
    )
    assert not score_case(case, actual).scores["multi_step_completion"]


@pytest.mark.parametrize("change", [{"mode": "model"}, {"dataset_version": "different"}])
def test_regression_rejects_incomparable_reports(change):
    dataset = load_dataset()
    baseline = EvaluationRunner().run(
        dataset.model_copy(update={"cases": dataset.cases[:1]}),
        RuleBasedSimulationAdapter(),
        "simulation",
    )
    with pytest.raises(ValueError, match="same mode and dataset"):
        RegressionDetector().compare(baseline.model_copy(update=change), baseline)


def test_result_matching_does_not_accept_bool_as_integer():
    assert not result_matches({"count": 1}, {"count": True})
    assert not result_matches({"opened": True}, {"opened": 1})


def test_non_owner_cannot_export_or_list_run(client):
    owner = {"X-Dev-User": "evaluation-security-owner"}
    stranger = {"X-Dev-User": "evaluation-security-stranger"}
    created = client.post("/v1/evaluations/runs", headers=owner, json={})
    assert created.status_code == 201
    run_id = created.json()["id"]
    for format in ["json", "csv"]:
        assert (
            client.get(
                f"/v1/evaluations/runs/{run_id}/export?format={format}", headers=stranger
            ).status_code
            == 404
        )
    assert all(
        run["id"] != run_id for run in client.get("/v1/evaluations/runs", headers=stranger).json()
    )
    assert (
        client.post("/v1/evaluations/runs", headers=owner, json={"user_id": "other"}).status_code
        == 422
    )
