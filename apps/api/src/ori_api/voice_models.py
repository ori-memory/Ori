"""Public REST request and response models for Ori Voice."""

from datetime import datetime
from typing import Annotated, Literal
from unicodedata import category, normalize
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints, field_validator, model_validator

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
VoiceShortcutAction = Literal[
    "chat",
    "documents",
    "tasks",
    "goals",
    "notes",
    "reminders",
    "morning",
    "evening",
    "dayPlan",
    "recovery",
]


class VoiceShortcutInput(ApiModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=50)]
    action: VoiceShortcutAction
    enabled: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        name = " ".join(part for part in normalize("NFKC", value).split(" ") if part)
        if (
            not 3 <= len(name) <= 50
            or category(name[0])[0] not in "LN"
            or any(char not in " -" and category(char)[0] not in "LMN" for char in name)
        ):
            raise ValueError("Choose a shortcut name of 3 to 50 letters or numbers.")
        return name


class VoiceShortcutUpdate(VoiceShortcutInput):
    revision: UUID


class VoiceShortcutResponse(VoiceShortcutInput):
    id: UUID
    revision: UUID
    enabled: bool


class VoiceConfigResponse(ApiModel):
    enabled: bool
    transcription_available: bool
    reply_available: bool
    default_language: VoiceLanguage
    max_audio_seconds: int
    continuous_enabled: bool
    local_commands_enabled: bool
    intent_resolution_available: bool = False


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


VoiceSection = Literal["chat", "documents", "tasks", "goals", "notes", "reminders"]


class VoiceIntentRequest(ApiModel):
    transcript: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)
    ]
    language: VoiceLanguage
    active_section: VoiceSection | None = None
    previous_read: Literal["tasks", "notes", "goals", "reminders", "documents", "chat"] | None = (
        None
    )


class VoiceIntentResolution(ApiModel):
    capability: Literal[
        "open_section",
        "open_tasks",
        "today_tasks",
        "find_notes",
        "summarize_notes",
        "prepare",
        "clarify",
        "unsupported",
    ]
    section: VoiceSection | None
    topic: str | None
    missing_information: Literal["topic", "section", "intent"] | None
    requires_clarification: bool

    @model_validator(mode="after")
    def validate_parameters(self) -> "VoiceIntentResolution":
        needs_topic = self.capability in {"find_notes", "summarize_notes", "prepare"}
        if (
            (self.section is not None) != (self.capability == "open_section")
            or (self.topic is not None) != needs_topic
            or self.requires_clarification != (self.capability == "clarify")
            or (self.missing_information is not None) != self.requires_clarification
        ):
            raise ValueError("The capability parameters are inconsistent.")
        if self.topic is not None and (
            not 1 <= len(self.topic.strip()) <= 120
            or self.topic != self.topic.strip()
            or any(
                category(char)[0] == "C" and char != "\u200c" and char != "\u200d"
                for char in self.topic
            )
        ):
            raise ValueError("The topic is invalid.")
        return self


class VoiceTaskAction(ApiModel):
    kind: Literal["task"]
    title: VoiceTitle
    description: VoiceDescription | None = None
    when: AwareDatetime | None = None
    goal_id: UUID | None = None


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
    goal_id: UUID | None = None
    expires_at: datetime


class VoiceActionResult(ApiModel):
    id: UUID
    kind: VoiceActionKind
    record_id: UUID
