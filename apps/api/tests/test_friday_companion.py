"""Acceptance fixtures for Friday's real filesystem and browser operations."""

import base64
import json
import os
import sys
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from ori_api.config import Settings, get_settings
from ori_api.friday_models import (
    BrowserOperation,
    ComputerPlan,
    FileOperation,
    FridayActivity,
    FridayConfig,
)
from ori_api.main import app
from ori_api.services.friday_browser import FridayBrowser
from ori_api.services.friday_companion import checked_project_path, run_file_operation
from ori_api.services.friday_execution import KUBERNETES_ORIGIN, FridayExecution
from ori_api.services.friday_tools import declarations, propose_tool
from ori_intelligence.gemini_live import LiveCall
from ori_intelligence.gemini_tasks import InterviewAnswer, InterviewGuide
from pypdf import PdfReader


def files(action: str, path: str = "", target: str = "", text: str = "") -> FileOperation:
    return FileOperation.model_validate(
        {
            "kind": "file",
            "action": action,
            "project": "ori",
            "path": path,
            "target": target,
            "text": text,
        }
    )


def test_file_operations_organize_preview_and_boundary(tmp_path: Path) -> None:
    project = tmp_path / "project"
    project.mkdir()
    roots = {"ori": project}
    (tmp_path / "private.txt").write_text("outside project")
    (project / "README.md").write_text("Verifiable Kubernetes notes", encoding="utf-8")
    (project / ".env").write_text("synthetic-secret", encoding="utf-8")
    os.link(tmp_path / "private.txt", project / "linked.txt")
    assert run_file_operation(roots, files("read", "README.md"))["text"] == (
        "Verifiable Kubernetes notes"
    )
    assert run_file_operation(roots, files("find", text="readme"))["entries"] == [
        {"path": "README.md", "directory": False},
    ]
    assert run_file_operation(roots, files("search_text", text="Kubernetes"))["entries"]
    preview = run_file_operation(roots, files("organize_preview"))
    assert preview["entries"] == [{"path": "README.md", "suggested_path": "md/README.md"}]
    assert not (project / "md").exists()
    run_file_operation(roots, files("mkdir", "md"))
    run_file_operation(roots, files("copy", "README.md", "md/second.md"))
    with pytest.raises(ValueError, match="unused destination"):
        run_file_operation(roots, files("move", "README.md", "md/second.md"))
    run_file_operation(roots, files("rename", "md/second.md", "md/renamed.md"))
    run_file_operation(roots, files("move", "README.md", "md/README.md"))
    assert (project / "md" / "README.md").read_text() == "Verifiable Kubernetes notes"
    assert not (project / "README.md").exists()
    for path in ("../private.txt", "C:/private.txt", ".env", "linked.txt", "md/README.md:secret"):
        with pytest.raises(ValueError):
            checked_project_path(roots, "ori", path)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows companion activation")
def test_approved_local_websocket_changes_files_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for key, value in {
        "ORI_ENV": "development",
        "ORI_AUTH_PROVIDER": "development",
        "ORI_WEB_ORIGIN": "http://127.0.0.1:43100",
        "FRIDAY_ENABLED": "true",
        "GEMINI_API_KEY": "",
        "GROQ_API_KEY": "",
        "FRIDAY_DESKTOP_ENABLED": "true",
        "FRIDAY_FILE_OPERATIONS_ENABLED": "true",
        "FRIDAY_PROJECT_FOLDERS": json.dumps({"demo": str(tmp_path)}),
    }.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    try:
        with (
            TestClient(app, client=("127.0.0.1", 41000)) as client,
            client.websocket_connect(
                "ws://127.0.0.1/v1/friday/live",
                headers={"origin": "http://127.0.0.1:43100"},
            ) as session,
        ):
            session.send_json({"kind": "start", "local": True})
            assert session.receive_json()["kind"] == "ready"
            session.send_json(
                {"kind": "text", "text": "file create_text demo | notes.txt | Evidence"}
            )
            proposal = session.receive_json()
            assert proposal["tool"] == "computer_plan"
            assert not (tmp_path / "notes.txt").exists()
            decision = {"kind": "decision", "approval_id": proposal["approval_id"], "approve": True}
            session.send_json(decision)
            session.send_json(decision)
            assert session.receive_json()["status"] == "started"
            assert session.receive_json()["status"] == "completed"
            assert session.receive_json()["status"] == "completed"
            session.send_json({"kind": "text", "text": "read notes.txt"})
            proposal = session.receive_json()
            assert "notes.txt" in proposal["summary"]
            assert (tmp_path / "notes.txt").read_text() == "Evidence"
    finally:
        get_settings.cache_clear()


