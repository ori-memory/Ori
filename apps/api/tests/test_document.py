from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import ori_api.repositories.document as doc_repo
from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Document
from ori_api.services.conversation import _user_for_subject
from ori_api.services.document import claim_document_job, process_document_job
from ori_intelligence.providers.embedding import FakeEmbeddingProvider


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def test_document_upload_and_processing_pipeline(client: TestClient) -> None:
    subject = f"doc-user-{uuid4()}"
    filename = "test_document.pdf"
    content = (
        b"%PDF-1.4\n1 0 obj\n<<\n/Type /Catalog\n/Pages 2 0 R\n>>\nendobj\n2 0 obj\n"
        b"<<\n/Type /Pages\n/Kids [3 0 R]\n/Count 1\n>>\nendobj\n3 0 obj\n"
        b"<<\n/Type /Page\n/Parent 2 0 R\n/Resources <<\n/Font <<\n/F1 4 0 R\n>>\n>>\n"
        b"/MediaBox [0 0 612 792]\n/Contents 5 0 R\n>>\nendobj\n4 0 obj\n"
        b"<<\n/Type /Font\n/Subtype /Type1\n/BaseFont /Helvetica\n>>\nendobj\n5 0 obj\n"
        b"<< /Length 44 >>\nstream\nBT\n/F1 24 Tf\n100 100 Td\n(Hello World) Tj\nET\n"
        b"endstream\nendobj\nxref\n0 6\n0000000000 65535 f\n0000000009 00000 n\n"
        b"0000000058 00000 n\n0000000115 00000 n\n0000000242 00000 n\n0000000310 00000 n\n"
        b"trailer\n<<\n/Size 6\n/Root 1 0 R\n>>\nstartxref\n405\n%%EOF"
    )

    # 1. Initiate upload
    response = client.post(
        "/v1/document-uploads",
        headers=headers(subject),
        json={"filename": filename},
    )
    assert response.status_code == 201
    data = response.json()
    document_id = data["document_id"]
    upload_url = data["upload_url"]

    assert document_id is not None
    assert upload_url is not None
    assert "local-upload" in upload_url

    # 2. Simulate direct file upload (PUT to the local upload url)
    put_response = client.put(
        upload_url,
        headers=headers(subject),
        content=content,
    )
    assert put_response.status_code == 200

    # 3. Mark upload complete
    complete_response = client.post(
        f"/v1/documents/{document_id}/complete",
        headers=headers(subject),
    )
    assert complete_response.status_code == 200
    assert complete_response.json()["status"] in ("queued", "ready")

    assert process_document_job(UUID(document_id))
    # 4. Check status after the worker commits.
    status_response = client.get(
        f"/v1/documents/{document_id}",
        headers=headers(subject),
    )
    assert status_response.status_code == 200
    doc_data = status_response.json()
    assert doc_data["status"] == "ready"
    assert doc_data["filename"] == filename

    # 5. List documents
    list_response = client.get(
        "/v1/documents",
        headers=headers(subject),
    )
    assert list_response.status_code == 200
    assert len(list_response.json()) == 1
    assert list_response.json()[0]["id"] == document_id

    # 6. Verify chunks and pgvector similarity search in DB directly
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)

        # Check that chunks exist in DB
        chunks = session.query(doc_repo.DocumentChunk).filter_by(document_id=document_id).all()
        assert len(chunks) > 0
        assert chunks[0].text is not None
        assert chunks[0].locator is not None and chunks[0].locator["page"] == 1
        assert len(chunks[0].embedding) == 1536

        # Test pgvector cosine search logic
        query_text = "test PDF document"
        embedder = FakeEmbeddingProvider(dimension=1536)
        query_vector = embedder.embed([query_text])[0]

        search_results = doc_repo.search_chunks(session, user.id, query_vector, limit=3)
        assert len(search_results) > 0
        # Check that the closest chunk returned is the one we just saved
        best_chunk, distance = search_results[0]
        assert best_chunk.document_id == UUID(document_id)
        assert distance >= 0.0  # Cosine distance is non-negative

    # 7. Delete document
    delete_response = client.delete(
        f"/v1/documents/{document_id}",
        headers=headers(subject),
    )
    assert delete_response.status_code == 200
    assert delete_response.json()["status"] == "deleting"

    # Confirm it is removed from list
    list_response_after = client.get(
        "/v1/documents",
        headers=headers(subject),
    )
    assert len(list_response_after.json()) == 0


