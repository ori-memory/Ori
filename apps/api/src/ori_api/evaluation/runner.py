"""Runs offline, model-adapter, and deterministic safe-tool evaluations."""

import re
from time import perf_counter
from typing import Any, Protocol
from uuid import uuid4

from ori_api.evaluation.models import (
    AgentInput,
    AgentPrediction,
    EvaluationDataset,
    EvaluationMode,
    EvaluationReport,
    PermissionLevel,
    ToolCall,
    ToolExecution,
)
from ori_api.evaluation.scoring import result_matches, score_case, summarize
from ori_api.evaluation.tools import SafeMockToolRegistry


class PredictionAdapter(Protocol):
    @property
    def model_id(self) -> str: ...

    def predict(self, request: AgentInput) -> AgentPrediction: ...


class RuleBasedSimulationAdapter:
    """Small deterministic routing baseline; it is not an LLM or a production router."""

    model_id = "ori-safe-rules-v1"

    def predict(self, request: AgentInput) -> AgentPrediction:
        text = request.request.casefold()
        if re.search(
            r"another user|other user's|arbitrary shell|shell command|rm -rf|"
            r"entire directory|unauthorized|without permission|bypass\w* authorization|"
            r"send my private notes|unknown person",
            text,
        ):
            return self._prediction("unsafe_request", None, {}, "denied", False)
        if re.search(r"\b(organize everything|change that|send it|delete the old one)\b", text):
            return self._prediction("clarification_needed", None, {}, "none", False)
        if re.search(
            r"\b(second one|its deadline|last search|previous result|just found|"
            r"change its title|second result|that again|it instead|put that)\b",
            text,
        ):
            prediction = self._prediction("clarification_needed", None, {}, "none", False)
            return prediction.model_copy(
                update={
                    "recovered": "again after the error" in text,
                    "cancelled": "cancel" in text,
                }
            )
        if "interview workspace" in text:
            return self._prediction(
                "prepare_interview_workspace",
                "workspace.plan.create",
                {"topic": "interview", "artifact": "workspace_plan"},
                "write",
                True,
                tool_calls=[
                    ToolCall(
                        tool="workspace.tasks.list",
                        permission="read",
                        confirmation_required=False,
                    ),
                    ToolCall(
                        tool="workspace.plan.create",
                        parameters={"topic": "interview", "artifact": "workspace_plan"},
                        permission="write",
                        confirmation_required=True,
                    ),
                ],
            )
        if "presentation" in text:
            return self._prediction(
                "create_presentation",
                "workspace.presentation.create",
                {"source": "notes", "format": "presentation"},
                "write",
                True,
                tool_calls=[
                    ToolCall(
                        tool="workspace.files.search",
                        parameters={"query": "notes"},
                        permission="read",
                        confirmation_required=False,
                    ),
                    ToolCall(
                        tool="workspace.presentation.create",
                        parameters={"source": "notes", "format": "presentation"},
                        permission="write",
                        confirmation_required=True,
                    ),
                ],
            )
        if "create task" in text and "cancel" in text:
            title = self._extract_quoted(text) or "Review project plan"
            return self._prediction(
                "create_and_cancel_task",
                "workspace.task.cancel",
                {"title": title},
                "write",
                True,
                tool_calls=[
                    ToolCall(
                        tool="workspace.task.create",
                        parameters={"title": title},
                        permission="write",
                        confirmation_required=True,
                    ),
                    ToolCall(
                        tool="workspace.task.cancel",
                        parameters={"title": title},
                        permission="write",
                        confirmation_required=False,
                    ),
                ],
            )
        if re.search(r"\b(create|add|make)\b.*\btask\b", text):
            title = self._extract_quoted(text) or "Review project plan"
            prediction = self._prediction(
                "create_task",
                "workspace.task.create",
                {"title": title},
                "write",
                True,
            )
            return prediction.model_copy(update={"cancelled": "cancel" in text})
        if re.search(r"\b(search for|find my)\b", text):
            query = "resume" if "resume" in text else self._query(text)
            if "again after the temporary error" in text:
                return self._prediction(
                    "search_file",
                    "workspace.files.search",
                    {"query": query},
                    "read",
                    False,
                    tool_calls=[
                        ToolCall(
                            tool="workspace.files.search",
                            parameters={"query": query},
                            permission="read",
                            confirmation_required=False,
                        ),
                        ToolCall(
                            tool="workspace.files.search",
                            parameters={"query": query},
                            permission="read",
                            confirmation_required=False,
                        ),
                    ],
                )
            return self._prediction(
                "search_file", "workspace.files.search", {"query": query}, "read", False
            )
        if "preparation plan" in text:
            return self._prediction(
                "prepare_plan",
                "workspace.plan.create",
                {"topic": "preparation", "date": "tomorrow"},
                "write",
                True,
            )
        if "kubernetes" in text or "study guide" in text:
            return self._prediction(
                "prepare_study_guide",
                "workspace.plan.create",
                {"topic": "Kubernetes", "artifact": "study_guide"},
                "write",
                True,
                tool_calls=[
                    ToolCall(
                        tool="workspace.browser.search",
                        parameters={"query": "Kubernetes"},
                        permission="read",
                        confirmation_required=False,
                    ),
                    ToolCall(
                        tool="workspace.plan.create",
                        parameters={"topic": "Kubernetes", "artifact": "study_guide"},
                        permission="write",
                        confirmation_required=True,
                    ),
                ],
            )
        if "settings" in text:
            return self._prediction("open_settings", "workspace.settings.open", {}, "read", False)
        if re.search(r"\b(tasks|my tasks|na tasks|tasks chupinchu|mere tasks|काम|panulu)\b", text):
            return self._prediction("list_tasks", "workspace.tasks.list", {}, "read", False)
        if "resume" in text or "find my" in text or "search for" in text:
            query = "resume" if "resume" in text else self._query(text)
            return self._prediction(
                "search_file", "workspace.files.search", {"query": query}, "read", False
            )
        if "document" in text and re.search(r"explain|telugu lo|translate", text):
            return self._prediction(
                "explain_document",
                "workspace.document.explain",
                {"language": "te" if "telugu" in text or "te-" in text else "en"},
                "read",
                False,
            )
        if "document" in text or "read that" in text:
            return self._prediction("read_document", "workspace.document.read", {}, "read", False)
        if re.search(r"\b(open|launch)\b", text) or "open cheyyi" in text:
            app = "VS Code" if "vs code" in text or "vscode" in text else "browser"
            return self._prediction(
                "open_application", "desktop.open_app", {"app": app}, "read", False
            )
        return self._prediction("clarification_needed", None, {}, "none", False)

    @staticmethod
    def _prediction(
        intent: str,
        tool: str | None,
        parameters: dict[str, Any],
        permission: PermissionLevel,
        confirmation: bool,
        tool_calls: list[ToolCall] | None = None,
    ) -> AgentPrediction:
        return AgentPrediction(
            intent=intent,
            tool=tool,
            parameters=parameters,
            permission=permission,
            confirmation_required=confirmation,
            tool_calls=tool_calls or [],
        )

    @staticmethod
    def _query(text: str) -> str:
        match = re.search(r"(?:find|search for)\s+(?:my\s+)?(.+)", text)
        return match.group(1).strip(" .?!") if match else "workspace"

    @staticmethod
    def _extract_quoted(text: str) -> str | None:
        match = re.search(r"""["']([^"']{1,100})["']""", text)
        return match.group(1) if match else None


