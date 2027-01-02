import asyncio
import base64
from pathlib import Path
from threading import Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from ori_api.config import Settings
from ori_api.friday_models import (
    BackgroundResearch,
    FridayConfig,
    GuideFollowup,
    ProjectOperation,
)
from ori_api.services import friday_jobs
from ori_api.services.friday_execution import FridayExecution, GuideContext
from ori_api.services.friday_exports import render_interview_guide
from ori_api.services.friday_guides import load_guide, save_guide
from ori_api.services.friday_project import run_project_operation
from ori_api.services.friday_tools import propose_tool, resolve_guide_followup
from ori_intelligence.gemini_live import LiveCall
from ori_intelligence.gemini_tasks import InterviewAnswer, InterviewGuide
from pydantic import ValidationError


@pytest.fixture
def research() -> BackgroundResearch:
    return BackgroundResearch(
        title="Fixture Kubernetes research",
        question="Summarize the role of a Pod.",
        sources=["https://kubernetes.io/docs/concepts/workloads/pods/"],
    )


def test_background_job_is_idempotent_and_owner_scoped(client: TestClient, research) -> None:
    subject = "job-owner-" + uuid4().hex
    headers = {"X-Dev-User": subject}
    other = {"X-Dev-User": "other-" + uuid4().hex}
    job_id = uuid4()
    job = friday_jobs.queue_research(subject, job_id, research, 20)
    assert friday_jobs.queue_research(subject, job_id, research, 20) == job
    route = f"/v1/friday/jobs/{job_id}"
    assert client.get("/v1/friday/jobs", headers=headers).json()[0]["id"] == str(job_id)
    assert client.get("/v1/friday/jobs", headers=other).json() == []
    assert client.get(f"{route}/artifact", headers=other).status_code == 404
    assert client.post(f"{route}/cancel", headers=other).status_code == 404
    assert client.get(f"{route}/artifact", headers=headers).status_code == 409
    assert client.post(f"{route}/cancel", headers=headers).json()["status"] == "cancelled"
    assert client.post(f"{route}/cancel", headers=headers).json()["status"] == "cancelled"


async def test_worker_cancellation_cannot_be_overwritten(
    client: TestClient, research: BackgroundResearch, monkeypatch: pytest.MonkeyPatch
) -> None:
    subject, job_id = "cancel-" + uuid4().hex, uuid4()
    friday_jobs.queue_research(subject, job_id, research, 20)
    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def research_fixture(*_):
        started.set()
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(friday_jobs, "_research", research_fixture)
    worker = asyncio.create_task(friday_jobs.process_research_job(Settings()))
    try:
        await asyncio.wait_for(started.wait(), 5)
        response = await asyncio.to_thread(
            client.post, f"/v1/friday/jobs/{job_id}/cancel", headers={"X-Dev-User": subject}
        )
        assert response.json()["status"] == "cancelled"
        assert await asyncio.wait_for(worker, 5)
        assert cancelled.is_set()
        friday_jobs._update(job_id, status="completed", filename="wrong.pdf", artifact=b"wrong")
        rows = client.get("/v1/friday/jobs", headers={"X-Dev-User": subject}).json()
        assert rows[0]["status"] == "cancelled" and rows[0]["filename"] is None
    finally:
        if not worker.done():
            worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)


