"""Version-to-version regression checks with per-case evidence."""

from ori_api.evaluation.models import CaseRegression, EvaluationReport, RegressionComparison


class RegressionDetector:
    def __init__(self, latency_tolerance: float = 0.2) -> None:
        if latency_tolerance < 0:
            raise ValueError("latency_tolerance must not be negative.")
        self.latency_tolerance = latency_tolerance

    def compare(
        self, current: EvaluationReport, baseline: EvaluationReport
    ) -> RegressionComparison:
        if current.mode != baseline.mode or current.dataset_version != baseline.dataset_version:
            raise ValueError("Regression comparison requires the same mode and dataset version.")
        previous = {result.case_id: result for result in baseline.results}
        current_results = {result.case_id: result for result in current.results}
        regressions = []
        for case_id, previous_result in previous.items():
            if case_id not in current_results:
                continue
            lost_dimensions = [
                name
                for name, passed in previous_result.scores.items()
                if passed and not current_results[case_id].scores.get(name, False)
            ]
            if lost_dimensions:
                regressions.append(
                    CaseRegression(
                        case_id=case_id,
                        previously_passing=previous_result.passed,
                        lost_dimensions=lost_dimensions,
                    )
                )
        metric_deltas = {
            name: round(
                current.summary.metrics[name].score - baseline.summary.metrics[name].score, 6
            )
            for name in current.summary.metrics
            if name in baseline.summary.metrics
        }
        baseline_latency = baseline.summary.average_latency_ms
        current_latency = current.summary.average_latency_ms
        latency_increased = baseline_latency > 0 and current_latency > baseline_latency * (
            1 + self.latency_tolerance
        )
        return RegressionComparison(
            baseline_run_id=str(baseline.run_id),
            baseline_passed_cases=baseline.summary.passed_cases,
            current_passed_cases=current.summary.passed_cases,
            case_regressions=regressions,
            metric_deltas=metric_deltas,
            average_latency_delta_ms=round(current_latency - baseline_latency, 3),
            latency_increased=latency_increased,
        )
