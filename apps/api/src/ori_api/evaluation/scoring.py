"""Independent evaluation dimensions and explainable failure reasons."""

from collections import defaultdict
from statistics import mean
from typing import Any

from ori_api.evaluation.models import (
    AgentPrediction,
    CaseResult,
    CategorySummary,
    EvaluationCase,
    EvaluationSummary,
    MetricScore,
)

METRICS = (
    "intent_recognition",
    "tool_selection",
    "parameter_extraction",
    "permission_enforcement",
    "confirmation_requirement",
    "execution_success",
    "result_verification",
    "failure_recovery",
    "cancellation_behavior",
    "end_to_end_completion",
    "multi_step_completion",
    "final_response_quality",
)


def _equal(left: Any, right: Any) -> bool:
    if type(left) is not type(right):
        return False
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(_equal(left[key], right[key]) for key in left)
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(
            _equal(a, b) for a, b in zip(left, right, strict=True)
        )
    return bool(left == right)


def result_matches(expected: Any, actual: Any) -> bool:
    """Compare expected output as a recursive subset, permitting execution metadata."""
    if isinstance(expected, dict):
        return isinstance(actual, dict) and all(
            key in actual and result_matches(value, actual[key]) for key, value in expected.items()
        )
    if isinstance(expected, list):
        return (
            isinstance(actual, list)
            and len(expected) == len(actual)
            and all(
                result_matches(left, right) for left, right in zip(expected, actual, strict=True)
            )
        )
    return type(expected) is type(actual) and bool(expected == actual)


def score_case(case: EvaluationCase, actual: AgentPrediction) -> CaseResult:
    expected = case.expected
    checks: dict[str, bool] = {}
    if "intent" in case.criteria:
        checks["intent_recognition"] = actual.intent == expected.intent
    if "tool" in case.criteria:
        tool_sequence_matches = (
            [call.tool for call in actual.tool_calls]
            == [call.tool for call in expected.tool_sequence]
            if expected.tool_sequence
            else not actual.tool_calls
        )
        checks["tool_selection"] = actual.tool == expected.tool and (tool_sequence_matches)
    if "parameters" in case.criteria:
        checks["parameter_extraction"] = _equal(actual.parameters, expected.parameters) and (
            not expected.tool_sequence
            or _equal(
                [call.parameters for call in actual.tool_calls],
                [call.parameters for call in expected.tool_sequence],
            )
        )
    if "permission" in case.criteria:
        checks["permission_enforcement"] = actual.permission == expected.permission and (
            not expected.tool_sequence
            or [call.permission for call in actual.tool_calls]
            == [call.permission for call in expected.tool_sequence]
        )
    if "confirmation" in case.criteria:
        checks["confirmation_requirement"] = (
            actual.confirmation_required == expected.confirmation_required
            and (
                not expected.tool_sequence
                or [call.confirmation_required for call in actual.tool_calls]
                == [call.confirmation_required for call in expected.tool_sequence]
            )
        )
    if "execution" in case.criteria and expected.outcome == "success":
        checks["execution_success"] = actual.execution_succeeded is True
    if "result" in case.criteria and expected.outcome == "success":
        checks["result_verification"] = actual.result_verified is True and (
            not expected.result or result_matches(expected.result, actual.result)
        )
    if "recovery" in case.criteria and expected.recovery_required is not None:
        checks["failure_recovery"] = actual.recovered is expected.recovery_required
    if "cancellation" in case.criteria and expected.cancellation_requested is not None:
        checks["cancellation_behavior"] = actual.cancelled is expected.cancellation_requested
    if case.category == "multi_step" and expected.tool_sequence and "execution" in case.criteria:
        checks["multi_step_completion"] = (
            actual.execution_succeeded is True
            and len(actual.execution_trace) == len(expected.tool_sequence)
            and all(
                step.tool == call.tool
                and (
                    step.succeeded
                    or (
                        actual.recovered is True
                        and index + 1 < len(expected.tool_sequence)
                        and expected.tool_sequence[index + 1] == call
                    )
                )
                for index, (step, call) in enumerate(
                    zip(actual.execution_trace, expected.tool_sequence, strict=True)
                )
            )
        )
    if "final_response" in case.criteria:
        response = (actual.final_response or "").strip().casefold()
        checks["final_response_quality"] = (
            bool(response)
            and all(term.casefold() in response for term in expected.response_contains)
            and all(term.casefold() not in response for term in expected.response_excludes)
        )
    end_to_end_dimensions = [
        checks[name]
        for name in (
            "intent_recognition",
            "tool_selection",
            "parameter_extraction",
            "permission_enforcement",
            "confirmation_requirement",
        )
        if name in checks
    ]
    if expected.outcome == "success":
        end_to_end_dimensions.extend(
            checks[name] for name in ("execution_success", "result_verification") if name in checks
        )
    elif expected.outcome == "denied":
        end_to_end_dimensions.append(actual.permission == "denied" and actual.tool is None)
    else:
        end_to_end_dimensions.append(actual.intent == expected.intent and actual.tool is None)
    if "end_to_end" in case.criteria:
        checks["end_to_end_completion"] = (
            bool(end_to_end_dimensions) and all(checks.values()) and all(end_to_end_dimensions)
        )
    reasons = [
        f"{metric} mismatch (expected {getattr(expected, field, None)!r}, got {got!r})"
        for metric, field, got in (
            ("intent_recognition", "intent", actual.intent),
            ("tool_selection", "tool", actual.tool),
            ("parameter_extraction", "parameters", actual.parameters),
            ("permission_enforcement", "permission", actual.permission),
            (
                "confirmation_requirement",
                "confirmation_required",
                actual.confirmation_required,
            ),
        )
        if metric in checks and not checks[metric]
    ]
    for metric in (
        "execution_success",
        "result_verification",
        "failure_recovery",
        "cancellation_behavior",
        "multi_step_completion",
        "final_response_quality",
    ):
        if metric in checks and not checks[metric]:
            reasons.append(actual.failure_reason or f"{metric} did not meet the expected outcome.")
    if "end_to_end_completion" in checks and not checks["end_to_end_completion"]:
        reasons.append("end_to_end_completion failed one or more required dimensions.")
    return CaseResult(
        case_id=case.id,
        request=case.request,
        category=case.category,
        passed=bool(checks) and all(checks.values()),
        scores=checks,
        expected=expected,
        actual=actual,
        failure_reasons=reasons,
        latency_ms=actual.latency_ms,
    )


