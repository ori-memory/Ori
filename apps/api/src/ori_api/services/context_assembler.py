"""Context assembly service for ORI M3.6.

Assembles intent-driven personal context (goals, tasks, reminders, notes)
and document chunks scoped strictly to the authenticated user.
"""

import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from ori_intelligence.models import (
    ContextBundle,
    ContextRequirements,
    GoalContextItem,
    NoteContextItem,
    ReminderContextItem,
    RetrievalQuery,
    TaskContextItem,
)
from ori_intelligence.retrieval import RetrievalPort
from sqlalchemy import case, or_, select
from sqlalchemy.orm import Session

from ori_api.models import Goal, Note, Reminder, Task

logger = logging.getLogger(__name__)

MAX_GOALS = 5
MAX_TASKS = 10
MAX_REMINDERS = 5
MAX_NOTES = 5
MAX_NOTE_CHARS = 400
REMINDER_UPCOMING_DAYS = 7
REMINDER_RECENT_HOURS = 48


class ContextAssembler:
    """Assembles context for a turn based on classified ContextRequirements."""

    def __init__(
        self,
        session: Session,
        user_id: UUID,
        retrieval_port: RetrievalPort | None = None,
    ) -> None:
        self.session = session
        self.user_id = user_id
        self.retrieval_port = retrieval_port

    def assemble(
        self,
        query_text: str,
        requirements: ContextRequirements,
        user_timezone: str | None = None,  # noqa: ARG002
    ) -> ContextBundle:
        goals: list[GoalContextItem] = []
        tasks: list[TaskContextItem] = []
        reminders: list[ReminderContextItem] = []
        notes: list[NoteContextItem] = []
        documents = []
        errors: dict[str, str] = {}

        # 1. Assemble Goals
        if requirements.include_goals:
            try:
                goals = self._fetch_goals()
            except Exception as exc:
                errors["goals"] = type(exc).__name__
                logger.warning("Failed to fetch goals for context error_type=%s", errors["goals"])

        # 2. Assemble Tasks
        if requirements.include_tasks:
            try:
                tasks = self._fetch_tasks()
            except Exception as exc:
                errors["tasks"] = type(exc).__name__
                logger.warning("Failed to fetch tasks for context error_type=%s", errors["tasks"])

        # 3. Assemble Reminders
        if requirements.include_reminders:
            try:
                reminders = self._fetch_reminders()
            except Exception as exc:
                errors["reminders"] = type(exc).__name__
                logger.warning(
                    "Failed to fetch reminders for context error_type=%s", errors["reminders"]
                )

        # 4. Assemble Notes
        if requirements.include_notes:
            try:
                notes = self._fetch_notes(requirements.topic_keywords)
            except Exception as exc:
                errors["notes"] = type(exc).__name__
                logger.warning("Failed to fetch notes for context error_type=%s", errors["notes"])

        # 5. Assemble Document Chunks (RAG)
        if requirements.include_documents and self.retrieval_port is not None:
            try:
                doc_query = RetrievalQuery(query_text=query_text, limit=5)
                doc_bundle = self.retrieval_port.search(doc_query)
                errors.update(doc_bundle.retrieval_errors)
                documents = doc_bundle.items
            except Exception as exc:
                errors["documents"] = type(exc).__name__
                logger.warning(
                    "Failed to search documents for context error_type=%s", errors["documents"]
                )

        return ContextBundle(
            goals=goals,
            tasks=tasks,
            reminders=reminders,
            notes=notes,
            documents=documents,
            items=documents,
            retrieval_errors=errors,
        )

    def _fetch_goals(self) -> list[GoalContextItem]:
        priority_rank = case(
            (Goal.priority == "high", 1),
            (Goal.priority == "medium", 2),
            (Goal.priority == "low", 3),
            else_=4,
        )
        query = (
            select(Goal)
            .where(Goal.user_id == self.user_id, Goal.status == "active")
            .order_by(
                priority_rank.asc(),
                Goal.deadline.asc().nulls_last(),
                Goal.created_at.desc(),
            )
            .limit(MAX_GOALS)
        )
        records = self.session.scalars(query).all()
        return [
            GoalContextItem(
                id=g.id,
                title=g.title,
                priority=g.priority,
                status=g.status,
                deadline=g.deadline.isoformat() if g.deadline else None,
            )
            for g in records
        ]

    def _fetch_tasks(self) -> list[TaskContextItem]:
        query = (
            select(Task)
            .where(
                Task.user_id == self.user_id,
                Task.status.in_(["pending", "in_progress"]),
            )
            .order_by(
                Task.due_at.asc().nulls_last(),
                Task.created_at.desc(),
            )
            .limit(MAX_TASKS)
        )
        records = self.session.scalars(query).all()
        return [
            TaskContextItem(
                id=t.id,
                goal_id=t.goal_id,
                title=t.title,
                description=t.description,
                priority=t.priority,
                status=t.status,
                due_at=t.due_at.isoformat() if t.due_at else None,
            )
            for t in records
        ]

    def _fetch_reminders(self) -> list[ReminderContextItem]:
        now = datetime.now(UTC)
        cutoff_future = now + timedelta(days=REMINDER_UPCOMING_DAYS)
        cutoff_past = now - timedelta(hours=REMINDER_RECENT_HOURS)

        # Triggered in last 48h OR pending within next 7 days
        condition = or_(
            (Reminder.status == "triggered") & (Reminder.remind_at >= cutoff_past),
            (Reminder.status == "pending") & (Reminder.remind_at <= cutoff_future),
        )

        query = (
            select(Reminder)
            .where(Reminder.user_id == self.user_id, condition)
            .order_by(Reminder.remind_at.asc())
            .limit(MAX_REMINDERS)
        )
        records = self.session.scalars(query).all()
        return [
            ReminderContextItem(
                id=r.id,
                title=r.title,
                description=r.description,
                remind_at=r.remind_at.isoformat(),
                status=r.status,
            )
            for r in records
        ]

    def _fetch_notes(self, topic_keywords: list[str]) -> list[NoteContextItem]:
        base_query = select(Note).where(Note.user_id == self.user_id)

        clean_keywords = [kw.strip() for kw in topic_keywords if kw.strip()]
        if clean_keywords:
            # Match any keyword across title or content
            clauses = []
            for kw in clean_keywords:
                pattern = f"%{kw}%"
                clauses.append(Note.title.ilike(pattern))
                clauses.append(Note.content.ilike(pattern))
            query = (
                base_query.where(or_(*clauses))
                .order_by(Note.updated_at.desc(), Note.created_at.desc())
                .limit(MAX_NOTES)
            )
        else:
            # General query: return most recent notes
            query = base_query.order_by(Note.updated_at.desc(), Note.created_at.desc()).limit(
                MAX_NOTES
            )

        records = self.session.scalars(query).all()
        items = []
        for n in records:
            content = n.content
            if len(content) > MAX_NOTE_CHARS:
                content = content[:MAX_NOTE_CHARS].rstrip() + "..."
            items.append(
                NoteContextItem(
                    id=n.id,
                    title=n.title,
                    content=content,
                    updated_at=n.updated_at.isoformat(),
                )
            )
        return items
