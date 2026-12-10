from contextlib import suppress
from functools import lru_cache
from os import link
from pathlib import Path
from re import fullmatch
from tempfile import NamedTemporaryFile
from typing import Protocol

from azure.core import MatchConditions
from azure.core.exceptions import ResourceExistsError, ResourceNotFoundError
from azure.storage.blob import BlobClient, BlobServiceClient
from ori_api.config import get_settings

MAX_UPLOAD_BYTES = 20 * 1024 * 1024


def validate_blob_key(blob_key: str) -> None:
    if not fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:txt|pdf|md)", blob_key):
        raise ValueError("Invalid storage identifier.")


class StoragePort(Protocol):
    def upload(self, blob_key: str, content: bytes) -> None: ...
    def download(self, blob_key: str) -> bytes: ...
    def delete(self, blob_key: str) -> None: ...
    def exists(self, blob_key: str) -> bool: ...


class LocalStorageAdapter:
    def __init__(self, base_dir: str):
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _path(self, blob_key: str) -> Path:
        validate_blob_key(blob_key)
        return self.base_dir / blob_key

    def upload(self, blob_key: str, content: bytes) -> None:
        destination = self._path(blob_key)
        with NamedTemporaryFile(dir=self.base_dir, delete=False) as staged:
            temporary = Path(staged.name)
            try:
                staged.write(content)
                staged.close()
                link(temporary, destination)
            finally:
                staged.close()
                temporary.unlink(missing_ok=True)

    def download(self, blob_key: str) -> bytes:
        with self._path(blob_key).open("rb") as stream:
            return stream.read(MAX_UPLOAD_BYTES + 1)

    def delete(self, blob_key: str) -> None:
        self._path(blob_key).unlink(missing_ok=True)

    def exists(self, blob_key: str) -> bool:
        return self._path(blob_key).is_file()


class AzureBlobStorageAdapter:
    def __init__(self, connection_string: str, container_name: str):
        service = BlobServiceClient.from_connection_string(
            connection_string, connection_timeout=5, read_timeout=30
        )
        self.container_client = service.get_container_client(container_name)

    def _blob(self, blob_key: str) -> BlobClient:
        validate_blob_key(blob_key)
        return self.container_client.get_blob_client(blob_key)

    def upload(self, blob_key: str, content: bytes) -> None:
        try:
            self._blob(blob_key).upload_blob(content, overwrite=False)
        except ResourceExistsError as error:
            raise FileExistsError(blob_key) from error

    def download(self, blob_key: str) -> bytes:
        blob = self._blob(blob_key)
        props = blob.get_blob_properties()
        if props.size > MAX_UPLOAD_BYTES:
            raise ValueError("Stored document exceeds the upload limit.")
        return blob.download_blob(
            etag=props.etag, match_condition=MatchConditions.IfNotModified
        ).readall()

    def delete(self, blob_key: str) -> None:
        with suppress(ResourceNotFoundError):
            self._blob(blob_key).delete_blob()

    def exists(self, blob_key: str) -> bool:
        return self._blob(blob_key).exists()


@lru_cache(maxsize=4)
def _storage(root: str, container: str, connection: str | None) -> StoragePort:
    if connection:
        return AzureBlobStorageAdapter(connection, container)
    return LocalStorageAdapter(root)


def get_storage_adapter() -> StoragePort:
    settings = get_settings()
    connection = settings.azure_storage_connection_string
    return _storage(
        settings.local_storage_root,
        settings.azure_storage_container,
        connection.get_secret_value() if connection else None,
    )
