import json
from typing import Any

from google.genai import live as sdk_live
from google.genai._api_client import BaseApiClient
from ori_intelligence import gemini_live
from websockets.asyncio.client import connect
from websockets.asyncio.server import ServerConnection, serve


async def test_live_transport_sends_realtime_input_and_returns_typed_tool_result(
    monkeypatch: Any,
) -> None:
    wire: list[dict[str, Any]] = []
    setups: list[dict[str, Any]] = []

    async def provider(socket: ServerConnection) -> None:
        assert socket.request is not None
        assert socket.request.headers["x-goog-api-key"] == "synthetic-key"
        setup = json.loads(await socket.recv())
        setups.append(setup["setup"])
        await socket.send('{"setupComplete": {}}')
        if len(setups) > 1:
            await socket.send(
                json.dumps(
                    {
                        "serverContent": {
                            "outputTranscription": {"text": "After reconnect"},
                            "turnComplete": True,
                        }
                    }
                )
            )
            return
        wire.append(setup)
        wire.append(json.loads(await socket.recv()))
        wire.append(json.loads(await socket.recv()))
        await socket.send(
            json.dumps(
                {
                    "toolCall": {
                        "functionCalls": [
                            {"id": "tool-1", "name": "workspace_tasks", "args": {}},
                        ]
                    }
                }
            )
        )
        wire.append(json.loads(await socket.recv()))
        await socket.send(
            json.dumps(
                {
                    "serverContent": {
                        "outputTranscription": {"text": "Test response"},
                        "inputTranscription": {"text": "Test input"},
                        "modelTurn": {
                            "parts": [
                                {
                                    "inlineData": {
                                        "mimeType": "audio/pcm;rate=24000",
                                        "data": "AAAAAA==",
                                    }
                                }
                            ]
                        },
                        "turnComplete": True,
                    }
                }
            )
        )
        await socket.send(
            json.dumps(
                {
                    "sessionResumptionUpdate": {
                        "newHandle": "test-resume-handle",
                        "resumable": True,
                    }
                }
            )
        )
        await socket.send(json.dumps({"goAway": {"timeLeft": "5s"}}))

    async with serve(provider, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        monkeypatch.setattr(
            BaseApiClient, "_websocket_base_url", lambda *_: f"ws://127.0.0.1:{port}"
        )

        def connect_local(uri: str, **options: Any) -> Any:
            assert uri.startswith(f"ws://127.0.0.1:{port}/")
            options.pop("ssl", None)
            return connect(uri, **options)

        monkeypatch.setattr(sdk_live, "ws_connect", connect_local)
        async with gemini_live.open_gemini_live(
            "synthetic-key", "gemini-live-1", "Test", []
        ) as live:
            await live.send_input({"text": "Read my tasks"})
            await live.send_input(
                {"audio": {"data": "AAAAAA==", "mimeType": "audio/pcm;rate=16000"}}
            )
            events = live.events()
            call = await anext(events)
            assert call == gemini_live.LiveCall("tool-1", "workspace_tasks", {})
            assert isinstance(call, gemini_live.LiveCall)
            await live.respond(call, {"status": "declined"})
            assert await anext(events) == gemini_live.LiveEvent("input_text", "Test input")
            assert await anext(events) == gemini_live.LiveEvent("output_text", "Test response")
            assert await anext(events) == gemini_live.LiveEvent("audio", "AAAAAA==")
            assert await anext(events) == gemini_live.LiveEvent("turn_complete")
            assert (await anext(events)).kind == "interrupted"
            assert (await anext(events)).kind == "resumed"
            assert await anext(events) == gemini_live.LiveEvent("output_text", "After reconnect")
            await events.aclose()

    assert wire[0]["setup"]["model"] == "models/gemini-live-1"
    assert wire[0]["setup"]["generationConfig"]["responseModalities"] == ["AUDIO"]
    assert setups[1]["sessionResumption"]["handle"] == "test-resume-handle"
    assert wire[1] == {"realtime_input": {"text": "Read my tasks"}}
    assert wire[2]["realtime_input"]["audio"]["data"] == "AAAAAA=="
    assert wire[3] == {
        "tool_response": {
            "functionResponses": [
                {"id": "tool-1", "name": "workspace_tasks", "response": {"status": "declined"}},
            ]
        }
    }
