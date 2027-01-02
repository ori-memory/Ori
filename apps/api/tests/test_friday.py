import asyncio
import json
import sys
from base64 import b64decode
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from io import BytesIO
from pathlib import Path
from typing import Any
from uuid import uuid4
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from ori_api import friday_routes
from ori_api.config import get_settings
from ori_api.services import friday_tools
from ori_intelligence.gemini_live import LiveCall, LiveCancellation, LiveEvent
from pypdf import PdfReader
from starlette.websockets import WebSocketDisconnect

ORIGIN = "http://127.0.0.1:43100"
SECURE_TEST_SOCKET = "wss://testserver/v1/friday/live"


class LiveFixture:
    def __init__(self) -> None:
        self.connected = 0
        self.declarations: list[dict[str, Any]] = []
        self.messages: list[dict[str, Any]] = []
        self.responses: list[dict[str, Any]] = []

    @asynccontextmanager
    async def open(
        self, key: str, model: str, instruction: str, declarations: list[dict[str, Any]]
    ) -> AsyncIterator["LiveFixture"]:
        assert model == "gemini-live-1"
        assert "Friday" in instruction
        self.connected += 1
        self.declarations = declarations
        self.queue: asyncio.Queue[LiveCall | LiveEvent | LiveCancellation] = asyncio.Queue()
        self.interview_release = asyncio.Event()
        yield self

    async def send_input(self, data: dict[str, Any]) -> None:
        self.messages.append(data)
        if data.get("text") == "List my open tasks":
            await self.queue.put(LiveCall("tasks-1", "workspace_tasks", {}))
        elif data.get("text") == "Create the requested task":
            await self.queue.put(
                LiveCall(
                    "create-1",
                    "create_record",
                    {
                        "record": {"kind": "task", "title": "Friday approved task"},
                    },
                )
            )
        elif data.get("text") == "Launch an unsupported program":
            await self.queue.put(LiveCall("unknown-1", "desktop_launch", {"app": "powershell"}))
        elif data.get("text") == "Cancel proposed tool":
            await self.queue.put(LiveCancellation(("tasks-1",)))
        elif isinstance(data.get("text"), str) and data["text"].startswith("Guide call "):
            await self.queue.put(LiveCall(data["text"], "prepare_kubernetes_interview", {}))
        elif data.get("text") == "Release guide":
            self.interview_release.set()
        elif data.get("text") == "Plan next week":
            await self.queue.put(
                LiveCall(
                    "plan-1",
                    "assisted_work",
                    {
                        "task": "plan",
                        "prompt": "Plan next week",
                    },
                )
            )
        elif data.get("audioStreamEnd"):
            await self.queue.put(LiveEvent("input_text", "Audio transcript fixture"))
            await self.queue.put(LiveEvent("audio", "AAAAAA=="))
            await self.queue.put(LiveEvent("turn_complete"))

    async def respond(self, call: LiveCall, result: dict[str, Any]) -> None:
        self.responses.append(result)
        await self.queue.put(LiveEvent("output_text", result["status"]))
        await self.queue.put(LiveEvent("turn_complete"))

    async def events(self) -> AsyncIterator[LiveEvent | LiveCall | LiveCancellation]:
        while True:
            yield await self.queue.get()


@pytest.fixture
def live(monkeypatch: pytest.MonkeyPatch) -> Iterator[LiveFixture]:
    for key, value in {
        "FRIDAY_ENABLED": "true",
        "GEMINI_LIVE_ENABLED": "true",
        "GEMINI_FREE_TIER": "true",
        "GEMINI_API_KEY": "synthetic-friday-credential",
        "GROQ_API_KEY": "",
        "GEMINI_LIVE_MODEL": "gemini-live-1",
        "FRIDAY_REQUIRE_CONFIRMATION": "true",
        "FRIDAY_ALLOW_PAID_FALLBACK": "false",
        "ORI_WEB_ORIGIN": ORIGIN,
        "ORI_AUTH_PROVIDER": "development",
        "ORI_DEV_SUBJECT": f"friday-owner-{uuid4()}",
    }.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    fixture = LiveFixture()
    monkeypatch.setattr(friday_routes, "open_gemini_live", fixture.open)
    monkeypatch.setattr(friday_routes, "_active_subjects", set())
    monkeypatch.setattr(friday_routes, "_recent_sessions", friday_routes.deque())
    monkeypatch.setattr(friday_routes, "_provider_requests", 0)
    monkeypatch.setattr(friday_routes, "_quota_retry_at", 0.0)
    yield fixture
    get_settings.cache_clear()


