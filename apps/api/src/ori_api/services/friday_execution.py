"""Execute a bounded, explicitly reviewed Friday plan."""

import asyncio
import base64
import json
import logging
from collections.abc import Awaitable, Callable
from pathlib import Path
from threading import Event
from time import monotonic
from typing import Any, Literal
from uuid import UUID, uuid5

from ori_intelligence.gemini_live import quota_exhausted
from ori_intelligence.gemini_tasks import (
    revise_interview_guide,
    synthesize_interview_guide,
)

from ori_api.config import Settings
from ori_api.database import SessionLocal
from ori_api.friday_models import (
    BrowserOperation,
    ComputerPlan,
    ComputerStep,
    DesktopOperation,
    DocumentOperation,
    DownloadArtifact,
    FileOperation,
    FridayActivity,
    FridayConfig,
    GuideFollowup,
    ProjectOperation,
    WorkspaceOperation,
)
from ori_api.services.friday_browser import FridayBrowser
from ori_api.services.friday_companion import (
    checked_project_path,
    configured_paths,
    discover_apps,
    run_desktop_operation,
    run_file_operation,
)
from ori_api.services.friday_exports import (
    render_document,
    render_interview_guide,
    render_telugu_guide,
)
from ori_api.services.friday_guides import GuideContext
from ori_api.services.friday_project import run_project_operation
from ori_api.services.friday_windows import AppInteraction
from ori_api.services.task import list_tasks
from ori_api.services.voice_actions import confirm_action, preview_action

KUBERNETES_ORIGIN = "https://kubernetes.io"
_KUBERNETES_SOURCES = (
    "/docs/concepts/overview/",
    "/docs/concepts/workloads/pods/",
    "/docs/concepts/workloads/controllers/deployment/",
    "/docs/concepts/services-networking/service/",
)
logger = logging.getLogger(__name__)


def step_allowed(operation: ComputerStep, config: FridayConfig, roots: dict[str, Path]) -> bool:
    if isinstance(operation, BrowserOperation):
        return config.browser_automation_available
    if isinstance(operation, DesktopOperation):
        return config.desktop_available and (not operation.project or operation.project in roots)
    if isinstance(operation, ProjectOperation):
        return (
            config.desktop_available
            and config.file_operations_available
            and operation.project in roots
        )
    if isinstance(operation, FileOperation):
        return (
            config.desktop_available
            and config.file_operations_available
            and (operation.action == "open_generated" or operation.project in roots)
        )
    return not isinstance(operation, DocumentOperation) or config.file_operations_available


def _independent_read(operation: ComputerStep) -> bool:
    return (
        isinstance(operation, WorkspaceOperation)
        and operation.action == "open_tasks"
        or isinstance(operation, DesktopOperation)
        and operation.action in {"discover", "system_status"}
        or isinstance(operation, FileOperation)
        and operation.action in {"list", "find", "read", "search_text"}
    )