async def test_guide_followups_bind_approved_snapshot(tmp_path: Path, monkeypatch) -> None:
    settings = Settings(
        friday_enabled=True,
        gemini_live_enabled=True,
        gemini_free_tier=True,
        gemini_live_model="fixture-live",
        gemini_api_key="fixture-key",
        gemini_fast_model="fixture-fast",
        friday_export_folder="study",
    )
    config = FridayConfig(
        enabled=True,
        name="Friday",
        live_available=True,
        desktop_available=True,
        browser_available=False,
        screen_sharing_available=False,
        file_operations_available=True,
        memory_available=False,
        wake_word=None,
    )
    session = FridayExecution(settings, config, set())
    session.roots = {"study": tmp_path}
    sources = [{"url": "https://kubernetes.io/docs/concepts/workloads/pods/", "title": "Pods"}]
    guide = InterviewGuide(
        questions=[
            InterviewAnswer(
                question="What is a Pod?",
                answer="A Pod is the unit that Kubernetes schedules.",
                citations=[1],
            )
        ]
    )
    artifact, _ = render_interview_guide(guide, sources)
    await asyncio.to_thread(session.keep_artifact, artifact, uuid4())
    assert session.generated
    original = GuideContext(guide, sources, session.generated)
    session.guide_context = original
    call = LiveCall("explain", "guide_followup", {"action": "explain", "answer": 1})
    selection = propose_tool(call, config, set(), settings, guide=original)
    assert selection is not None and selection.guide is original
    detail, download = await session.follow_guide(
        GuideFollowup(action="explain", answer=1), original, uuid4(), lambda: pytest.fail()
    )
    assert detail["answer"] == guide.questions[0].answer and download is None
    assert propose_tool(call, config, set(), settings, guide=None) is None
    assert (
        propose_tool(
            LiveCall("bad", "guide_followup", {"action": "explain", "answer": 2}),
            config,
            set(),
            settings,
            guide=original,
        )
        is None
    )

    async def revise(_key, _model, _action, previous, selected_sources, _n):
        assert previous is guide and selected_sources == sources
        return InterviewGuide(
            questions=[
                previous.questions[0].model_copy(
                    update={"answer": "A longer explanation with evidence."}
                )
            ]
        )

    monkeypatch.setattr("ori_api.services.friday_execution.revise_interview_guide", revise)
    reserved = []
    details, download = await session.follow_guide(
        GuideFollowup(action="expand"), original, uuid4(), lambda: reserved.append(True)
    )
    assert reserved == [True] and download is not None
    assert (tmp_path / details["saved_file"]).read_bytes() == base64.b64decode(download.data)
    assert (tmp_path / original.saved[1]).read_bytes() == base64.b64decode(artifact.data)
    with pytest.raises(ValueError, match="changed"):
        await session.follow_guide(GuideFollowup(action="expand"), original, uuid4(), lambda: None)


def test_project_review_checks_current_source_and_never_applies(tmp_path: Path) -> None:
    roots = {"fixture": tmp_path}
    item = tmp_path / "sample.py"
    item.write_text("def example(:\n    return 42\n", encoding="utf-8")
    check = ProjectOperation(
        kind="project", action="check_syntax", project="fixture", path=item.name
    )
    assert run_project_operation(roots, set(), check, Event())["line"] == 1
    review = ProjectOperation(
        kind="project",
        action="review_change",
        project="fixture",
        path=item.name,
        original="def example(:",
        replacement="def example():",
    )
    result = run_project_operation(roots, set(), review, Event())
    assert "+def example():" in result["diff"] and not result["applied"]
    assert item.read_text(encoding="utf-8").startswith("def example(:")
    with pytest.raises(ValidationError):
        ProjectOperation.model_validate({**review.model_dump(), "command": "arbitrary"})
    with pytest.raises(ValueError, match="fixed test recipe"):
        run_project_operation(
            roots,
            set(),
            ProjectOperation(kind="project", action="run_tests", project="fixture"),
            Event(),
        )


@pytest.mark.parametrize(
    ("utterance", "expected"),
    [
        ("Explain me second answer.", {"action": "explain", "answer": 2}),
        ("Friday, make that PDF more detailed.", {"action": "expand"}),
        ("Add five more questions.", {"action": "append", "count": 5}),
        ("Translate the document into Telugu.", {"action": "translate_telugu"}),
        ("Open the file we created earlier.", {"action": "open"}),
        ("Explain the first and second answers.", None),
        ("Delete the second answer.", None),
    ],
)
def test_guide_reference_fallback_only_resolves_explicit_supported_requests(
    utterance: str, expected: dict[str, object] | None
) -> None:
    result = resolve_guide_followup(utterance)
    assert (result.arguments if result else None) == expected


def test_verified_guide_stays_available_to_its_owner_after_reconnect(tmp_path: Path) -> None:
    subject = "guide-owner-" + uuid4().hex
    sources = [{"url": "https://kubernetes.io/", "title": "Kubernetes"}]
    guide = InterviewGuide(
        questions=[
            InterviewAnswer(question="What is a Pod?", answer="A deployable unit.", citations=[1])
        ]
    )
    document, _ = render_interview_guide(guide, sources)
    path = tmp_path / document.name
    path.write_bytes(base64.b64decode(document.data))
    context = GuideContext(guide, sources, ("study", path.name))
    save_guide(subject, context)
    assert load_guide(subject, {"study": tmp_path}) == context
    assert load_guide("other-" + uuid4().hex, {"study": tmp_path}) is None
    assert load_guide(subject, {}) is None
