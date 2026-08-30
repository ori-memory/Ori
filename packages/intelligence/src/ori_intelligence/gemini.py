"""Gemini RAG Assistant Engine implementation using the google-genai SDK."""

import os
import re
from collections.abc import AsyncIterator
from google import genai
from google.genai import types

from ori_intelligence.engine import AssistantEngine
from ori_intelligence.retrieval import RetrievalPort
from ori_intelligence.models import (
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
    TurnRequest,
    Citation,
    RetrievalQuery,
)


def parse_citations(raw_text: str, context_items: list) -> tuple[str, list[Citation]]:
    """Parse [DOC-i] markers, clean the text, and return clean text with Citation offsets."""
    pattern = re.compile(r"\[DOC-(\d+)\]")
    citations = []
    clean_text = ""
    last_pos = 0

    for match in pattern.finditer(raw_text):
        start_idx, end_idx = match.span()
        chunk_index = int(match.group(1))

        # Append preceding text, stripping trailing whitespace before marker
        preceding = raw_text[last_pos:start_idx]
        clean_text += preceding.rstrip(" \t")

        # Calculate cited range sentence/clause start in clean_text
        citation_end = len(clean_text)
        boundary_matches = list(re.finditer(r"(?:[.!?](?:\s|$))|\n", clean_text[:citation_end]))
        if boundary_matches:
            citation_start = boundary_matches[-1].end()
        else:
            citation_start = 0

        # Strip leading spaces from sentence
        while citation_start < citation_end and clean_text[citation_start].isspace():
            citation_start += 1

        if chunk_index < len(context_items):
            citations.append(
                Citation(
                    source_id=context_items[chunk_index].source_id,
                    start=citation_start,
                    end=citation_end,
                )
            )

        last_pos = end_idx

    clean_text += raw_text[last_pos:]
    return clean_text, citations


class GeminiRAGAssistantEngine:
    """Production Assistant Engine utilizing gemini-2.5-flash and retrieval capabilities."""

    def __init__(self, api_key: str | None = None, retrieval_port: RetrievalPort | None = None):
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY")
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY must be set for GeminiRAGAssistantEngine.")
        self.client = genai.Client(api_key=self.api_key)
        self.retrieval_port = retrieval_port

    async def run_turn(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        try:
            # 1. Fetch relevant chunks if retrieval_port is available
            context_items = []
            if self.retrieval_port is not None:
                try:
                    query = RetrievalQuery(query_text=request.message, limit=5)
                    bundle = self.retrieval_port.search(query)
                    context_items = bundle.items
                except Exception as exc:
                    yield EngineFailedEvent(
                        error=EngineFailure(
                            code="retrieval_failed",
                            message=f"Retrieval search failed: {exc}",
                            retryable=True,
                        )
                    )
                    return

            # 2. Build contents and system instruction
            contents = []
            
            # Add conversation history context
            for msg in request.recent_context:
                contents.append(
                    types.Content(
                        role="user" if msg.role == "user" else "model",
                        parts=[types.Part.from_text(text=msg.content)],
                    )
                )

            # Build current user message with context chunks
            current_user_text = ""
            if context_items:
                current_user_text += "Here are the relevant document chunks retrieved for this query:\n"
                for idx, item in enumerate(context_items):
                    current_user_text += f"\n--- CHUNK [DOC-{idx}] (Document: {item.title}) ---\n{item.text}\n"
                current_user_text += "\nAnswer the following question based on the document chunks above:\n"

            current_user_text += request.message
            contents.append(
                types.Content(
                    role="user",
                    parts=[types.Part.from_text(text=current_user_text)],
                )
            )

            # Define System Instructions based on retrieval presence
            if context_items:
                system_instruction = (
                    "You are ORI, a helpful personal assistant. Answer the user's question based strictly on the provided document contexts.\n"
                    "For every sentence or statement that is grounded in a document chunk, append `[DOC-i]` at the end of the sentence "
                    "(where `i` is the chunk index, 0-based, matching the order of chunks presented below). Do not use any other citation format.\n"
                    "If the provided context does not contain the answer, say that you cannot find the answer in the provided documents. "
                    "Do not make up or assume anything. Do not fabricate citations."
                )
                temperature = 0.0
            else:
                system_instruction = (
                    "You are ORI, a helpful personal assistant. Answer the user's question directly.\n"
                    "Note that the user has not uploaded any relevant documents for this query, so answer from your general knowledge."
                )
                temperature = 0.7

            config = types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=temperature,
            )

            # 3. Stream from Gemini
            response_stream = await self.client.aio.models.generate_content_stream(
                model="gemini-2.5-flash",
                contents=contents,
                config=config,
            )

            accumulated_text = ""
            input_tokens = 0
            output_tokens = 0
            
            async for chunk in response_stream:
                if chunk.text:
                    accumulated_text += chunk.text
                    yield EngineDeltaEvent(text=chunk.text)
                if chunk.usage_metadata:
                    input_tokens = chunk.usage_metadata.prompt_token_count
                    output_tokens = chunk.usage_metadata.candidates_token_count

            # 4. Clean up text and parse citations
            clean_answer, citations = parse_citations(accumulated_text, context_items)

            # 5. Complete turn
            yield EngineCompletedEvent(
                result=EngineResult(
                    answer=clean_answer,
                    citations=citations,
                    model="gemini-2.5-flash",
                    prompt_version="rag-v1" if context_items else "chat-v1",
                    usage={"input_tokens": input_tokens, "output_tokens": output_tokens},
                    latency_ms=0,  # We can optionally compute latency but 0 is acceptable per baseline
                    provider_request_id="gemini-req",
                )
            )

        except Exception as exc:
            yield EngineFailedEvent(
                error=EngineFailure(
                    code="gemini_generation_failed",
                    message=f"Gemini streaming turn failed: {exc}",
                    retryable=True,
                )
            )
