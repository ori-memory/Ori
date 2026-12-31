"""Authenticated endpoints for the optional Ori Voice transport."""

import json
from collections.abc import AsyncIterator
from contextlib import aclosing
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from ori_api.config import Settings, VoiceLanguage, get_settings
from ori_api.database import get_session
from ori_api.errors import ApiError
from ori_api.identity import Identity, get_identity
from ori_api.schemas import ErrorEnvelope
from ori_api.services.voice_actions import cancel_action, confirm_action, preview_action
from ori_api.services.voice_intent import resolve_voice_intent
from ori_api.services.voice_provider import (
    generate_reply,
    max_audio_bytes,
    reply_messages,
    stream_reply,
    transcribe,
    validate_wav,
    workspace_context,
)
from ori_api.services.voice_shortcuts import (
    create_shortcut,
    delete_shortcut,
    list_shortcuts,
    update_shortcut,
)
from ori_api.voice_models import (
    VoiceActionInput,
    VoiceActionPreview,
    VoiceActionResult,
    VoiceConfigResponse,
    VoiceIntentRequest,
    VoiceIntentResolution,
    VoiceReplyRequest,
    VoiceReplyResponse,
    VoiceShortcutInput,
    VoiceShortcutResponse,
    VoiceShortcutUpdate,
    VoiceTranscriptResponse,
)

router = APIRouter(
    prefix="/v1/voice",
    tags=["voice"],
    responses={
        code: {"model": ErrorEnvelope} for code in (401, 404, 409, 413, 415, 422, 429, 503, 504)
    },
)
Authenticated = Annotated[Identity, Depends(get_identity)]
Db = Annotated[Session, Depends(get_session)]


def enabled_settings() -> Settings:
    settings = get_settings()
    if not settings.voice_enabled:
        raise ApiError(404, "voice_disabled", "Voice is disabled for this workspace.")
    return settings


Enabled = Annotated[Settings, Depends(enabled_settings)]


@router.get("/shortcuts")
def voice_shortcuts(
    identity: Authenticated, settings: Enabled, session: Db
) -> list[VoiceShortcutResponse]:
    return list_shortcuts(session, identity.subject)


@router.post("/shortcuts", status_code=201)
def voice_shortcut_create(
    data: VoiceShortcutInput, identity: Authenticated, settings: Enabled, session: Db
) -> VoiceShortcutResponse:
    return create_shortcut(session, identity.subject, data)


@router.put("/shortcuts/{shortcut_id}")
def voice_shortcut_update(
    shortcut_id: UUID,
    data: VoiceShortcutUpdate,
    identity: Authenticated,
    settings: Enabled,
    session: Db,
) -> VoiceShortcutResponse:
    return update_shortcut(session, identity.subject, shortcut_id, data)


@router.delete("/shortcuts/{shortcut_id}", status_code=204)
def voice_shortcut_delete(
    shortcut_id: UUID, revision: UUID, identity: Authenticated, settings: Enabled, session: Db
) -> Response:
    delete_shortcut(session, identity.subject, shortcut_id, revision)
    return Response(status_code=204)


@router.get("/config")
def voice_config(identity: Authenticated) -> VoiceConfigResponse:
    settings = get_settings()
    return VoiceConfigResponse(
        enabled=settings.voice_enabled,
        transcription_available=settings.voice_groq_ready and settings.voice_stt_fallback == "groq",
        reply_available=settings.voice_groq_ready and settings.voice_llm_provider == "groq",
        default_language=settings.voice_default_language,
        max_audio_seconds=settings.voice_max_audio_seconds,
        continuous_enabled=settings.voice_enable_continuous_mode,
        local_commands_enabled=settings.voice_enable_local_commands,
        intent_resolution_available=settings.voice_intent_ready,
    )


@router.post("/intent")
async def voice_intent(
    data: VoiceIntentRequest, identity: Authenticated, settings: Enabled
) -> VoiceIntentResolution:
    if not settings.voice_intent_ready:
        raise ApiError(
            503, "voice_intent_unavailable", "Workspace intent resolution is unavailable."
        )
    return await resolve_voice_intent(settings, identity.subject, data)


@router.post(
    "/transcribe",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "audio/wav": {"schema": {"type": "string", "format": "binary"}},
            },
        }
    },
)
async def voice_transcribe(
    request: Request, identity: Authenticated, settings: Enabled, language: VoiceLanguage = "en-IN"
) -> VoiceTranscriptResponse:
    if not settings.voice_groq_ready or settings.voice_stt_fallback != "groq":
        raise ApiError(503, "voice_provider_unconfigured", "Cloud transcription is unavailable.")
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "audio/wav":
        raise ApiError(415, "voice_audio_type", "Send a WAV recording.")
    audio = bytearray()
    limit = max_audio_bytes(settings.voice_max_audio_seconds)
    try:
        async for chunk in request.stream():
            if len(audio) + len(chunk) > limit:
                raise ApiError(
                    413, "voice_audio_too_large", "The recording exceeded the audio limit."
                )
            audio.extend(chunk)
    except ClientDisconnect as exc:
        raise ApiError(400, "voice_audio_incomplete", "The recording upload stopped.") from exc
    recording = bytes(audio)
    validate_wav(recording, settings.voice_max_audio_seconds)
    return VoiceTranscriptResponse(
        text=await transcribe(settings, identity.subject, recording, language)
    )


@router.post(
    "/reply",
    response_model=VoiceReplyResponse,
    responses={200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}},
)
async def voice_reply(
    request: Request, data: VoiceReplyRequest, identity: Authenticated, settings: Enabled
) -> VoiceReplyResponse | Response:
    if not settings.voice_groq_ready or settings.voice_llm_provider != "groq":
        raise ApiError(503, "voice_provider_unconfigured", "Voice AI replies are unavailable.")
    context = (
        await run_in_threadpool(workspace_context, identity.subject) if data.share_context else ""
    )
    if "text/event-stream" in request.headers.get("accept", ""):
        messages = reply_messages(data, context)

        async def events() -> AsyncIterator[str]:
            try:
                async with aclosing(stream_reply(settings, identity.subject, messages)) as upstream:
                    async for delta in upstream:
                        yield f"event: delta\ndata: {json.dumps(delta)}\n\n"
            except ApiError as exc:
                failure = {"code": exc.code, "message": exc.message, "status": exc.status_code}
                yield f"event: failed\ndata: {json.dumps(failure)}\n\n"
            else:
                yield "event: completed\ndata: null\n\n"

        return StreamingResponse(
            events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
        )
    return VoiceReplyResponse(text=await generate_reply(settings, identity.subject, data, context))


@router.post("/actions", status_code=201)
def voice_preview(
    data: VoiceActionInput,
    identity: Authenticated,
    settings: Enabled,
    session: Db,
    request_id: Annotated[UUID, Header(alias="Idempotency-Key")],
) -> VoiceActionPreview:
    return preview_action(session, identity.subject, request_id, data)


@router.post("/actions/{action_id}/confirm")
def voice_confirm(
    action_id: UUID, identity: Authenticated, settings: Enabled, session: Db
) -> VoiceActionResult:
    return confirm_action(session, identity.subject, action_id)


@router.delete("/actions/{action_id}", status_code=204)
def voice_cancel(
    action_id: UUID, identity: Authenticated, settings: Enabled, session: Db
) -> Response:
    cancel_action(session, identity.subject, action_id)
    return Response(status_code=204)
