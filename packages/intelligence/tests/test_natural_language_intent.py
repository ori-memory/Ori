from uuid import uuid4

import pytest
from ori_intelligence import (
    CreateTaskCommand,
    DeterministicAssistantEngine,
    EngineCompletedEvent,
    IntentClassificationResult,
    TurnRequest,
)
from pydantic import ValidationError


def request_for(message: str) -> TurnRequest:
    return TurnRequest(
        turn_id=uuid4(),
        conversation_id=uuid4(),
        user_message_id=uuid4(),
        message=message,
        user_timezone="America/New_York",
    )


@pytest.mark.asyncio
async def test_fake_engine_handles_task_command() -> None:
    engine = DeterministicAssistantEngine()
    req = request_for("__cmd_task:Finish slides||high|2026-12-01T10:00:00Z")
    events = [event async for event in engine.run_turn(req)]
    completed = events[-1]
    assert isinstance(completed, EngineCompletedEvent)
    assert completed.result.command is not None
    assert completed.result.command.action == "create_task"
    assert completed.result.command.title == "Finish slides"
    assert completed.result.command.priority == "high"


@pytest.mark.asyncio
async def test_fake_engine_handles_goal_command() -> None:
    engine = DeterministicAssistantEngine()
    req = request_for("__cmd_goal:Run 5k||high|2026-12-31T23:59:59Z")
    events = [event async for event in engine.run_turn(req)]
    completed = events[-1]
    assert isinstance(completed, EngineCompletedEvent)
    assert completed.result.command is not None
    assert completed.result.command.action == "create_goal"
    assert completed.result.command.title == "Run 5k"


@pytest.mark.asyncio
async def test_fake_engine_handles_note_command() -> None:
    engine = DeterministicAssistantEngine()
    req = request_for("__cmd_note:Meeting Ideas|Discuss Q3 goals")
    events = [event async for event in engine.run_turn(req)]
    completed = events[-1]
    assert isinstance(completed, EngineCompletedEvent)
    assert completed.result.command is not None
    assert completed.result.command.action == "create_note"
    assert completed.result.command.title == "Meeting Ideas"
    assert completed.result.command.content == "Discuss Q3 goals"


@pytest.mark.asyncio
async def test_fake_engine_handles_tasks_batch_command() -> None:
    engine = DeterministicAssistantEngine()
    req = request_for("__cmd_tasks:learn machine learning|Task 1,Task 2,Task 3")
    events = [event async for event in engine.run_turn(req)]
    completed = events[-1]
    assert isinstance(completed, EngineCompletedEvent)
    assert completed.result.command is not None
    assert completed.result.command.action == "create_tasks"
    assert completed.result.command.goal_title == "learn machine learning"
    assert len(completed.result.command.tasks) == 3
    assert completed.result.command.tasks[0].title == "Task 1"
    assert completed.result.command.tasks[1].title == "Task 2"
    assert completed.result.command.tasks[2].title == "Task 3"


@pytest.mark.asyncio
async def test_fake_engine_handles_reminder_command() -> None:
    engine = DeterministicAssistantEngine()
    req = request_for("__cmd_reminder:Call dentist|2026-11-01T15:00:00Z")
    events = [event async for event in engine.run_turn(req)]
    completed = events[-1]
    assert isinstance(completed, EngineCompletedEvent)
    assert completed.result.command is not None
    assert completed.result.command.action == "create_reminder"
    assert completed.result.command.title == "Call dentist"


@pytest.mark.asyncio
async def test_fake_engine_handles_clarification() -> None:
    engine = DeterministicAssistantEngine()
    req = request_for("__clarify_reminder__")
    events = [event async for event in engine.run_turn(req)]
    completed = events[-1]
    assert isinstance(completed, EngineCompletedEvent)
    assert completed.result.command is None
    assert "When would you like me to remind you?" in completed.result.answer


