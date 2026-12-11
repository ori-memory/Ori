from unittest.mock import Mock

import pytest
from ori_api.services import command_executor
from ori_intelligence.models import CreateNoteCommand, CreateTaskCommand
from sqlalchemy.orm import Session


def test_rejected_command_omits_input_from_logs(caplog: pytest.LogCaptureFixture) -> None:
    sentinel = "private research date text"
    command = CreateTaskCommand(action="create_task", title="Sample task", due_at=sentinel)

    success, message = command_executor.execute_command(Mock(spec=Session), "test-user", command)

    assert not success
    assert "Please provide a valid ISO timestamp" in message
    assert "error_code=invalid_command_fields" in caplog.text
    assert sentinel not in caplog.text


def test_unexpected_command_failure_omits_exception_details(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    sentinel = "private research note content"
    monkeypatch.setattr(command_executor, "create_note", Mock(side_effect=RuntimeError(sentinel)))
    command = CreateNoteCommand(action="create_note", title="Sample note", content=sentinel)

    success, message = command_executor.execute_command(Mock(spec=Session), "test-user", command)

    assert not success
    assert message == "Could not complete action: unexpected error."
    assert "error_type=RuntimeError" in caplog.text
    assert sentinel not in caplog.text
    assert all(record.exc_info is None for record in caplog.records)
