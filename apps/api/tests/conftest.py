import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("ORI_ENV", "test")
os.environ.setdefault("ORI_DATABASE_PROVIDER", "sqlite")
os.environ.setdefault("ORI_SQLITE_PATH", "/tmp/ori-api-test.sqlite3")
os.environ.setdefault("VOICE_ENABLED", "false")

Path("/tmp/ori-api-test.sqlite3").unlink(missing_ok=True)

from ori_api.database import initialize_database  # noqa: E402
from ori_api.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def sqlite_database() -> Iterator[None]:
    initialize_database()
    yield


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client
