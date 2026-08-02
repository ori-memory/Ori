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
    }
    assert "StreamEventEnvelope" in openapi["components"]["schemas"]
    assert "Memory" not in openapi["components"]["schemas"]
