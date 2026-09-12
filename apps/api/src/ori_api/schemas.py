from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, RootModel, TypeAdapter


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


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


class TurnCreate(ApiModel):
    content: str = Field(min_length=1, max_length=32_000)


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
