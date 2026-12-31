import os
from contextlib import suppress
from functools import lru_cache
from pathlib import Path
from re import fullmatch
from tempfile import NamedTemporaryFile
from typing import Protocol
from urllib.parse import quote

import httpx
from azure.core import MatchConditions
from azure.core.exceptions import ResourceExistsError, ResourceNotFoundError
from azure.storage.blob import BlobClient, BlobServiceClient
from ori_api.config import get_settings

MAX_UPLOAD_BYTES = 20 * 1024 * 1024


def validate_blob_key(blob_key: str) -> None:
    if not fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:txt|pdf|md)", blob_key):
        raise ValueError("Invalid storage identifier.")


class StoragePort(Protocol):
    def upload(self, blob_key: str, content: bytes, *, owner_id: str | None = None) -> None: ...
    def download(self, blob_key: str, *, owner_id: str | None = None) -> bytes: ...
    def delete(self, blob_key: str, *, owner_id: str | None = None) -> None: ...
    def exists(self, blob_key: str, *, owner_id: str | None = None) -> bool: ...


class LocalStorageAdapter:
    def __init__(self, base_dir: str):
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _path(self, blob_key: str, owner_id: str | None = None) -> Path:
        validate_blob_key(blob_key)
        root = self.base_dir if owner_id is None else (self.base_dir / owner_id).resolve()
        if not root.is_relative_to(self.base_dir):
            raise ValueError("Invalid storage owner identifier.")
        root.mkdir(parents=True, exist_ok=True)
        owner_path = (root / blob_key).resolve()
        if not owner_path.is_relative_to(root):
            raise ValueError("Invalid storage path.")
        if owner_id is not None and not owner_path.exists():
            legacy_path = self.base_dir / blob_key
            if legacy_path.is_file():
                return legacy_path
        return owner_path

    def upload(self, blob_key: str, content: bytes, *, owner_id: str | None = None) -> None:
        destination = self._path(blob_key, owner_id)
        if destination.exists():
            raise FileExistsError(blob_key)
        with NamedTemporaryFile(dir=destination.parent, delete=False) as staged:
            temporary = Path(staged.name)
            reserved = False
            try:
                staged.write(content)
                staged.flush()
                os.fsync(staged.fileno())
                staged.close()
                try:
                    os.link(temporary, destination)
                except PermissionError:
                    if os.name != "nt":
                        raise
                    # Windows sandboxes/filesystems can deny hard links (WinError 5);
                    # reserve exclusively with O_EXCL, then atomically replace.
                    fd = os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                    os.close(fd)
                    reserved = True
                    os.replace(temporary, destination)
            except Exception:
                if reserved:
                    destination.unlink(missing_ok=True)
                raise
            finally:
                staged.close()
                temporary.unlink(missing_ok=True)

    def download(self, blob_key: str, *, owner_id: str | None = None) -> bytes:
        with self._path(blob_key, owner_id).open("rb") as stream:
            return stream.read(MAX_UPLOAD_BYTES + 1)

    def delete(self, blob_key: str, *, owner_id: str | None = None) -> None:
        self._path(blob_key, owner_id).unlink(missing_ok=True)

    def exists(self, blob_key: str, *, owner_id: str | None = None) -> bool:
        return self._path(blob_key, owner_id).is_file()


class AzureBlobStorageAdapter:
    def __init__(self, connection_string: str, container_name: str):
        service = BlobServiceClient.from_connection_string(
            connection_string, connection_timeout=5, read_timeout=30
        )
        self.container_client = service.get_container_client(container_name)

    def _blob(self, blob_key: str) -> BlobClient:
        validate_blob_key(blob_key)
        return self.container_client.get_blob_client(blob_key)

    def upload(self, blob_key: str, content: bytes, *, owner_id: str | None = None) -> None:
        try:
            self._blob(blob_key).upload_blob(content, overwrite=False)
        except ResourceExistsError as error:
            raise FileExistsError(blob_key) from error

    def download(self, blob_key: str, *, owner_id: str | None = None) -> bytes:
        blob = self._blob(blob_key)
        props = blob.get_blob_properties()
        if props.size > MAX_UPLOAD_BYTES:
            raise ValueError("Stored document exceeds the upload limit.")
        return blob.download_blob(
            etag=props.etag, match_condition=MatchConditions.IfNotModified
        ).readall()

    def delete(self, blob_key: str, *, owner_id: str | None = None) -> None:
        with suppress(ResourceNotFoundError):
            self._blob(blob_key).delete_blob()

    def exists(self, blob_key: str, *, owner_id: str | None = None) -> bool:
        return self._blob(blob_key).exists()


