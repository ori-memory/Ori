from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from typing import Annotated

import jwt
from fastapi import Depends, Header
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from ori_api.config import Settings, get_settings
from ori_api.errors import ApiError


@dataclass(frozen=True)
class Identity:
    subject: str


bearer = HTTPBearer(auto_error=False)


@lru_cache(maxsize=8)
def jwks_client(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, timeout=5, lifespan=300, cooldown_duration=1)


def verify_access_token(token: str, settings: Settings) -> Identity:
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
            raise jwt.InvalidTokenError("Unsupported signing algorithm or missing key ID.")
        key = jwks_client(settings.oidc_jwks_url).get_signing_key(header["kid"])
        claims = jwt.decode(
            token,
            key.key,
            algorithms=["RS256"],
            audience=settings.oidc_audience,
            issuer=settings.oidc_issuer,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except jwt.PyJWKClientConnectionError as error:
        raise ApiError(
            503, "identity_unavailable", "Sign-in verification is unavailable."
        ) from error
    except jwt.PyJWTError as error:
        raise ApiError(401, "invalid_token", "Sign in again to continue.") from error
    subject = claims["sub"]
    if not isinstance(subject, str) or not subject or len(subject) > 512:
        raise ApiError(401, "invalid_token", "Sign in again to continue.")
    scope = claims.get("scp", claims.get("scope"))
    if not isinstance(scope, str) or settings.oidc_scope not in scope.split():
        raise ApiError(403, "insufficient_scope", "The session lacks access to ORI.")
    identity = sha256(f"{settings.oidc_issuer}\0{subject}".encode()).hexdigest()
    return Identity(subject=f"oidc:{identity}")


def get_identity(
    x_dev_user: Annotated[str | None, Header(alias="X-Dev-User")] = None,
    authorization: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)] = None,
) -> Identity:
    settings = get_settings()
    if settings.auth_provider == "oidc":
        if authorization is None or len(authorization.credentials) > 8192:
            raise ApiError(401, "authentication_required", "Sign in to continue.")
        return verify_access_token(authorization.credentials, settings)
    if settings.env == "production":
        raise ApiError(401, "authentication_required", "Sign in to continue.")
    subject = x_dev_user or settings.dev_subject
    if len(subject) > 200 or subject.startswith("oidc:"):
        raise ApiError(400, "invalid_development_subject", "Invalid development subject.")
    return Identity(subject=subject)
