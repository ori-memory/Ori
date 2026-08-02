"""The single application-facing intelligence interface."""

from collections.abc import AsyncIterator
from typing import Protocol

from ori_intelligence.models import EngineEvent, TurnRequest


class AssistantEngine(Protocol):
    """Produces provider-independent events for one persisted turn."""

    def run_turn(self, request: TurnRequest) -> AsyncIterator[EngineEvent]: ...
