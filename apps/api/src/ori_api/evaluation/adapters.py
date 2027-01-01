"""Provider-neutral adapter contract for model-backed evaluations."""

from typing import Protocol

from ori_api.evaluation.models import AgentInput, AgentPrediction


class ModelAdapter(Protocol):
    @property
    def model_id(self) -> str: ...

    def predict(self, request: AgentInput) -> AgentPrediction: ...


class RecordedPredictionAdapter:
    """Adapter for offline, independently recorded predictions."""

    def __init__(self, predictions: dict[str, AgentPrediction], model_id: str | None = None):
        self._predictions = predictions
        self._model_id = model_id or "recorded"

    @property
    def model_id(self) -> str:
        return self._model_id

    def predict(self, request: AgentInput) -> AgentPrediction:
        try:
            return self._predictions[request.case_id]
        except KeyError as error:
            raise ValueError(f"No recorded prediction for case {request.case_id}.") from error
