from dataclasses import dataclass
from typing import Annotated

from fastapi import Header

from ori_api.config import get_settings
from ori_api.errors import ApiError


@dataclass(frozen=True)
class Identity:
    subject: str


def get_identity(
    x_dev_user: Annotated[str | None, Header(alias="X-Dev-User")] = None,
) -> Identity:
    settings = get_settings()
    if settings.env not in {"development", "test"}:
        raise ApiError(
            501,
            "identity_provider_not_configured",
            "The deployed identity provider is introduced in Milestone 1.",
        )
    return Identity(subject=x_dev_user or settings.dev_subject)
