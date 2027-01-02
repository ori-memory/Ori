"""Public Friday configuration and versioned WebSocket messages."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, TypeAdapter, model_validator

from ori_api.schemas import ApiModel
from ori_api.voice_models import VoiceActionInput, VoiceMessageText

type DesktopApp = Literal["calculator", "notepad"]


class FridayConfig(ApiModel):
    enabled: bool
    name: str
    live_available: bool
    desktop_available: bool
    browser_available: bool
    screen_sharing_available: bool
    file_operations_available: bool
    memory_available: bool
    wake_word: str | None
    document_analysis_available: bool = False
    browser_automation_available: bool = False
    background_available: bool = False
    screen_analysis_available: bool = False


class FridayLogin(ApiModel):
    kind: Literal["start"]
    token: str | None = Field(default=None, max_length=8192)
    local: bool = Field(default=False, strict=True)
    telemetry: bool = Field(default=False, strict=True)


class FridayText(ApiModel):
    kind: Literal["text"]
    text: VoiceMessageText


class FridayAudio(ApiModel):
    kind: Literal["audio"]
    data: str = Field(min_length=4, max_length=16_000)


class FridayAudioEnd(ApiModel):
    kind: Literal["audio_end"]


class FridayScreen(ApiModel):
    kind: Literal["screen"]
    jpeg: str = Field(min_length=4, max_length=180_000)
    question: str | None = Field(default=None, min_length=1, max_length=700)


class FridayFile(ApiModel):
    kind: Literal["file"]
    name: str = Field(min_length=1, max_length=128)
    text: str = Field(min_length=1, max_length=8192)


class FridayAttachment(ApiModel):
    kind: Literal["attachment"]
    mime: Literal["application/pdf", "image/png", "image/jpeg", "image/webp"]
    data: str = Field(min_length=4, max_length=160_000)


class FridayDecision(ApiModel):
    kind: Literal["decision"]
    approval_id: UUID
    approve: bool = Field(strict=True)


class FridayStop(ApiModel):
    kind: Literal["stop"]


FridayInput = Annotated[
    FridayText
    | FridayAudio
    | FridayAudioEnd
    | FridayScreen
    | FridayFile
    | FridayAttachment
    | FridayDecision
    | FridayStop,
    Field(discriminator="kind"),
]
friday_input: TypeAdapter[FridayInput] = TypeAdapter(FridayInput)


class WorkspaceCommand(ApiModel):
    command: VoiceMessageText


class WorkspaceTasks(ApiModel):
    pass


class BrowserOpen(ApiModel):
    url: str = Field(min_length=1, max_length=1500, pattern=r"^https://")


class DesktopLaunch(ApiModel):
    app: DesktopApp


class ProjectFolder(ApiModel):
    alias: str = Field(pattern=r"^[a-z0-9][a-z0-9 _-]{0,59}$")


class AssistedWork(ApiModel):
    task: Literal["summarize", "plan", "research"]
    prompt: VoiceMessageText
    source: str = Field(default="", max_length=8000)


class RecallMemory(ApiModel):
    query: VoiceMessageText


class GuideFollowup(ApiModel):
    action: Literal["open", "explain", "expand", "append", "translate_telugu"]
    answer: int | None = Field(default=None, ge=1, le=16, strict=True)
    count: int = Field(default=5, ge=1, le=5, strict=True)

    @model_validator(mode="after")
    def validate_answer(self) -> "GuideFollowup":
        if (self.action == "explain") != (self.answer is not None):
            raise ValueError("Specify an answer number only when explaining one answer.")
        return self


class BackgroundResearch(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=100)]
    question: VoiceMessageText
    sources: list[Annotated[str, StringConstraints(min_length=10, max_length=300)]] = Field(
        min_length=1, max_length=4
    )


class FridayJobStatus(ApiModel):
    id: UUID
    title: str
    status: Literal["queued", "running", "completed", "cancelled", "failed"]
    progress: str
    created_at: datetime
    updated_at: datetime
    filename: str | None = None


class ExportDocument(ApiModel):
    format: Literal["pdf", "docx", "xlsx", "pptx", "md", "csv"]
    title: str = Field(min_length=1, max_length=100)
    paragraphs: list[Annotated[str, StringConstraints(min_length=1, max_length=1000)]] = Field(
        default_factory=list, max_length=12
    )
    rows: list[list[Annotated[str, StringConstraints(max_length=200)]]] = Field(
        default_factory=list, max_length=24
    )


class DownloadArtifact(ApiModel):
    name: str
    data: str


class FileOperation(ApiModel):
    kind: Literal["file"]
    action: Literal[
        "list",
        "find",
        "search_text",
        "read",
        "open",
        "mkdir",
        "copy",
        "move",
        "rename",
        "create_text",
        "organize_preview",
        "open_generated",
    ]
    project: str = Field(default="", max_length=60)
    path: str = Field(default="", max_length=240)
    target: str = Field(default="", max_length=240)
    text: str = Field(default="", max_length=8192)


class DesktopOperation(ApiModel):
    kind: Literal["desktop"]
    action: Literal[
        "discover", "launch", "system_status", "volume", "controls", "activate", "focus"
    ]
    app: (
        Literal["calculator", "notepad", "explorer", "code", "chrome", "edge", "terminal"] | None
    ) = None
    project: str = Field(default="", max_length=60)
    path: str = Field(default="", max_length=240)
    volume: int | None = Field(default=None, ge=0, le=100, strict=True)
    window: str = Field(default="", pattern=r"^(?:[0-9a-f]{16})?$")
    control: str = Field(default="", pattern=r"^(?:[0-9a-f]{16})?$")


class ProjectOperation(ApiModel):
    kind: Literal["project"]
    action: Literal["inspect", "read", "review_change", "check_syntax", "run_tests"]
    project: str = Field(default="", max_length=60)
    path: str = Field(default="", max_length=240)
    original: str = Field(default="", max_length=3000)
    replacement: str = Field(default="", max_length=3000)


class BrowserOperation(ApiModel):
    kind: Literal["browser"]
    action: Literal[
        "open",
        "search",
        "read",
        "links",
        "open_result",
        "click",
        "fill",
        "tabs",
        "switch_tab",
        "back",
        "forward",
        "scroll",
        "find",
        "download",
    ]
    url: str = Field(default="", max_length=1500)
    text: str = Field(default="", max_length=500)
    value: str = Field(default="", max_length=500)
    index: int = Field(default=1, ge=1, le=40, strict=True)


class WorkspaceOperation(ApiModel):
    kind: Literal["workspace"]
    action: Literal["open_tasks", "create"]
    record: VoiceActionInput | None = None

    @model_validator(mode="after")
    def validate_record(self) -> "WorkspaceOperation":
        if (self.action == "create") != (self.record is not None):
            raise ValueError("Provide a new record only for workspace creation.")
        return self


class DocumentOperation(ApiModel):
    kind: Literal["document"]
    document: ExportDocument
    include_results: list[int] = Field(default_factory=list, max_length=5)


ComputerStep = Annotated[
    FileOperation
    | DesktopOperation
    | BrowserOperation
    | WorkspaceOperation
    | DocumentOperation
    | ProjectOperation,
    Field(discriminator="kind"),
]


class ExecutionStep(ApiModel):
    operation: ComputerStep
    after: list[int] = Field(default_factory=list, max_length=5)


class ComputerPlan(ApiModel):
    steps: list[ExecutionStep] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def validate_dependencies(self) -> "ComputerPlan":
        for index, step in enumerate(self.steps, 1):
            if any(dependency < 1 or dependency >= index for dependency in step.after):
                raise ValueError("Dependencies must identify earlier steps by number.")
            if isinstance(step.operation, DocumentOperation) and any(
                number not in step.after for number in step.operation.include_results
            ):
                raise ValueError("Document result references must be declared dependencies.")
        return self


class CreateRecord(ApiModel):
    record: VoiceActionInput


class Remember(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=170)]
    content: VoiceMessageText


class SaveFile(ApiModel):
    name: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}\.(txt|md)$")
    content: str = Field(min_length=1, max_length=8192)


class FridayToolPreview(ApiModel):
    kind: Literal["proposal"] = "proposal"
    approval_id: UUID
    tool: Literal[
        "workspace_command",
        "workspace_tasks",
        "browser_open",
        "desktop_launch",
        "create_record",
        "remember",
        "save_file",
        "project_folder",
        "assisted_work",
        "recall_memory",
        "export_document",
        "computer_plan",
        "guide_followup",
        "background_research",
    ]
    summary: str
    command: str | None = None
    url: str | None = None
    file: SaveFile | None = None


class FridayToolOutcome(ApiModel):
    kind: Literal["outcome"] = "outcome"
    approval_id: UUID
    status: Literal["completed", "declined", "expired", "failed", "review_requested", "queued"]
    record_id: UUID | None = None
    download: DownloadArtifact | None = None
    detail: str | None = None


class FridayStreamEvent(ApiModel):
    kind: Literal[
        "audio",
        "input_text",
        "output_text",
        "interrupted",
        "turn_complete",
        "ending",
        "ready",
        "error",
        "resumed",
        "quota",
        "audio_idle",
        "stopped",
    ]
    value: str = ""


class FridayActivity(ApiModel):
    kind: Literal["activity"] = "activity"
    approval_id: UUID
    label: str
    status: Literal["started", "completed", "failed", "skipped"]
    duration_ms: int | None = Field(default=None, ge=0)


class FridayTiming(ApiModel):
    kind: Literal["timing"] = "timing"
    metric: Literal[
        "speech_to_proposal",
        "speech_to_audio",
        "speech_to_action",
        "approval_to_result",
        "interrupt_signal",
    ]
    milliseconds: int = Field(ge=0)


FridayOutput = Annotated[
    FridayToolPreview | FridayToolOutcome | FridayStreamEvent | FridayActivity | FridayTiming,
    Field(discriminator="kind"),
]
friday_output: TypeAdapter[FridayOutput] = TypeAdapter(FridayOutput)
