from fastapi.testclient import TestClient


def test_openapi_exposes_only_supported_product_resources(client: TestClient) -> None:
    openapi = client.get("/openapi.json").json()
    paths = set(openapi["paths"])

    assert paths == {
        "/health",
        "/ready",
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
        "/v1/goals",
        "/v1/goals/{goal_id}",
        "/v1/tasks",
        "/v1/tasks/{task_id}",
        "/v1/notes",
        "/v1/notes/{note_id}",
        "/v1/reminders",
        "/v1/reminders/{reminder_id}",
        "/v1/friday/config",
        "/v1/friday/jobs",
        "/v1/friday/jobs/{job_id}/cancel",
        "/v1/friday/jobs/{job_id}/artifact",
        "/v1/voice/config",
        "/v1/voice/intent",
        "/v1/voice/shortcuts",
        "/v1/voice/shortcuts/{shortcut_id}",
        "/v1/voice/transcribe",
        "/v1/voice/reply",
        "/v1/voice/actions",
        "/v1/voice/actions/{action_id}",
        "/v1/voice/actions/{action_id}/confirm",
    }
    assert "StreamEventEnvelope" in openapi["components"]["schemas"]
    assert "GoalResponse" in openapi["components"]["schemas"]
    assert "TaskResponse" in openapi["components"]["schemas"]
    assert "NoteResponse" in openapi["components"]["schemas"]
    assert "ReminderResponse" in openapi["components"]["schemas"]
    assert "FridayConfig" in openapi["components"]["schemas"]
    assert "Memory" not in openapi["components"]["schemas"]
    assert "Task" not in openapi["components"]["schemas"]
    assert "Note" not in openapi["components"]["schemas"]
    assert "Reminder" not in openapi["components"]["schemas"]
