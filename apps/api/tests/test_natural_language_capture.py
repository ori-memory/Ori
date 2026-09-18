from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Goal, Note, Reminder, Task
from ori_api.services.conversation import _user_for_subject
from sqlalchemy import select


def headers(subject: str, timezone: str | None = None) -> dict[str, str]:
    h = {"X-Dev-User": subject}
    if timezone:
        h["X-User-Timezone"] = timezone
    return h


def create_conversation(client: TestClient, subject: str) -> str:
    res = client.post("/v1/conversations", headers=headers(subject), json={"title": "Test Chat"})
    assert res.status_code == 201
    return str(res.json()["id"])


def test_natural_language_create_task(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={
            "content": (
                "__cmd_task:Finish DBMS assignment|Read chapters 3 and 4|high|2026-10-15T18:00:00Z"
            )
        },
    )
    assert turn_res.status_code == 202

    # Verify task was created in DB under this user
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        task = session.scalar(
            select(Task).where(Task.user_id == user.id, Task.title == "Finish DBMS assignment")
        )
        assert task is not None
        assert task.description == "Read chapters 3 and 4"
        assert task.priority == "high"


def test_natural_language_create_goal(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={
            "content": (
                "__cmd_goal:Score 99 percentile in CAT|Daily mock tests|high|2026-11-25T00:00:00Z"
            )
        },
    )
    assert turn_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        goal = session.scalar(
            select(Goal).where(Goal.user_id == user.id, Goal.title == "Score 99 percentile in CAT")
        )
        assert goal is not None
        assert goal.priority == "high"


def test_natural_language_create_note(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "__cmd_note:Quick thoughts|Important key insight about system design"},
    )
    assert turn_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        note = session.scalar(
            select(Note).where(Note.user_id == user.id, Note.title == "Quick thoughts")
        )
        assert note is not None
        assert note.content == "Important key insight about system design"


def test_natural_language_create_reminder(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    future_iso = (datetime.now(UTC) + timedelta(hours=4)).isoformat()
    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": f"__cmd_reminder:Call Accountant|{future_iso}|Quarterly taxes"},
    )
    assert turn_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        reminder = session.scalar(
            select(Reminder).where(Reminder.user_id == user.id, Reminder.title == "Call Accountant")
        )
        assert reminder is not None
        assert reminder.status == "pending"
        assert reminder.description == "Quarterly taxes"


def test_natural_language_clarification_response(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "__clarify_reminder__"},
    )
    assert turn_res.status_code == 202

    # Verify no reminder was created
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        count = len(
            list(session.scalars(select(Reminder).where(Reminder.user_id == user.id)).all())
        )
        assert count == 0


def test_natural_language_invalid_reminder_past_time(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    past_iso = (datetime.now(UTC) - timedelta(hours=2)).isoformat()
    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": f"__cmd_reminder:Past Alert|{past_iso}"},
    )
    assert turn_res.status_code == 202

    # Verify reminder was rejected and not persisted
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        reminder = session.scalar(
            select(Reminder).where(Reminder.user_id == user.id, Reminder.title == "Past Alert")
        )
        assert reminder is None


def test_natural_language_timezone_offset_handling(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    # Relative time string with timezone header
    future_time_str = (datetime.now(UTC) + timedelta(days=2)).strftime("%Y-%m-%dT15:00:00")
    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject, timezone="Asia/Kolkata"), "Idempotency-Key": str(uuid4())},
        json={"content": f"__cmd_reminder:Doctor Visit|{future_time_str}"},
    )
    assert turn_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        reminder = session.scalar(
            select(Reminder).where(Reminder.user_id == user.id, Reminder.title == "Doctor Visit")
        )
        assert reminder is not None
        assert reminder.remind_at.tzinfo is not None


def test_user_ownership_isolation(client: TestClient) -> None:
    user_a = f"user-a-{uuid4()}"
    user_b = f"user-b-{uuid4()}"

    conv_a = create_conversation(client, user_a)
    client.post(
        f"/v1/conversations/{conv_a}/turns",
        headers={**headers(user_a), "Idempotency-Key": str(uuid4())},
        json={"content": "__cmd_task:User A Task||medium|"},
    )

    with SessionLocal() as session:
        user_b_rec = _user_for_subject(session, user_b)
        tasks_b = list(session.scalars(select(Task).where(Task.user_id == user_b_rec.id)).all())
        assert len(tasks_b) == 0


def test_at_most_one_entity_created_on_duplicate_turn_retry(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)
    idempotency_key = str(uuid4())

    # First attempt
    res1 = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": idempotency_key},
        json={"content": "__cmd_task:Unique Idempotent Task||medium|"},
    )
    assert res1.status_code == 202

    # Second attempt with same Idempotency-Key
    res2 = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": idempotency_key},
        json={"content": "__cmd_task:Unique Idempotent Task||medium|"},
    )
    assert res2.status_code == 202
    assert res1.json()["id"] == res2.json()["id"]

    # Invariant check: exactly 1 task exists
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        matching_tasks = list(
            session.scalars(
                select(Task).where(Task.user_id == user.id, Task.title == "Unique Idempotent Task")
            ).all()
        )
        assert len(matching_tasks) == 1


def test_natural_language_create_tasks_without_goal(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    turn_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "__cmd_tasks:|Task Alpha,Task Beta,Task Gamma"},
    )
    assert turn_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        tasks = list(
            session.scalars(
                select(Task).where(Task.user_id == user.id).order_by(Task.created_at.asc())
            ).all()
        )
        assert len(tasks) == 3
        assert [t.title for t in tasks] == ["Task Alpha", "Task Beta", "Task Gamma"]
        assert all(t.goal_id is None for t in tasks)


def test_natural_language_create_tasks_linked_to_goal(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    conv_id = create_conversation(client, subject)

    # First, create a goal
    goal_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "__cmd_goal:Learn Machine Learning||high|"},
    )
    assert goal_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        goal = session.scalar(
            select(Goal).where(Goal.user_id == user.id, Goal.title == "Learn Machine Learning")
        )
        assert goal is not None

    # Now create batch tasks referencing the goal
    tasks_res = client.post(
        f"/v1/conversations/{conv_id}/turns",
        headers={**headers(subject), "Idempotency-Key": str(uuid4())},
        json={"content": "__cmd_tasks:machine learning|Python basics,Math for ML,Model training"},
    )
    assert tasks_res.status_code == 202

    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        tasks = list(
            session.scalars(
                select(Task)
                .where(Task.user_id == user.id, Task.goal_id == goal.id)
                .order_by(Task.created_at.asc())
            ).all()
        )
        assert len(tasks) == 3
        assert [t.title for t in tasks] == ["Python basics", "Math for ML", "Model training"]
        assert all(t.goal_id == goal.id for t in tasks)
