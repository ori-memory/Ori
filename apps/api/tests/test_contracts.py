from fastapi.testclient import TestClient


def test_openapi_exposes_only_m0_product_resources(client: TestClient) -> None:
    openapi = client.get("/openapi.json").json()
    paths = set(openapi["paths"])

    assert paths == {
        "/health",
        "/v1/conversations",
        "/v1/conversations/{conversation_id}",
        "/v1/conversations/{conversation_id}/turns",
        "/v1/turns/{turn_id}",
        "/v1/turns/{turn_id}/events",
        "/v1/document-uploads",
        "/v1/documents/{document_id}/complete",
        "/v1/documents",
        "/v1/documents/{document_id}",
        "/v1/documents/{document_id}/chunks/{chunk_id}",
        "/v1/documents/local-upload/{blob_key}",
    }
    assert "StreamEventEnvelope" in openapi["components"]["schemas"]
    assert "Memory" not in openapi["components"]["schemas"]
