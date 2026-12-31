from uuid import uuid4

import pytest

from ori_api.adapters.storage import LocalStorageAdapter
from ori_api.config import get_settings
from ori_api.database import engine, initialize_database
from ori_api.sqlite_vector import (
    delete_chunk_vector,
    search_chunk_vectors,
    upsert_chunk_vectors,
)


def test_sqlite_database_initialization_and_vector_persistence(tmp_path) -> None:
    settings = get_settings()
    assert settings.database_provider == "sqlite"
    initialize_database()

    vector = [0.0] * settings.embedding_dimension
    vector[0] = 1.0
    chunk_id = str(uuid4())
    owner_id = str(uuid4())
    with engine.begin() as connection:
        upsert_chunk_vectors(
            connection,
            chunk_id=chunk_id,
            document_id=str(uuid4()),
            user_id=owner_id,
            text_value="persistent vector",
            locator={"page": 1},
            embedding=vector,
            dimension=settings.embedding_dimension,
        )
        matches = search_chunk_vectors(
            connection,
            user_id=owner_id,
            query_vector=vector,
            limit=5,
        )
    with engine.connect() as connection:
        table = connection.exec_driver_sql(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='ori_document_vectors'"
        ).scalar()
    assert table == "ori_document_vectors"
    assert matches[0][0] == chunk_id

    with engine.begin() as connection:
        delete_chunk_vector(connection, chunk_id)


def test_local_storage_is_owner_scoped(tmp_path) -> None:
    storage = LocalStorageAdapter(str(tmp_path))
    key = f"{uuid4()}.txt"
    storage.upload(key, b"private", owner_id="owner-a")
    assert storage.download(key, owner_id="owner-a") == b"private"
    assert storage.exists(key, owner_id="owner-a")
    assert not storage.exists(key, owner_id="owner-b")
    storage.delete(key, owner_id="owner-a")
    assert not storage.exists(key, owner_id="owner-a")


def test_local_storage_rejects_duplicate_and_preserves_integrity(tmp_path) -> None:
    storage = LocalStorageAdapter(str(tmp_path))
    key = f"{uuid4()}.txt"
    payload = b"original-content-\x00\x01\x02"
    storage.upload(key, payload, owner_id="owner-a")
    with pytest.raises(FileExistsError):
        storage.upload(key, b"overwrite-attempt", owner_id="owner-a")
    assert storage.download(key, owner_id="owner-a") == payload


def test_local_storage_rejects_path_traversal(tmp_path) -> None:
    storage = LocalStorageAdapter(str(tmp_path))
    key = f"{uuid4()}.txt"
    with pytest.raises(ValueError, match="Invalid storage owner"):
        storage.upload(key, b"x", owner_id="../escape")
    with pytest.raises(ValueError, match="Invalid storage identifier"):
        storage.upload("../bad.txt", b"x", owner_id="owner-a")


def test_local_storage_cleans_up_temp_files_on_failure(tmp_path, monkeypatch) -> None:
    storage = LocalStorageAdapter(str(tmp_path))
    key = f"{uuid4()}.txt"

    def fail_link(_src, _dst):
        raise OSError("simulated failure")

    monkeypatch.setattr("ori_api.adapters.storage.os.link", fail_link)
    with pytest.raises(OSError, match="simulated failure"):
        storage.upload(key, b"data", owner_id="owner-a")

    assert not storage.exists(key, owner_id="owner-a")
    leftovers = [p for p in (tmp_path / "owner-a").iterdir()]
    assert leftovers == []
