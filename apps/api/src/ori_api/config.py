from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

type VoiceLanguage = Literal["en-IN", "en-US", "hi-IN", "te-IN"]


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
    voice_enabled: bool = Field(default=False, validation_alias="VOICE_ENABLED")
    voice_groq_free_tier: bool = Field(default=False, validation_alias="VOICE_GROQ_FREE_TIER")
    groq_api_key: SecretStr | None = Field(default=None, validation_alias="GROQ_API_KEY")
    voice_stt_fallback: Literal["none", "groq"] = Field(
        default="groq", validation_alias="VOICE_STT_FALLBACK"
    )
    voice_llm_provider: Literal["none", "groq"] = Field(
        default="groq", validation_alias="VOICE_LLM_PROVIDER"
    )
    voice_llm_model: str = Field(
        default="openai/gpt-oss-20b",
        validation_alias="VOICE_LLM_MODEL",
        min_length=1,
        max_length=100,
    )
    voice_stt_model: Literal["whisper-large-v3-turbo", "whisper-large-v3"] = Field(
        default="whisper-large-v3-turbo", validation_alias="VOICE_STT_MODEL"
    )
    voice_default_language: VoiceLanguage = Field(
        default="en-IN", validation_alias="VOICE_DEFAULT_LANGUAGE"
    )
    voice_max_audio_seconds: int = Field(
        default=30, ge=1, le=30, validation_alias="VOICE_MAX_AUDIO_SECONDS"
    )
    voice_max_completion_tokens: int = Field(
        default=400, ge=100, le=800, validation_alias="VOICE_MAX_COMPLETION_TOKENS"
    )
    voice_enable_continuous_mode: bool = Field(
        default=False, validation_alias="VOICE_ENABLE_CONTINUOUS_MODE"
    )
    voice_enable_local_commands: bool = Field(
        default=True, validation_alias="VOICE_ENABLE_LOCAL_COMMANDS"
    )
    voice_enable_intent_resolution: bool = Field(
        default=False, validation_alias="VOICE_ENABLE_INTENT_RESOLUTION"
    )

    @property
    def voice_intent_ready(self) -> bool:
        return (
            self.voice_groq_ready
            and self.voice_enable_intent_resolution
            and self.voice_enable_local_commands
            and self.voice_llm_provider == "groq"
            and self.voice_llm_model in {"openai/gpt-oss-20b", "openai/gpt-oss-120b"}
        )

    @property
    def voice_groq_ready(self) -> bool:
        return bool(
            self.voice_enabled
            and self.voice_groq_free_tier
            and self.groq_api_key
            and self.groq_api_key.get_secret_value().strip()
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
