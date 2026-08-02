"""Deterministic M0 engine used only for development and integration tests."""

from collections.abc import AsyncIterator

from ori_intelligence.models import (
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
    TurnRequest,
)


class DeterministicAssistantEngine:
    """Exercises the real engine boundary without credentials or network access."""

    failure_trigger = "__fail__"

    async def run_turn(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        message = request.message.strip()
        if message == self.failure_trigger:
            yield EngineFailedEvent(
                error=EngineFailure(
                    code="mock_failure",
                    message="The deterministic engine was asked to fail.",
                    retryable=False,
                )
            )
            return

        answer = f"ORI received: {message}"
        for start in range(0, len(answer), 12):
            yield EngineDeltaEvent(text=answer[start : start + 12])
        yield EngineCompletedEvent(result=EngineResult(answer=answer))
