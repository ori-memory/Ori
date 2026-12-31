import json
from collections.abc import AsyncGenerator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from io import BytesIO
from threading import Barrier
from typing import cast
from uuid import UUID, uuid4
from wave import open as wav_open

import httpx
import ori_api.voice_routes as voice_routes
import pytest
from fastapi import Request
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from ori_api.config import get_settings
from ori_api.database import SessionLocal
from ori_api.errors import ApiError
from ori_api.identity import Identity
from ori_api.models import VoiceAction
from ori_api.services import voice_intent, voice_provider
from ori_api.voice_models import VoiceReplyRequest
from pydantic import SecretStr


@pytest.fixture
def enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("VOICE_ENABLED", "true")
    monkeypatch.setenv("VOICE_GROQ_FREE_TIER", "false")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_voice_config_and_provider_disabled(client: TestClient, enabled: None) -> None:
    response = client.get("/v1/voice/config")
    assert response.status_code == 200
    assert response.json()["enabled"]
    assert not response.json()["reply_available"]
    assert not response.json()["transcription_available"]
    assert not response.json()["intent_resolution_available"]
    assert (
        client.post(
            "/v1/voice/intent", json={"transcript": "Find my course notes", "language": "en-IN"}
        ).status_code
        == 503
    )
    assert client.post("/v1/voice/reply", json={"message": "Hello"}).status_code == 503