async def test_workflow_emits_observed_results_and_saves_a_pdf(tmp_path: Path) -> None:
    settings = Settings(
        friday_project_folders=json.dumps({"ori": str(tmp_path)}), friday_export_folder="ori"
    )
    config = FridayConfig(
        enabled=True,
        name="Friday",
        live_available=False,
        desktop_available=True,
        browser_available=False,
        screen_sharing_available=False,
        file_operations_available=True,
        memory_available=False,
        wake_word=None,
    )
    execution = FridayExecution(settings, config, set())
    execution.roots = {"ori": tmp_path}
    (tmp_path / "README.md").write_text("Review the pod lifecycle.", encoding="utf-8")
    steps = ComputerPlan.model_validate(
        {
            "steps": [
                {"operation": files("read", "README.md").model_dump()},
                {
                    "operation": {
                        "kind": "document",
                        "document": {"format": "pdf", "title": "Study guide"},
                        "include_results": [1],
                    },
                    "after": [1],
                },
                {"operation": files("read", "missing.txt").model_dump()},
                {
                    "operation": files("mkdir", "unapproved-by-dependency").model_dump(),
                    "after": [3],
                },
            ]
        }
    )
    events = []

    async def progress(event):
        events.append(event.status)

    result, download = await execution.run(steps, uuid4(), "test-owner", progress)
    assert [step["status"] for step in result] == ["completed", "completed", "failed", "skipped"]
    assert events == [
        "started",
        "completed",
        "started",
        "completed",
        "started",
        "failed",
        "skipped",
    ]
    assert download is not None and execution.generated
    saved = tmp_path / execution.generated[1]
    assert saved.read_bytes() == base64.b64decode(download.data)
    assert "pod lifecycle" in PdfReader(saved).pages[0].extract_text()
    assert not (tmp_path / "unapproved-by-dependency").exists()