def test_friday_free_plan_gate_and_origin_check(
    client: TestClient, live: LiveFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get("/v1/friday/config").json()["live_available"]
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": "https://other.example"}),
    ):
        pass
    monkeypatch.setenv("GEMINI_FREE_TIER", "false")
    get_settings.cache_clear()
    response = client.get("/v1/friday/config").json()
    assert response["enabled"] and not response["live_available"]
    assert "synthetic-friday-credential" not in str(response)
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "quota"
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start", "local": True})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "Open my notes"})
        proposal = ws.receive_json()
        assert proposal["command"] == "Open my notes"
        ws.send_json({"kind": "decision", "approval_id": proposal["approval_id"], "approve": True})
        assert ws.receive_json()["status"] == "review_requested"
    assert live.connected == 0


def test_friday_screen_question_sends_only_visual_findings_to_live(
    client: TestClient, live: LiveFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FRIDAY_SCREEN_SHARING_ENABLED", "true")
    monkeypatch.setenv("GEMINI_FAST_MODEL", "test-fast")
    get_settings.cache_clear()
    visual = b"\xff\xd8\xff" + b"fixture" + b"\xff\xd9"
    frames = []

    async def analyze(key, model, mime, data, *, question):
        frames.append((model, mime, data, question))
        return "The fixture visibly reports a missing closing parenthesis."

    async def send_input(data):
        live.messages.append(data)
        await live.queue.put(LiveEvent("output_text", "The result is ready."))

    monkeypatch.setattr(friday_routes, "summarize_attachment", analyze)
    monkeypatch.setattr(live, "send_input", send_input)
    from base64 import b64encode

    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json(
            {
                "kind": "screen",
                "jpeg": b64encode(visual).decode(),
                "question": "Explain the visible error.",
            }
        )
        assert ws.receive_json()["value"] == "The result is ready."
    assert frames == [("test-fast", "image/jpeg", visual, "Explain the visible error.")]
    assert set(live.messages[0]) == {"text"}
    assert "missing closing parenthesis" in live.messages[0]["text"]


@pytest.mark.skipif(sys.platform != "win32", reason="Windows companion activation")
def test_friday_interview_deduplicates_active_and_completed_workflows(
    client: TestClient, live: LiveFixture, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    for name, value in {
        "ORI_ENV": "development",
        "FRIDAY_DESKTOP_ENABLED": "true",
        "FRIDAY_FILE_OPERATIONS_ENABLED": "true",
        "FRIDAY_BROWSER_ENABLED": "true",
        "FRIDAY_BROWSER_AUTOMATION_ENABLED": "true",
        "FRIDAY_BROWSER_ORIGINS": "https://kubernetes.io",
        "FRIDAY_PROJECT_FOLDERS": json.dumps({"study": str(tmp_path)}),
        "FRIDAY_EXPORT_FOLDER": "study",
        "GEMINI_FAST_MODEL": "test-fast",
    }.items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    executions = []

    async def run_interview(self, approval, progress, reserve, **scope):
        executions.append(approval)
        await live.interview_release.wait()
        return [{"status": "completed"}], None

    monkeypatch.setattr(friday_routes.FridayExecution, "run_kubernetes_interview", run_interview)
    local_client = TestClient(client.app, client=("127.0.0.1", 41000))
    with local_client.websocket_connect(
        "ws://127.0.0.1/v1/friday/live", headers={"origin": ORIGIN}
    ) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "Guide call initial"})
        first = ws.receive_json()
        assert first["kind"] == "proposal"
        ws.send_json({"kind": "decision", "approval_id": first["approval_id"], "approve": False})
        assert ws.receive_json()["status"] == "declined"
        assert ws.receive_json()["value"] == "declined"
        assert ws.receive_json()["kind"] == "turn_complete"

        ws.send_json({"kind": "text", "text": "Guide call retry"})
        retry = ws.receive_json()
        assert retry["kind"] == "proposal"
        ws.send_json({"kind": "decision", "approval_id": retry["approval_id"], "approve": True})
        ws.send_json({"kind": "text", "text": "Guide call active duplicate"})
        assert ws.receive_json()["value"] == "duplicate"
        assert ws.receive_json()["kind"] == "turn_complete"
        assert live.responses[-1]["original_result"] is None

        ws.send_json({"kind": "text", "text": "Release guide"})
        completed = ws.receive_json()
        assert completed["approval_id"] == retry["approval_id"]
        assert completed["status"] == "completed"
        assert ws.receive_json()["value"] == "completed"
        assert ws.receive_json()["kind"] == "turn_complete"

        ws.send_json({"kind": "text", "text": "Guide call completed duplicate"})
        assert ws.receive_json()["value"] == "duplicate"
        assert live.responses[-1]["original_result"]["status"] == "completed"
        assert len(executions) == 1


