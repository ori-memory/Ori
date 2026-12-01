import concurrent.futures
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Reminder
from ori_api.repositories.reminder import claim_and_trigger_due_reminders
from ori_api.services.conversation import _user_for_subject


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def test_create_reminder_success(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=2)).isoformat()

    response = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={
            "title": "   Call accountant   ",
            "description": "Discuss quarterly tax filing",
            "remind_at": future_time,
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["title"] == "Call accountant"
    assert data["description"] == "Discuss quarterly tax filing"
    assert data["status"] == "pending"
    assert data["triggered_at"] is None
    assert data["dismissed_at"] is None
    assert "id" in data
    assert "created_at" in data
    assert "updated_at" in data


def test_create_reminder_title_whitespace_validation(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=2)).isoformat()

    # Empty title
    resp_empty = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "", "remind_at": future_time},
    )
    assert resp_empty.status_code == 422

    # Whitespace-only title
    resp_ws = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "     ", "remind_at": future_time},
    )
    assert resp_ws.status_code == 422

    # Exceeding 200 chars
    resp_long = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "R" * 201, "remind_at": future_time},
    )
    assert resp_long.status_code == 422


def test_create_reminder_naive_datetime_rejected(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    # Naive ISO string without Z or offset
    naive_time = "2026-10-15T10:00:00"

    response = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Doctor Appointment", "remind_at": naive_time},
    )
    assert response.status_code == 422
    assert "timezone-aware" in response.text


def test_create_reminder_past_time_rejected(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    past_time = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()

    response = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Past reminder", "remind_at": past_time},
    )
    assert response.status_code == 422
    assert "cannot be in the past" in response.text


def test_create_reminder_grace_period_accepted(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    # 4 seconds ago is within the 10-second grace window
    grace_time = (datetime.now(UTC) - timedelta(seconds=4)).isoformat()

    response = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Just now reminder", "remind_at": grace_time},
    )
    assert response.status_code == 201
    assert response.json()["status"] == "pending"


def test_list_reminders_user_isolation(client: TestClient) -> None:
    user_a = f"user-{uuid4()}"
    user_b = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=1)).isoformat()

    client.post(
        "/v1/reminders",
        headers=headers(user_a),
        json={"title": "User A Reminder", "remind_at": future_time},
    )
    client.post(
        "/v1/reminders",
        headers=headers(user_b),
        json={"title": "User B Reminder", "remind_at": future_time},
    )

    resp_a = client.get("/v1/reminders", headers=headers(user_a))
    assert resp_a.status_code == 200
    titles_a = [r["title"] for r in resp_a.json()]
    assert "User A Reminder" in titles_a
    assert "User B Reminder" not in titles_a

    resp_b = client.get("/v1/reminders", headers=headers(user_b))
    assert resp_b.status_code == 200
    titles_b = [r["title"] for r in resp_b.json()]
    assert "User B Reminder" in titles_b
    assert "User A Reminder" not in titles_b


def test_get_reminder_by_id_and_not_found(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=1)).isoformat()

    created = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Dentist", "remind_at": future_time},
    ).json()

    # Successful retrieval
    res = client.get(f"/v1/reminders/{created['id']}", headers=headers(subject))
    assert res.status_code == 200
    assert res.json()["title"] == "Dentist"

    # Cross-user isolation 404
    other_subject = f"user-{uuid4()}"
    res_other = client.get(f"/v1/reminders/{created['id']}", headers=headers(other_subject))
    assert res_other.status_code == 404
    assert res_other.json()["error"]["code"] == "reminder_not_found"

    # Non-existent ID 404
    res_fake = client.get(f"/v1/reminders/{uuid4()}", headers=headers(subject))
    assert res_fake.status_code == 404


def test_update_reminder_fields(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time_1 = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    future_time_2 = (datetime.now(UTC) + timedelta(hours=5)).isoformat()

    created = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Original title", "remind_at": future_time_1},
    ).json()

    res = client.patch(
        f"/v1/reminders/{created['id']}",
        headers=headers(subject),
        json={
            "title": "Updated title",
            "description": "New description",
            "remind_at": future_time_2,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["title"] == "Updated title"
    assert data["description"] == "New description"


def test_dismiss_reminder_flow(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    # Seed a reminder in the past directly in the DB to test triggered -> dismissed
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        reminder = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Direct Past Reminder",
            remind_at=datetime.now(UTC) - timedelta(minutes=10),
            status="triggered",
            triggered_at=datetime.now(UTC) - timedelta(minutes=5),
        )
        session.add(reminder)
        session.commit()
        reminder_id = reminder.id

    # Dismiss it
    res = client.patch(
        f"/v1/reminders/{reminder_id}",
        headers=headers(subject),
        json={"status": "dismissed"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "dismissed"
    assert data["dismissed_at"] is not None

    # Dismissing already dismissed reminder should raise 409
    res_again = client.patch(
        f"/v1/reminders/{reminder_id}",
        headers=headers(subject),
        json={"status": "dismissed"},
    )
    assert res_again.status_code == 409
    assert res_again.json()["error"]["code"] == "invalid_status_transition"


def test_cancel_reminder_flow(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=2)).isoformat()

    created = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "To be cancelled", "remind_at": future_time},
    ).json()

    # Cancel pending reminder
    res = client.patch(
        f"/v1/reminders/{created['id']}",
        headers=headers(subject),
        json={"status": "cancelled"},
    )
    assert res.status_code == 200
    assert res.json()["status"] == "cancelled"

    # Cancelling again should raise 409
    res_again = client.patch(
        f"/v1/reminders/{created['id']}",
        headers=headers(subject),
        json={"status": "cancelled"},
    )
    assert res_again.status_code == 409


def test_client_cannot_set_triggered_status(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=2)).isoformat()

    created = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Cannot trigger directly", "remind_at": future_time},
    ).json()

    res = client.patch(
        f"/v1/reminders/{created['id']}",
        headers=headers(subject),
        json={"status": "triggered"},
    )
    assert res.status_code == 422


