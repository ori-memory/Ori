from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import ori_api.repositories.document as doc_repo
import pytest
from ori_api.adapters.retrieval import PostgreSQLRetrievalAdapter
from ori_api.database import SessionLocal
from ori_api.models import Document
from ori_api.services.conversation import _user_for_subject
from ori_intelligence.models import (
    ContextBundle,
    ContextItem,
    EngineCompletedEvent,
    EngineDeltaEvent,
    RetrievalQuery,
    TurnRequest,
)
from ori_intelligence.providers.embedding import FakeEmbeddingProvider


def test_postgresql_retrieval_adapter() -> None:
    subject = f"ret-user-{uuid4()}"
    filename = "database_config.txt"

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)

        # 1. Create a document metadata record in ready state
        document = Document(
            id=uuid4(),
            user_id=user.id,
            filename=filename,
            status="ready",
        )
        session.add(document)
        session.flush()

        # 2. Add some chunks with embeddings
        embedder = FakeEmbeddingProvider(dimension=1536)
        text_content = (
            "The database URL is stored in config.py under database_url configuration setting."
        )
        embedding = embedder.embed([text_content])[0]

        chunks_data = [(0, text_content, {"locator": "test"}, embedding)]
        doc_repo.save_chunks(session, document.id, chunks_data)
        session.commit()

        # 3. Instantiate the adapter
        adapter = PostgreSQLRetrievalAdapter(
            session_factory=SessionLocal, user_id=user.id, embedding_provider=embedder
        )

        # 4. Search
        query = RetrievalQuery(query_text="database connection URL config", limit=3)
        bundle = adapter.search(query)

        assert len(bundle.items) == 1
        assert bundle.items[0].text == text_content
        assert bundle.items[0].title == filename
        assert bundle.items[0].source_id == str(document.id)
        assert bundle.items[0].score is not None
        assert bundle.items[0].score > 0.0


def test_hybrid_keyword_signal_respects_ownership_and_ready_status() -> None:
    query = RetrievalQuery(query_text="nexus771", limit=1)
    with SessionLocal.begin() as session:
        owner = _user_for_subject(session, f"hybrid-{uuid4()}")
        other = _user_for_subject(session, f"hybrid-stranger-{uuid4()}")
        owner_id = owner.id
        embedder = FakeEmbeddingProvider(dimension=1536)
        distractor = embedder.embed([query.query_text])[0]
        keyword_vector = embedder.embed(["off-axis"])[0]
        target_id = uuid4()
        session.add(Document(id=target_id, user_id=owner_id, filename="target.txt", status="ready"))
        session.flush()
        doc_repo.save_chunks(
            session, target_id, [(0, "The nexus771 code is valid.", None, keyword_vector)]
        )
        for user_id, status, text in [
            (owner_id, "ready", "no matching identifier"),
            (owner_id, "deleting", "nexus771"),
            (other.id, "ready", "nexus771"),
        ]:
            doc = Document(id=uuid4(), user_id=user_id, filename="other.txt", status=status)
            session.add(doc)
            session.flush()
            doc_repo.save_chunks(session, doc.id, [(0, text, None, distractor)])

    with SessionLocal() as session:
        vector_only = doc_repo.search_chunks(session, owner_id, distractor, 1)
        assert vector_only[0][0].document_id != target_id
        lexical = doc_repo.search_chunks_by_keyword(session, owner_id, query.query_text, 1)
        assert [chunk.document_id for chunk in lexical] == [target_id]
    adapter = PostgreSQLRetrievalAdapter(SessionLocal, owner_id, embedder)
    assert [item.document_id for item in adapter.search(query).items] == [target_id]


@pytest.mark.asyncio
async def test_gemini_rag_engine_with_retrieval() -> None:
    from ori_intelligence.gemini import GeminiRAGAssistantEngine

    # 1. Create mocks
    mock_retrieval_port = MagicMock()
    doc_id = uuid4()
    mock_retrieval_port.search.return_value = ContextBundle(
        items=[
            ContextItem(
                source_type="document_chunk",
                source_id=str(doc_id),
                text="The database port is 54329.",
                title="DatabaseConfig.java",
            )
        ]
    )

    # 2. Mock Gemini generate content stream
    mock_chunk_1 = MagicMock()
    mock_chunk_1.text = "You can find the database port in DatabaseConfig.java "
    mock_chunk_1.usage_metadata = None

    mock_chunk_2 = MagicMock()
    mock_chunk_2.text = "[DOC-0]."
    mock_chunk_2.usage_metadata = MagicMock()
    mock_chunk_2.usage_metadata.prompt_token_count = 10
    mock_chunk_2.usage_metadata.candidates_token_count = 20

    async def mock_stream(*args, **kwargs):
        yield mock_chunk_1
        yield mock_chunk_2

    # 3. Instantiate engine and mock its client
    # Set fake API key in environment to satisfy initialization check
    import os

    os.environ["GEMINI_API_KEY"] = "fake-key"
    engine = GeminiRAGAssistantEngine(api_key="fake-key", retrieval_port=mock_retrieval_port)
    engine.client = MagicMock()
    engine.client.aio = MagicMock()
    engine.client.aio.models = MagicMock()
    engine.client.aio.models.generate_content_stream = AsyncMock(side_effect=mock_stream)

    # 4. Run turn
    request = TurnRequest(
        turn_id=uuid4(),
        conversation_id=uuid4(),
        user_message_id=uuid4(),
        message="What is the database port?",
    )

    events = [event async for event in engine.run_turn(request)]

    # 5. Verify events and citation parsing
    assert len(events) == 3
    assert isinstance(events[0], EngineDeltaEvent)
    assert isinstance(events[1], EngineDeltaEvent)
    assert isinstance(events[2], EngineCompletedEvent)

    completed = events[2]
    # Check that [DOC-0] was cleaned up
    assert completed.result.answer == "You can find the database port in DatabaseConfig.java."
    assert len(completed.result.citations) == 1
    assert completed.result.citations[0].source_id == doc_id
    assert completed.result.citations[0].start is None
    assert completed.result.citations[0].end is None
    assert completed.result.usage == {"input_tokens": 10, "output_tokens": 20}
