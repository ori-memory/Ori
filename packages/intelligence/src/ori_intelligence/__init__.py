"""Public intelligence boundary for ORI."""

from ori_intelligence.engine import AssistantEngine
from ori_intelligence.fake import DeterministicAssistantEngine
from ori_intelligence.gemini import GeminiRAGAssistantEngine
from ori_intelligence.retrieval import RetrievalPort
from ori_intelligence.providers.embedding import (
    EmbeddingProvider,
    FakeEmbeddingProvider,
    GeminiEmbeddingProvider,
)
from ori_intelligence.models import (
    ConversationContextMessage,
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
    TurnRequest,
    Citation,
    RetrievalQuery,
    ContextItem,
    ContextBundle,
    intelligence_json_schemas,
)

__all__ = [
    "AssistantEngine",
    "ConversationContextMessage",
    "DeterministicAssistantEngine",
    "GeminiRAGAssistantEngine",
    "RetrievalPort",
    "EmbeddingProvider",
    "FakeEmbeddingProvider",
    "GeminiEmbeddingProvider",
    "EngineCompletedEvent",
    "EngineDeltaEvent",
    "EngineEvent",
    "EngineFailedEvent",
    "EngineFailure",
    "EngineResult",
    "TurnRequest",
    "Citation",
    "RetrievalQuery",
    "ContextItem",
    "ContextBundle",
    "intelligence_json_schemas",
]