class SupabaseStorageAdapter:
    def __init__(self, supabase_url: str, secret_key: str, bucket: str):
        if not supabase_url or not secret_key:
            raise ValueError("Supabase Storage requires SUPABASE_URL and SUPABASE_SECRET_KEY.")
        self.base_url = supabase_url.rstrip("/")
        self.bucket = bucket
        self.headers = {
            "Authorization": f"Bearer {secret_key}",
            "apikey": secret_key,
        }

    def _object_path(self, blob_key: str, owner_id: str | None) -> str:
        validate_blob_key(blob_key)
        if not owner_id:
            raise ValueError("Supabase storage operations require an owner id.")
        return f"{owner_id}/{blob_key}"

    def _object_url(self, object_path: str) -> str:
        bucket = quote(self.bucket, safe="")
        path = quote(object_path, safe="/")
        return f"{self.base_url}/storage/v1/object/{bucket}/{path}"

    def _sign_url(self, object_path: str) -> str:
        bucket = quote(self.bucket, safe="")
        path = quote(object_path, safe="/")
        return f"{self.base_url}/storage/v1/object/sign/{bucket}/{path}"

    def upload(self, blob_key: str, content: bytes, *, owner_id: str | None = None) -> None:
        object_path = self._object_path(blob_key, owner_id)
        with httpx.Client(timeout=30.0) as client:
            response = client.post(
                self._object_url(object_path),
                headers={**self.headers, "x-upsert": "false"},
                content=content,
            )
        if response.status_code == 400 and "Duplicate" in response.text:
            raise FileExistsError(blob_key)
        response.raise_for_status()

    def download(self, blob_key: str, *, owner_id: str | None = None) -> bytes:
        object_path = self._object_path(blob_key, owner_id)
        with httpx.Client(timeout=30.0) as client:
            response = client.get(
                self._object_url(object_path),
                headers=self.headers,
            )
        response.raise_for_status()
        content = response.content
        if len(content) > MAX_UPLOAD_BYTES:
            raise ValueError("Stored document exceeds the upload limit.")
        return content

    def delete(self, blob_key: str, *, owner_id: str | None = None) -> None:
        object_path = self._object_path(blob_key, owner_id)
        with httpx.Client(timeout=30.0) as client:
            response = client.delete(
                f"{self.base_url}/storage/v1/object/{quote(self.bucket, safe='')}",
                headers=self.headers,
                json={"prefixes": [object_path]},
            )
        response.raise_for_status()

    def exists(self, blob_key: str, *, owner_id: str | None = None) -> bool:
        object_path = self._object_path(blob_key, owner_id)
        with httpx.Client(timeout=30.0) as client:
            response = client.head(
                self._object_url(object_path),
                headers=self.headers,
            )
        return response.status_code == 200

    def signed_download_url(
        self, blob_key: str, owner_id: str, *, expires_seconds: int = 300
    ) -> str:
        object_path = self._object_path(blob_key, owner_id)
        with httpx.Client(timeout=30.0) as client:
            response = client.post(
                self._sign_url(object_path),
                headers=self.headers,
                json={"expiresIn": expires_seconds},
            )
        response.raise_for_status()
        signed_path = response.json()["signedURL"]
        return signed_path if signed_path.startswith("http") else f"{self.base_url}{signed_path}"


@lru_cache(maxsize=4)
def _storage(
    root: str,
    container: str,
    connection: str | None,
    provider: str,
    supabase_url: str,
    supabase_secret_key: str | None,
    supabase_bucket: str,
) -> StoragePort:
    if provider == "supabase":
        return SupabaseStorageAdapter(supabase_url, supabase_secret_key or "", supabase_bucket)
    if provider == "azure" and connection:
        return AzureBlobStorageAdapter(connection, container)
    return LocalStorageAdapter(root)


def get_storage_adapter() -> StoragePort:
    settings = get_settings()
    connection = settings.azure_storage_connection_string
    supabase_secret = settings.supabase_secret_key
    return _storage(
        settings.local_storage_root,
        settings.azure_storage_container,
        connection.get_secret_value() if connection else None,
        settings.storage_provider,
        settings.supabase_url,
        supabase_secret.get_secret_value() if supabase_secret else None,
        settings.supabase_storage_bucket,
    )
