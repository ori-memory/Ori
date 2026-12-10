from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Task
from ori_api.services.conversation import _user_for_subject
from sqlalchemy.exc import IntegrityError


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def test_create_task_standalone_and_linked(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    due_at = (datetime.now(UTC) + timedelta(days=3)).isoformat()

    # 1. Create a Goal first
    goal_resp = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Crack CAT"},
    )
    assert goal_resp.status_code == 201
    goal_id = goal_resp.json()["id"]

    # 2. Create a linked task
    resp_linked = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={
            "title": "Complete Arithmetic revision",
            "description": "Revise percentages, ratios, and averages",
            "priority": "high",
            "goal_id": goal_id,
            "due_at": due_at,
        },
    )
    assert resp_linked.status_code == 201
    task_linked = resp_linked.json()
    assert task_linked["title"] == "Complete Arithmetic revision"
    assert task_linked["description"] == "Revise percentages, ratios, and averages"
    assert task_linked["status"] == "pending"
    assert task_linked["priority"] == "high"
    assert task_linked["goal_id"] == goal_id
    assert task_linked["due_at"] is not None
    assert "id" in task_linked
    assert "created_at" in task_linked
    assert "updated_at" in task_linked

    # 3. Create a standalone task (no goal_id, default priority medium)
    resp_standalone = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "Buy groceries"},
    )
    assert resp_standalone.status_code == 201
    task_standalone = resp_standalone.json()
    assert task_standalone["title"] == "Buy groceries"
    assert task_standalone["description"] is None
    assert task_standalone["priority"] == "medium"
    assert task_standalone["status"] == "pending"
    assert task_standalone["goal_id"] is None
    assert task_standalone["due_at"] is None


def test_create_task_title_validation(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # Empty string rejected
    resp_empty = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": ""},
    )
    assert resp_empty.status_code == 422

    # Whitespace-only rejected
    resp_ws = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "    "},
    )
    assert resp_ws.status_code == 422

    # Over 200 chars rejected
    resp_long = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "T" * 201},
    )
    assert resp_long.status_code == 422

    # Trimmed valid title
    resp_trim = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "   Solve 50 VARC questions   "},
    )
    assert resp_trim.status_code == 201
    assert resp_trim.json()["title"] == "Solve 50 VARC questions"


def test_create_task_goal_validation(client: TestClient) -> None:
    user_a = f"user-a-{uuid4()}"
    user_b = f"user-b-{uuid4()}"

    # User A creates a goal
    goal_a = client.post(
        "/v1/goals",
        headers=headers(user_a),
        json={"title": "User A Goal"},
    ).json()

    # User B tries to link task to User A's goal -> 404 goal_not_found
    resp_cross = client.post(
        "/v1/tasks",
        headers=headers(user_b),
        json={"title": "User B Task", "goal_id": goal_a["id"]},
    )
    assert resp_cross.status_code == 404
    assert resp_cross.json()["error"]["code"] == "goal_not_found"

    # Non-existent goal -> 404 goal_not_found
    resp_fake = client.post(
        "/v1/tasks",
        headers=headers(user_a),
        json={"title": "Task with fake goal", "goal_id": str(uuid4())},
    )
    assert resp_fake.status_code == 404
    assert resp_fake.json()["error"]["code"] == "goal_not_found"


def test_get_task(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "Inspect codebase"},
    ).json()

    # Success
    resp = client.get(f"/v1/tasks/{created['id']}", headers=headers(subject))
    assert resp.status_code == 200
    assert resp.json()["id"] == created["id"]
    assert resp.json()["title"] == "Inspect codebase"

    # Non-existent task -> 404
    resp_404 = client.get(f"/v1/tasks/{uuid4()}", headers=headers(subject))
    assert resp_404.status_code == 404
    assert resp_404.json()["error"]["code"] == "task_not_found"


def test_list_tasks_sorting_and_filtering(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    now = datetime.now(UTC)

    # Create Goal
    goal = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Exam Prep"},
    ).json()

    # Task 1: pending, due in 5 days, linked to goal
    t1 = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={
            "title": "Task 1 (later due)",
            "goal_id": goal["id"],
            "due_at": (now + timedelta(days=5)).isoformat(),
        },
    ).json()

    # Task 2: pending, due in 1 day, standalone
    t2 = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={
            "title": "Task 2 (earlier due)",
            "due_at": (now + timedelta(days=1)).isoformat(),
        },
    ).json()

    # Task 3: pending, no due date, linked to goal
    t3 = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={
            "title": "Task 3 (no due date)",
            "goal_id": goal["id"],
        },
    ).json()

    # Task 4: completed task
    t4 = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={
            "title": "Task 4 (completed)",
            "due_at": (now - timedelta(days=1)).isoformat(),
        },
    ).json()
    client.patch(
        f"/v1/tasks/{t4['id']}",
        headers=headers(subject),
        json={"status": "completed"},
    )

    # 1. List all: incomplete first (t2 due in 1d, t1 due in 5d, t3 no due), then completed (t4)
    all_tasks = client.get("/v1/tasks", headers=headers(subject)).json()
    assert len(all_tasks) == 4
    task_ids = [t["id"] for t in all_tasks]
    assert task_ids == [t2["id"], t1["id"], t3["id"], t4["id"]]

    # 2. Filter by status=completed
    completed = client.get("/v1/tasks?status=completed", headers=headers(subject)).json()
    assert len(completed) == 1
    assert completed[0]["id"] == t4["id"]

    # 3. Filter by status=pending
    pending = client.get("/v1/tasks?status=pending", headers=headers(subject)).json()
    assert len(pending) == 3

    # 4. Filter by goal_id
    goal_tasks = client.get(f"/v1/tasks?goal_id={goal['id']}", headers=headers(subject)).json()
    assert len(goal_tasks) == 2
    assert set(t["id"] for t in goal_tasks) == {t1["id"], t3["id"]}


