"""Deterministic M0 engine used only for development and integration tests."""

from collections.abc import AsyncIterator

from ori_intelligence.models import (
    BatchTaskItem,
    CommandPayload,
    CreateGoalCommand,
    CreateNoteCommand,
    CreateReminderCommand,
    CreateTaskCommand,
    CreateTasksCommand,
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

        command: CommandPayload | None = None

        if message.startswith("__cmd_task:"):
            # Format: __cmd_task:title|description|priority|due_at
            parts = message.removeprefix("__cmd_task:").split("|")
            title = parts[0]
            desc = parts[1] if len(parts) > 1 and parts[1] else None
            prio = (
                parts[2] if len(parts) > 2 and parts[2] in {"low", "medium", "high"} else "medium"
            )
            due = parts[3] if len(parts) > 3 and parts[3] else None
            command = CreateTaskCommand(
                action="create_task",
                title=title,
                description=desc,
                priority=prio,  # type: ignore[arg-type]
                due_at=due,
            )
        elif message.startswith("__cmd_tasks:"):
            parts = message.removeprefix("__cmd_tasks:").split("|")
            goal_title = parts[0] if parts[0] else None
            task_titles = parts[1].split(",") if len(parts) > 1 else []
            command = CreateTasksCommand(
                action="create_tasks",
                goal_title=goal_title,
                tasks=[BatchTaskItem(title=t.strip()) for t in task_titles if t.strip()],
            )
        elif message.startswith("__cmd_goal:"):
            parts = message.removeprefix("__cmd_goal:").split("|")
            title = parts[0]
            desc = parts[1] if len(parts) > 1 and parts[1] else None
            prio = (
                parts[2] if len(parts) > 2 and parts[2] in {"low", "medium", "high"} else "medium"
            )
            deadline = parts[3] if len(parts) > 3 and parts[3] else None
            command = CreateGoalCommand(
                action="create_goal",
                title=title,
                description=desc,
                priority=prio,  # type: ignore[arg-type]
                deadline=deadline,
            )
        elif message.startswith("__cmd_note:"):
            parts = message.removeprefix("__cmd_note:").split("|")
            title = parts[0]
            content = parts[1] if len(parts) > 1 else "Note content"
            command = CreateNoteCommand(
                action="create_note",
                title=title,
                content=content,
            )
        elif message.startswith("__cmd_reminder:"):
            parts = message.removeprefix("__cmd_reminder:").split("|")
            title = parts[0]
            remind_at = parts[1] if len(parts) > 1 else ""
            desc = parts[2] if len(parts) > 2 and parts[2] else None
            command = CreateReminderCommand(
                action="create_reminder",
                title=title,
                remind_at=remind_at,
                description=desc,
            )
        elif message == "__clarify_reminder__":
            answer = "When would you like me to remind you?"
            yield EngineDeltaEvent(text=answer)
            yield EngineCompletedEvent(result=EngineResult(answer=answer))
            return

        answer = f"ORI received: {message}"
        for start in range(0, len(answer), 12):
            yield EngineDeltaEvent(text=answer[start : start + 12])
        yield EngineCompletedEvent(result=EngineResult(answer=answer, command=command))
