from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import uuid4
from wave import open as wav_open

import httpx
import ori_api.voice_routes as voice_routes
import pytest
from fastapi.testclient import TestClient
from ori_api.config import get_settings
from ori_api.errors import ApiError
from ori_api.services import voice_provider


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
    assert client.post("/v1/voice/reply", json={"message": "Hello"}).status_code == 503


def test_voice_switch_off_blocks_actions(client: TestClient) -> None:
    assert not client.get("/v1/voice/config").json()["enabled"]
    assert (
        client.post(
            "/v1/voice/actions",
            headers={"Idempotency-Key": str(uuid4())},
            json={"kind": "task", "title": "Sample"},
        ).status_code
        == 404
    )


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