def test_document_scoping_fails_closed(client: TestClient) -> None:
    owner = f"owner-{uuid4()}"
    stranger = f"stranger-{uuid4()}"

    # Owner creates a document
    response = client.post(
        "/v1/document-uploads",
        headers=headers(owner),
        json={"filename": "owner_file.txt"},
    )
    doc_id = response.json()["document_id"]

    # Stranger tries to fetch it
    get_response = client.get(
        f"/v1/documents/{doc_id}",
        headers=headers(stranger),
    )
    assert get_response.status_code == 404
    assert get_response.json()["error"]["code"] == "document_not_found"

    # Stranger tries to delete it
    delete_response = client.delete(
        f"/v1/documents/{doc_id}",
        headers=headers(stranger),
    )
    assert delete_response.status_code == 404


def test_upload_requires_owner_unexpired_slot_and_valid_file(client: TestClient) -> None:
    owner = f"owner-{uuid4()}"
    stranger = f"stranger-{uuid4()}"
    upload = client.post(
        "/v1/document-uploads", headers=headers(owner), json={"filename": "example.txt"}
    ).json()
    url = upload["upload_url"]
    complete = f"/v1/documents/{upload['document_id']}/complete"
    assert client.post(complete, headers=headers(owner)).status_code == 409
    assert client.put(url, headers=headers(stranger), content=b"wrong owner").status_code == 404
    assert client.put(url, headers=headers(owner), content=b"\x00").status_code == 415
    assert client.put(url, headers=headers(owner), content=b"sample").status_code == 200
    assert client.put(url, headers=headers(owner), content=b"sample").status_code == 200
    assert client.put(url, headers=headers(owner), content=b"overwrite").status_code == 409
    assert (
        client.put(url, headers=headers(owner), content=b"x" * (20 * 1024 * 1024 + 1)).status_code
        == 413
    )
    with SessionLocal.begin() as session:
        document = session.get_one(Document, UUID(upload["document_id"]))
        document.created_at = datetime.now(UTC) - timedelta(minutes=16)
    assert client.put(url, headers=headers(owner), content=b"sample").status_code == 410


def queued_document(client: TestClient, owner: str) -> UUID:
    response = client.post(
        "/v1/document-uploads", headers=headers(owner), json={"filename": "manual.txt"}
    )
    assert response.status_code == 201
    slot = response.json()
    assert (
        client.put(
            slot["upload_url"], headers=headers(owner), content=b"ORI durable ingestion"
        ).status_code
        == 200
    )
    doc_id = UUID(slot["document_id"])
    endpoint = f"/v1/documents/{doc_id}/complete"
    assert client.post(endpoint, headers=headers(owner)).json()["status"] == "queued"
    assert client.post(endpoint, headers=headers(owner)).json()["status"] == "queued"
    return doc_id


def test_worker_recovers_expired_claim(client: TestClient) -> None:
    owner = f"recovery-{uuid4()}"
    doc_id = queued_document(client, owner)
    first = claim_document_job(doc_id)
    assert first is not None
    assert claim_document_job(doc_id) is None
    with SessionLocal.begin() as session:
        stored = session.get_one(Document, doc_id)
        stored.job_lease_until = datetime.now(UTC) - timedelta(seconds=1)
    assert process_document_job(doc_id)
    assert not process_document_job(doc_id)
    with SessionLocal() as session:
        stored = session.get_one(Document, doc_id)
        assert stored.status == "ready"
        assert stored.job_attempts == 2
        assert len(stored.chunks) == 1


def test_deletion_during_embedding_prevents_late_indexing(client: TestClient) -> None:
    owner = f"deletion-{uuid4()}"
    doc_id = queued_document(client, owner)

    class DeleteWhileEmbedding(FakeEmbeddingProvider):
        def embed(self, texts: list[str]) -> list[list[float]]:
            deleted = client.delete(f"/v1/documents/{doc_id}", headers=headers(owner))
            assert deleted.status_code == 200
            return super().embed(texts)

    assert process_document_job(doc_id, DeleteWhileEmbedding(dimension=1536))
    with SessionLocal() as session:
        assert session.get(Document, doc_id) is None
        assert not session.query(doc_repo.DocumentChunk).filter_by(document_id=doc_id).all()