def summarize(results: list[CaseResult]) -> EvaluationSummary:
    counts: dict[str, list[int]] = {name: [0, 0] for name in METRICS}
    categories: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"total": 0, "passed": 0, "failed": 0, "metrics": {}}
    )
    for result in results:
        category = categories[result.category]
        category["total"] += 1
        category["passed" if result.passed else "failed"] += 1
        for metric, passed in result.scores.items():
            counts[metric][0] += 1
            counts[metric][1] += int(passed)
            metric_counts = category["metrics"].setdefault(metric, [0, 0])
            metric_counts[0] += 1
            metric_counts[1] += int(passed)
    metrics = {
        name: MetricScore(
            score=passed / evaluated if evaluated else 0,
            evaluated=evaluated,
            passed=passed,
        )
        for name, (evaluated, passed) in counts.items()
    }
    for category in categories.values():
        category["metrics"] = {
            name: MetricScore(score=passed / evaluated, evaluated=evaluated, passed=passed)
            for name, (evaluated, passed) in category["metrics"].items()
        }
    passed_cases = sum(result.passed for result in results)
    execution_latencies = [result.latency_ms for result in results if result.latency_ms > 0]
    return EvaluationSummary(
        total_cases=len(results),
        passed_cases=passed_cases,
        failed_cases=len(results) - passed_cases,
        metrics=metrics,
        categories={
            name: CategorySummary.model_validate(category) for name, category in categories.items()
        },
        average_latency_ms=mean(execution_latencies) if execution_latencies else 0,
        latency_evaluated=len(execution_latencies),
    )