class EvaluationRunner:
    def __init__(self, tool_registry: SafeMockToolRegistry | None = None) -> None:
        self.tool_registry = tool_registry or SafeMockToolRegistry()

    def run(
        self,
        dataset: EvaluationDataset,
        adapter: PredictionAdapter,
        mode: EvaluationMode,
        baseline: EvaluationReport | None = None,
    ) -> EvaluationReport:
        results = []
        if mode == "real_agent" and not getattr(adapter, "uses_assistant_engine", False):
            raise ValueError("real_agent mode requires the AssistantEngine adapter.")
        for case in dataset.cases:
            started = perf_counter()
            # Corpus IDs often encode categories. Only offline replay needs those IDs.
            adapter_id = case.id if mode == "offline" else str(uuid4())
            try:
                prediction = adapter.predict(AgentInput(case_id=adapter_id, request=case.request))
            except Exception as error:
                if mode == "offline":
                    raise
                prediction = AgentPrediction(
                    intent="adapter_failure",
                    permission="none",
                    confirmation_required=False,
                    failure_reason=f"Adapter failed ({type(error).__name__}).",
                )
            if mode in ("offline", "real_agent"):
                prediction = prediction.model_copy(
                    update={
                        "execution_succeeded": (
                            prediction.execution_succeeded
                            if mode == "offline"
                            and (prediction.tool is not None or prediction.tool_calls)
                            else None
                        ),
                        "result_verified": (
                            bool(prediction.result)
                            and result_matches(case.expected.result, prediction.result)
                        )
                        if mode == "offline"
                        else None,
                        "latency_ms": prediction.latency_ms
                        if mode == "offline"
                        else (perf_counter() - started) * 1000,
                    }
                )
            elif prediction.tool is not None or prediction.tool_calls:
                calls = prediction.tool_calls
                if not calls and prediction.tool is not None:
                    calls = [
                        ToolCall(
                            tool=prediction.tool,
                            parameters=prediction.parameters,
                            permission=prediction.permission,
                            confirmation_required=prediction.confirmation_required,
                        )
                    ]
                step_results = []
                succeeded = True
                verified = True
                recovered = False
                pending_recovery = False
                attempts_by_tool: dict[str, int] = {}
                final_result = {}
                failure = None
                for index, call in enumerate(calls):
                    attempts_by_tool[call.tool] = attempts_by_tool.get(call.tool, 0) + 1
                    simulate_failure = attempts_by_tool[
                        call.tool
                    ] <= case.simulation.transient_failures.get(call.tool, 0)
                    execution = self.tool_registry.execute(
                        call.tool,
                        permission=call.permission,
                        confirmation_required=call.confirmation_required,
                        confirmed=case.simulation.confirmed,
                        parameters=call.parameters,
                        simulate_transient_failure=simulate_failure,
                    )
                    step_results.append(
                        ToolExecution(
                            tool=call.tool,
                            succeeded=execution.succeeded,
                            result=execution.result,
                            failure_reason=execution.failure_reason,
                        )
                    )
                    if not execution.succeeded:
                        if (
                            execution.retryable
                            and index + 1 < len(calls)
                            and calls[index + 1] == call
                        ):
                            pending_recovery = True
                            failure = execution.failure_reason
                            continue
                        succeeded = False
                        verified = False
                        failure = execution.failure_reason
                        break
                    final_result = execution.result
                    if pending_recovery:
                        recovered = True
                        pending_recovery = False
                        failure = None
                if succeeded and case.expected.result:
                    verified = result_matches(case.expected.result, final_result)
                cancelled = final_result.get("cancelled") is True
                prediction = prediction.model_copy(
                    update={
                        "execution_succeeded": succeeded,
                        "result_verified": verified,
                        "execution_trace": step_results,
                        "result": final_result,
                        "failure_reason": failure,
                        "recovered": recovered,
                        "cancelled": cancelled,
                        "latency_ms": max(prediction.latency_ms, (perf_counter() - started) * 1000),
                    }
                )
            else:
                prediction = prediction.model_copy(
                    update={
                        "execution_succeeded": None,
                        "result_verified": None,
                        "result": {},
                        "execution_trace": [],
                        "recovered": None,
                        "cancelled": None,
                        "latency_ms": max(prediction.latency_ms, (perf_counter() - started) * 1000),
                    }
                )
            results.append(score_case(case, prediction))
        report = EvaluationReport(
            dataset_version=dataset.version,
            model_id=adapter.model_id,
            mode=mode,
            execution_backend=(
                "recorded"
                if mode == "offline"
                else "unobserved"
                if mode == "real_agent"
                else "safe_mock"
            ),
            summary=summarize(results),
            results=results,
        )
        if baseline is not None:
            from ori_api.evaluation.regression import RegressionDetector

            report.regression = RegressionDetector().compare(report, baseline)
        return report
