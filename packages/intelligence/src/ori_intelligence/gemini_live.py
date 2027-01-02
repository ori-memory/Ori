"""Friday's server-side Google Gen AI SDK adapter."""

import asyncio
import base64
from collections.abc import AsyncIterator, Callable
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from typing import Any, Literal

from google import genai
from google.genai import types
from google.genai.live import AsyncSession

type LiveEventKind = Literal[
    "audio",
    "input_text",
    "output_text",
    "interrupted",
    "turn_complete",
    "ending",
    "resumed",
]


@dataclass(frozen=True)
class LiveEvent:
    kind: LiveEventKind
    value: str = ""


@dataclass(frozen=True)
class LiveCall:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass(frozen=True)
class LiveCancellation:
    ids: tuple[str, ...]


def quota_exhausted(error: BaseException) -> bool:
    # The SDK normalizes HTTP and Live WebSocket errors differently.
    return (
        getattr(error, "code", None) == 429
        or getattr(error, "status", None) == "RESOURCE_EXHAUSTED"
        or getattr(error, "status_code", None) == 429
    )


class GeminiLiveSession:
    def __init__(self, client: genai.Client, model: str, config: types.LiveConnectConfig) -> None:
        self.client = client
        self.model = model
        self.config = config
        self.connections = AsyncExitStack()
        self.session: AsyncSession
        self.handle: str | None = None
        self.resumed = False
        self.reserve_resume: Callable[[], None] | None = None

    async def connect(self, handle: str | None = None) -> None:
        self.config.session_resumption = types.SessionResumptionConfig(handle=handle)
        async with asyncio.timeout(12):
            self.session = await self.connections.enter_async_context(
                self.client.aio.live.connect(model=self.model, config=self.config)
            )

    async def send_input(self, value: dict[str, Any]) -> None:
        if "text" in value:
            await self.session.send_realtime_input(text=value["text"])
        elif value.get("audioStreamEnd"):
            await self.session.send_realtime_input(audio_stream_end=True)
        else:
            medium = "audio" if "audio" in value else "video"
            item = value[medium]
            blob = types.Blob(data=base64.b64decode(item["data"]), mime_type=item["mimeType"])
            if medium == "audio":
                await self.session.send_realtime_input(audio=blob)
            else:
                await self.session.send_realtime_input(video=blob)

    async def respond(self, call: LiveCall, result: dict[str, Any]) -> None:
        await self.session.send_tool_response(
            function_responses=[types.FunctionResponse(id=call.id, name=call.name, response=result)]
        )

    async def events(self) -> AsyncIterator[LiveEvent | LiveCall | LiveCancellation]:
        while True:
            reconnect = False
            received = False
            async for message in self.session.receive():
                received = True
                if update := message.session_resumption_update:
                    self.handle = update.new_handle if update.resumable else None
                if message.go_away:
                    reconnect = True
                    break
                if cancellation := message.tool_call_cancellation:
                    yield LiveCancellation(tuple(cancellation.ids or ()))
                content = message.server_content
                if content and content.input_transcription and content.input_transcription.text:
                    yield LiveEvent("input_text", content.input_transcription.text)
                if call := message.tool_call:
                    for function in call.function_calls or ():
                        if function.id and len(function.id) <= 200 and function.name:
                            yield LiveCall(function.id, function.name, function.args or {})
                if content:
                    if content.interrupted:
                        yield LiveEvent("interrupted")
                    if content.output_transcription and content.output_transcription.text:
                        yield LiveEvent("output_text", content.output_transcription.text)
                    if content.model_turn and not content.interrupted:
                        for part in content.model_turn.parts or ():
                            media = part.inline_data
                            if (
                                media
                                and media.data
                                and (media.mime_type or "").startswith("audio/pcm")
                            ):
                                yield LiveEvent(
                                    "audio", base64.b64encode(media.data).decode("ascii")
                                )
                    if content.turn_complete:
                        yield LiveEvent("turn_complete")
            if reconnect and self.handle and not self.resumed:
                if self.reserve_resume:
                    self.reserve_resume()
                self.resumed = True
                yield LiveEvent("interrupted")
                await self.connections.aclose()
                await self.connect(self.handle)
                yield LiveEvent(
                    "resumed", "Friday resumed the Gemini session. Repeat any missing turn."
                )
            elif reconnect or not received:
                yield LiveEvent("ending")
                return


@asynccontextmanager
async def open_gemini_live(
    key: str, model: str, instruction: str, declarations: list[dict[str, Any]]
) -> AsyncIterator[GeminiLiveSession]:
    client = genai.Client(
        api_key=key, vertexai=False, http_options=types.HttpOptions(api_version="v1beta")
    )
    config = types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        max_output_tokens=1024,
        system_instruction=instruction,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(disabled=False),
            activity_handling=types.ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
        ),
        context_window_compression=types.ContextWindowCompressionConfig(
            trigger_tokens=8192, sliding_window=types.SlidingWindow(target_tokens=4096)
        ),
        tools=[
            types.Tool(
                function_declarations=[
                    types.FunctionDeclaration.model_validate(declaration)
                    for declaration in declarations
                ]
            )
        ],
    )
    live = GeminiLiveSession(client, model, config)
    async with client.aio, live.connections:
        await live.connect()
        yield live
