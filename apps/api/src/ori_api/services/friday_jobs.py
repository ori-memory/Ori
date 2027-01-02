"""Owner-scoped job receipts and the existing worker's research operation."""

import asyncio
import base64
import logging
from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import UUID

from ori_intelligence.gemini_tasks import synthesize_research
from pypdf import PdfReader
from sqlalchemy import Select, func, select, text, update
from sqlalchemy.orm import Session, load_only

from ori_api.config import Settings
from ori_api.database import SessionLocal
from ori_api.errors import ApiError
from ori_api.friday_models import (
    BackgroundResearch,
    BrowserOperation,
    ExportDocument,
    FridayJobStatus,
)
from ori_api.models import FridayJob, User
from ori_api.services.conversation import _user_for_subject
from ori_api.services.friday_browser import FridayBrowser
from ori_api.services.friday_exports import render_document
from ori_api.services.friday_tools import browser_origins, research_sources_allowed

logger = logging.getLogger(__name__)


def _owned(subject: str) -> Select[tuple[FridayJob]]:
    return select(FridayJob).join(User).where(User.external_subject == subject)


def list_jobs(session: Session, subject: str) -> list[FridayJobStatus]:
    rows = session.scalars(
        _owned(subject)
        .options(
            load_only(
                FridayJob.id,
                FridayJob.title,
                FridayJob.status,
                FridayJob.progress,
                FridayJob.created_at,
                FridayJob.updated_at,
                FridayJob.filename,
            )
        )
        .order_by(FridayJob.created_at.desc(), FridayJob.id)
        .limit(20)
    )
    return [FridayJobStatus.model_validate(row) for row in rows]


def get_job(session: Session, subject: str, job_id: UUID, *, lock: bool = False) -> FridayJob:
    statement = _owned(subject).where(FridayJob.id == job_id)
    job = session.scalar(statement.with_for_update(of=FridayJob) if lock else statement)
    if job is None:
        raise ApiError(404, "friday_job_missing", "This Friday job was not found.")
    return job


def queue_research(
    subject: str, approval: UUID, research: BackgroundResearch, limit: int
) -> FridayJobStatus:
    with SessionLocal() as session:
        session.execute(text("select pg_advisory_xact_lock(210975, 7)"))
        if existing := session.scalar(_owned(subject).where(FridayJob.id == approval)):
            return FridayJobStatus.model_validate(existing)
        owner = _user_for_subject(session, subject)
        day = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        daily = (
            session.scalar(
                select(func.count()).select_from(FridayJob).where(FridayJob.created_at >= day)
            )
            or 0
        )
        pending = (
            session.scalar(
                select(func.count())
                .select_from(FridayJob)
                .where(FridayJob.user_id == owner.id, FridayJob.status.in_(("queued", "running")))
            )
            or 0
        )
        if daily >= min(limit, 6) or pending >= 2:
            raise ApiError(429, "friday_job_limit", "Friday reached its background research limit.")
        job = FridayJob(
            id=approval,
            user_id=owner.id,
            title=research.title,
            status="queued",
            progress="Awaiting the Ori worker",
            request=research.model_dump(),
        )
        session.add(job)
        session.commit()
        return FridayJobStatus.model_validate(job)


def cancel_job(session: Session, subject: str, job_id: UUID) -> FridayJobStatus:
    job = get_job(session, subject, job_id, lock=True)
    if job.status in {"queued", "running"}:
        job.status = "cancelled"
        job.progress = "Cancelled"
        job.request = None
        session.commit()
    return FridayJobStatus.model_validate(job)