def test_friday_oidc_mode_requires_the_session_token(
    client: TestClient, live: LiveFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ORI_AUTH_PROVIDER", "oidc")
    get_settings.cache_clear()
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start", "token": None})
        assert ws.receive_json() == {"kind": "error", "value": "Sign in to start Friday."}
    assert not live.connected


def test_friday_api_429_leaves_local_commands_available(
    client: TestClient, live: LiveFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    from google.genai.errors import ClientError

    @asynccontextmanager
    async def exhausted(*args: Any) -> AsyncIterator[None]:
        raise ClientError(429, {"error": {"status": "RESOURCE_EXHAUSTED"}})
        yield

    monkeypatch.setattr(friday_routes, "open_gemini_live", exhausted)
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "quota"
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start", "local": True})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "Open my notes"})
        assert ws.receive_json()["command"] == "Open my notes"


def test_friday_routes_approved_planning_once_to_the_reasoning_model(
    client: TestClient, live: LiveFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_FAST_MODEL", "fast-fixture")
    monkeypatch.setenv("GEMINI_REASONING_MODEL", "reasoning-fixture")
    get_settings.cache_clear()
    requests: list[tuple[str, str, str]] = []

    async def plan(key: str, model: str, task: str, prompt: str, source: str):
        requests.append((model, task, prompt))
        return "Review your deadlines first.", []

    monkeypatch.setattr(friday_routes, "run_background_task", plan)
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "Plan next week"})
        proposal = ws.receive_json()
        assert proposal["tool"] == "assisted_work"
        assert not requests
        ws.send_json({"kind": "decision", "approval_id": proposal["approval_id"], "approve": True})
        assert ws.receive_json()["detail"] == "Review your deadlines first."
    assert requests == [("reasoning-fixture", "plan", "Plan next week")]


@pytest.mark.parametrize(
    ("format_name", "member"),
    [
        ("pdf", ""),
        ("docx", "word/document.xml"),
        ("xlsx", "xl/worksheets/sheet1.xml"),
        ("pptx", "ppt/slides/slide1.xml"),
    ],
)
def test_friday_builds_real_documents_in_local_mode(
    client: TestClient,
    live: LiveFixture,
    monkeypatch: pytest.MonkeyPatch,
    format_name: str,
    member: str,
) -> None:
    monkeypatch.setenv("FRIDAY_FILE_OPERATIONS_ENABLED", "true")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start", "local": True})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": f"export {format_name} Test report | Evidence"})
        proposal = ws.receive_json()
        assert proposal["tool"] == "export_document"
        ws.send_json({"kind": "decision", "approval_id": proposal["approval_id"], "approve": True})
        outcome = ws.receive_json()
        assert outcome["status"] == "completed"
        assert outcome["download"]["name"].endswith(f".{format_name}")
        output = BytesIO(b64decode(outcome["download"]["data"]))
        if member:
            with ZipFile(output) as archive:
                assert b"Evidence" in archive.read(member)
        else:
            assert "Evidence" in PdfReader(output).pages[0].extract_text()
    assert live.connected == 0


def test_friday_rejects_insecure_nonlocal_websockets(client: TestClient, live: LiveFixture) -> None:
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("ws://example.net/v1/friday/live", headers={"origin": ORIGIN}),
    ):
        pass
    assert not live.connected


def test_friday_stop_discards_pending_actions(client: TestClient, live: LiveFixture) -> None:
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "List my open tasks"})
        assert ws.receive_json()["kind"] == "proposal"
        ws.send_json({"kind": "stop"})
        assert ws.receive_json() == {
            "kind": "stopped",
            "value": "Stopped. 0 confirmed actions completed.",
        }
    assert not live.responses


def test_friday_media_is_relayed_and_unsupported_tools_are_rejected(
    client: TestClient, live: LiveFixture
) -> None:
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "audio", "data": "AAAAAA=="})
        ws.send_json({"kind": "audio_end"})
        assert ws.receive_json()["value"] == "Audio transcript fixture"
        assert ws.receive_json() == {"kind": "audio", "value": "AAAAAA=="}
        assert ws.receive_json()["kind"] == "turn_complete"
        ws.send_json({"kind": "text", "text": "Launch an unsupported program"})
        assert ws.receive_json()["value"] == "unavailable"
    assert live.messages[0] == {"audio": {"data": "AAAAAA==", "mimeType": "audio/pcm;rate=16000"}}
    assert {tool["name"] for tool in live.declarations} == {
        "workspace_command",
        "workspace_tasks",
        "create_record",
    }


