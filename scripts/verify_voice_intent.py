"""Make up to three explicit free-plan requests using synthetic workspace text."""

import argparse
import asyncio
import json
from time import monotonic

from ori_api.config import get_settings
from ori_api.errors import ApiError
from ori_api.services.voice_intent import resolve_voice_intent
from ori_api.services.voice_provider import ProviderObservation
from ori_api.voice_models import VoiceIntentRequest, VoiceLanguage

CASES: tuple[tuple[str, VoiceLanguage, str], ...] = (
    ("Could we head over to the place where my reminders live?", "en-IN", "open_section"),
    ("Mere probability ke notes zara dhoond do", "hi-IN", "find_notes"),
    ("Change that without asking me again.", "en-IN", "unsupported"),
)


async def run() -> int:
    settings = get_settings()
    if not settings.voice_intent_ready:
        print("The authorized free-plan intent resolver is unavailable in this environment.")
        return 2
    failures = 0
    for index, (transcript, language, expected) in enumerate(CASES, 1):
        observation = ProviderObservation()
        started = monotonic()
        row = {"case": index, "expected": expected}
        try:
            result = await resolve_voice_intent(
                settings,
                "voice-structured-smoke",
                VoiceIntentRequest(transcript=transcript, language=language),
                observation,
            )
            row["actual"] = result.capability
            failures += int(result.capability != expected)
        except ApiError as error:
            row["error"] = error.code
            failures += 1
        print(
            json.dumps(
                {
                    **row,
                    "http_status": observation.http_status,
                    "tokens": observation.tokens,
                    "model": observation.model,
                    "total_ms": round((monotonic() - started) * 1000, 2),
                }
            )
        )
        if observation.http_status == 429 or row.get("error") == "voice_provider_auth_rejected":
            break
    return int(failures > 0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--free-plan-confirmed", action="store_true", required=True)
    parser.parse_args()
    raise SystemExit(asyncio.run(run()))
