from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import uuid4

import pytest
from ori_api.adapters.context import PostgreSQLContextAdapter
from ori_api.database import SessionLocal
from ori_api.models import Goal, Note, Reminder, Task
from ori_api.services.context_assembler import ContextAssembler
from ori_api.services.conversation import _user_for_subject
from ori_intelligence.models import (
    ContextBundle,
    ContextItem,
    ContextRequirements,
    RetrievalQuery,
)
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session


class MockRetrievalAdapter:
    def __init__(self, items: list[ContextItem] | None = None, fail: bool = False):
        self.items = items or []
        self.fail = fail

    def search(self, query: RetrievalQuery) -> ContextBundle:
        if self.fail:
            raise RuntimeError("Vector database unreachable")
        return ContextBundle(documents=self.items, items=self.items)


def test_context_assembler_selection_isolation() -> None:
    """Test that only requested entity sources are fetched."""
    with SessionLocal() as session:
        user = _user_for_subject(session, f"user-{uuid4()}")

        # Create goal, task, note, reminder
        goal = Goal(user_id=user.id, title="Active Goal", status="active")
        task = Task(user_id=user.id, title="Pending Task", status="pending")
        note = Note(user_id=user.id, title="Meeting Note", content="Some discussion notes")
        reminder = Reminder(
            user_id=user.id,
            title="Dentist",
            remind_at=datetime.now(UTC) + timedelta(hours=2),
            status="pending",
        )
        session.add_all([goal, task, note, reminder])
        session.commit()

        assembler = ContextAssembler(session=session, user_id=user.id)

        # 1. Ask only for tasks
        bundle = assembler.assemble(
            query_text="What are my tasks?",
            requirements=ContextRequirements(include_tasks=True),
        )
        assert len(bundle.tasks) == 1
        assert bundle.tasks[0].title == "Pending Task"
        assert len(bundle.goals) == 0
        assert len(bundle.notes) == 0
        assert len(bundle.reminders) == 0
        assert len(bundle.documents) == 0

        # 2. Ask only for goals
        bundle_goals = assembler.assemble(
            query_text="What are my goals?",
            requirements=ContextRequirements(include_goals=True),
        )
        assert len(bundle_goals.goals) == 1
        assert bundle_goals.goals[0].title == "Active Goal"
        assert len(bundle_goals.tasks) == 0
        assert len(bundle_goals.notes) == 0
        assert len(bundle_goals.reminders) == 0

        # 3. Normal conversation (all flags false)
        bundle_none = assembler.assemble(
            query_text="Hello how are you?",
            requirements=ContextRequirements(),
        )
        assert len(bundle_none.goals) == 0
        assert len(bundle_none.tasks) == 0
        assert len(bundle_none.notes) == 0
        assert len(bundle_none.reminders) == 0
        assert len(bundle_none.documents) == 0
        assert len(bundle_none.retrieval_errors) == 0


def test_context_assembler_user_isolation() -> None:
    """Test that context assembly strictly isolates data between users."""
    with SessionLocal() as session:
        user_a = _user_for_subject(session, f"user-a-{uuid4()}")
        user_b = _user_for_subject(session, f"user-b-{uuid4()}")

        # User A's task
        session.add(Task(user_id=user_a.id, title="User A Task", status="pending"))
        # User B's task
        session.add(Task(user_id=user_b.id, title="User B Secret Task", status="pending"))
        session.commit()

        assembler_a = ContextAssembler(session=session, user_id=user_a.id)
        bundle_a = assembler_a.assemble(
            query_text="tasks",
            requirements=ContextRequirements(include_tasks=True),
        )
        assert len(bundle_a.tasks) == 1
        assert bundle_a.tasks[0].title == "User A Task"


def test_context_assembler_notes_topic_relevance() -> None:
    """Test note keyword matching and no fallback to random/recent notes when no topic matches."""
    with SessionLocal() as session:
        user = _user_for_subject(session, f"user-{uuid4()}")

        note1 = Note(
            user_id=user.id,
            title="Docker Setup Guide",
            content="How to configure postgres and redis",
        )
        note2 = Note(user_id=user.id, title="Gym Routine", content="Leg day and chest day workouts")
        session.add_all([note1, note2])
        session.commit()

        assembler = ContextAssembler(session=session, user_id=user.id)

        # Topic keyword matching "Docker"
        bundle_docker = assembler.assemble(
            query_text="notes on docker",
            requirements=ContextRequirements(include_notes=True, topic_keywords=["Docker"]),
        )
        assert len(bundle_docker.notes) == 1
        assert bundle_docker.notes[0].title == "Docker Setup Guide"

        # Topic keyword with NO match -> must return 0 notes (no fallback to recent notes)
        bundle_nomatch = assembler.assemble(
            query_text="notes on astrophysics",
            requirements=ContextRequirements(include_notes=True, topic_keywords=["astrophysics"]),
        )
        assert len(bundle_nomatch.notes) == 0

        # General notes query (no topic keywords) -> returns recent notes
        bundle_general = assembler.assemble(
            query_text="What notes do I have?",
            requirements=ContextRequirements(include_notes=True, topic_keywords=[]),
        )
        assert len(bundle_general.notes) == 2


