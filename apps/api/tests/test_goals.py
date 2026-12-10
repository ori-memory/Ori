from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Goal
from ori_api.services.conversation import _user_for_subject
from sqlalchemy.exc import IntegrityError


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def test_create_goal_success(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    deadline = (datetime.now(UTC) + timedelta(days=7)).isoformat()

    response = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={
            "title": "Crack CAT",
            "description": "Score 99+ percentile in CAT 2026",
            "priority": "high",
            "deadline": deadline,
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["title"] == "Crack CAT"
    assert data["description"] == "Score 99+ percentile in CAT 2026"
    assert data["status"] == "active"
    assert data["priority"] == "high"
    assert data["deadline"] is not None
    assert "id" in data
    assert "created_at" in data
    assert "updated_at" in data

    # Test default priority is medium
    resp_default = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Learn LangChain"},
    )
    assert resp_default.status_code == 201
    assert resp_default.json()["priority"] == "medium"
    assert resp_default.json()["status"] == "active"
    assert resp_default.json()["description"] is None
    assert resp_default.json()["deadline"] is None


def test_create_goal_title_validation(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # Empty string rejected
    resp_empty = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": ""},
    )
    assert resp_empty.status_code == 422

    # Whitespace-only rejected
    resp_whitespace = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "     "},
    )
    assert resp_whitespace.status_code == 422

    # More than 200 characters rejected
    resp_long = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "A" * 201},
    )
    assert resp_long.status_code == 422

    # Leading/trailing whitespace is stripped
    resp_trimmed = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "   Prepare for Placements   "},
    )
    assert resp_trimmed.status_code == 201
    assert resp_trimmed.json()["title"] == "Prepare for Placements"


def test_create_goal_priority_validation(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    response = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Invalid Priority Goal", "priority": "urgent"},
    )
    assert response.status_code == 422


def test_list_goals_and_filtering(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # Create 3 goals
    g1 = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Goal 1", "priority": "low"},
    ).json()
    g2 = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Goal 2", "priority": "medium"},
    ).json()
    g3 = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Goal 3", "priority": "high"},
    ).json()

    # List all goals - ordered by created_at desc (g3, g2, g1)
    list_resp = client.get("/v1/goals", headers=headers(subject))
    assert list_resp.status_code == 200
    goals = list_resp.json()
    assert len(goals) == 3
    assert goals[0]["id"] == g3["id"]
    assert goals[1]["id"] == g2["id"]
    assert goals[2]["id"] == g1["id"]

    # Mark Goal 2 as completed
    patch_resp = client.patch(
        f"/v1/goals/{g2['id']}",
        headers=headers(subject),
        json={"status": "completed"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["status"] == "completed"

    # Filter by status=active
    active_resp = client.get("/v1/goals?status=active", headers=headers(subject))
    assert active_resp.status_code == 200
    active_goals = active_resp.json()
    assert len(active_goals) == 2
    assert {g["id"] for g in active_goals} == {g1["id"], g3["id"]}

    # Filter by status=completed
    completed_resp = client.get("/v1/goals?status=completed", headers=headers(subject))
    assert completed_resp.status_code == 200
    completed_goals = completed_resp.json()
    assert len(completed_goals) == 1
    assert completed_goals[0]["id"] == g2["id"]

    # Invalid status query param rejected with 422
    invalid_resp = client.get("/v1/goals?status=archived", headers=headers(subject))
    assert invalid_resp.status_code == 422


def test_get_goal(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Finish ORI Project"},
    ).json()

    # Retrieve existing
    resp = client.get(f"/v1/goals/{created['id']}", headers=headers(subject))
    assert resp.status_code == 200
    assert resp.json()["id"] == created["id"]
    assert resp.json()["title"] == "Finish ORI Project"

    # Retrieve non-existent
    fake_id = uuid4()
    resp_404 = client.get(f"/v1/goals/{fake_id}", headers=headers(subject))
    assert resp_404.status_code == 404
    assert resp_404.json()["error"]["code"] == "goal_not_found"


def test_update_goal(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "Initial Goal", "priority": "low"},
    ).json()

    # Partial update: title and priority
    patch_resp = client.patch(
        f"/v1/goals/{created['id']}",
        headers=headers(subject),
        json={"title": "Updated Goal", "priority": "high"},
    )
    assert patch_resp.status_code == 200
    updated = patch_resp.json()
    assert updated["title"] == "Updated Goal"
    assert updated["priority"] == "high"
    assert updated["status"] == "active"

    # Update with whitespace-only title rejected
    bad_patch = client.patch(
        f"/v1/goals/{created['id']}",
        headers=headers(subject),
        json={"title": "   "},
    )
    assert bad_patch.status_code == 422

    # Update non-existent goal -> 404
    fake_id = uuid4()
    resp_404 = client.patch(
        f"/v1/goals/{fake_id}",
        headers=headers(subject),
        json={"title": "Whatever"},
    )
    assert resp_404.status_code == 404
    assert resp_404.json()["error"]["code"] == "goal_not_found"


def test_delete_goal(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/goals",
        headers=headers(subject),
        json={"title": "To be deleted"},
    ).json()

    # Delete goal
    del_resp = client.delete(f"/v1/goals/{created['id']}", headers=headers(subject))
    assert del_resp.status_code == 200
    assert del_resp.json()["id"] == created["id"]

    # Subsequent GET -> 404
    get_resp = client.get(f"/v1/goals/{created['id']}", headers=headers(subject))
    assert get_resp.status_code == 404

    # Subsequent DELETE -> 404
    del_again = client.delete(f"/v1/goals/{created['id']}", headers=headers(subject))
    assert del_again.status_code == 404


def test_user_isolation(client: TestClient) -> None:
    user_a = f"user-a-{uuid4()}"
    user_b = f"user-b-{uuid4()}"

    # User A creates a goal
    goal_a = client.post(
        "/v1/goals",
        headers=headers(user_a),
        json={"title": "User A Private Goal"},
    ).json()

    # User B cannot see User A's goal in listing
    list_b = client.get("/v1/goals", headers=headers(user_b)).json()
    assert len(list_b) == 0

    # User B cannot GET User A's goal (404 not 403 to prevent enumeration)
    get_b = client.get(f"/v1/goals/{goal_a['id']}", headers=headers(user_b))
    assert get_b.status_code == 404
    assert get_b.json()["error"]["code"] == "goal_not_found"

    # User B cannot PATCH User A's goal
    patch_b = client.patch(
        f"/v1/goals/{goal_a['id']}",
        headers=headers(user_b),
        json={"title": "Hacked Title"},
    )
    assert patch_b.status_code == 404

    # User B cannot DELETE User A's goal
    del_b = client.delete(f"/v1/goals/{goal_a['id']}", headers=headers(user_b))
    assert del_b.status_code == 404

    # User A's goal is unchanged
    get_a = client.get(f"/v1/goals/{goal_a['id']}", headers=headers(user_a))
    assert get_a.status_code == 200
    assert get_a.json()["title"] == "User A Private Goal"


def test_database_check_constraints() -> None:
    subject = f"user-{uuid4()}"
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        session.commit()

        # 1. Invalid status violation
        invalid_status_goal = Goal(
            id=uuid4(),
            user_id=user.id,
            title="Constraint Test Goal",
            status="invalid_status",
            priority="medium",
        )
        session.add(invalid_status_goal)
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()

        # 2. Invalid priority violation
        invalid_priority_goal = Goal(
            id=uuid4(),
            user_id=user.id,
            title="Constraint Test Goal 2",
            status="active",
            priority="critical",
        )
        session.add(invalid_priority_goal)
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
