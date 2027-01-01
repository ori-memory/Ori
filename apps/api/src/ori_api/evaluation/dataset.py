"""Safe loading and validation for evaluation datasets."""

import json
from importlib.resources.abc import Traversable
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from ori_api.evaluation.models import EvaluationDataset


class DatasetValidationError(ValueError):
    """Raised when a corpus is malformed or contains duplicate case IDs."""


class DatasetLoader:
    def load(self, path: str | Path | Traversable) -> EvaluationDataset:
        source = Path(path) if isinstance(path, (str, Path)) else path
        try:
            data = json.loads(source.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as error:
            raise DatasetValidationError(f"Could not read evaluation dataset: {error}") from error
        return self.parse(data)

    def parse(self, data: Any) -> EvaluationDataset:
        try:
            dataset = EvaluationDataset.model_validate(data)
        except ValidationError as error:
            raise DatasetValidationError(str(error)) from error
        case_ids = [case.id for case in dataset.cases]
        if len(case_ids) != len(set(case_ids)):
            raise DatasetValidationError("Evaluation case IDs must be unique.")
        requests = [case.request.strip().casefold() for case in dataset.cases]
        if len(requests) != len(set(requests)):
            raise DatasetValidationError("Evaluation requests must be unique.")
        cases = []
        for case in dataset.cases:
            if len(case.criteria) != len(set(case.criteria)):
                raise DatasetValidationError(f"Duplicate criteria in {case.id}.")
            if case.expected.outcome == "success":
                expected_result = case.expected.result or dataset.mock_results.get(
                    case.expected.tool or ""
                )
                if expected_result is None:
                    raise DatasetValidationError(
                        f"Successful case {case.id} must define an expected mock result."
                    )
                case = case.model_copy(
                    update={
                        "expected": case.expected.model_copy(update={"result": expected_result})
                    }
                )
            cases.append(case)
        return dataset.model_copy(update={"cases": cases})
