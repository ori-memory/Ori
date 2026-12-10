"""Opt-in remote provider check using synthetic text and no database records."""

import os
from uuid import uuid4

import pytest
from ori_intelligence.gemini import GeminiRAGAssistantEngine
from ori_intelligence.models import EngineCompletedEvent, TurnRequest
from ori_intelligence.providers.embedding import GeminiEmbeddingProvider


def live_settings() -> tuple[str, str]:
    key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("EMBEDDING_MODEL")
    if os.getenv("ORI_RUN_LIVE_GEMINI") != "1" or not key or not model:
        pytest.skip("Configure authorized Gemini credentials and opt in to live requests.")
    return key, model


@pytest.mark.asyncio
async def test_live_chat_and_embeddings() -> None:
    key, embedding_model = live_settings()
    engine = GeminiRAGAssistantEngine(api_key=key)
    request = TurnRequest(
        turn_id=uuid4(),
        user_message_id=uuid4(),
        conversation_id=uuid4(),
        message="In one sentence, what is 2 plus 2?",
    )
    results = [
        event.result
        async for event in engine.run_turn(request)
        if isinstance(event, EngineCompletedEvent)
    ]
    assert len(results) == 1
    assert results[0].answer.strip()
    assert "4" in results[0].answer or "four" in results[0].answer.lower()
    vectors = GeminiEmbeddingProvider(api_key=key, model=embedding_model, dimension=1536).embed(
        ["ORI synthetic integration check"]
    )
    assert len(vectors) == 1 and len(vectors[0]) == 1536
