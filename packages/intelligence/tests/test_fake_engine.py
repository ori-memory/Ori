from uuid import uuid4

import pytest
from ori_intelligence import (
    DeterministicAssistantEngine,
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineFailedEvent,
    TurnRequest,
)


def request_for(message: str) -> TurnRequest:
    return TurnRequest(
        turn_id=uuid4(),
        conversation_id=uuid4(),
        user_message_id=uuid4(),
        message=message,
    )


@pytest.mark.asyncio
async def test_fake_engine_streams_deltas_and_matching_result() -> None:
    events = [
        event async for event in DeterministicAssistantEngine().run_turn(request_for("hello"))
    ]

    deltas = [event.text for event in events if isinstance(event, EngineDeltaEvent)]
    completed = events[-1]

    assert isinstance(completed, EngineCompletedEvent)
    assert "".join(deltas) == completed.result.answer == "ORI received: hello"


@pytest.mark.asyncio
async def test_fake_engine_has_a_deterministic_failure_path() -> None:
    events = [
        event async for event in DeterministicAssistantEngine().run_turn(request_for("__fail__"))
    ]

    assert len(events) == 1
    assert isinstance(events[0], EngineFailedEvent)
    assert events[0].error.code == "mock_failure"
