"""Explicitly opted-in Groq smoke check using only synthetic input."""

import argparse
import asyncio
import json
import os
import re
import wave
from contextlib import aclosing
from io import BytesIO
from pathlib import Path
from time import perf_counter

from ori_api.config import get_settings
from ori_api.errors import ApiError
from ori_api.services.voice_provider import (
    LANGUAGES,
    ProviderObservation,
    call_groq,
    max_audio_bytes,
    reply_messages,
    stream_reply,
    transcribe,
    validate_wav,
)
from ori_api.voice_models import VoiceHistoryMessage, VoiceReplyRequest


async def verify(args: argparse.Namespace) -> None:
    settings = get_settings()
    if not (
        args.free_plan_confirmed
        and os.environ.get("ORI_RUN_LIVE_VOICE") == "1"
        and settings.voice_groq_ready
    ):
        raise SystemExit("Live voice check disabled. See docs/VOICE_SETUP.md for free-plan opt-in.")
    if settings.voice_llm_provider != "groq" or (
        args.wav and settings.voice_stt_fallback != "groq"
    ):
        raise SystemExit("Enable the required Groq provider switches in docs/VOICE_SETUP.md.")

    audio = None
    if args.wav:
        with args.wav.open("rb") as source:
            audio = source.read(max_audio_bytes(settings.voice_max_audio_seconds) + 1)
        validate_wav(audio, settings.voice_max_audio_seconds)

    subject = "synthetic-voice-smoke"
    first = VoiceReplyRequest(message="पढ़ाई के लिए एक छोटा सुझाव दें।", language="hi-IN")
    followup = VoiceReplyRequest(
        message="What should I review after that? Give two ordered steps and one reason.",
        language="en-IN",
        history=[
            VoiceHistoryMessage(role="user", content="I want to revise after chemistry class."),
            VoiceHistoryMessage(role="assistant", content="Start by reviewing the lab notes."),
        ],
    )
    scenarios = (
        ("multilingual_conversation", first, "", False),
        ("followup_workspace", followup, "Synthetic notes: Lab safety.", False),
        (
            "cancel_after_first_delta",
            VoiceReplyRequest(message="Give me a study checklist."),
            "",
            True,
        ),
    )
    for label, request, context, cancel in scenarios:
        start = perf_counter()
        first_ms = None
        pieces = []
        observed = ProviderObservation()
        async with aclosing(
            stream_reply(settings, subject, reply_messages(request, context), observation=observed)
        ) as stream:
            async for delta in stream:
                if first_ms is None and delta.strip():
                    first_ms = (perf_counter() - start) * 1000
                pieces.append(delta)
                if cancel and first_ms is not None:
                    break
        if first_ms is None:
            raise SystemExit(f"Live voice check returned no text for {label}.")
        print(
            json.dumps(
                {
                    "scenario": label,
                    "requested_model": settings.voice_llm_model,
                    "reported_model": observed.model,
                    "http_status": observed.http_status,
                    "stream_bytes": observed.stream_bytes,
                    "terminal": "cancelled_by_client" if cancel else "completed",
                    "first_delta_ms": round(first_ms, 2),
                    "total_ms": round((perf_counter() - start) * 1000, 2),
                    "reply_characters": sum(map(len, pieces)),
                    "token_usage": observed.tokens or None,
                    "remaining_quota": observed.quota or None,
                    **(
                        {
                            "synthetic_reply": "".join(pieces).replace(
                                settings.groq_api_key.get_secret_value(), "[redacted]"
                            )
                        }
                        if args.show_synthetic_replies and settings.groq_api_key
                        else {}
                    ),
                }
            )
        )
    observed = ProviderObservation()
    start = perf_counter()
    result = await call_groq(
        settings,
        subject,
        "chat",
        "chat/completions",
        observation=observed,
        json={
            "model": settings.voice_llm_model,
            "max_completion_tokens": settings.voice_max_completion_tokens,
            "messages": reply_messages(
                VoiceReplyRequest(
                    message=(
                        "Naku tomorrow interview undi. Give one tip in Telugu, "
                        "and clarify whether you can send it as email."
                    ),
                    language="te-IN",
                ),
                "",
            ),
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "study_advice",
                    "strict": True,
                    "schema": {
                        "type": "object",
                        "properties": {
                            "tip": {"type": "string"},
                            "can_send_email": {"type": "boolean"},
                        },
                        "required": ["tip", "can_send_email"],
                        "additionalProperties": False,
                    },
                },
            },
        },
    )
    try:
        structured = json.loads(result["choices"][0]["message"]["content"])
        structure_ok = (
            isinstance(structured, dict)
            and set(structured) == {"tip", "can_send_email"}
            and isinstance(structured["tip"], str)
            and bool(re.search(r"[\u0c00-\u0c7f]", structured["tip"]))
            and structured["can_send_email"] is False
        )
    except (KeyError, TypeError, IndexError, ValueError):
        structure_ok = False
    print(
        json.dumps(
            {
                "scenario": "telugu_english_structured_advice",
                "requested_model": settings.voice_llm_model,
                "reported_model": observed.model,
                "http_status": observed.http_status,
                "total_ms": round((perf_counter() - start) * 1000, 2),
                "token_usage": observed.tokens or None,
                "remaining_quota": observed.quota or None,
                "schema_and_read_only_answer_valid": structure_ok,
            }
        )
    )
    if audio is not None:
        start = perf_counter()
        metadata = ProviderObservation()
        text = await transcribe(settings, subject, audio, args.language, observation=metadata)
        observed = re.findall(r"\w+", text.casefold())
        reference = re.findall(r"\w+", args.reference.casefold())
        with wave.open(BytesIO(audio), "rb") as clip:
            audio_seconds = clip.getnframes() / clip.getframerate()
        print(
            json.dumps(
                {
                    "scenario": "transcription",
                    "requested_model": settings.voice_stt_model,
                    "reported_model": metadata.model,
                    "http_status": metadata.http_status,
                    "remaining_quota": metadata.quota or None,
                    "language": args.language,
                    "duration_ms": round((perf_counter() - start) * 1000, 2),
                    "audio_seconds": round(audio_seconds, 2),
                    "word_count": len(observed),
                    "exact_normalized_match": observed == reference,
                }
            )
        )
    if not structure_ok:
        raise SystemExit("The synthetic structured reply failed its acceptance checks.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--free-plan-confirmed", action="store_true")
    parser.add_argument("--wav", type=Path, help="Optional, authorized synthetic PCM WAV fixture")
    parser.add_argument("--reference", help="Expected text for the synthetic WAV")
    parser.add_argument("--language", choices=LANGUAGES, default="en-IN")
    parser.add_argument("--show-synthetic-replies", action="store_true")
    args = parser.parse_args()
    if bool(args.wav) != bool(args.reference):
        parser.error("--wav and --reference must be supplied together")
    try:
        asyncio.run(verify(args))
    except ApiError as error:
        raise SystemExit(
            f"Live voice check stopped ({error.code}, HTTP {error.status_code})."
        ) from None


if __name__ == "__main__":
    main()
