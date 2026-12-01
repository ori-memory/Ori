from uuid import uuid4

import ori_api.repositories.document as doc_repo
from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Document, DocumentChunk, Message
from ori_api.services.conversation import (
    _record_completion,
    _user_for_subject,
    create_conversation,
    create_turn,
    get_turn,
)
from ori_intelligence.gemini import parse_citations
from ori_intelligence.models import ContextItem
from sqlalchemy import select


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def setup_user_and_doc(subject: str):
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        doc = Document(
            id=uuid4(),
            user_id=user.id,
            filename="sample_guide.txt",
            status="ready",
        )
        session.add(doc)
        session.flush()

        chunks_data = [
            (0, "Passage A: Port is 54329.", {"page": 1}, [0.1] * 1536),
            (1, "Passage B: Host is localhost.", {"page": 2}, [0.2] * 1536),
        ]
        doc_repo.save_chunks(session, doc.id, chunks_data)
        session.commit()

        # Retrieve chunk IDs
        chunks = list(
            session.scalars(
                select(DocumentChunk)
                .where(DocumentChunk.document_id == doc.id)
                .order_by(DocumentChunk.ordinal)
            ).all()
        )
        return user.id, doc.id, [c.id for c in chunks], [c.text for c in chunks]


def test_test1_and_test2_doc_mapping_and_source_identity(client: TestClient) -> None:
    subject = f"cit-user-{uuid4()}"
    user_id, doc_id, chunk_ids, texts = setup_user_and_doc(subject)

    # 1. Start a conversation and turn
    with SessionLocal() as session:
        conv = create_conversation(session, subject, "Citation Test")
        turn, _ = create_turn(session, subject, conv.id, "Where is host?", str(uuid4()))
        turn_id = turn.id

    # Simulate parse_citations with DOC-2 -> chunk B
    context_items = [
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_ids[0],
            text=texts[0],
            title="sample_guide.txt",
        ),
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_ids[1],
            text=texts[1],
            title="sample_guide.txt",
        ),
    ]
    raw_answer = "The host is configured as localhost [DOC-2]."
    clean_answer, citations = parse_citations(raw_answer, context_items)

    assert len(citations) == 1
    assert citations[0].document_id == doc_id
    assert citations[0].chunk_id == chunk_ids[1]  # points to chunk B!
    assert citations[0].start is None
    assert citations[0].end is None

    # Record completion
    _record_completion(turn_id, clean_answer, citations)

    # Verify persisted message citations
    with SessionLocal() as session:
        turn = session.scalar(
            select(Message).where(
                Message.id == get_turn(session, subject, turn_id).assistant_message_id
            )
        )
        assert turn is not None
        assert turn.citations is not None
        assert len(turn.citations) == 1
        persisted_cit = turn.citations[0]
        # Test 2: Source identity document_id and chunk_id persisted
        assert persisted_cit["document_id"] == str(doc_id)
        assert persisted_cit["chunk_id"] == str(chunk_ids[1])
        # Test 9: Offsets are not based on assistant response positions
        assert persisted_cit.get("start") is None
        assert persisted_cit.get("end") is None


def test_test3_and_test4_multiple_and_repeated_citations() -> None:
    doc_id = uuid4()
    chunk_a = uuid4()
    chunk_b = uuid4()
    context_items = [
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_a,
            text="Text A",
            title="doc.txt",
        ),
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_b,
            text="Text B",
            title="doc.txt",
        ),
    ]

    # Test 3: Multiple citations
    raw_text = "Fact A [DOC-1] and Fact B [DOC-2]."
    clean_text, citations = parse_citations(raw_text, context_items)
    assert len(citations) == 2
    assert citations[0].chunk_id == chunk_a
    assert citations[1].chunk_id == chunk_b

    # Test 4: Repeated citation
    raw_repeated = "Fact A first [DOC-1] and Fact A again [DOC-1]."
    clean_rep, citations_rep = parse_citations(raw_repeated, context_items)
    assert len(citations_rep) == 2
    assert citations_rep[0].chunk_id == chunk_a
    assert citations_rep[1].chunk_id == chunk_a


def test_test5_invalid_citation_markers_do_not_crash(client: TestClient) -> None:
    subject = f"cit-user-{uuid4()}"
    user_id, doc_id, chunk_ids, texts = setup_user_and_doc(subject)

    context_items = [
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_ids[0],
            text=texts[0],
            title="doc.txt",
        ),
    ]
    raw_text = "Valid fact [DOC-1], but also invalid [DOC-99] marker."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "Valid fact, but also invalid marker."
    assert len(citations) == 1
    assert citations[0].chunk_id == chunk_ids[0]


def test_test6_source_lookup_api_returns_chunk_text(client: TestClient) -> None:
    subject = f"cit-user-{uuid4()}"
    user_id, doc_id, chunk_ids, texts = setup_user_and_doc(subject)

    response = client.get(
        f"/v1/documents/{doc_id}/chunks/{chunk_ids[0]}",
        headers=headers(subject),
    )
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == str(chunk_ids[0])
    assert data["document_id"] == str(doc_id)
    assert data["text"] == texts[0]
    assert data["ordinal"] == 0


def test_test7_cross_user_security_rejected(client: TestClient) -> None:
    subject_a = f"user-a-{uuid4()}"
    subject_b = f"user-b-{uuid4()}"

    user_a_id, doc_a_id, chunk_a_ids, _ = setup_user_and_doc(subject_a)
    user_b_id, doc_b_id, chunk_b_ids, _ = setup_user_and_doc(subject_b)

    # User B attempts to access User A's chunk
    cross_response = client.get(
        f"/v1/documents/{doc_a_id}/chunks/{chunk_a_ids[0]}",
        headers=headers(subject_b),
    )
    assert cross_response.status_code == 404
    assert cross_response.json()["error"]["code"] == "chunk_not_found"


def test_test8_missing_and_deleted_source_handled_gracefully(client: TestClient) -> None:
    subject = f"cit-user-{uuid4()}"
    user_id, doc_id, chunk_ids, _ = setup_user_and_doc(subject)

    # Non-existent chunk
    random_chunk = uuid4()
    resp = client.get(
        f"/v1/documents/{doc_id}/chunks/{random_chunk}",
        headers=headers(subject),
    )
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "chunk_not_found"

    # Non-existent document
    random_doc = uuid4()
    resp_doc = client.get(
        f"/v1/documents/{random_doc}/chunks/{chunk_ids[0]}",
        headers=headers(subject),
    )
    assert resp_doc.status_code == 404