async def test_kubernetes_interview_proposes_only_the_scoped_workflow(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = Settings(
        friday_enabled=True,
        gemini_live_enabled=True,
        gemini_free_tier=True,
        gemini_api_key="test-key",
        gemini_live_model="test-live",
        gemini_fast_model="test-fast",
        friday_project_folders=json.dumps({"study": str(tmp_path)}),
        friday_export_folder="study",
        friday_browser_origins=KUBERNETES_ORIGIN,
    )
    config = FridayConfig(
        enabled=True,
        name="Friday",
        live_available=True,
        desktop_available=True,
        browser_available=True,
        screen_sharing_available=False,
        file_operations_available=True,
        memory_available=False,
        wake_word=None,
        browser_automation_available=True,
    )
    origins = {KUBERNETES_ORIGIN}
    call = LiveCall("guide", "prepare_kubernetes_interview", {})
    proposal = propose_tool(call, config, origins, settings)
    assert proposal is not None
    assert "test-fast" in proposal.preview.summary
    assert not proposal.launch_editor and not proposal.open_viewer
    assert "VS Code" not in proposal.preview.summary
    compound = propose_tool(
        call,
        config,
        origins,
        settings,
        requested_input="Friday generate a Kubernetes study material for the interview "
        "and in that explain me second answer.",
    )
    assert compound and compound.explain_answer == 2 and not compound.launch_editor
    assert "answer 2" in compound.preview.summary and "VS Code" not in compound.preview.summary
    launch = propose_tool(
        call,
        config,
        origins,
        settings,
        requested_input="Friday, open VS Code, research Kubernetes and prepare a PDF.",
    )
    assert launch and launch.launch_editor and launch.open_viewer
    negated = propose_tool(
        call,
        config,
        origins,
        settings,
        requested_input="Don't open VS Code. Generate a PDF.",
    )
    assert negated and not negated.launch_editor
    assert not list(tmp_path.iterdir())
    assert call.name in {declaration["name"] for declaration in declarations(config, settings)}
    assert (
        propose_tool(
            LiveCall("guide", call.name, {"path": "../outside.pdf"}), config, origins, settings
        )
        is None
    )
    assert propose_tool(call, config, set(), settings) is None
    assert (
        propose_tool(
            call, config.model_copy(update={"desktop_available": False}), origins, settings
        )
        is None
    )

    execution = FridayExecution(settings, config, origins)
    events: list[FridayActivity] = []
    provider_calls: list[str] = []
    targets: list[str] = []
    opened: list[Path] = []

    async def browser_run(
        self: FridayBrowser, operation: BrowserOperation, *, main_content: bool = False
    ) -> tuple[dict[str, Any], None]:
        if operation.action == "open":
            targets.append(operation.url)
            return {}, None
        assert operation.action == "read" and main_content
        return {"url": targets[-1], "title": "Kubernetes", "text": "A public excerpt. " * 20}, None

    async def synthesize(
        key: str, model: str, sources: list[dict[str, str]]
    ) -> tuple[InterviewGuide, dict[str, int]]:
        assert key == "test-key" and model == "test-fast"
        assert [source["url"] for source in sources] == targets
        assert len(targets) == 4 and all(url.startswith(KUBERNETES_ORIGIN) for url in targets)
        provider_calls.append("synthesis")
        return InterviewGuide(
            questions=[
                InterviewAnswer(
                    question=f"What is concept {i}?",
                    answer="An example answer grounded in the excerpt [1].",
                    citations=[i % 4 + 1],
                )
                for i in range(6)
            ]
        ), {"total_token_count": 42}

    def open_file(roots: dict[str, Path], operation: FileOperation, *_: object) -> dict[str, bool]:
        assert operation.action == "open"
        path = checked_project_path(roots, operation.project, operation.path)
        assert "References" in " ".join(page.extract_text() for page in PdfReader(path).pages)
        opened.append(path)
        return {"os_accepted": True}

    async def progress(event: FridayActivity) -> None:
        events.append(event)

    module = "ori_api.services.friday_execution"
    monkeypatch.setattr(FridayBrowser, "run", browser_run)
    monkeypatch.setattr(f"{module}.synthesize_interview_guide", synthesize)
    monkeypatch.setattr(
        f"{module}.run_desktop_operation", lambda *_: {"app": "code", "os_accepted": True}
    )
    monkeypatch.setattr(f"{module}.run_file_operation", open_file)
    steps, artifact = await execution.run_kubernetes_interview(
        proposal.preview.approval_id, progress, lambda: provider_calls.append("budget")
    )
    assert [step["status"] for step in steps] == ["completed"] * 4
    assert [event.status for event in events] == ["started", "completed"] * 4
    assert provider_calls == ["budget", "synthesis"]
    assert steps[2]["result"]["usage"] == {"total_token_count": 42}
    assert artifact is not None and opened[0].read_bytes() == base64.b64decode(artifact.data)
    page_text = " ".join(page.extract_text() for page in PdfReader(opened[0]).pages)
    assert "excerpt [1]" not in page_text
    with pytest.raises(ValueError, match="unavailable"):
        await execution.run_kubernetes_interview(uuid4(), progress, lambda: None)


@pytest.fixture
def browser_site() -> Iterator[tuple[str, list[str]]]:
    requests: list[str] = []

    class Site(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            pass

        def do_POST(self) -> None:
            requests.append("POST")
            self.send_response(204)
            self.end_headers()

        def do_GET(self) -> None:
            requests.append(self.path)
            if self.path == "/redirect":
                self.send_response(302)
                self.send_header("Location", "/details")
                self.end_headers()
                return
            html = {
                "/details": "<title>Details</title><h1>Containers</h1><p>Notes on pods.</p>",
                "/notes.txt": "Verified browser download",
            }.get(
                self.path,
                """<title>Research</title><h1>Kubernetes</h1>
                <label>topic <input type="text"></label>
                <button type="button" onclick="this.innerText='Opened'">Reveal</button>
                <button type="button" onclick="fetch('/write',{method:'POST'})">
                  Attempt write
                </button>
                <form><button type="submit">Submit</button></form>
                <a href="/details">Read the notes</a>""",
            )
            body = html.encode()
            self.send_response(200)
            self.send_header(
                "Content-Type", "text/html" if ".txt" not in self.path else "text/plain"
            )
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", requests
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)


async def test_real_playwright_browser_stays_in_approved_origins(browser_site) -> None:
    origin, requests = browser_site
    browser = FridayBrowser({origin}, origin + "/?q={query}", headless=True)

    async def run(action: str, **arguments):
        return await browser.run(
            BrowserOperation.model_validate({"kind": "browser", "action": action, **arguments})
        )

    try:
        await run("search", text="Kubernetes guides")
        assert "/?q=Kubernetes+guides" in requests
        assert (await run("fill", text="topic", value="SRE"))[0]["value_verified"]
        await run("click", text="Reveal")
        assert "Opened" in (await run("read"))[0]["text"]
        await run("click", text="Attempt write")
        with pytest.raises(ValueError, match="form submission"):
            await run("click", text="Submit")
        assert (await run("links"))[0]["links"][0]["title"] == "Read the notes"
        assert (await run("open_result", index=1))[0]["title"] == "Details"
        assert len((await run("tabs"))[0]["tabs"]) == 2
        await run("switch_tab", index=1)
        details, artifact = await run("download", url=f"{origin}/notes.txt")
        assert (
            details["bytes"]
            and artifact
            and base64.b64decode(artifact.data).startswith(b"Verified")
        )
        with pytest.raises(ValueError, match="outside"):
            await run("open", url="https://other.example/")
        assert "POST" not in requests
    finally:
        await browser.close()
