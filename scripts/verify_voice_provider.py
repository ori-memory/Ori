"""Explicitly opted-in Groq smoke check using only synthetic input."""

import argparse
import asyncio
import json
import os
import re
from contextlib import aclosing
from pathlib import Path
from time import perf_counter

from ori_api.config import get_settings
from ori_api.errors import ApiError
from ori_api.services.voice_provider import (
    LANGUAGES,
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
        and settings.voice_enabled
        and settings.voice_groq_free_tier
        and settings.groq_api_key
    ):
        raise SystemExit("Live voice check disabled. See docs/VOICE_SETUP.md for free-plan opt-in.")

    audio = None
    if args.wav:
        with args.wav.open("rb") as source:
            audio = source.read(max_audio_bytes(settings.voice_max_audio_seconds) + 1)
        validate_wav(audio, settings.voice_max_audio_seconds)

    subject = "synthetic-voice-smoke"
    first = VoiceReplyRequest(message="Give one short study tip.", language="en-IN")
    followup = VoiceReplyRequest(
        message="What should I review after that? Don't make changes to my workspace.",
        language="en-IN",
        history=[
            VoiceHistoryMessage(role="user", content="I want to revise after chemistry class."),
            VoiceHistoryMessage(role="assistant", content="Start by reviewing the lab notes."),
        ],
    )
    ambiguous = VoiceReplyRequest(message="Move that to later and email it.", language="en-IN")
    scenarios = (
        ("conversation", first, "", False),
        ("followup_workspace", followup, "Synthetic notes: Lab safety.", False),
        ("ambiguous_unsupported", ambiguous, "", False),
        ("cancel_after_first_delta", first, "", True),
    )
    for label, request, context, cancel in scenarios:
        start = perf_counter()
        first_ms = None
        pieces = []
        async with aclosing(
            stream_reply(settings, subject, reply_messages(request, context))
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
                    "terminal": "cancelled_by_client" if cancel else "completed",
                    "first_delta_ms": round(first_ms, 2),
                    "total_ms": round((perf_counter() - start) * 1000, 2),
                    "reply_characters": sum(map(len, pieces)),
                }
            )
        )
    if audio is not None:
        start = perf_counter()
        text = await transcribe(settings, subject, audio, args.language)
        observed = re.findall(r"\w+", text.casefold())
        reference = re.findall(r"\w+", args.reference.casefold())
        print(
            json.dumps(
                {
                    "scenario": "transcription",
                    "language": args.language,
                    "duration_ms": round((perf_counter() - start) * 1000, 2),
                    "word_count": len(observed),
                    "exact_normalized_match": observed == reference,
                }
            )
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--free-plan-confirmed", action="store_true")
    parser.add_argument("--wav", type=Path, help="Optional, authorized synthetic PCM WAV fixture")
    parser.add_argument("--reference", help="Expected text for the synthetic WAV")
    parser.add_argument("--language", choices=LANGUAGES, default="en-IN")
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
