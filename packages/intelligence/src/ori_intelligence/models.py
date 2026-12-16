"""Versioned models exchanged across the intelligence/backend boundary."""

from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator


class ContractModel(BaseModel):
    """Base model that rejects accidental contract expansion."""

    model_config = ConfigDict(extra="forbid")


class ConversationContextMessage(ContractModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=32_000)


class CreateGoalCommand(ContractModel):
    action: Literal["create_goal"] = "create_goal"
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    priority: Literal["low", "medium", "high"] = "medium"
    deadline: str | None = None


class CreateTaskCommand(ContractModel):
    action: Literal["create_task"] = "create_task"
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    priority: Literal["low", "medium", "high"] = "medium"
    due_at: str | None = None


class BatchTaskItem(ContractModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    priority: Literal["low", "medium", "high"] = "medium"
    due_at: str | None = None


class CreateTasksCommand(ContractModel):
    action: Literal["create_tasks"] = "create_tasks"
    goal_title: str | None = None
    tasks: list[BatchTaskItem] = Field(min_length=1, max_length=5)


class CreateNoteCommand(ContractModel):
    action: Literal["create_note"] = "create_note"
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)


class CreateReminderCommand(ContractModel):
    action: Literal["create_reminder"] = "create_reminder"
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    remind_at: str | None = None


CommandPayload = Annotated[
    CreateGoalCommand
    | CreateTaskCommand
    | CreateTasksCommand
    | CreateNoteCommand
    | CreateReminderCommand,
    Field(discriminator="action"),
]


class ContextRequirements(ContractModel):
    include_goals: bool = False
    include_tasks: bool = False
    include_reminders: bool = False
    include_notes: bool = False
    include_documents: bool = False
    topic_keywords: list[str] = Field(default_factory=list)


class IntentClassificationResult(ContractModel):
    intent: Literal["conversation", "query", "rag_question", "command", "clarification_needed"]
    command: CommandPayload | None = None
    clarification_prompt: str | None = None
    context_requirements: ContextRequirements = Field(default_factory=ContextRequirements)


class GoalContextItem(ContractModel):
    id: UUID
    title: str
    priority: str
    status: str
    deadline: str | None = None


class TaskContextItem(ContractModel):
    id: UUID
    goal_id: UUID | None = None
    title: str
    description: str | None = None
    priority: str
    status: str
    due_at: str | None = None


class NoteContextItem(ContractModel):
    id: UUID
    title: str
    content: str
    updated_at: str


class ReminderContextItem(ContractModel):
    id: UUID
    title: str
    description: str | None = None
    remind_at: str
    status: str


class AttachmentInput(ContractModel):
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=1, max_length=128)
    data_base64: str = Field(min_length=1, max_length=15_000_000)


class TurnRequest(ContractModel):
    schema_version: Literal[1] = 1
    turn_id: UUID
    conversation_id: UUID
    user_message_id: UUID
    message: str = Field(min_length=1, max_length=32_000)
    recent_context: list[ConversationContextMessage] = Field(default_factory=list, max_length=24)
    user_timezone: str | None = None
    attachments: list[AttachmentInput] = Field(default_factory=list, max_length=5)


class Citation(ContractModel):
    source_id: UUID
    document_id: UUID | None = None
    chunk_id: UUID | None = None
    start: int | None = None
    end: int | None = None


class EngineResult(ContractModel):
    schema_version: Literal[1] = 1
    answer: str = Field(min_length=1, max_length=64_000)
    citations: list[Citation] = Field(default_factory=list)
    command: CommandPayload | None = None
    model: str | None = None
    prompt_version: str | None = None
    usage: dict[str, int] | None = None
    latency_ms: int | None = None
    provider_request_id: str | None = None


class RetrievalQuery(ContractModel):
    query_text: str = Field(min_length=1, max_length=4_000)
    limit: int = Field(default=5, ge=1, le=50)


class ContextItem(ContractModel):
    source_type: str = Field(default="document_chunk")
    source_id: str
    document_id: UUID | None = None
    chunk_id: UUID | None = None
    text: str
    title: str
    locator: dict[str, Any] | None = None
    score: float | None = None


class ContextBundle(ContractModel):
    goals: list[GoalContextItem] = Field(default_factory=list)
    tasks: list[TaskContextItem] = Field(default_factory=list)
    notes: list[NoteContextItem] = Field(default_factory=list)
    reminders: list[ReminderContextItem] = Field(default_factory=list)
    documents: list[ContextItem] = Field(default_factory=list)
    items: list[ContextItem] = Field(default_factory=list)
    retrieval_errors: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _sync_documents_and_items(self) -> "ContextBundle":
        if self.documents and not self.items:
            self.items = list(self.documents)
        elif self.items and not self.documents:
            self.documents = list(self.items)
        return self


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
        "retrieval-query.schema.json": RetrievalQuery.model_json_schema(),
        "context-bundle.schema.json": ContextBundle.model_json_schema(),
    }
