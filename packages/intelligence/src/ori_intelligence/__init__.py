"""Public intelligence boundary for ORI."""

from ori_intelligence.context import ContextPort
from ori_intelligence.engine import AssistantEngine
from ori_intelligence.fake import DeterministicAssistantEngine
from ori_intelligence.gemini import GeminiRAGAssistantEngine
from ori_intelligence.models import (
    Citation,
    CommandPayload,
    ContextBundle,
    ContextItem,
    ContextRequirements,
    ConversationContextMessage,
    CreateGoalCommand,
    CreateNoteCommand,
    CreateReminderCommand,
    CreateTaskCommand,
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
    GoalContextItem,
    IntentClassificationResult,
    NoteContextItem,
    ReminderContextItem,
    RetrievalQuery,
    TaskContextItem,
    TurnRequest,
    intelligence_json_schemas,
)
from ori_intelligence.providers.embedding import (
    EmbeddingProvider,
    FakeEmbeddingProvider,
    GeminiEmbeddingProvider,
)
from ori_intelligence.retrieval import RetrievalPort

__all__ = [
    "AssistantEngine",
    "Citation",
    "CommandPayload",
    "ContextBundle",
    "ContextItem",
    "ContextPort",
    "ContextRequirements",
    "ConversationContextMessage",
    "CreateGoalCommand",
    "CreateNoteCommand",
    "CreateReminderCommand",
    "CreateTaskCommand",
    "DeterministicAssistantEngine",
    "EmbeddingProvider",
    "EngineCompletedEvent",
    "EngineDeltaEvent",
    "EngineEvent",
    "EngineFailedEvent",
    "EngineFailure",
    "EngineResult",
    "FakeEmbeddingProvider",
    "GeminiEmbeddingProvider",
    "GeminiRAGAssistantEngine",
    "GoalContextItem",
    "IntentClassificationResult",
    "NoteContextItem",
    "ReminderContextItem",
    "RetrievalPort",
    "RetrievalQuery",
    "TaskContextItem",
    "TurnRequest",
    "intelligence_json_schemas",
]
