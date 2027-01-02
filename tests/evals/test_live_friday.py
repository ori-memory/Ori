"""Opt-in Gemini Live smoke with a text prompt or a generated PCM audio clip."""

import asyncio
import base64
import os
import wave
from pathlib import Path

import pytest
from ori_api.config import get_settings
from ori_intelligence.gemini_live import LiveCall, LiveEvent, open_gemini_live

pytestmark = pytest.mark.skipif(
    os.environ.get("ORI_RUN_FRIDAY_LIVE") != "1",
    reason="requires explicit authorization and a verified free-plan Gemini project",
)


async def test_friday_live_audio_and_synthetic_function() -> None:
    settings = get_settings()
    if not settings.friday_live_ready or settings.gemini_api_key is None:
        pytest.fail(
            "Configure the verified free-plan Gemini project and model before running this test."
        )
    async with (
        asyncio.timeout(35),
        open_gemini_live(
            settings.gemini_api_key.get_secret_value(),
            settings.gemini_live_model,
            "This is a synthetic integration test. First call smoke_ping with no arguments. "
            "After the tool succeeds, speak one short sentence saying Friday is ready.",
            [
                {
                    "name": "smoke_ping",
                    "description": "Verify a synthetic tool call.",
                    "parameters": {"type": "OBJECT", "properties": {}},
                }
            ],
        ) as live,
    ):
        clip = os.environ.get("ORI_FRIDAY_SMOKE_WAV")
        if clip:
            with wave.open(str(Path(clip)), "rb") as wav:
                assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) == (16000, 1, 2)
                assert 0 < wav.getnframes() <= 5 * 16000
                while pcm := wav.readframes(800):
                    await live.send_input(
                        {
                            "audio": {
                                "data": base64.b64encode(pcm).decode("ascii"),
                                "mimeType": "audio/pcm;rate=16000",
                            }
                        }
                    )
                    await asyncio.sleep(0.05)
            await live.send_input({"audioStreamEnd": True})
        else:
            await live.send_input({"text": "Run the synthetic connection test."})
        invoked = False
        audio_bytes = 0
        inbound: list[str] = []
        outbound: list[str] = []
        async for event in live.events():
            if isinstance(event, LiveCall) and event.name == "smoke_ping" and not invoked:
                invoked = True
                await live.respond(event, {"status": "completed", "message": "Friday is ready."})
            if isinstance(event, LiveEvent):
                if event.kind == "input_text":
                    inbound.append(event.value)
                elif event.kind == "output_text" and invoked:
                    outbound.append(event.value)
                elif event.kind == "audio" and invoked:
                    audio_bytes += len(base64.b64decode(event.value))
                elif event.kind == "turn_complete" and invoked and audio_bytes and outbound:
                    break
    assert invoked
    assert audio_bytes > 0
    assert "".join(outbound).strip()
    if clip:
        assert "smoke" in "".join(inbound).casefold()