def test_context_assembler_partial_failure_handling() -> None:
    """Test that failure in one context source records a retrieval error gracefully."""
    with SessionLocal() as session:
        user = _user_for_subject(session, f"user-{uuid4()}")
        session.add(Goal(user_id=user.id, title="Active Goal", status="active"))
        session.commit()

        # Mock retrieval adapter that fails
        failing_retrieval = MockRetrievalAdapter(fail=True)
        assembler = ContextAssembler(
            session=session,
            user_id=user.id,
            retrieval_port=failing_retrieval,
        )

        bundle = assembler.assemble(
            query_text="What are my goals and what does the document say?",
            requirements=ContextRequirements(include_goals=True, include_documents=True),
        )
        # Goals succeeded
        assert len(bundle.goals) == 1
        assert bundle.goals[0].title == "Active Goal"
        # Documents failed gracefully
        assert len(bundle.documents) == 0
        assert bundle.retrieval_errors == {"documents": "RuntimeError"}


def test_context_assembly_errors_omit_request_data(caplog: pytest.LogCaptureFixture) -> None:
    sentinel = "private research note keyword"
    session = Mock(spec=Session)
    session.scalars.side_effect = OperationalError(
        "SELECT note", {"topic_keyword": sentinel}, RuntimeError("query failed")
    )
    assembler = ContextAssembler(session=session, user_id=uuid4())

    bundle = assembler.assemble(
        query_text="Find a note",
        requirements=ContextRequirements(include_notes=True, topic_keywords=[sentinel]),
    )

    assert not bundle.notes
    assert bundle.retrieval_errors == {"notes": "OperationalError"}
    assert "error_type=OperationalError" in caplog.text
    assert sentinel not in caplog.text


def test_postgresql_context_adapter() -> None:
    """Test PostgreSQLContextAdapter implements ContextPort correctly."""
    with SessionLocal() as session:
        user = _user_for_subject(session, f"user-{uuid4()}")
        session.add(Goal(user_id=user.id, title="Learn Rust", status="active"))
        session.commit()

    doc_item = ContextItem(
        source_id=str(uuid4()),
        text="Rust is memory safe.",
        title="rust_book.pdf",
    )
    mock_retrieval = MockRetrievalAdapter(items=[doc_item])

    adapter = PostgreSQLContextAdapter(
        session_factory=SessionLocal,
        user_id=user.id,
        retrieval_port=mock_retrieval,
    )

    bundle = adapter.assemble_context(
        query_text="tell me about rust",
        requirements=ContextRequirements(include_goals=True, include_documents=True),
    )
    assert len(bundle.goals) == 1
    assert bundle.goals[0].title == "Learn Rust"
    assert len(bundle.documents) == 1
    assert bundle.documents[0].title == "rust_book.pdf"


def test_goals_ordering_priority_and_deadline() -> None:
    """Verify goals are ordered by priority DESC, deadline ASC (NULLs last)."""
    now = datetime.now(UTC)
    with SessionLocal() as session:
        user = _user_for_subject(session, f"user-{uuid4()}")
        # 1. Low priority with earlier deadline
        g_low = Goal(
            user_id=user.id,
            title="Low Prio Soon",
            priority="low",
            status="active",
            deadline=now + timedelta(days=1),
        )
        # 2. Medium priority with no deadline
        g_med_null = Goal(
            user_id=user.id,
            title="Med Prio No Deadline",
            priority="medium",
            status="active",
            deadline=None,
        )
        # 3. Medium priority with deadline
        g_med_soon = Goal(
            user_id=user.id,
            title="Med Prio Soon",
            priority="medium",
            status="active",
            deadline=now + timedelta(days=5),
        )
        # 4. High priority with later deadline
        g_high_later = Goal(
            user_id=user.id,
            title="High Prio Later",
            priority="high",
            status="active",
            deadline=now + timedelta(days=20),
        )
        # 5. High priority with earlier deadline
        g_high_soon = Goal(
            user_id=user.id,
            title="High Prio Soon",
            priority="high",
            status="active",
            deadline=now + timedelta(days=2),
        )
        session.add_all([g_low, g_med_null, g_med_soon, g_high_later, g_high_soon])
        session.commit()

        assembler = ContextAssembler(session=session, user_id=user.id)
        bundle = assembler.assemble("my goals", ContextRequirements(include_goals=True))

        titles = [g.title for g in bundle.goals]
        # Expected order:
        # High Prio Soon (high, day 2)
        # High Prio Later (high, day 20)
        # Med Prio Soon (medium, day 5)
        # Med Prio No Deadline (medium, null deadline)
        # Low Prio Soon (low, day 1)
        assert titles == [
            "High Prio Soon",
            "High Prio Later",
            "Med Prio Soon",
            "Med Prio No Deadline",
            "Low Prio Soon",
        ]