def test_friday_tool_approval_reuses_owner_scoped_reads_and_confirmed_writes(
    client: TestClient, live: LiveFixture
) -> None:
    owner = {"X-Dev-User": get_settings().dev_subject}
    other = {"X-Dev-User": f"friday-other-{uuid4()}"}
    assert (
        client.post("/v1/tasks", json={"title": "Owner's paper"}, headers=owner).status_code == 201
    )
    assert (
        client.post("/v1/tasks", json={"title": "Other user's task"}, headers=other).status_code
        == 201
    )

    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "List my open tasks"})
        approval = ws.receive_json()
        assert approval["tool"] == "workspace_tasks"
        assert not live.responses
        ws.send_json({"kind": "decision", "approval_id": str(uuid4()), "approve": True})
        ws.send_json({"kind": "decision", "approval_id": approval["approval_id"], "approve": True})
        assert ws.receive_json()["status"] == "completed"
        assert ws.receive_json()["value"] == "completed"
        assert ws.receive_json()["kind"] == "turn_complete"
        assert [item["title"] for item in live.responses[0]["workspace_data"]] == ["Owner's paper"]

        ws.send_json({"kind": "text", "text": "Create the requested task"})
        creation = ws.receive_json()
        assert creation["tool"] == "create_record"
        assert "Friday approved task" not in client.get("/v1/tasks", headers=owner).text
        decision = {"kind": "decision", "approval_id": creation["approval_id"], "approve": True}
        ws.send_json(decision)
        ws.send_json(decision)
        result = ws.receive_json()
        assert result["status"] == "completed"
        assert ws.receive_json()["value"] == "completed"
        assert ws.receive_json()["kind"] == "turn_complete"
        assert client.get(f"/v1/tasks/{result['record_id']}", headers=other).status_code == 404
    tasks = client.get("/v1/tasks", headers=owner).json()
    assert [row["title"] for row in tasks].count("Friday approved task") == 1
    assert len(live.responses) == 2


def test_friday_provider_cancellation_invalidates_approval(
    client: TestClient, live: LiveFixture
) -> None:
    with client.websocket_connect(SECURE_TEST_SOCKET, headers={"origin": ORIGIN}) as ws:
        ws.send_json({"kind": "start"})
        assert ws.receive_json()["kind"] == "ready"
        ws.send_json({"kind": "text", "text": "List my open tasks"})
        approval = ws.receive_json()
        ws.send_json({"kind": "text", "text": "Cancel proposed tool"})
        assert ws.receive_json()["status"] == "expired"
        ws.send_json({"kind": "decision", "approval_id": approval["approval_id"], "approve": True})
    assert not live.responses


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com",
        "https://other.example",
        "https://example.com@other.example",
        "https://example.com\\@other.example",
        "https://example.com:444",
        "javascript:alert(1)",
    ],
)
def test_friday_browser_tool_rejects_unapproved_destinations(url: str) -> None:
    config = friday_routes.FridayConfig(
        enabled=True,
        name="Friday",
        live_available=True,
        browser_available=True,
        desktop_available=False,
        screen_sharing_available=False,
        file_operations_available=False,
        memory_available=False,
        wake_word=None,
    )
    assert (
        friday_tools.propose_tool(
            LiveCall("browser-1", "browser_open", {"url": url}), config, {"https://example.com"}
        )
        is None
    )


def test_friday_native_launch_uses_fixed_executable_after_validation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config = friday_routes.FridayConfig(
        enabled=True,
        name="Friday",
        live_available=True,
        browser_available=False,
        desktop_available=True,
        screen_sharing_available=False,
        file_operations_available=False,
        memory_available=False,
        wake_word=None,
    )
    proposal = friday_tools.propose_tool(
        LiveCall("desktop-1", "desktop_launch", {"app": "notepad"}),
        config,
        set(),
    )
    assert proposal is not None
    launches: list[tuple[list[str], dict[str, Any]]] = []
    monkeypatch.setenv("SYSTEMROOT", ".")
    monkeypatch.setattr(
        friday_tools.subprocess, "Popen", lambda args, **kw: launches.append((args, kw))
    )
    assert not launches
    assert friday_tools.execute_tool(proposal, "unused")[0].status == "completed"
    args, options = launches[0]
    assert len(args) == 1 and args[0].endswith("notepad.exe")
    assert "shell" not in options
