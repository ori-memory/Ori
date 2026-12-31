from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    RootModel,
    TypeAdapter,
    field_validator,
)
from pydantic_core import PydanticCustomError


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


GoalStatus = Literal["active", "completed", "paused", "cancelled"]
GoalPriority = Literal["low", "medium", "high"]


class GoalCreateRequest(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    priority: GoalPriority = "medium"
    deadline: datetime | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped


class GoalUpdateRequest(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    status: GoalStatus | None = None
    priority: GoalPriority | None = None
    deadline: datetime | None = None
    expected_updated_at: AwareDatetime | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped


class GoalResponse(ApiModel):
    id: UUID
    title: str
    description: str | None
    status: GoalStatus
    priority: GoalPriority
    deadline: datetime | None
    created_at: datetime
    updated_at: datetime


TaskStatus = Literal["pending", "in_progress", "completed", "cancelled"]
TaskPriority = Literal["low", "medium", "high"]


class TaskCreateRequest(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    priority: TaskPriority = "medium"
    goal_id: UUID | None = None
    due_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped


class TaskUpdateRequest(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    goal_id: UUID | None = None
    due_at: datetime | None = None
    expected_updated_at: AwareDatetime | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped


class TaskResponse(ApiModel):
    id: UUID
    title: str
    description: str | None
    status: TaskStatus
    priority: TaskPriority
    goal_id: UUID | None
    due_at: datetime | None
    created_at: datetime
    updated_at: datetime


class NoteCreateRequest(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped

    @field_validator("content")
    @classmethod
    def validate_content(cls, v: str) -> str:
        if not v or not v.strip():
            raise PydanticCustomError("value_error", "Content must not be empty or whitespace only")
        return v


class NoteUpdateRequest(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1)

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped

    @field_validator("content")
    @classmethod
    def validate_content(cls, v: str | None) -> str | None:
        if v is None:
            return None
        if not v or not v.strip():
            raise PydanticCustomError("value_error", "Content must not be empty or whitespace only")
        return v


class NoteResponse(ApiModel):
    id: UUID
    title: str
    content: str
    created_at: datetime
    updated_at: datetime


ReminderStatus = Literal["pending", "triggered", "dismissed", "cancelled"]
ReminderUpdateStatus = Literal["dismissed", "cancelled"]


class ReminderCreateRequest(ApiModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    remind_at: datetime
    goal_id: UUID | None = None
    task_id: UUID | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped

    @field_validator("remind_at")
    @classmethod
    def validate_remind_at(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise PydanticCustomError("value_error", "remind_at must be a timezone-aware datetime")
        now = datetime.now(UTC)
        if v < now - timedelta(seconds=10):
            raise PydanticCustomError("value_error", "remind_at cannot be in the past")
        return v


class ReminderUpdateRequest(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    remind_at: datetime | None = None
    status: ReminderUpdateStatus | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise PydanticCustomError("value_error", "Title must not be empty or whitespace only")
        if len(stripped) > 200:
            raise PydanticCustomError("value_error", "Title must not exceed 200 characters")
        return stripped

    @field_validator("remind_at")
    @classmethod
    def validate_remind_at(cls, v: datetime | None) -> datetime | None:
        if v is None:
            return None
        if v.tzinfo is None:
            raise PydanticCustomError("value_error", "remind_at must be a timezone-aware datetime")
        now = datetime.now(UTC)
        if v < now - timedelta(seconds=10):
            raise PydanticCustomError("value_error", "remind_at cannot be in the past")
        return v


class ReminderResponse(ApiModel):
    id: UUID
    title: str
    description: str | None
    remind_at: datetime
    status: ReminderStatus
    triggered_at: datetime | None
    dismissed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ConversationCreate(ApiModel):
    title: str = Field(default="New conversation", min_length=1, max_length=200)


class DocumentUploadCreate(ApiModel):
    filename: str = Field(min_length=1, max_length=200)


class DocumentUploadResponse(ApiModel):
    document_id: UUID
    upload_url: str


class DocumentSummary(ApiModel):
    id: UUID
    filename: str
    status: str
    error_code: str | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class DocumentChunkResponse(ApiModel):
    id: UUID
    document_id: UUID
    text: str
    ordinal: int
    locator: dict[str, Any] | None = None


class ConversationSummary(ApiModel):
    id: UUID
    title: str
    created_at: datetime
    updated_at: datetime


class CitationResponse(ApiModel):
    source_id: UUID
    document_id: UUID | None = None
    chunk_id: UUID | None = None
    start: int | None = None
    end: int | None = None


class MessageResponse(ApiModel):
    id: UUID
    role: Literal["user", "assistant"]
    content: str
    sequence: int
    created_at: datetime
    citations: list[CitationResponse] | None = None


class ConversationDetail(ConversationSummary):
    messages: list[MessageResponse]


class TurnAttachmentCreate(ApiModel):
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=1, max_length=128)
    data_base64: str = Field(min_length=1, max_length=15_000_000)


class TurnCreate(ApiModel):
    content: str = Field(min_length=1, max_length=32_000)
    attachments: list[TurnAttachmentCreate] = Field(default_factory=list, max_length=5)


class TurnResponse(ApiModel):
    id: UUID
    conversation_id: UUID
    state: Literal["queued", "running", "completed", "failed"]
    user_message_id: UUID
    assistant_message_id: UUID | None
    error_code: str | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class ErrorBody(ApiModel):
    code: str
    message: str
    request_id: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorEnvelope(ApiModel):
    error: ErrorBody


class TurnStartedPayload(ApiModel):
    user_message_id: UUID


class AssistantDeltaPayload(ApiModel):
    text: str = Field(min_length=1, max_length=4_000)


class AssistantCitationPayload(ApiModel):
    source_id: UUID
    document_id: UUID | None = None
    chunk_id: UUID | None = None
    start: int | None = None
    end: int | None = None


class TurnCompletedPayload(ApiModel):
    assistant_message_id: UUID


class TurnFailedPayload(ApiModel):
    code: str
    message: str
    retryable: bool


class StreamEventBase(ApiModel):
    schema_version: Literal[1] = 1
    event_id: UUID
    sequence: int = Field(ge=1)
    occurred_at: datetime
    turn_id: UUID


class TurnStartedEvent(StreamEventBase):
    event_type: Literal["turn.started"] = "turn.started"
    payload: TurnStartedPayload


class AssistantDeltaEvent(StreamEventBase):
    event_type: Literal["assistant.delta"] = "assistant.delta"
    payload: AssistantDeltaPayload


class AssistantCitationEvent(StreamEventBase):
    event_type: Literal["assistant.citation"] = "assistant.citation"
    payload: AssistantCitationPayload


class TurnCompletedEvent(StreamEventBase):
    event_type: Literal["turn.completed"] = "turn.completed"
    payload: TurnCompletedPayload


class TurnFailedEvent(StreamEventBase):
    event_type: Literal["turn.failed"] = "turn.failed"
    payload: TurnFailedPayload


StreamEvent = Annotated[
    TurnStartedEvent
    | AssistantDeltaEvent
    | AssistantCitationEvent
    | TurnCompletedEvent
    | TurnFailedEvent,
    Field(discriminator="event_type"),
]
stream_event_adapter: TypeAdapter[StreamEvent] = TypeAdapter(StreamEvent)


class StreamEventEnvelope(RootModel[StreamEvent]):
    """Named OpenAPI component for the discriminated SSE event union."""
