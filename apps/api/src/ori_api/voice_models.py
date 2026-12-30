"""Public REST request and response models for Ori Voice."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints

from ori_api.config import VoiceLanguage
from ori_api.schemas import ApiModel

VoiceMessageText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
]
VoiceTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
VoiceDescription = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
]
VoiceActionKind = Literal["task", "goal", "note", "reminder"]


class VoiceConfigResponse(ApiModel):
    enabled: bool
    transcription_available: bool
    reply_available: bool
    default_language: VoiceLanguage
    max_audio_seconds: int
    continuous_enabled: bool
    local_commands_enabled: bool


class VoiceTranscriptResponse(ApiModel):
    text: str


class VoiceHistoryMessage(ApiModel):
    role: Literal["user", "assistant"]
    content: VoiceMessageText


class VoiceReplyRequest(ApiModel):
    message: VoiceMessageText
    history: list[VoiceHistoryMessage] = Field(default_factory=list, max_length=6)
    language: VoiceLanguage = "en-IN"
    share_context: bool = False


class VoiceReplyResponse(ApiModel):
    text: str


class VoiceTaskAction(ApiModel):
    kind: Literal["task"]
    title: VoiceTitle
    description: VoiceDescription | None = None
    when: AwareDatetime | None = None


class VoiceGoalAction(ApiModel):
    kind: Literal["goal"]
    title: VoiceTitle
    description: VoiceDescription | None = None
    when: AwareDatetime | None = None


class VoiceNoteAction(ApiModel):
    kind: Literal["note"]
    title: VoiceTitle
    content: VoiceMessageText


class VoiceReminderAction(ApiModel):
    kind: Literal["reminder"]
    title: VoiceTitle
    description: VoiceDescription | None = None
    when: AwareDatetime


VoiceActionInput = Annotated[
    VoiceTaskAction | VoiceGoalAction | VoiceNoteAction | VoiceReminderAction,
    Field(discriminator="kind"),
]


class VoiceActionPreview(ApiModel):
    id: UUID
    kind: VoiceActionKind
    title: str
    description: str | None = None
    content: str | None = None
    when: datetime | None = None
    expires_at: datetime


class VoiceActionResult(ApiModel):
    id: UUID
    kind: VoiceActionKind
    record_id: UUID
