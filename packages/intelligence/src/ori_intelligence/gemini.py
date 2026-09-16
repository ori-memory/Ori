import os
import re
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import UUID

from google import genai  # type: ignore[import-untyped]
from google.genai import types  # type: ignore[import-untyped]

from ori_intelligence.models import (
    Citation,
    ContextItem,
    EngineCompletedEvent,
    EngineDeltaEvent,
    EngineEvent,
    EngineFailedEvent,
    EngineFailure,
    EngineResult,
    IntentClassificationResult,
    RetrievalQuery,
    TurnRequest,
)
from ori_intelligence.retrieval import RetrievalPort


def parse_citations(raw_text: str, context_items: list[ContextItem]) -> tuple[str, list[Citation]]:
    """Parse [DOC-i] markers, map to server-known context chunks, and return clean text."""
    pattern = re.compile(r"\[DOC-(\d+)\]")
    citations: list[Citation] = []
    clean_text = ""
    last_pos = 0

    for match in pattern.finditer(raw_text):
        start_idx, end_idx = match.span()
        chunk_marker_num = int(match.group(1))

        # Append preceding text, stripping trailing whitespace before marker
        preceding = raw_text[last_pos:start_idx]
        clean_text += preceding.rstrip(" \t")

        # Resolve 1-based index (with 0-based fallback for backward compatibility)
        target_item: ContextItem | None = None
        if 1 <= chunk_marker_num <= len(context_items):
            target_item = context_items[chunk_marker_num - 1]
        elif chunk_marker_num == 0 and len(context_items) > 0:
            target_item = context_items[0]

        if target_item is not None:
            doc_id: UUID
            if target_item.document_id is not None:
                doc_id = target_item.document_id
            elif isinstance(target_item.source_id, UUID):
                doc_id = target_item.source_id
            else:
                doc_id = UUID(str(target_item.source_id))

            citations.append(
                Citation(
                    source_id=doc_id,
                    document_id=doc_id,
                    chunk_id=target_item.chunk_id,
                    start=None,
                    end=None,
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
            # 1. First classify intent using Gemini structured output
            now_utc = datetime.now(UTC).isoformat()
            user_tz = request.user_timezone or "UTC"

            classify_instruction = (
                "You are ORI, a personal productivity assistant.\n"
                f"Authoritative current time: {now_utc}. User timezone: {user_tz}.\n"
                "Analyze the user message and determine their intent:\n"
                "1. 'command': The user wants to CREATE a goal, task, note, or reminder.\n"
                "   - 'create_goal': title, description (optional), priority ('low', 'medium', "
                "'high'), deadline (ISO 8601 string if mentioned).\n"
                "   - 'create_task': title, description (optional), priority ('low', 'medium', "
                "'high'), due_at (ISO 8601 string if mentioned).\n"
                "   - 'create_note': title, content.\n"
                "   - 'create_reminder': title, description (optional), "
                "remind_at (ISO 8601 string calculated relative to authoritative time/tz).\n"
                "2. 'clarification_needed': The user clearly wants to create a goal, task, note, "
                "or reminder, but mandatory information is missing (e.g. reminder without a time, "
                "or task without a title). Provide a polite clarification_prompt.\n"
                "3. 'rag_question': The user is asking about their uploaded files or documents.\n"
                "4. 'conversation': General chat or questions not related to entity creation."
            )

            classify_config = types.GenerateContentConfig(
                system_instruction=classify_instruction,
                response_mime_type="application/json",
                response_schema=IntentClassificationResult,
                temperature=0.0,
            )

            intent_result: IntentClassificationResult | None = None
            try:
                classify_resp = await self.client.aio.models.generate_content(
                    model="gemini-2.5-flash",
                    contents=[
                        types.Content(
                            role="user", parts=[types.Part.from_text(text=request.message)]
                        )
                    ],
                    config=classify_config,
                )
                if classify_resp.text:
                    intent_result = IntentClassificationResult.model_validate_json(
                        classify_resp.text
                    )
            except Exception:
                # If classification fails, proceed as normal conversation
                intent_result = None

            # Handle clarification_needed
            if intent_result and intent_result.intent == "clarification_needed":
                clarification = (
                    intent_result.clarification_prompt or "Could you please provide more details?"
                )
                yield EngineDeltaEvent(text=clarification)
                yield EngineCompletedEvent(
                    result=EngineResult(
                        answer=clarification,
                        model="gemini-2.5-flash",
                        prompt_version="clarify-v1",
                    )
                )
                return

            # Handle command
            if (
                intent_result
                and intent_result.intent == "command"
                and intent_result.command is not None
            ):
                # We return the command in EngineResult
                placeholder = f"Executing {intent_result.command.action}..."
                yield EngineCompletedEvent(
                    result=EngineResult(
                        answer=placeholder,
                        command=intent_result.command,
                        model="gemini-2.5-flash",
                        prompt_version="command-v1",
                    )
                )
                return

            # 2. If conversation or rag_question, fetch relevant chunks
            # if retrieval_port is available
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

            # 3. Build contents and system instruction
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
                current_user_text += (
                    "Here are the relevant document chunks retrieved for this query:\n"
                )
                for idx, item in enumerate(context_items, start=1):
                    current_user_text += (
                        f"\n--- CHUNK [DOC-{idx}] (Document: {item.title}) ---\n{item.text}\n"
                    )
                current_user_text += (
                    "\nAnswer the following question based on the document chunks above:\n"
                )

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
                    "You are ORI, a helpful personal assistant. Answer the user's question based "
                    "strictly on the provided document contexts.\n"
                    "For every sentence or statement that is grounded in a document chunk, append "
                    "`[DOC-i]` at the end of the sentence (where `i` is the chunk number 1, 2, ... "
                    "matching the chunks presented below). Do not use any other citation format.\n"
                    "If the provided context does not contain the answer, say that you cannot find "
                    "the answer in the provided documents. Do not make up or assume anything. "
                    "Do not fabricate citations."
                )
                temperature = 0.0
            else:
                system_instruction = (
                    "You are ORI, a helpful personal assistant. Answer the user's "
                    "question directly.\n"
                    "Note that the user has not uploaded any relevant documents for this query, "
                    "so answer from your general knowledge."
                )
                temperature = 0.7

            config = types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=temperature,
            )

            # 4. Stream from Gemini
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

            # 5. Clean up text and parse citations
            clean_answer, citations = parse_citations(accumulated_text, context_items)

            # 6. Complete turn
            yield EngineCompletedEvent(
                result=EngineResult(
                    answer=clean_answer,
                    citations=citations,
                    model="gemini-2.5-flash",
                    prompt_version="rag-v1" if context_items else "chat-v1",
                    usage={"input_tokens": input_tokens, "output_tokens": output_tokens},
                    latency_ms=0,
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
