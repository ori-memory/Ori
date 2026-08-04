import os
from datetime import datetime, timedelta
from pathlib import Path
from typing import Protocol

try:
    from azure.storage.blob import (
        BlobServiceClient,
        BlobSasPermissions,
        generate_blob_sas,
    )
    HAS_AZURE = True
except ImportError:
    HAS_AZURE = False


class StoragePort(Protocol):
    """Protocol defining the file storage adapter interface."""

    def upload(self, blob_key: str, content: bytes) -> str:
        """Upload raw binary content to storage. Returns the object identifier."""
        ...

    def download(self, blob_key: str) -> bytes:
        """Download raw binary content from storage by its identifier."""
        ...

    def delete(self, blob_key: str) -> None:
        """Delete an object from storage by its identifier."""
        ...

    def generate_upload_url(self, blob_key: str, expiry_seconds: int = 3600) -> str:
        """Generate a short-lived URL for direct client file uploads."""
        ...


class LocalStorageAdapter:
    """Fallback storage adapter using the local filesystem (useful for offline testing)."""

    def __init__(self, base_dir: str = "data/uploads"):
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _path(self, blob_key: str) -> Path:
        # Prevent directory traversal attacks
        safe_name = Path(blob_key).name
        return self.base_dir / safe_name

    def upload(self, blob_key: str, content: bytes) -> str:
        dest = self._path(blob_key)
        dest.write_bytes(content)
        return blob_key

    def download(self, blob_key: str) -> bytes:
        src = self._path(blob_key)
        if not src.exists():
            raise FileNotFoundError(f"Blob {blob_key} not found in local storage.")
        return src.read_bytes()

    def delete(self, blob_key: str) -> None:
        src = self._path(blob_key)
        if src.exists():
            src.unlink()

    def generate_upload_url(self, blob_key: str, expiry_seconds: int = 3600) -> str:
        # In local fallback, the client can PUT to `/v1/documents/local-upload/{blob_key}`
        return f"/v1/documents/local-upload/{blob_key}"


class AzureBlobStorageAdapter:
    """Azure Blob Storage adapter supporting real cloud or local Azurite emulator."""

    def __init__(self, connection_string: str, container_name: str = "ori-documents"):
        if not HAS_AZURE:
            raise ImportError(
                "azure-storage-blob is not installed. Please run `make setup` or install it."
            )
        self.connection_string = connection_string
        self.container_name = container_name
        self.blob_service_client = BlobServiceClient.from_connection_string(
            self.connection_string
        )
        self.container_client = self.blob_service_client.get_container_client(
            self.container_name
        )
        # Create container if it does not exist (useful for Azurite setup)
        try:
            self.container_client.create_container()
        except Exception:
            pass

    def upload(self, blob_key: str, content: bytes) -> str:
        blob_client = self.container_client.get_blob_client(blob_key)
        blob_client.upload_blob(content, overwrite=True)
        return blob_key

    def download(self, blob_key: str) -> bytes:
        blob_client = self.container_client.get_blob_client(blob_key)
        return blob_client.download_blob().readall()

    def delete(self, blob_key: str) -> None:
        blob_client = self.container_client.get_blob_client(blob_key)
        blob_client.delete_blob()

    def generate_upload_url(self, blob_key: str, expiry_seconds: int = 3600) -> str:
        blob_client = self.container_client.get_blob_client(blob_key)
        
        # Parse connection string to get account details for SAS generation
        account_name = None
        account_key = None
        for part in self.connection_string.split(";"):
            if part.startswith("AccountName="):
                account_name = part.split("=")[1]
            elif part.startswith("AccountKey="):
                account_key = part.split("=")[1]

        if account_name and account_key:
            sas_token = generate_blob_sas(
                account_name=account_name,
                container_name=self.container_name,
                blob_name=blob_key,
                account_key=account_key,
                permission=BlobSasPermissions(write=True, create=True),
                expiry=datetime.utcnow() + timedelta(seconds=expiry_seconds),
            )
            return f"{blob_client.url}?{sas_token}"
        
        # Fallback to direct client upload URL if SAS cannot be signed (e.g. connection string format varies)
        return blob_client.url


def get_storage_adapter(
    connection_string: str | None = None, container_name: str = "ori-documents"
) -> StoragePort:
    """Factory to fetch local storage adapter or Azure adapter based on availability."""
    conn = connection_string or os.environ.get("ORI_AZURE_STORAGE_CONNECTION_STRING")
    if conn and HAS_AZURE:
        try:
            return AzureBlobStorageAdapter(conn, container_name)
        except Exception:
            pass
    return LocalStorageAdapter()