def test_reschedule_resets_status_and_timestamps(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    # Seed a dismissed reminder
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        reminder = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Old reminder",
            remind_at=datetime.now(UTC) - timedelta(hours=2),
            status="dismissed",
            triggered_at=datetime.now(UTC) - timedelta(hours=2),
            dismissed_at=datetime.now(UTC) - timedelta(hours=1),
        )
        session.add(reminder)
        session.commit()
        reminder_id = reminder.id

    # Reschedule into future
    new_future = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    res = client.patch(
        f"/v1/reminders/{reminder_id}",
        headers=headers(subject),
        json={"remind_at": new_future},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "pending"
    assert data["triggered_at"] is None
    assert data["dismissed_at"] is None


def test_delete_reminder(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    future_time = (datetime.now(UTC) + timedelta(hours=1)).isoformat()

    created = client.post(
        "/v1/reminders",
        headers=headers(subject),
        json={"title": "Delete me", "remind_at": future_time},
    ).json()

    # Delete
    del_res = client.delete(f"/v1/reminders/{created['id']}", headers=headers(subject))
    assert del_res.status_code == 200

    # Ensure 404 on subsequent get
    get_res = client.get(f"/v1/reminders/{created['id']}", headers=headers(subject))
    assert get_res.status_code == 404


def test_on_demand_sweep_in_list_reminders(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    # Seed a pending reminder whose remind_at is in the past
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        reminder = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Past Due Reminder",
            remind_at=datetime.now(UTC) - timedelta(minutes=5),
            status="pending",
        )
        session.add(reminder)
        session.commit()
        reminder_id = reminder.id

    # Calling GET /v1/reminders should trigger on-demand sweep
    res = client.get("/v1/reminders", headers=headers(subject))
    assert res.status_code == 200
    reminders = res.json()
    target = next((r for r in reminders if r["id"] == str(reminder_id)), None)
    assert target is not None
    assert target["status"] == "triggered"
    assert target["triggered_at"] is not None


def test_list_reminders_ordering(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    now = datetime.now(UTC)
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        # 1. Triggered item
        r_trig = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Triggered 1",
            remind_at=now - timedelta(minutes=30),
            status="triggered",
            triggered_at=now - timedelta(minutes=25),
        )
        # 2. Pending future items
        r_pend_early = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Pending Early",
            remind_at=now + timedelta(hours=1),
            status="pending",
        )
        r_pend_late = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Pending Late",
            remind_at=now + timedelta(hours=5),
            status="pending",
        )
        # 3. Dismissed item
        r_dismissed = Reminder(
            id=uuid4(),
            user_id=user.id,
            title="Dismissed 1",
            remind_at=now - timedelta(days=1),
            status="dismissed",
            triggered_at=now - timedelta(days=1),
            dismissed_at=now - timedelta(hours=20),
        )
        session.add_all([r_trig, r_pend_early, r_pend_late, r_dismissed])
        session.commit()

    res = client.get("/v1/reminders", headers=headers(subject))
    assert res.status_code == 200
    items = res.json()
    titles = [item["title"] for item in items]

    # Verify triggered is first, followed by pending ordered by remind_at ASC, followed by dismissed
    assert titles[0] == "Triggered 1"
    assert titles[1] == "Pending Early"
    assert titles[2] == "Pending Late"
    assert titles[3] == "Dismissed 1"


def test_concurrent_claim_skip_locked_no_double_trigger() -> None:
    """Verify that multiple concurrent workers claiming due reminders with SKIP LOCKED
    never trigger the same reminder twice.
    """
    subject = f"user-{uuid4()}"
    now = datetime.now(UTC)
    reminder_ids = []

    # Insert 10 due pending reminders
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        for i in range(10):
            r = Reminder(
                id=uuid4(),
                user_id=user.id,
                title=f"Due Item {i}",
                remind_at=now - timedelta(seconds=30 + i),
                status="pending",
            )
            session.add(r)
            reminder_ids.append(r.id)
        session.commit()

    target_ids = {str(rid) for rid in reminder_ids}

    def worker_claim() -> list[str]:
        with SessionLocal() as session:
            claimed = claim_and_trigger_due_reminders(session=session, limit=10)
            return [str(c.id) for c in claimed if str(c.id) in target_ids]

    # Run 5 concurrent workers
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
        futures = [executor.submit(worker_claim) for _ in range(5)]
        results = [f.result() for f in futures]

    all_claimed_ids = [rid for sublist in results for rid in sublist]

    # Exactly 10 reminders should be claimed across all threads, no duplicates
    assert len(all_claimed_ids) == 10
    assert len(set(all_claimed_ids)) == 10
    assert set(all_claimed_ids) == target_ids