def test_intent_classification_result_validation() -> None:
    # Command variant
    res = IntentClassificationResult.model_validate(
        {
            "intent": "command",
            "command": {
                "action": "create_task",
                "title": "Buy groceries",
                "priority": "medium",
            },
        }
    )
    assert res.intent == "command"
    assert isinstance(res.command, CreateTaskCommand)

    # Clarification variant
    clarify = IntentClassificationResult.model_validate(
        {
            "intent": "clarification_needed",
            "clarification_prompt": "What time?",
        }
    )
    assert clarify.intent == "clarification_needed"
    assert clarify.clarification_prompt == "What time?"

    # Conversation variant
    conv = IntentClassificationResult.model_validate(
        {
            "intent": "conversation",
        }
    )
    assert conv.intent == "conversation"

    # Invalid action in command should fail validation
    with pytest.raises(ValidationError):
        IntentClassificationResult.model_validate(
            {
                "intent": "command",
                "command": {
                    "action": "delete_all_reminders",
                    "title": "hack",
                },
            }
        )


def test_create_tasks_command_validation() -> None:
    from ori_intelligence.models import CreateTasksCommand

    cmd = IntentClassificationResult.model_validate(
        {
            "intent": "command",
            "command": {
                "action": "create_tasks",
                "goal_title": "Learn ML",
                "tasks": [
                    {"title": "Task 1", "priority": "high"},
                    {"title": "Task 2"},
                ],
            },
        }
    )
    assert cmd.intent == "command"
    assert isinstance(cmd.command, CreateTasksCommand)
    assert cmd.command.goal_title == "Learn ML"
    assert len(cmd.command.tasks) == 2
    assert cmd.command.tasks[0].title == "Task 1"
    assert cmd.command.tasks[0].priority == "high"
    assert cmd.command.tasks[1].title == "Task 2"
    assert cmd.command.tasks[1].priority == "medium"


def test_create_tasks_command_max_five_tasks() -> None:
    from ori_intelligence.models import CreateTasksCommand

    # Exactly five tasks are allowed.
    five = IntentClassificationResult.model_validate(
        {
            "intent": "command",
            "command": {
                "action": "create_tasks",
                "goal_title": "Learn ML",
                "tasks": [{"title": f"Task {i}"} for i in range(1, 6)],
            },
        }
    )
    assert isinstance(five.command, CreateTasksCommand)
    assert len(five.command.tasks) == 5

    # More than five tasks are rejected.
    with pytest.raises(ValidationError):
        IntentClassificationResult.model_validate(
            {
                "intent": "command",
                "command": {
                    "action": "create_tasks",
                    "goal_title": "Learn ML",
                    "tasks": [{"title": f"Task {i}"} for i in range(1, 7)],
                },
            }
        )


def test_context_requirements_validation() -> None:
    from ori_intelligence.models import ContextRequirements

    # Default should have all sources disabled
    reqs = ContextRequirements()
    assert reqs.include_goals is False
    assert reqs.include_tasks is False
    assert reqs.include_reminders is False
    assert reqs.include_notes is False
    assert reqs.include_documents is False
    assert reqs.topic_keywords == []

    # Validated within IntentClassificationResult
    res = IntentClassificationResult.model_validate(
        {
            "intent": "query",
            "context_requirements": {
                "include_tasks": True,
                "include_goals": True,
                "topic_keywords": ["project"],
            },
        }
    )
    assert res.intent == "query"
    assert res.context_requirements.include_tasks is True
    assert res.context_requirements.include_goals is True
    assert res.context_requirements.include_notes is False
    assert res.context_requirements.topic_keywords == ["project"]


def test_classify_schema_sdk_compatibility() -> None:
    from google.genai._transformers import t_schema
    from ori_intelligence.gemini import CLASSIFY_SCHEMA

    # Must convert cleanly via google.genai._transformers without KeyError or ValidationError
    converted = t_schema(None, CLASSIFY_SCHEMA)
    assert converted is not None
