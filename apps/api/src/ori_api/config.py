from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ORI_", env_file=".env", extra="ignore")

    env: Literal["development", "test", "production"] = "development"
    database_url: str = "postgresql+psycopg://ori:ori@127.0.0.1:54329/ori"
    web_origin: str = "http://127.0.0.1:3000"
    dev_subject: str = Field(default="local-user", min_length=1, max_length=200)


@lru_cache
def get_settings() -> Settings:
    return Settings()
