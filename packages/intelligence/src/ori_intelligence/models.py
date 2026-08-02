"""Versioned models exchanged across the intelligence/backend boundary."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter


class ContractModel(BaseModel):
    """Base model that rejects accidental contract expansion."""

    model_config = ConfigDict(extra="forbid")


class ConversationContextMessage(ContractModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=32_000)


class TurnRequest(ContractModel):
    schema_version: Literal[1] = 1
    turn_id: UUID
    conversation_id: UUID
    user_message_id: UUID
    message: str = Field(min_length=1, max_length=32_000)
    recent_context: list[ConversationContextMessage] = Field(default_factory=list, max_length=24)


class EngineResult(ContractModel):
    schema_version: Literal[1] = 1
    answer: str = Field(min_length=1, max_length=64_000)


class EngineFailure(ContractModel):
    code: str = Field(pattern=r"^[a-z0-9_]+$")
    message: str = Field(min_length=1, max_length=500)
    retryable: bool = False


class EngineDeltaEvent(ContractModel):
    kind: Literal["delta"] = "delta"
    text: str = Field(min_length=1, max_length=4_000)


class EngineCompletedEvent(ContractModel):
    kind: Literal["completed"] = "completed"
    result: EngineResult


class EngineFailedEvent(ContractModel):
    kind: Literal["failed"] = "failed"
    error: EngineFailure


EngineEvent = Annotated[
    EngineDeltaEvent | EngineCompletedEvent | EngineFailedEvent,
    Field(discriminator="kind"),
]


def intelligence_json_schemas() -> dict[str, dict[str, object]]:
    """Return every authoritative M0 intelligence schema."""

    return {
        "turn-request.schema.json": TurnRequest.model_json_schema(),
        "engine-result.schema.json": EngineResult.model_json_schema(),
        "engine-event.schema.json": TypeAdapter(EngineEvent).json_schema(),
    }
