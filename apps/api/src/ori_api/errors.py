from typing import Any
from uuid import uuid4

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from ori_api.schemas import ErrorBody, ErrorEnvelope


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}
        super().__init__(message)


def request_id(request: Request) -> str:
    value = getattr(request.state, "request_id", None)
    return value if isinstance(value, str) else str(uuid4())


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    envelope = ErrorEnvelope(
        error=ErrorBody(
            code=exc.code,
            message=exc.message,
            request_id=request_id(request),
            details=exc.details,
        )
    )
    headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else {}
    retry_after = exc.details.get("retry_after_seconds")
    if exc.status_code == 429 and isinstance(retry_after, int):
        headers["Retry-After"] = str(retry_after)
    return JSONResponse(
        status_code=exc.status_code, content=envelope.model_dump(mode="json"), headers=headers
    )


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = [{key: error[key] for key in ("type", "loc", "msg")} for error in exc.errors()]
    envelope = ErrorEnvelope(
        error=ErrorBody(
            code="validation_error",
            message="The request did not match the API contract.",
            request_id=request_id(request),
            details={"errors": errors},
        )
    )
    return JSONResponse(status_code=422, content=envelope.model_dump(mode="json"))