def _claim() -> tuple[UUID, BackgroundResearch] | None:
    with SessionLocal() as session:
        stale = datetime.now(UTC) - timedelta(minutes=3)
        session.execute(
            update(FridayJob)
            .where(FridayJob.status == "running", FridayJob.updated_at < stale)
            .values(status="failed", progress="Worker interrupted", request=None)
        )
        job = session.scalar(
            select(FridayJob)
            .where(FridayJob.status == "queued")
            .order_by(FridayJob.created_at, FridayJob.id)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        if job is None:
            session.commit()
            return None
        request = BackgroundResearch.model_validate(job.request)
        job.status = "running"
        job.progress = "Retrieving approved sources"
        session.commit()
        return job.id, request


def _running(job_id: UUID) -> bool:
    with SessionLocal() as session:
        return session.scalar(select(FridayJob.status).where(FridayJob.id == job_id)) == "running"


def _update(job_id: UUID, **changes: object) -> None:
    with SessionLocal() as session:
        session.execute(
            update(FridayJob)
            .where(FridayJob.id == job_id, FridayJob.status == "running")
            .values(**changes)
        )
        session.commit()


async def _research(job_id: UUID, job: BackgroundResearch, settings: Settings) -> bytes:
    origins = browser_origins(settings.friday_browser_origins)
    key = settings.gemini_api_key
    if (
        not settings.friday_background_enabled
        or not settings.friday_live_ready
        or not settings.gemini_fast_model
        or key is None
        or not research_sources_allowed(job, origins)
    ):
        raise ValueError("The approved research configuration changed.")
    browser = FridayBrowser(origins, "", headless=True)
    evidence: list[dict[str, str | int]] = []
    try:
        for index, url in enumerate(job.sources, 1):
            await browser.run(BrowserOperation(kind="browser", action="open", url=url))
            page, _ = await browser.run(BrowserOperation(kind="browser", action="read"))
            if page["url"] != url or len(page["text"].strip()) < 120:
                raise ValueError("An approved source returned insufficient content.")
            evidence.append({"id": index, "url": url, "excerpt": page["text"][:3300]})
    finally:
        await browser.close()
    await asyncio.to_thread(_update, job_id, progress="Synthesizing approved public excerpts")
    report = await synthesize_research(
        key.get_secret_value(), settings.gemini_fast_model, job.question, evidence
    )
    await asyncio.to_thread(_update, job_id, progress="Rendering and verifying the PDF")
    paragraphs = [
        f"{item.text} " + " ".join(f"[{number}]" for number in item.citations)
        for item in report.findings
    ]
    paragraphs.append(f"Evidence limits: {report.limitations}")
    paragraphs += [f"[{index}] {url}" for index, url in enumerate(job.sources, 1)]
    artifact = await asyncio.to_thread(
        render_document, ExportDocument(format="pdf", title=job.title, paragraphs=paragraphs)
    )
    payload = base64.b64decode(artifact.data)
    reader = PdfReader(BytesIO(payload))
    extracted = "".join(page.extract_text() for page in reader.pages).replace("\n", "")
    if len(payload) > 256_000 or any(url not in extracted for url in job.sources):
        raise ValueError("The verified PDF did not contain the approved source list.")
    return payload


async def process_research_job(settings: Settings) -> bool:
    claimed = await asyncio.to_thread(_claim)
    if claimed is None:
        return False
    job_id, job = claimed
    try:
        async with asyncio.timeout(100), asyncio.TaskGroup() as group:
            work = group.create_task(_research(job_id, job, settings))
            while not work.done():
                await asyncio.wait((work,), timeout=0.5)
                if not work.done() and not await asyncio.to_thread(_running, job_id):
                    work.cancel()
        if not work.cancelled():
            await asyncio.to_thread(
                _update,
                job_id,
                status="completed",
                progress="Verified PDF ready",
                filename="friday-research.pdf",
                artifact=work.result(),
                request=None,
            )
    except Exception as error:
        logger.warning("Friday background job failed type=%s", type(error).__name__)
        await asyncio.to_thread(
            _update,
            job_id,
            status="failed",
            progress="Research failed. Check the approved sources and Gemini availability.",
            request=None,
        )
    return True