def test_structured_voice_intent_limits_provider_input_and_rejects_invalid_proposals(
    client: TestClient, enabled: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("VOICE_GROQ_FREE_TIER", "true")
    monkeypatch.setenv("GROQ_API_KEY", "synthetic-provider-credential")
    monkeypatch.setenv("VOICE_ENABLE_INTENT_RESOLUTION", "true")
    monkeypatch.setenv("VOICE_LLM_MODEL", "openai/gpt-oss-20b")
    monkeypatch.setenv("VOICE_LLM_PROVIDER", "groq")
    get_settings.cache_clear()
    requests: list[dict] = []
    response = {
        "capability": "find_notes",
        "section": None,
        "topic": "course notes",
        "missing_information": None,
        "requires_clarification": False,
    }

    async def structured_mock(*args: object, **kwargs: dict) -> dict:
        requests.append(kwargs["json"])
        return {"choices": [{"message": {"content": json.dumps(response)}}]}

    monkeypatch.setattr(voice_intent, "call_groq", structured_mock)
    data = {
        "transcript": "Could you find my course notes?",
        "language": "en-IN",
        "active_section": "notes",
    }
    assert client.get("/v1/voice/config").json()["intent_resolution_available"]
    result = client.post("/v1/voice/intent", json=data)
    assert result.status_code == 200
    assert result.json() == response
    provider_request = requests[0]
    assert provider_request["response_format"]["json_schema"]["strict"] is True
    messages = provider_request["messages"]
    assert len(messages) == 2
    assert json.loads(messages[1]["content"]) == {
        "transcript": data["transcript"],
        "language": "Indian English",
        "active_section": "notes",
        "previous_read": None,
    }
    for invalid in (
        {"topic": "invented project"},
        {"capability": "delete_task"},
        {"section": "chat"},
        {"confirmation": "approved"},
    ):
        original = response.copy()
        response.update(invalid)
        rejected = client.post("/v1/voice/intent", json=data)
        assert rejected.status_code == 503
        assert "invented project" not in rejected.text
        response.clear()
        response.update(original)
    assert (
        client.post("/v1/voice/intent", json={**data, "record_id": "forbidden"}).status_code == 422
    )


def test_voice_switch_off_blocks_actions(client: TestClient) -> None:
    assert not client.get("/v1/voice/config").json()["enabled"]
    assert client.get("/v1/voice/shortcuts").status_code == 404
    assert (
        client.post(
            "/v1/voice/actions",
            headers={"Idempotency-Key": str(uuid4())},
            json={"kind": "task", "title": "Sample"},
        ).status_code
        == 404
    )


def test_saved_shortcuts_are_owner_scoped_and_revision_checked(
    client: TestClient, enabled: None
) -> None:
    endpoint = "/v1/voice/shortcuts"
    owner = {"X-Dev-User": f"shortcut-owner-{uuid4()}"}
    other = {"X-Dev-User": f"shortcut-other-{uuid4()}"}
    data = {"name": "Morning review", "action": "morning", "enabled": True}
    for invalid in (
        {**data, "action": "runShortcut"},
        {**data, "action": "createTask"},
        {**data, "name": "Send files\nto a server"},
        {**data, "user_id": str(uuid4())},
    ):
        assert client.post(endpoint, headers=owner, json=invalid).status_code == 422
    result = client.post(endpoint, headers=owner, json=data)
    assert result.status_code == 201, result.text
    first = result.json()
    assert client.post(endpoint, headers=owner, json=data).json() == first
    assert (
        client.post(endpoint, headers=owner, json={**data, "name": "Ｍorning  review"}).json()
        == first
    )
    assert (
        client.post(endpoint, headers=owner, json={**data, "name": "MORNING REVIEW"}).status_code
        == 409
    )
    assert client.get(endpoint, headers=owner).json() == [first]
    assert client.get(endpoint, headers=other).json() == []
    assert client.post(endpoint, headers=other, json=data).status_code == 201

    path = f"{endpoint}/{first['id']}"
    revision = {"revision": first["revision"]}
    changes = {**data, **revision, "name": "Review deadlines", "action": "tasks", "enabled": False}
    assert client.put(path, headers=other, json=changes).status_code == 404
    assert client.delete(path, headers=other, params=revision).status_code == 404
    updated = client.put(path, headers=owner, json=changes)
    assert updated.status_code == 200, updated.text
    second = updated.json()
    assert second["revision"] != first["revision"]
    assert not second["enabled"]
    assert second["action"] == "tasks"
    assert client.put(path, headers=owner, json=changes).status_code == 409
    assert client.delete(path, headers=owner, params=revision).status_code == 409
    assert client.get(endpoint, headers=owner).json() == [second]
    assert (
        client.delete(path, headers=owner, params={"revision": second["revision"]}).status_code
        == 204
    )
    assert client.get(endpoint, headers=owner).json() == []
    assert len(client.get(endpoint, headers=other).json()) == 1


def test_concurrent_shortcut_creates_respect_the_owner_limit(
    client: TestClient, enabled: None
) -> None:
    endpoint = "/v1/voice/shortcuts"
    owner = {"X-Dev-User": f"shortcut-capacity-{uuid4()}"}
    for index in range(11):
        assert (
            client.post(
                endpoint, headers=owner, json={"name": f"Review {index}", "action": "notes"}
            ).status_code
            == 201
        )
    start = Barrier(2)

    def create_last(name: str) -> int:
        start.wait(timeout=5)
        return client.post(
            endpoint, headers=owner, json={"name": name, "action": "notes"}
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(create_last, ["Review diagrams", "Review evidence"])) == [
            201,
            409,
        ]
    assert len(client.get(endpoint, headers=owner).json()) == 12


@pytest.mark.parametrize("kind", ["task", "goal", "note", "reminder"])
def test_voice_preview_confirmation_and_replay(
    client: TestClient, enabled: None, kind: str
) -> None:
    owner = {"X-Dev-User": f"voice-{uuid4()}"}
    stranger = {"X-Dev-User": f"other-{uuid4()}"}
    headers = {**owner, "Idempotency-Key": str(uuid4())}
    payload = {"kind": kind, "title": f"Owner voice {kind}"}
    if kind == "note":
        payload["content"] = "Synthetic note."
    if kind == "reminder":
        payload["when"] = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    preview = client.post("/v1/voice/actions", json=payload, headers=headers)
    assert preview.status_code == 201, preview.text
    endpoint = f"/v1/voice/actions/{preview.json()['id']}"
    same = client.post("/v1/voice/actions", json=payload, headers=headers)
    assert same.json()["id"] == preview.json()["id"]
    assert client.get(f"/v1/{kind}s", headers=owner).json() == []
    assert client.post(f"{endpoint}/confirm", headers=stranger).status_code == 404
    result = client.post(f"{endpoint}/confirm", headers=owner)
    assert result.status_code == 200, result.text
    repeated = client.post(f"{endpoint}/confirm", headers=owner)
    assert repeated.json() == result.json()
    records = client.get(f"/v1/{kind}s", headers=owner).json()
    assert [entry["id"] for entry in records] == [result.json()["record_id"]]


def test_voice_task_links_only_an_owned_goal(client: TestClient, enabled: None) -> None:
    owner = {"X-Dev-User": f"voice-goal-{uuid4()}"}
    stranger = {"X-Dev-User": f"stranger-{uuid4()}"}
    goal = client.post("/v1/goals", headers=owner, json={"title": "Prepare for review"})
    assert goal.status_code == 201
    goal_id = goal.json()["id"]
    payload = {"kind": "task", "title": "Read the report", "goal_id": goal_id}
    blocked = client.post(
        "/v1/voice/actions",
        headers={**stranger, "Idempotency-Key": str(uuid4())},
        json=payload,
    )
    assert blocked.status_code == 404
    key = str(uuid4())
    preview = client.post(
        "/v1/voice/actions", headers={**owner, "Idempotency-Key": key}, json=payload
    )
    assert preview.status_code == 201
    assert preview.json()["goal_id"] == goal_id
    endpoint = f"/v1/voice/actions/{preview.json()['id']}/confirm"
    result = client.post(endpoint, headers=owner)
    assert result.status_code == 200
    assert client.post(endpoint, headers=owner).json() == result.json()
    task = client.get(f"/v1/tasks/{result.json()['record_id']}", headers=owner)
    assert task.json()["goal_id"] == goal_id

    pending = client.post(
        "/v1/voice/actions",
        headers={**owner, "Idempotency-Key": str(uuid4())},
        json={**payload, "title": "Stale dependency"},
    )
    assert pending.status_code == 201
    assert client.delete(f"/v1/goals/{goal_id}", headers=owner).status_code == 200
    assert (
        client.post(f"/v1/voice/actions/{pending.json()['id']}/confirm", headers=owner).status_code
        == 404
    )
    assert [task["title"] for task in client.get("/v1/tasks", headers=owner).json()] == [
        "Read the report"
    ]


@pytest.mark.parametrize("collection", ["tasks", "goals"])
def test_workspace_patch_rejects_a_stale_voice_revision(
    client: TestClient, collection: str
) -> None:
    owner = {"X-Dev-User": f"revision-{uuid4()}"}
    url = f"/v1/{collection}"
    created = client.post(url, headers=owner, json={"title": "Original title"})
    assert created.status_code == 201
    endpoint = f"{url}/{created.json()['id']}"
    initial = created.json()["updated_at"]
    updated = client.patch(
        endpoint, headers=owner, json={"title": "Newer title", "expected_updated_at": initial}
    )
    assert updated.status_code == 200
    assert updated.json()["updated_at"] != initial
    stale = client.patch(
        endpoint, headers=owner, json={"title": "Stale title", "expected_updated_at": initial}
    )
    assert stale.status_code == 409
    assert client.get(endpoint, headers=owner).json()["title"] == "Newer title"


def test_voice_cancel_and_reject_unknown_action(client: TestClient, enabled: None) -> None:
    headers = {"X-Dev-User": f"voice-{uuid4()}", "Idempotency-Key": str(uuid4())}
    rejected = client.post(
        "/v1/voice/actions", headers=headers, json={"kind": "delete", "title": "Unsupported"}
    )
    assert rejected.status_code == 422
    preview = client.post(
        "/v1/voice/actions", headers=headers, json={"kind": "task", "title": "Sample task"}
    )
    endpoint = f"/v1/voice/actions/{preview.json()['id']}"
    assert client.delete(endpoint, headers=headers).status_code == 204
    assert client.post(f"{endpoint}/confirm", headers=headers).status_code == 409
    assert client.get("/v1/tasks", headers=headers).json() == []


def test_audio_duration_checked_by_decoded_sample_count() -> None:
    buffer = BytesIO()
    with wav_open(buffer, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(b"\0" * 32002)
    with pytest.raises(ApiError, match="time limit"):
        voice_provider.validate_wav(buffer.getvalue(), 1)
    voice_provider.validate_wav(buffer.getvalue(), 2)


@pytest.mark.asyncio
async def test_provider_429_honors_retry_after() -> None:
    calls = 0

    def respond(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(429, headers={"Retry-After": "7"})

    guard = voice_provider.ProviderGuard()
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(ApiError) as failure:
            await voice_provider.fetch_response(client, "https://voice.example.test/chat", guard)
    assert failure.value.details["retry_after_seconds"] == 7
    with pytest.raises(ApiError, match="temporarily limited"):
        guard.acquire("synthetic-user")
    assert calls == 1


def test_voice_stream_publishes_deltas_and_terminal_event(
    client: TestClient, enabled: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("VOICE_GROQ_FREE_TIER", "true")
    monkeypatch.setenv("GROQ_API_KEY", "synthetic-provider-credential")
    get_settings.cache_clear()

    async def scripted_reply(settings, subject, messages):
        assert messages[-1]["content"] == "Synthetic question"
        yield "A short"
        yield " reply."

    monkeypatch.setattr(voice_routes, "stream_reply", scripted_reply)
    response = client.post(
        "/v1/voice/reply",
        headers={"Accept": "text/event-stream"},
        json={"message": "Synthetic question"},
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.text.split("\n\n")[:3] == [
        'event: delta\ndata: "A short"',
        'event: delta\ndata: " reply."',
        "event: completed\ndata: null",
    ]


@pytest.mark.asyncio
async def test_upstream_deltas_keep_spaces_and_require_terminal_event() -> None:
    data = (
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\r\n\r\n'
        'data: {"choices":[{"delta":{"content":" World"}}]}\n\n'
    )
    stream = voice_provider.reply_deltas(httpx.Response(200, text=data + "data: [DONE]\n\n"))
    assert [part async for part in stream] == ["Hello", " World"]
    with pytest.raises(ValueError, match="Incomplete provider stream"):
        _ = [part async for part in voice_provider.reply_deltas(httpx.Response(200, text=data))]


@pytest.mark.asyncio
async def test_closing_voice_reply_closes_upstream_stream(monkeypatch: pytest.MonkeyPatch) -> None:
    closed = False

    async def scripted_reply(*args):
        nonlocal closed
        try:
            yield "First synthetic delta"
            yield "Unsent synthetic delta"
        finally:
            closed = True

    monkeypatch.setattr(voice_routes, "stream_reply", scripted_reply)
    settings = get_settings().model_copy(
        update={
            "voice_enabled": True,
            "voice_groq_free_tier": True,
            "groq_api_key": SecretStr("fixture-only"),
        }
    )
    request = Request({"type": "http", "headers": [(b"accept", b"text/event-stream")]})
    reply = await voice_routes.voice_reply(
        request, VoiceReplyRequest(message="A synthetic question"), Identity("fixture"), settings
    )
    assert isinstance(reply, StreamingResponse)
    body = cast(AsyncGenerator[str, None], reply.body_iterator)
    try:
        assert "First synthetic delta" in await anext(body)
    finally:
        await body.aclose()
    assert closed


def test_voice_expiration_rejects_confirmation(client: TestClient, enabled: None) -> None:
    headers = {"X-Dev-User": f"voice-expiry-{uuid4()}", "Idempotency-Key": str(uuid4())}
    response = client.post(
        "/v1/voice/actions", headers=headers, json={"kind": "task", "title": "Expired fixture"}
    )
    assert response.status_code == 201
    action_id = UUID(response.json()["id"])
    with SessionLocal() as session:
        action = session.get(VoiceAction, action_id)
        assert action is not None
        action.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        session.commit()
    result = client.post(f"/v1/voice/actions/{action_id}/confirm", headers=headers)
    assert result.status_code == 409
    assert result.json()["error"]["code"] == "voice_action_closed"
    assert client.get("/v1/tasks", headers=headers).json() == []


def test_simultaneous_voice_confirms_create_one_record(client: TestClient, enabled: None) -> None:
    headers = {"X-Dev-User": f"voice-concurrent-{uuid4()}", "Idempotency-Key": str(uuid4())}
    preview = client.post(
        "/v1/voice/actions", headers=headers, json={"kind": "task", "title": "Concurrent fixture"}
    )
    assert preview.status_code == 201
    endpoint = f"/v1/voice/actions/{preview.json()['id']}/confirm"
    start = Barrier(2, timeout=5)

    def confirm() -> httpx.Response:
        start.wait()
        return client.post(endpoint, headers=headers)

    with ThreadPoolExecutor(2) as pool:
        first, second = pool.submit(confirm), pool.submit(confirm)
        responses = [first.result(timeout=10), second.result(timeout=10)]
    assert [response.status_code for response in responses] == [200, 200]
    assert responses[0].json() == responses[1].json()
    assert [entry["id"] for entry in client.get("/v1/tasks", headers=headers).json()] == [
        responses[0].json()["record_id"]
    ]


@pytest.mark.asyncio
async def test_provider_timeout_redacted_and_releases_active_slot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    guard = voice_provider.ProviderGuard()
    monkeypatch.setitem(voice_provider.guards, "chat", guard)
    settings = get_settings().model_copy(
        update={
            "voice_enabled": True,
            "voice_groq_free_tier": True,
            "groq_api_key": SecretStr("fixture-only"),
        }
    )

    async def timeout(*args, **kwargs):
        raise httpx.ReadTimeout("fixture details must stay private")

    monkeypatch.setattr(voice_provider, "fetch_response", timeout)
    with pytest.raises(ApiError) as failure:
        await voice_provider.call_groq(settings, "synthetic", "chat", "chat/completions")
    assert failure.value.code == "voice_provider_timeout"
    assert failure.value.status_code == 504
    assert "fixture" not in failure.value.message
    assert not guard.active

    async def recovered(*args, **kwargs):
        return {"fixture": "recovered"}

    monkeypatch.setattr(voice_provider, "fetch_response", recovered)
    assert await voice_provider.call_groq(settings, "synthetic", "chat", "chat/completions") == {
        "fixture": "recovered"
    }
    assert not guard.active


@pytest.mark.asyncio
async def test_provider_observation_records_only_numeric_quota_and_usage() -> None:
    observed = voice_provider.ProviderObservation()
    headers = {"x-ratelimit-remaining-requests": "13", "x-ratelimit-remaining-tokens": "invalid"}
    event = {
        "choices": [{"delta": {"content": "Synthetic reply"}}],
        "model": "fixture/model",
        "x_groq": {"usage": {"total_tokens": 12, "prompt_tokens": -1, "completion_tokens": True}},
    }
    observed.record_headers(headers)
    stream = httpx.Response(200, text=f"data: {json.dumps(event)}\n\ndata: [DONE]\n\n")
    assert [chunk async for chunk in voice_provider.reply_deltas(stream, observed)] == [
        "Synthetic reply"
    ]
    assert observed.tokens == {"total_tokens": 12}
    assert observed.quota == {"requests": 13}
    assert observed.model == "fixture/model"


@pytest.mark.asyncio
async def test_provider_invalid_payload_uses_safe_failure_then_accepts_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    guard = voice_provider.ProviderGuard()
    monkeypatch.setitem(voice_provider.guards, "chat", guard)
    settings = get_settings().model_copy(
        update={
            "voice_enabled": True,
            "voice_groq_free_tier": True,
            "groq_api_key": SecretStr("fixture-only"),
        }
    )
    replies = iter(
        (httpx.Response(200, text='{"truncated"'), httpx.Response(200, json={"ok": True}))
    )
    transport = httpx.MockTransport(lambda _: next(replies))
    async_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kwargs: async_client(transport=transport, **kwargs)
    )
    with pytest.raises(ApiError) as failure:
        await voice_provider.call_groq(settings, "synthetic", "chat", "chat/completions")
    assert failure.value.code == "voice_provider_unavailable"
    assert "truncated" not in failure.value.message
    assert not guard.active
    assert await voice_provider.call_groq(settings, "synthetic", "chat", "chat/completions") == {
        "ok": True
    }


@pytest.mark.asyncio
async def test_provider_auth_rejection_is_redacted_and_not_retried() -> None:
    calls = 0

    def reject(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(401, json={"error": "synthetic private provider response"})

    observation = voice_provider.ProviderObservation()
    async with httpx.AsyncClient(transport=httpx.MockTransport(reject)) as client:
        with pytest.raises(ApiError) as result:
            await voice_provider.fetch_response(
                client,
                "https://voice.example.test/chat",
                voice_provider.ProviderGuard(),
                observation=observation,
            )
    assert calls == 1
    assert observation.http_status == 401
    assert result.value.code == "voice_provider_auth_rejected"
    assert "private" not in result.value.message


@pytest.mark.asyncio
async def test_provider_stream_allows_bounded_sse_overhead_and_terminal_at_eof() -> None:
    observed = voice_provider.ProviderObservation()
    envelope = {
        "id": "chatcmpl-synthetic",
        "model": "openai/gpt-oss-20b",
        "object": "chat.completion.chunk",
        "choices": [{"index": 0, "delta": {"reasoning": "Consider the synthetic study plan."}}],
    }
    reasoning = f"data: {json.dumps(envelope)}\n\n"
    visible = 'data: {"choices":[{"delta":{"content":"Review the rubric."}}]}\n\n'
    response = httpx.Response(200, text=reasoning * 400 + visible + "data: [DONE]")
    assert [part async for part in voice_provider.reply_deltas(response, observed)] == [
        "Review the rubric."
    ]
    assert observed.stream_bytes > voice_provider.MAX_PROVIDER_BYTES
    assert observed.stream_bytes < voice_provider.MAX_PROVIDER_STREAM_BYTES
