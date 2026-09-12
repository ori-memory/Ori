"""Public intelligence boundary for ORI."""

from ori_intelligence.engine import AssistantEngine
from ori_intelligence.fake import DeterministicAssistantEngine
from ori_intelligence.gemini import GeminiRAGAssistantEngine
from ori_intelligence.models import (
    Citation,
    ContextBundle,
    ContextItem,
    ConversationContextMessage,
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
    RetrievalQuery,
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
