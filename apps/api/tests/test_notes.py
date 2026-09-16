from uuid import uuid4

from fastapi.testclient import TestClient
from ori_api.database import SessionLocal
from ori_api.models import Note
from ori_api.services.conversation import _user_for_subject
from sqlalchemy import select


def headers(subject: str) -> dict[str, str]:
    return {"X-Dev-User": subject}


def test_create_note_success(client: TestClient) -> None:
    subject = f"user-{uuid4()}"
    content_text = "Line 1: Introduction\n\nLine 2: Details and   spacing   preserved."

    response = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={
            "title": "   DBMS Normalization Summary   ",
            "content": content_text,
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["title"] == "DBMS Normalization Summary"
    assert data["content"] == content_text
    assert "id" in data
    assert "created_at" in data
    assert "updated_at" in data


def test_create_note_title_validation(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # Empty string rejected
    resp_empty = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "", "content": "Valid content"},
    )
    assert resp_empty.status_code == 422

    # Whitespace-only rejected
    resp_ws = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "     ", "content": "Valid content"},
    )
    assert resp_ws.status_code == 422

    # Tab/newline rejected
    resp_tab = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "\t\n", "content": "Valid content"},
    )
    assert resp_tab.status_code == 422

    # Over 200 chars rejected
    resp_long = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "N" * 201, "content": "Valid content"},
    )
    assert resp_long.status_code == 422


def test_create_note_content_validation(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # Empty content rejected
    resp_empty = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Valid Title", "content": ""},
    )
    assert resp_empty.status_code == 422

    # Whitespace-only content rejected
    resp_ws = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Valid Title", "content": "    \n\t   "},
    )
    assert resp_ws.status_code == 422

    # Preserves internal formatting and newlines
    multiline = "First line\n  Indented second line\nThird line"
    resp_ok = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Valid Title", "content": multiline},
    )
    assert resp_ok.status_code == 201
    assert resp_ok.json()["content"] == multiline


def test_get_note(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Get Note Test", "content": "Some test content"},
    ).json()

    # Successful retrieval
    resp = client.get(f"/v1/notes/{created['id']}", headers=headers(subject))
    assert resp.status_code == 200
    assert resp.json()["id"] == created["id"]
    assert resp.json()["title"] == "Get Note Test"
    assert resp.json()["content"] == "Some test content"

    # Nonexistent note -> 404 note_not_found
    fake_id = uuid4()
    resp_404 = client.get(f"/v1/notes/{fake_id}", headers=headers(subject))
    assert resp_404.status_code == 404
    assert resp_404.json()["error"]["code"] == "note_not_found"


def test_list_notes_user_scoped_and_ordered(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    # Create note 1
    n1 = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Note 1", "content": "Content 1"},
    ).json()

    # Create note 2
    n2 = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Note 2", "content": "Content 2"},
    ).json()

    # Update note 1 so it has a more recent updated_at
    client.patch(
        f"/v1/notes/{n1['id']}",
        headers=headers(subject),
        json={"title": "Note 1 Edited"},
    )

    # List notes: note 1 should be first because it was recently updated
    notes_list = client.get("/v1/notes", headers=headers(subject)).json()
    assert len(notes_list) == 2
    assert notes_list[0]["id"] == n1["id"]
    assert notes_list[0]["title"] == "Note 1 Edited"
    assert notes_list[1]["id"] == n2["id"]


def test_update_note(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Initial Title", "content": "Initial Content"},
    ).json()

    # 1. Title-only update
    p1 = client.patch(
        f"/v1/notes/{created['id']}",
        headers=headers(subject),
        json={"title": "New Title Only"},
    )
    assert p1.status_code == 200
    assert p1.json()["title"] == "New Title Only"
    assert p1.json()["content"] == "Initial Content"

    # 2. Content-only update
    p2 = client.patch(
        f"/v1/notes/{created['id']}",
        headers=headers(subject),
        json={"content": "New Content Only\nPreserving formatting"},
    )
    assert p2.status_code == 200
    assert p2.json()["title"] == "New Title Only"
    assert p2.json()["content"] == "New Content Only\nPreserving formatting"

    # 3. Both title and content update
    p3 = client.patch(
        f"/v1/notes/{created['id']}",
        headers=headers(subject),
        json={"title": "Final Title", "content": "Final Content"},
    )
    assert p3.status_code == 200
    assert p3.json()["title"] == "Final Title"
    assert p3.json()["content"] == "Final Content"

    # 4. Whitespace title rejection
    bad_title = client.patch(
        f"/v1/notes/{created['id']}",
        headers=headers(subject),
        json={"title": "   "},
    )
    assert bad_title.status_code == 422

    # 5. Whitespace content rejection
    bad_content = client.patch(
        f"/v1/notes/{created['id']}",
        headers=headers(subject),
        json={"content": " \t\n "},
    )
    assert bad_content.status_code == 422

    # 6. Nonexistent note -> 404
    resp_404 = client.patch(
        f"/v1/notes/{uuid4()}",
        headers=headers(subject),
        json={"title": "Whatever"},
    )
    assert resp_404.status_code == 404
    assert resp_404.json()["error"]["code"] == "note_not_found"


def test_delete_note(client: TestClient) -> None:
    subject = f"user-{uuid4()}"

    created = client.post(
        "/v1/notes",
        headers=headers(subject),
        json={"title": "Note to Delete", "content": "Content to Delete"},
    ).json()

    del_resp = client.delete(f"/v1/notes/{created['id']}", headers=headers(subject))
    assert del_resp.status_code == 200
    assert del_resp.json()["id"] == created["id"]

    # Subsequent GET -> 404
    assert client.get(f"/v1/notes/{created['id']}", headers=headers(subject)).status_code == 404

    # Subsequent DELETE -> 404
    assert client.delete(f"/v1/notes/{created['id']}", headers=headers(subject)).status_code == 404


def test_user_isolation(client: TestClient) -> None:
    user_a = f"user-a-{uuid4()}"
    user_b = f"user-b-{uuid4()}"

    note_a = client.post(
        "/v1/notes",
        headers=headers(user_a),
        json={"title": "User A Private Note", "content": "Secret notes"},
    ).json()

    # User B cannot see Note A in listing
    list_b = client.get("/v1/notes", headers=headers(user_b)).json()
    assert len(list_b) == 0

    # User B cannot GET Note A -> 404
    get_b = client.get(f"/v1/notes/{note_a['id']}", headers=headers(user_b))
    assert get_b.status_code == 404
    assert get_b.json()["error"]["code"] == "note_not_found"

    # User B cannot PATCH Note A -> 404
    patch_b = client.patch(
        f"/v1/notes/{note_a['id']}",
        headers=headers(user_b),
        json={"title": "Hacked Title"},
    )
    assert patch_b.status_code == 404
    assert patch_b.json()["error"]["code"] == "note_not_found"

    # User B cannot DELETE Note A -> 404
    del_b = client.delete(f"/v1/notes/{note_a['id']}", headers=headers(user_b))
    assert del_b.status_code == 404
    assert del_b.json()["error"]["code"] == "note_not_found"


def test_user_cascade_deletion() -> None:
    subject = f"user-{uuid4()}"
    with SessionLocal() as session:
        user = _user_for_subject(session, subject)
        note = Note(
            id=uuid4(),
            user_id=user.id,
            title="Cascade Note",
            content="Will be cascade deleted",
        )
        session.add(note)
        session.commit()
        note_id = note.id

        # Delete user
        session.delete(user)
        session.commit()

        # Verify note is deleted
        found = session.scalar(select(Note).where(Note.id == note_id))
        assert found is None
