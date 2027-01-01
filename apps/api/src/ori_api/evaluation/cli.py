"""Command-line entry point for repeatable offline and simulated evaluations."""

import argparse
import importlib
import json
import sys
from importlib.resources import files
from pathlib import Path
from typing import cast

from pydantic import ValidationError

from ori_api.evaluation.adapters import ModelAdapter, RecordedPredictionAdapter
from ori_api.evaluation.dataset import DatasetLoader
from ori_api.evaluation.models import AgentPrediction, EvaluationReport
from ori_api.evaluation.reports import report_csv, report_json
from ori_api.evaluation.runner import EvaluationRunner, RuleBasedSimulationAdapter


def _prediction_adapter(path: Path, model_id: str | None) -> RecordedPredictionAdapter:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            raise ValueError("Prediction input must be a JSON object keyed by case ID.")
        predictions = {
            case_id: AgentPrediction.model_validate(value) for case_id, value in raw.items()
        }
    except (OSError, UnicodeError, json.JSONDecodeError, ValidationError, ValueError) as error:
        raise ValueError(f"Could not load predictions: {error}") from error
    return RecordedPredictionAdapter(predictions, model_id=model_id)


def _model_adapter(specification: str) -> ModelAdapter:
    module_name, separator, factory_name = specification.partition(":")
    if not separator or not module_name or not factory_name:
        raise ValueError("Adapter must be specified as a trusted module path:factory name.")
    factory = getattr(importlib.import_module(module_name), factory_name, None)
    if not callable(factory):
        raise ValueError(f"Could not find adapter factory {factory_name!r}.")
    adapter = factory()
    if not isinstance(getattr(adapter, "model_id", None), str) or not callable(
        getattr(adapter, "predict", None)
    ):
        raise ValueError("Adapter factory must return an object with model_id and predict().")
    return cast(ModelAdapter, adapter)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run ORI agent evaluation cases.")
    commands = parser.add_subparsers(dest="command", required=True)
    run_parser = commands.add_parser("run", help="run an evaluation dataset")
    run_parser.add_argument(
        "--mode", choices=("offline", "model", "simulation", "real_agent"), required=True
    )
    run_parser.add_argument("--dataset", type=Path)
    run_parser.add_argument("--predictions", type=Path)
    run_parser.add_argument("--model-id")
    run_parser.add_argument("--adapter", help="Trusted Python module:factory for model mode.")
    run_parser.add_argument("--baseline", type=Path)
    run_parser.add_argument("--json-out", type=Path)
    run_parser.add_argument("--csv-out", type=Path)
    args = parser.parse_args(argv)
    try:
        dataset_source = args.dataset or files("ori_api.evaluation").joinpath("agent-cases.json")
        dataset = DatasetLoader().load(dataset_source)
        if args.mode == "simulation":
            if args.predictions or args.adapter:
                raise ValueError(
                    "Simulation mode does not accept a provider adapter or predictions."
                )
            adapter: ModelAdapter = RuleBasedSimulationAdapter()
        elif args.mode == "offline":
            if not args.predictions or args.adapter:
                raise ValueError(
                    "Offline mode requires --predictions and does not accept --adapter."
                )
            adapter = _prediction_adapter(args.predictions, args.model_id)
        elif args.mode == "real_agent":
            if args.adapter or args.predictions:
                raise ValueError(
                    "real_agent mode uses the built-in isolated AssistantEngine adapter."
                )
            from ori_api.evaluation.engine_adapter import create_gemini_adapter

            adapter = create_gemini_adapter()
        else:
            if not args.adapter or args.predictions:
                raise ValueError("Model mode requires a trusted --adapter and no --predictions.")
            adapter = _model_adapter(args.adapter)
        baseline = (
            EvaluationReport.model_validate_json(args.baseline.read_text(encoding="utf-8"))
            if args.baseline
            else None
        )
        report = EvaluationRunner().run(dataset, adapter, args.mode, baseline)
        if args.json_out:
            args.json_out.parent.mkdir(parents=True, exist_ok=True)
            args.json_out.write_text(report_json(report) + "\n", encoding="utf-8")
        if args.csv_out:
            args.csv_out.parent.mkdir(parents=True, exist_ok=True)
            args.csv_out.write_text(report_csv(report), encoding="utf-8", newline="")
        print(
            json.dumps(
                {
                    "run_id": str(report.run_id),
                    "mode": report.mode,
                    "dataset_version": report.dataset_version,
                    "model_id": report.model_id,
                    "total_cases": report.summary.total_cases,
                    "passed_cases": report.summary.passed_cases,
                    "failed_cases": report.summary.failed_cases,
                    "metrics": {
                        name: metric.model_dump() for name, metric in report.summary.metrics.items()
                    },
                    "regression": (
                        report.regression.model_dump(mode="json") if report.regression else None
                    ),
                },
                indent=2,
            )
        )
    except (OSError, ValueError, ValidationError, ImportError, AttributeError) as error:
        print(f"Evaluation failed: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
