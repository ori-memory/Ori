import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def create_conversation(client: TestClient, subject: str) -> str:
    response = client.post(
        "/v1/conversations",
        headers=headers(subject),
        json={"title": "M0 integration"},
    )
    assert response.status_code == 201
    return str(response.json()["id"])


def test_concurrent_turn_retries_and_user_scoped_keys(client: TestClient) -> None:
    subject = f"concurrent-{uuid4()}"
    conversation = create_conversation(client, subject)
    key = str(uuid4())
    barrier = Barrier(2)

    def submit() -> str:
        barrier.wait(timeout=10)
        result = client.post(
            f"/v1/conversations/{conversation}/turns",
            headers={**headers(subject), "Idempotency-Key": key},
            json={"content": "one logical send"},
        )
        assert result.status_code == 202
        return str(result.json()["id"])

    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = [pool.submit(submit) for _ in range(2)]
        assert left.result() == right.result()

    history = client.get(f"/v1/conversations/{conversation}", headers=headers(subject)).json()
    assert [message["role"] for message in history["messages"]] == ["user", "assistant"]
    other_subject = f"concurrent-{uuid4()}"
    other = create_conversation(client, other_subject)
    independent = client.post(
        f"/v1/conversations/{other}/turns",
        headers={**headers(other_subject), "Idempotency-Key": key},
        json={"content": "independent send"},
    )
    assert independent.status_code == 202
    assert independent.json()["id"] != left.result()


def read_sse(
    client: TestClient,
    turn_id: str,
    subject: str,
    last_event_id: str | None = None,
) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    request_headers = headers(subject)
    if last_event_id is not None:
        request_headers["Last-Event-ID"] = last_event_id
    with client.stream(
        "GET",
        f"/v1/turns/{turn_id}/events",
        headers=request_headers,
    ) as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("data: "):
                events.append(json.loads(line.removeprefix("data: ")))
    return events


def test_text_turn_persists_and_replays_through_sse(client: TestClient) -> None:
    subject = f"flow-{uuid4()}"
    conversation_id = create_conversation(client, subject)
    idempotency_key = str(uuid4())

    response = client.post(
        f"/v1/conversations/{conversation_id}/turns",
        headers={**headers(subject), "Idempotency-Key": idempotency_key},
        json={"content": "hello from the browser"},
    )
    assert response.status_code == 202
    turn_id = str(response.json()["id"])

    events = read_sse(client, turn_id, subject)
    assert events[0]["event_type"] == "turn.started"
    assert events[-1]["event_type"] == "turn.completed"
    assert [event["sequence"] for event in events] == list(range(1, len(events) + 1))
    streamed = "".join(
        event["payload"]["text"] for event in events if event["event_type"] == "assistant.delta"
    )
    assert streamed == "ORI received: hello from the browser"

    resumed = read_sse(client, turn_id, subject, events[0]["event_id"])
    assert resumed[0]["sequence"] == 2
    assert resumed[-1]["event_type"] == "turn.completed"
    assert all(event["event_id"] != events[0]["event_id"] for event in resumed)

    detail = client.get(
        f"/v1/conversations/{conversation_id}",
        headers=headers(subject),
    )
    assert detail.status_code == 200
    assert [(message["role"], message["content"]) for message in detail.json()["messages"]] == [
        ("user", "hello from the browser"),
        ("assistant", "ORI received: hello from the browser"),
    ]

    duplicate = client.post(
        f"/v1/conversations/{conversation_id}/turns",
        headers={**headers(subject), "Idempotency-Key": idempotency_key},
        json={"content": "hello from the browser"},
    )
    assert duplicate.status_code == 202
    assert duplicate.json()["id"] == turn_id
    conflict = client.post(
        f"/v1/conversations/{conversation_id}/turns",
        headers={**headers(subject), "Idempotency-Key": idempotency_key},
        json={"content": "different message"},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "idempotency_conflict"
    assert (
        len(
            client.get(f"/v1/conversations/{conversation_id}", headers=headers(subject)).json()[
                "messages"
            ]
        )
        == 2
    )


def test_user_scoping_fails_closed(client: TestClient) -> None:
    owner = f"owner-{uuid4()}"
    stranger = f"stranger-{uuid4()}"
    conversation_id = create_conversation(client, owner)

    response = client.get(
        f"/v1/conversations/{conversation_id}",
        headers=headers(stranger),
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "conversation_not_found"


def test_deterministic_failure_is_persisted_and_streamed(client: TestClient) -> None:
    subject = f"failure-{uuid4()}"
    conversation_id = create_conversation(client, subject)
    response = client.post(
        f"/v1/conversations/{conversation_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "__fail__"},
    )
    turn_id = str(response.json()["id"])

    events = read_sse(client, turn_id, subject)
    assert [event["event_type"] for event in events] == ["turn.started", "turn.failed"]
    assert events[-1]["payload"]["code"] == "mock_failure"

    turn = client.get(f"/v1/turns/{turn_id}", headers=headers(subject))
    assert turn.json()["state"] == "failed"
    assert turn.json()["error_code"] == "mock_failure"


def test_delete_conversation_and_cascades(client: TestClient) -> None:
    subject = f"del-{uuid4()}"
    # Create conversation with default title
    res = client.post(
        "/v1/conversations",
        headers=headers(subject),
        json={"title": "To be deleted"},
    )
    assert res.status_code == 201
    conversation_id = res.json()["id"]

    # Add a turn
    turn_res = client.post(
        f"/v1/conversations/{conversation_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "hello world"},
    )
    assert turn_res.status_code == 202

    # Delete conversation
    del_res = client.delete(
        f"/v1/conversations/{conversation_id}",
        headers=headers(subject),
    )
    assert del_res.status_code == 204

    # Getting the conversation now should be 404
    get_res = client.get(
        f"/v1/conversations/{conversation_id}",
        headers=headers(subject),
    )
    assert get_res.status_code == 404
    assert get_res.json()["error"]["code"] == "conversation_not_found"

    # Deleting again should be 404
    del_again = client.delete(
        f"/v1/conversations/{conversation_id}",
        headers=headers(subject),
    )
    assert del_again.status_code == 404


def test_conversation_auto_titling_on_first_turn(client: TestClient) -> None:
    subject = f"autotitle-{uuid4()}"
    # Create conversation with default "New conversation"
    res = client.post(
        "/v1/conversations",
        headers=headers(subject),
        json={"title": "New conversation"},
    )
    assert res.status_code == 201
    conversation_id = res.json()["id"]

    # First turn
    turn_res = client.post(
        f"/v1/conversations/{conversation_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "Learn machine learning fundamentals\nand deep neural networks"},
    )
    assert turn_res.status_code == 202

    # Check conversation title
    conv = client.get(
        f"/v1/conversations/{conversation_id}",
        headers=headers(subject),
    ).json()
    assert conv["title"] == "Learn machine learning fundamentals"
