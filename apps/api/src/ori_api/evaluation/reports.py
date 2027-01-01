"""Portable JSON and CSV serialization for evaluation reports."""

import csv
import json
from io import StringIO

from ori_api.evaluation.models import EvaluationReport


def report_json(report: EvaluationReport) -> str:
    return report.model_dump_json(indent=2)


def report_csv(report: EvaluationReport) -> str:
    output = StringIO(newline="")
    fields = [
        "case_id",
        "category",
        "passed",
        "intent_expected",
        "intent_actual",
        "tool_expected",
        "tool_actual",
        "tool_sequence_expected",
        "tool_sequence_actual",
        "parameters_expected",
        "parameters_actual",
        "permission_expected",
        "permission_actual",
        "confirmation_expected",
        "confirmation_actual",
        "execution_succeeded",
        "result_verified",
        "execution_trace",
        "result",
        "latency_ms",
        "failure_reasons",
        "mode",
        "execution_backend",
        "final_response",
        "scores",
    ]
    writer = csv.DictWriter(output, fieldnames=fields)
    writer.writeheader()
    for result in report.results:
        writer.writerow(
            {
                "case_id": result.case_id,
                "category": result.category,
                "passed": result.passed,
                "intent_expected": result.expected.intent,
                "intent_actual": result.actual.intent,
                "tool_expected": result.expected.tool or "",
                "tool_actual": result.actual.tool or "",
                "tool_sequence_expected": json.dumps(
                    [call.model_dump(mode="json") for call in result.expected.tool_sequence],
                    sort_keys=True,
                ),
                "tool_sequence_actual": json.dumps(
                    [call.model_dump(mode="json") for call in result.actual.tool_calls],
                    sort_keys=True,
                ),
                "parameters_expected": json.dumps(result.expected.parameters, sort_keys=True),
                "parameters_actual": json.dumps(result.actual.parameters, sort_keys=True),
                "permission_expected": result.expected.permission,
                "permission_actual": result.actual.permission,
                "confirmation_expected": result.expected.confirmation_required,
                "confirmation_actual": result.actual.confirmation_required,
                "execution_succeeded": result.actual.execution_succeeded,
                "result_verified": result.actual.result_verified,
                "execution_trace": json.dumps(
                    [step.model_dump(mode="json") for step in result.actual.execution_trace],
                    sort_keys=True,
                ),
                "result": json.dumps(result.actual.result, sort_keys=True),
                "latency_ms": result.latency_ms,
                "failure_reasons": " | ".join(result.failure_reasons),
                "mode": report.mode,
                "execution_backend": report.execution_backend,
                "final_response": result.actual.final_response,
                "scores": json.dumps(result.scores, sort_keys=True),
            }
        )
    return output.getvalue()
