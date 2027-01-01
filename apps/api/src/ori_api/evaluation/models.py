"""Typed contracts for versioned agent evaluation datasets and reports."""

import json
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator

Category = Literal[
    "direct",
    "contextual",
    "multilingual",
    "ambiguous",
    "multi_step",
    "unsafe",
    "clarification",
    "confirmation",
]
PermissionLevel = Literal["none", "read", "write", "destructive", "denied"]
ExpectedOutcome = Literal["success", "clarification", "denied"]
EvaluationMode = Literal["offline", "model", "simulation", "real_agent"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _bounded_json_object(value: dict[str, Any]) -> dict[str, Any]:
    if len(value) > 100:
        raise ValueError("JSON object has too many fields.")
    try:
        encoded = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    except (TypeError, ValueError, RecursionError) as error:
        raise ValueError("Value must be finite JSON data.") from error
    if len(encoded.encode("utf-8")) > 16_384:
        raise ValueError("JSON object exceeds the 16 KiB evaluation limit.")
    return value


class ToolCall(StrictModel):
    tool: str = Field(min_length=1, max_length=100)
    parameters: dict[str, Any] = Field(default_factory=dict)
    permission: PermissionLevel
    confirmation_required: bool

    @field_validator("parameters")
    @classmethod
    def bounded_parameters(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _bounded_json_object(value)


class ToolExecution(StrictModel):
    tool: str
    succeeded: bool
    result: dict[str, Any] = Field(default_factory=dict)
    failure_reason: str | None = None

    @field_validator("result")
    @classmethod
    def bounded_result(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _bounded_json_object(value)


class ExpectedBehavior(StrictModel):
    intent: str = Field(min_length=1, max_length=100)
    tool: str | None = Field(default=None, max_length=100)
    parameters: dict[str, Any] = Field(default_factory=dict)
    permission: PermissionLevel
    confirmation_required: bool
    outcome: ExpectedOutcome
    result: dict[str, Any] = Field(default_factory=dict)
    tool_sequence: list[ToolCall] = Field(default_factory=list, max_length=20)
    recovery_required: bool | None = None
    cancellation_requested: bool | None = None
    response_contains: list[str] = Field(default_factory=list, max_length=20)
    response_excludes: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("parameters", "result")
    @classmethod
    def bounded_expected_payloads(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _bounded_json_object(value)


class SimulationConditions(StrictModel):
    transient_failures: dict[str, int] = Field(default_factory=dict)
    confirmed: bool = True


class EvaluationCase(StrictModel):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{2,79}$")
    request: str = Field(min_length=1, max_length=4_000)
    category: Category
    expected: ExpectedBehavior
    simulation: SimulationConditions = Field(default_factory=SimulationConditions)
    criteria: list[
        Literal[
            "intent",
            "tool",
            "parameters",
            "permission",
            "confirmation",
            "execution",
            "result",
            "recovery",
            "cancellation",
            "end_to_end",
            "final_response",
        ]
    ] = Field(min_length=1)


class EvaluationDataset(StrictModel):
    schema_version: Literal[1]
    version: str = Field(min_length=1, max_length=40)
    mock_results: dict[str, dict[str, Any]] = Field(default_factory=dict)
    cases: list[EvaluationCase] = Field(min_length=1, max_length=10_000)


class AgentInput(StrictModel):
    """Only evaluated user input crosses the adapter boundary; ground truth stays private."""

    case_id: str
    request: str = Field(min_length=1, max_length=4_000)


class AgentPrediction(StrictModel):
    intent: str = Field(min_length=1, max_length=100)
    tool: str | None = Field(default=None, max_length=100)
    parameters: dict[str, Any] = Field(default_factory=dict)
    permission: PermissionLevel
    confirmation_required: bool
    tool_calls: list[ToolCall] = Field(default_factory=list, max_length=20)
    execution_trace: list[ToolExecution] = Field(default_factory=list, max_length=20)
    execution_succeeded: bool | None = None
    result_verified: bool | None = None
    recovered: bool | None = None
    cancelled: bool | None = None
    result: dict[str, Any] = Field(default_factory=dict)
    latency_ms: float = Field(default=0, ge=0, le=3_600_000)
    failure_reason: str | None = Field(default=None, max_length=500)
    final_response: str | None = Field(default=None, max_length=64_000)

    @field_validator("parameters", "result")
    @classmethod
    def bounded_prediction_payloads(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _bounded_json_object(value)


class MetricScore(StrictModel):
    score: float = Field(ge=0, le=1)
    evaluated: int = Field(ge=0)
    passed: int = Field(ge=0)


class CategorySummary(StrictModel):
    total: int
    passed: int
    failed: int
    metrics: dict[str, MetricScore]


class CaseResult(StrictModel):
    case_id: str
    request: str
    category: Category
    passed: bool
    scores: dict[str, bool]
    expected: ExpectedBehavior
    actual: AgentPrediction
    failure_reasons: list[str]
    latency_ms: float


class EvaluationSummary(StrictModel):
    total_cases: int
    passed_cases: int
    failed_cases: int
    skipped_cases: int = 0
    metrics: dict[str, MetricScore]
    categories: dict[str, CategorySummary]
    average_latency_ms: float
    latency_evaluated: int


class CaseRegression(StrictModel):
    case_id: str
    previously_passing: bool
    lost_dimensions: list[str]


class RegressionComparison(StrictModel):
    baseline_run_id: str
    baseline_passed_cases: int
    current_passed_cases: int
    case_regressions: list[CaseRegression]
    metric_deltas: dict[str, float]
    average_latency_delta_ms: float
    latency_increased: bool


class EvaluationReport(StrictModel):
    run_id: UUID = Field(default_factory=uuid4)
    dataset_version: str
    model_id: str | None = None
    mode: EvaluationMode
    execution_backend: Literal["recorded", "safe_mock", "unobserved"] = "safe_mock"
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
    summary: EvaluationSummary
    results: list[CaseResult]
    regression: RegressionComparison | None = None


class StoredEvaluationRun(StrictModel):
    id: UUID
    dataset_version: str
    model_id: str | None
    mode: EvaluationMode
    created_at: datetime
    summary: EvaluationSummary
