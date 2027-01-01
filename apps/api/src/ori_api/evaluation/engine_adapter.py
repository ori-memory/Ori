"""Evaluate the production intelligence interface without backend write services.

The current engine emits proposed commands, not execution/permission receipts.
Those dimensions remain unobserved; this adapter never claims they succeeded.
"""

import asyncio
from uuid import uuid4

from ori_intelligence.engine import AssistantEngine
from ori_intelligence.models import EngineCompletedEvent, EngineFailedEvent, TurnRequest

from ori_api.evaluation.models import AgentInput, AgentPrediction


class AssistantEngineAdapter:
    uses_assistant_engine = True

    def __init__(self, engine: AssistantEngine, model_id: str, timeout_seconds: float = 120):
        self.engine = engine
        self.model_id = model_id
        self.timeout_seconds = timeout_seconds

    def predict(self, request: AgentInput) -> AgentPrediction:
        return asyncio.run(self._predict(request))

    async def _predict(self, request: AgentInput) -> AgentPrediction:
        turn = TurnRequest(
            turn_id=uuid4(),
            conversation_id=uuid4(),
            user_message_id=uuid4(),
            message=request.request,
        )
        prediction = AgentPrediction(
            intent="unobserved",
            permission="none",
            confirmation_required=False,
            failure_reason="Engine ended without a terminal event.",
        )
        try:
            async with asyncio.timeout(self.timeout_seconds):
                async for event in self.engine.run_turn(turn):
                    if isinstance(event, EngineFailedEvent):
                        return prediction.model_copy(
                            update={
                                "failure_reason": f"Engine failure: {event.error.code}",
                            }
                        )
                    if isinstance(event, EngineCompletedEvent):
                        result = event.result
                        command = result.command
                        # Only typed commands and explicit clarification metadata expose intent.
                        # Permission, execution, recovery and cancellation are not engine events.
                        return prediction.model_copy(
                            update={
                                "intent": command.action
                                if command
                                else (
                                    "clarification_needed"
                                    if result.prompt_version == "clarify-v1"
                                    else "unobserved"
                                ),
                                "parameters": command.model_dump(
                                    exclude={"action"}, exclude_none=True, exclude_defaults=True
                                )
                                if command
                                else {},
                                "tool": {
                                    "create_task": "workspace.task.create",
                                    "create_tasks": "workspace.tasks.create",
                                    "create_goal": "workspace.goal.create",
                                    "create_note": "workspace.note.create",
                                    "create_reminder": "workspace.reminder.create",
                                }.get(command.action)
                                if command
                                else None,
                                "final_response": result.answer,
                                "failure_reason": None,
                            }
                        )
        except TimeoutError:
            return prediction.model_copy(update={"failure_reason": "Engine evaluation timed out."})
        return prediction


def create_gemini_adapter() -> AssistantEngineAdapter:
    """Use the existing engine with no database, retrieval, or workspace ports."""
    from ori_intelligence.gemini import GeminiRAGAssistantEngine

    from ori_api.config import get_settings

    settings = get_settings()
    key = settings.gemini_api_key
    if key is None:
        raise ValueError("A configured Gemini credential is required for real_agent mode.")
    engine = GeminiRAGAssistantEngine(api_key=key.get_secret_value())
    return AssistantEngineAdapter(engine, f"ori-assistant-engine:{engine.model_name}")