def test_update_task(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    goal = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Primary Goal"},
    ).json()

    created = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "Initial Task Title"},
    ).json()
    assert created["goal_id"] is None
    assert created["status"] == "pending"

    # Link to goal and update status/priority/due_at
    new_due = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    patch_resp = client.patch(
        f"/v1/tasks/{created['id']}",
        headers=headers(subject),
        json={
            "title": "Updated Task Title",
            "status": "in_progress",
            "priority": "high",
            "goal_id": goal["id"],
            "due_at": new_due,
        },
    )
    assert patch_resp.status_code == 200
    updated = patch_resp.json()
    assert updated["title"] == "Updated Task Title"
    assert updated["status"] == "in_progress"
    assert updated["priority"] == "high"
    assert updated["goal_id"] == goal["id"]

    # Unlink goal (set goal_id to null)
    unlink_resp = client.patch(
        f"/v1/tasks/{created['id']}",
        headers=headers(subject),
        json={"goal_id": None},
    )
    assert unlink_resp.status_code == 200
    assert unlink_resp.json()["goal_id"] is None

    # Whitespace title rejected
    bad_title = client.patch(
        f"/v1/tasks/{created['id']}",
        headers=headers(subject),
        json={"title": "    "},
    )
    assert bad_title.status_code == 422

    # Cross-user goal update rejected
    other_user = f"other-{uuid4()}"
    other_goal = client.post(
        "/v1/goals",
        headers=headers(other_user),
        json={"title": "Other User Goal"},
    ).json()
    bad_goal = client.patch(
        f"/v1/tasks/{created['id']}",
        headers=headers(subject),
        json={"goal_id": other_goal["id"]},
    )
    assert bad_goal.status_code == 404
    assert bad_goal.json()["error"]["code"] == "goal_not_found"


def test_delete_task(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "To be removed"},
    ).json()

    del_resp = client.delete(f"/v1/tasks/{created['id']}", headers=headers(subject))
    assert del_resp.status_code == 200
    assert del_resp.json()["id"] == created["id"]

    # Subsequent GET -> 404
    assert client.get(f"/v1/tasks/{created['id']}", headers=headers(subject)).status_code == 404

    # Subsequent DELETE -> 404
    assert client.delete(f"/v1/tasks/{created['id']}", headers=headers(subject)).status_code == 404


def test_user_isolation(client: TestClient) -> None:
    user_a = f"user-a-{uuid4()}"
    user_b = f"user-b-{uuid4()}"

    task_a = client.post(
        "/v1/tasks",
        headers=headers(user_a),
        json={"title": "User A Secret Task"},
    ).json()

    # User B cannot list User A's task
    list_b = client.get("/v1/tasks", headers=headers(user_b)).json()
    assert len(list_b) == 0

    # User B cannot get User A's task
    get_b = client.get(f"/v1/tasks/{task_a['id']}", headers=headers(user_b))
    assert get_b.status_code == 404
    assert get_b.json()["error"]["code"] == "task_not_found"

    # User B cannot patch User A's task
    patch_b = client.patch(
        f"/v1/tasks/{task_a['id']}",
        headers=headers(user_b),
        json={"title": "Compromised Title"},
    )
    assert patch_b.status_code == 404

    # User B cannot delete User A's task
    del_b = client.delete(f"/v1/tasks/{task_a['id']}", headers=headers(user_b))
    assert del_b.status_code == 404


def test_goal_deletion_sets_task_goal_id_to_null(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # 1. Create a Goal
    goal = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Goal to be deleted"},
    ).json()

    # 2. Create a Task linked to that Goal
    task = client.post(
        "/v1/tasks",
        headers=headers(subject),
        json={"title": "Task linked to temporary goal", "goal_id": goal["id"]},
    ).json()
    assert task["goal_id"] == goal["id"]

    # 3. Delete the Goal
    del_goal = client.delete(f"/v1/goals/{goal['id']}", headers=headers(subject))
    assert del_goal.status_code == 200

    # 4. Fetch the Task: it still exists and goal_id is now None (SET NULL)
    fetched_task = client.get(f"/v1/tasks/{task['id']}", headers=headers(subject)).json()
    assert fetched_task["id"] == task["id"]
    assert fetched_task["goal_id"] is None


def test_database_check_constraints() -> None:
    subject = f"user-{uuid4()}"
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        session.commit()

        # 1. Invalid status
        invalid_status_task = Task(
            id=uuid4(),
            user_id=user.id,
            title="Invalid Status Task",
            status="done_and_dusted",
            priority="medium",
        )
        session.add(invalid_status_task)
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()

        # 2. Invalid priority
        invalid_priority_task = Task(
            id=uuid4(),
            user_id=user.id,
            title="Invalid Priority Task",
            status="pending",
            priority="super_urgent",
        )
        session.add(invalid_priority_task)
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