class FridayExecution:
    def __init__(self, settings: Settings, config: FridayConfig, origins: set[str]) -> None:
        self.settings = settings
        self.config = config
        self.roots = configured_paths(settings.friday_project_folders)
        self.applications = configured_paths(settings.friday_application_paths)
        self.browser = FridayBrowser(origins, settings.friday_browser_search_url)
        self.generated: tuple[str, str] | None = None
        self.generated_files: dict[str, tuple[str, str]] = {}
        self.project: str = ""
        self.remaining = 24
        self.interview_started = False
        self.app_interaction = AppInteraction()
        self.app: str = ""
        self.guide_context: GuideContext | None = None

    async def close(self) -> None:
        await self.browser.close()

    async def run_kubernetes_interview(
        self,
        approval: UUID,
        progress: Callable[[FridayActivity], Awaitable[None]],
        reserve_request: Callable[[], None],
        *,
        launch_editor: bool = True,
        open_viewer: bool = True,
        explain_answer: int | None = None,
    ) -> tuple[list[dict[str, Any]], DownloadArtifact | None]:
        key = self.settings.gemini_api_key
        export = self.settings.friday_export_folder
        if (
            self.interview_started
            or key is None
            or not self.settings.friday_live_ready
            or not self.settings.gemini_fast_model
            or not self.config.desktop_available
            or not self.config.file_operations_available
            or not self.config.browser_automation_available
            or export not in self.roots
            or KUBERNETES_ORIGIN not in self.browser.origins
        ):
            raise ValueError("The study guide is unavailable in this session.")
        self.interview_started = True
        results: list[dict[str, Any]] = []
        sources: list[dict[str, str]] = []
        artifact: DownloadArtifact | None = None

        async def launch_code() -> dict[str, Any]:
            detail = await asyncio.to_thread(
                run_desktop_operation,
                self.roots,
                self.applications,
                DesktopOperation(kind="desktop", action="launch", app="code"),
            )
            self.app = "code"
            return detail

        async def retrieve_sources() -> dict[str, Any]:
            browser = FridayBrowser({KUBERNETES_ORIGIN}, "", headless=True)
            try:
                for path in _KUBERNETES_SOURCES:
                    url = KUBERNETES_ORIGIN + path
                    await browser.run(BrowserOperation(kind="browser", action="open", url=url))
                    page, _ = await browser.run(
                        BrowserOperation(kind="browser", action="read"), main_content=True
                    )
                    if page["url"] != url or len(page["text"].strip()) < 200:
                        raise ValueError("A required Kubernetes source failed verification.")
                    sources.append(
                        {"url": url, "title": page["title"], "text": page["text"][:4500]}
                    )
            finally:
                await browser.close()
            return {
                "sources": [{"url": source["url"], "title": source["title"]} for source in sources]
            }

        async def generate_pdf() -> dict[str, Any]:
            nonlocal artifact
            reserve_request()
            guide, usage = await synthesize_interview_guide(
                key.get_secret_value(), self.settings.gemini_fast_model, sources
            )
            rendered, pages = await asyncio.to_thread(render_interview_guide, guide, sources)
            saved = await asyncio.to_thread(self.keep_artifact, rendered, approval)
            path = checked_project_path(self.roots, export, saved["saved_file"])
            if await asyncio.to_thread(path.read_bytes) != base64.b64decode(rendered.data):
                raise OSError("The saved PDF differs from the verified artifact.")
            artifact = rendered
            self.guide_context = GuideContext(guide, sources, (export, saved["saved_file"]))
            detail: dict[str, Any] = {
                **saved,
                "pages": pages,
                "questions": len(guide.questions),
                "verified": True,
                "model": self.settings.gemini_fast_model,
                "usage": usage,
            }
            if explain_answer and 1 <= explain_answer <= len(guide.questions):
                item = guide.questions[explain_answer - 1]
                detail["requested_answer"] = {
                    "number": explain_answer,
                    "question": item.question,
                    "answer": item.answer,
                    "sources": [sources[index - 1]["url"] for index in item.citations],
                }
            return detail

        async def open_pdf() -> dict[str, Any]:
            detail, _ = await self._step(
                FileOperation(kind="file", action="open_generated"), approval, "", {}
            )
            return detail

        steps: list[tuple[str, Callable[[], Awaitable[dict[str, Any]]], int]] = []
        if launch_editor:
            steps.append(("Launch VS Code", launch_code, 8))
        steps.extend(
            (
                ("Retrieve official Kubernetes documentation", retrieve_sources, 44),
                ("Synthesize and verify the cited PDF", generate_pdf, 25),
            )
        )
        if open_viewer:
            steps.append(("Open the verified PDF", open_pdf, 8))
        for label, action, seconds in steps:
            await progress(FridayActivity(approval_id=approval, label=label, status="started"))
            start = monotonic()
            detail: dict[str, Any] = {}
            status: Literal["completed", "failed"] = "completed"
            try:
                async with asyncio.timeout(seconds):
                    detail = await action()
            except Exception as error:
                if quota_exhausted(error):
                    raise
                logger.warning(
                    "Friday study guide step failed step=%s type=%s", label, type(error).__name__
                )
                status = "failed"
            results.append(
                {
                    "label": label,
                    "status": status,
                    "duration_ms": round((monotonic() - start) * 1000),
                    "result": detail,
                }
            )
            await progress(
                FridayActivity(
                    approval_id=approval,
                    label=label,
                    status=status,
                    duration_ms=results[-1]["duration_ms"],
                )
            )
            if status == "failed":
                break
        return results, artifact

    async def follow_guide(
        self,
        request: GuideFollowup,
        reference: GuideContext,
        approval: UUID,
        reserve_request: Callable[[], None],
    ) -> tuple[dict[str, Any], DownloadArtifact | None]:
        if request.action == "open":
            project, path = reference.saved
            file = FileOperation(kind="file", action="open", project=project, path=path)
            return await self._step(file, approval, "", {})
        if request.action == "explain":
            assert request.answer is not None
            item = reference.guide.questions[request.answer - 1]
            return {
                "question": item.question,
                "answer": item.answer,
                "sources": [reference.sources[citation - 1]["url"] for citation in item.citations],
            }, None
        if reference is not self.guide_context:
            raise ValueError("The guide has already changed. Review a new proposal.")
        key = self.settings.gemini_api_key
        if (
            key is None
            or not self.settings.friday_live_ready
            or not self.settings.gemini_fast_model
        ):
            raise ValueError("Guide revisions require an eligible configured Gemini model.")
        if len(reference.guide.questions) + request.count > 16 and request.action == "append":
            raise ValueError("The guide reached its question limit.")
        reserve_request()
        revised = await revise_interview_guide(
            key.get_secret_value(),
            self.settings.gemini_fast_model,
            request.action,
            reference.guide,
            reference.sources,
            request.count,
        )
        language = "te" if request.action == "translate_telugu" else reference.language
        if language == "te":
            artifact, pages = await render_telugu_guide(revised, reference.sources)
        else:
            artifact, pages = await asyncio.to_thread(
                render_interview_guide, revised, reference.sources
            )
        saved = await asyncio.to_thread(self.keep_artifact, artifact, approval)
        if self.generated is None:
            raise ValueError("The guide was not saved to the approved export folder.")
        self.guide_context = GuideContext(revised, reference.sources, self.generated, language)
        return {
            **saved,
            "questions": len(revised.questions),
            "pages": pages,
            "language": language,
            "sources": [source["url"] for source in reference.sources],
        }, artifact

    def keep_artifact(self, artifact: DownloadArtifact, receipt: UUID) -> dict[str, Any]:
        self.generated = None
        folder = self.settings.friday_export_folder
        if not (folder and self.config.desktop_available and self.config.file_operations_available):
            return {"filename": artifact.name}
        name = f"{receipt.hex[:12]}-{artifact.name}"
        destination = checked_project_path(self.roots, folder, name, missing=True)
        payload = base64.b64decode(artifact.data)
        with destination.open("xb") as output:
            try:
                output.write(payload)
            except OSError:
                output.close()
                destination.unlink(missing_ok=True)
                raise
        size = destination.stat().st_size
        if size != len(payload):
            raise OSError("The generated file could not be verified.")
        self.generated = (folder, name)
        self.generated_files[name] = self.generated
        if len(self.generated_files) > 8:
            del self.generated_files[next(iter(self.generated_files))]
        return {
            "filename": artifact.name,
            "saved_project": folder,
            "saved_file": name,
            "bytes": size,
        }

    async def _step(
        self,
        operation: ComputerStep,
        receipt: UUID,
        subject: str,
        previous: dict[int, dict[str, Any]],
    ) -> tuple[dict[str, Any], DownloadArtifact | None]:
        if not step_allowed(operation, self.config, self.roots):
            raise ValueError("The operation is outside this session's permissions.")
        if isinstance(operation, BrowserOperation):
            return await self.browser.run(operation)
        if isinstance(operation, DesktopOperation):
            if operation.action in {"controls", "activate", "focus"}:
                executable = discover_apps(self.applications).get(operation.app or "")
                if executable is None:
                    raise ValueError("Choose a discovered application.")
                detail = await asyncio.to_thread(self.app_interaction.run, executable, operation)
                self.app = operation.app or self.app
                return detail, None
            detail = await asyncio.to_thread(
                run_desktop_operation, self.roots, self.applications, operation
            )
            if operation.app:
                self.app = operation.app
            return detail, None
        if isinstance(operation, ProjectOperation):
            cancel = Event()
            try:
                return await asyncio.to_thread(
                    run_project_operation,
                    self.roots,
                    {alias.strip() for alias in self.settings.friday_test_projects.split(",")},
                    operation,
                    cancel,
                ), None
            except asyncio.CancelledError:
                cancel.set()
                raise
        if isinstance(operation, FileOperation):
            if operation.action == "open_generated":
                target = (
                    self.generated_files.get(operation.path) if operation.path else self.generated
                )
                if target is None:
                    raise ValueError("Generate an artifact in an approved export folder first.")
                project, path = target
                operation = FileOperation(kind="file", action="open", project=project, path=path)
            cancel = Event()
            try:
                return await asyncio.to_thread(
                    run_file_operation, self.roots, operation, cancel
                ), None
            except asyncio.CancelledError:
                cancel.set()
                raise
        if isinstance(operation, DocumentOperation):
            texts = [*operation.document.paragraphs]
            for number in operation.include_results:
                value = json.dumps(previous[number], ensure_ascii=False)
                texts.append(f"Step {number} evidence: {value[:920]}")
            document = operation.document.model_copy(update={"paragraphs": texts[:12]})
            artifact = await asyncio.to_thread(render_document, document)
            try:
                saved = await asyncio.to_thread(self.keep_artifact, artifact, receipt)
            except (OSError, ValueError):
                saved = {"filename": artifact.name, "save_failed": True}
            return saved, artifact

        def workspace() -> dict[str, Any]:
            with SessionLocal() as session:
                if operation.record is not None:
                    preview = preview_action(session, subject, receipt, operation.record)
                    row = confirm_action(session, subject, preview.id)
                    return {"record_id": str(row.record_id), "kind": row.kind}
                return {
                    "tasks": [
                        {
                            "title": task.title,
                            "status": task.status,
                            "due_at": task.due_at.isoformat() if task.due_at else None,
                        }
                        for status in ("pending", "in_progress")
                        for task in list_tasks(session, subject, status=status, limit=8)
                    ][:8]
                }

        return await asyncio.to_thread(workspace), None

    async def run(
        self,
        plan: ComputerPlan,
        approval: UUID,
        subject: str,
        progress: Callable[[FridayActivity], Awaitable[None]],
    ) -> tuple[list[dict[str, Any]], DownloadArtifact | None]:
        if len(plan.steps) > self.remaining:
            raise ValueError("This session reached its computer operation budget.")
        self.remaining -= len(plan.steps)
        results: dict[int, dict[str, Any]] = {}
        downloads: list[DownloadArtifact] = []
        pending = dict(enumerate(plan.steps, 1))

        async def run_step(index: int) -> None:
            step = pending.pop(index)
            operation = step.operation
            action = getattr(operation, "action", "export")
            label = f"Step {index} · {operation.kind} {action}"
            if any(results[number]["status"] != "completed" for number in step.after):
                results[index] = {"step": index, "label": label, "status": "skipped"}
                await progress(FridayActivity(approval_id=approval, label=label, status="skipped"))
                return
            await progress(FridayActivity(approval_id=approval, label=label, status="started"))
            start = monotonic()
            try:
                async with asyncio.timeout(16):
                    detail, artifact = await self._step(
                        operation, uuid5(approval, str(index)), subject, results
                    )
            except asyncio.CancelledError:
                raise
            except Exception:
                results[index] = {"step": index, "label": label, "status": "failed"}
                await progress(FridayActivity(approval_id=approval, label=label, status="failed"))
                return
            if artifact:
                downloads.append(artifact)
            if (
                isinstance(operation, (FileOperation, DesktopOperation, ProjectOperation))
                and operation.project
            ):
                self.project = operation.project
            results[index] = {
                "step": index,
                "label": label,
                "status": "completed",
                "result": detail,
            }
            await progress(
                FridayActivity(
                    approval_id=approval,
                    label=label,
                    status="completed",
                    duration_ms=round((monotonic() - start) * 1000),
                )
            )

        while pending:
            first = next(iter(pending))
            batch = [first]
            # Only adjacent dependency-ready reads may execute concurrently.
            if _independent_read(pending[first].operation):
                next_index = next(iter(list(pending)[1:]), None)
                if (
                    next_index is not None
                    and _independent_read(pending[next_index].operation)
                    and all(dep in results for dep in pending[next_index].after)
                ):
                    batch.append(next_index)
            await asyncio.gather(*(run_step(index) for index in batch))
        return [results[index] for index in sorted(results)], downloads[-1] if downloads else None
