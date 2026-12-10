from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ORI_",
        env_file=".env",
        extra="ignore",
        populate_by_name=True,
    )

    env: Literal["development", "test", "production"] = "development"
    database_url: str = "postgresql+psycopg://ori:ori@127.0.0.1:54329/ori"
    web_origin: str = "http://127.0.0.1:3000"
    dev_subject: str = Field(default="local-user", min_length=1, max_length=200)
    auth_provider: Literal["development", "oidc"] = "development"
    oidc_issuer: str = ""
    oidc_jwks_url: str = ""
    oidc_audience: str = ""
    oidc_scope: str = "access_as_user"
    local_storage_root: str = "data/uploads"
    azure_storage_connection_string: SecretStr | None = None
    azure_storage_container: str = "ori-documents"
    embedding_provider: Literal["gemini", "fake"] = Field(
        default="gemini",
        validation_alias=AliasChoices("ORI_EMBEDDING_PROVIDER", "EMBEDDING_PROVIDER"),
    )
    embedding_model: str = Field(
        default="gemini-embedding-2",
        validation_alias=AliasChoices("ORI_EMBEDDING_MODEL", "EMBEDDING_MODEL"),
    )
    embedding_dimension: int = Field(
        default=1536,
        validation_alias=AliasChoices("ORI_EMBEDDING_DIMENSION", "EMBEDDING_DIMENSION"),
    )
    gemini_api_key: SecretStr | None = Field(
        default=None,
        validation_alias=AliasChoices("GEMINI_API_KEY", "ORI_GEMINI_API_KEY"),
    )

    def validate_runtime(self) -> None:
        if self.auth_provider == "oidc":
            for name, value in (("issuer", self.oidc_issuer), ("JWKS URL", self.oidc_jwks_url)):
                url = urlsplit(value)
                secure = url.scheme == "https" and url.hostname
                test_loopback = (
                    self.env != "production"
                    and url.scheme == "http"
                    and url.hostname in {"127.0.0.1", "localhost", "::1"}
                )
                if (
                    not (secure or test_loopback)
                    or url.username
                    or url.password
                    or url.fragment
                    or (
                        self.env == "production"
                        and url.hostname in {"127.0.0.1", "localhost", "::1"}
                    )
                ):
                    raise ValueError(f"Configure a trusted OIDC {name}.")
            if not self.oidc_audience.strip() or len(self.oidc_scope.split()) != 1:
                raise ValueError("Configure the OIDC audience and one delegated API scope.")
        if self.env == "production":
            if self.auth_provider != "oidc":
                raise ValueError("Production requires OIDC authentication.")
            if not self.gemini_api_key or not self.gemini_api_key.get_secret_value().strip():
                raise ValueError("Production requires a configured Gemini API key.")
            if self.embedding_provider != "gemini":
                raise ValueError("Production requires Gemini embeddings.")
            if self.embedding_dimension != 1536:
                raise ValueError("The current PostgreSQL schema uses 1536 embedding dimensions.")
            if not self.web_origin.startswith("https://"):
                raise ValueError("Production requires an HTTPS web origin.")
            if (
                not self.azure_storage_connection_string
                and not Path(self.local_storage_root).is_absolute()
            ):
                raise ValueError("Production requires a persistent absolute upload directory.")


@lru_cache
def get_settings() -> Settings:
    return Settings()
