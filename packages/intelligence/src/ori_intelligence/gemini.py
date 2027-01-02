import asyncio
import base64
import json
import logging
import os
import re
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from time import perf_counter
from uuid import UUID

from google import genai
from google.genai import types

from ori_intelligence.context import ContextPort
from ori_intelligence.models import (
    Citation,
    ContextBundle,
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

logger = logging.getLogger(__name__)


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


def _parse_retry_delay(err_str: str) -> float:
    match = re.search(
        r"(?:retryDelay['\"]?:\s*['\"]?|retry in\s+)(\d+(?:\.\d+)?)", err_str, re.IGNORECASE
    )
    if match:
        return min(float(match.group(1)) + 1.0, 10.0)
    return 3.0


CLASSIFY_SCHEMA: dict[str, object] = {
    "type": "object",
    "properties": {
        "intent": {
            "type": "string",
            "enum": ["conversation", "query", "rag_question", "command", "clarification_needed"],
        },
        "clarification_prompt": {"type": "string"},
        "command": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": [
                        "create_goal",
                        "create_task",
                        "create_tasks",
                        "create_note",
                        "create_reminder",
                    ],
                },
                "title": {
                    "type": "string",
                    "description": (
                        "Clean, short title of the item. "
                        "Do not include internal reasoning or time phrases."
                    ),
                },
                "description": {"type": "string"},
                "priority": {"type": "string", "enum": ["low", "medium", "high"]},
                "deadline": {"type": "string"},
                "due_at": {"type": "string"},
                "content": {"type": "string"},
                "remind_at": {
                    "type": "string",
                    "description": (
                        "ISO 8601 timestamp string (e.g. 2026-09-20T17:00:00+05:30) "
                        "calculated relative to authoritative time and user timezone."
                    ),
                },
                "goal_title": {"type": "string"},
                "tasks": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 5,
                    "description": "List of tasks to create (1 to 5 tasks maximum).",
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": {"type": "string"},
                            "description": {"type": "string"},
                            "priority": {"type": "string", "enum": ["low", "medium", "high"]},
                            "due_at": {"type": "string"},
                        },
                        "required": ["title"],
                    },
                },
            },
            "required": ["action", "title"],
        },
        "context_requirements": {
            "type": "object",
            "properties": {
                "include_goals": {"type": "boolean"},
                "include_tasks": {"type": "boolean"},
                "include_reminders": {"type": "boolean"},
                "include_notes": {"type": "boolean"},
                "include_documents": {"type": "boolean"},
                "topic_keywords": {
                    "type": "array",
                    "items": {"type": "string"},
                },
            },
        },
    },
    "required": ["intent"],
}


class GeminiRAGAssistantEngine:
    """Production Assistant Engine utilizing gemini-2.5-flash and retrieval capabilities."""

    def __init__(
        self,
        api_key: str | None = None,
        retrieval_port: RetrievalPort | None = None,
        context_port: ContextPort | None = None,
        model_name: str | None = None,
    ):
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY")
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY must be set for GeminiRAGAssistantEngine.")
        self.model_name = model_name or os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
        self.fallback_model = os.environ.get("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")
        self.client = genai.Client(
            api_key=self.api_key, http_options=types.HttpOptions(timeout=30_000)
        )
        self.retrieval_port = retrieval_port
        self.context_port = context_port

    async def run_turn(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        started = perf_counter()
        try:
            # 1. First classify intent using Gemini structured output
            now_utc = datetime.now(UTC).isoformat()
            user_tz = request.user_timezone or "UTC"

            classify_instruction = (
                "You are ORI, a personal productivity assistant.\n"
                f"Authoritative current time: {now_utc}. User timezone: {user_tz}.\n"
                "Analyze the user message and determine their intent and context requirements:\n"
                "1. 'command': The user wants to CREATE goal(s), task(s), note, or reminder.\n"
                "   - 'create_goal': title, description (optional), priority ('low', 'medium', "
                "'high'), deadline (ISO 8601 string if mentioned).\n"
                "   - 'create_task': for a SINGLE task with title, description (optional), "
                "priority ('low', 'medium', 'high'), due_at (ISO 8601 string if mentioned).\n"
                "   - 'create_tasks': when the user wants to create or generate MULTIPLE tasks "
                "(up to 5 max), "
                "or break down a goal into tasks (e.g. 'create 5 tasks to learn ML', "
                "'help me create tasks for this goal', or 'add tasks: 1. ... 2. ...').\n"
                "     Populate 'tasks' (array of 1 to 5 items: "
                "{title, description?, priority?, due_at?}). "
                "If more than 5 are requested, include the first 5.\n"
                "     Populate 'goal_title' if associated with a goal (from message or context).\n"
                "   - 'create_note': title, content.\n"
                "   - 'create_reminder': for reminders. Always extract:\n"
                "       * 'title': short title of what to be reminded about (e.g. 'Call John' or "
                "'Drink water'). Never put datetime phrases or reasoning in the title.\n"
                "       * 'remind_at': exact future ISO 8601 string "
                "(e.g. '2026-09-20T17:00:00+05:30' or '2026-09-19T12:00:00Z') computed "
                "relative to authoritative current time and user timezone.\n"
                "   For commands, set all context_requirements flags to false.\n"
                "2. 'clarification_needed': The user wants to create a reminder or task, but NO "
                "time/date is specified at all (e.g. 'remind me to call John' with no time).\n"
                "   Set clarification_prompt='When would you like me to set this reminder for?'. "
                "Set all context_requirements flags to false.\n"
                "3. 'query': The user is asking about their personal state "
                "(goals, tasks, reminders, notes).\n"
                "   Set appropriate context_requirements flags:\n"
                "   - include_goals: true if asking about goals/objectives.\n"
                "   - include_tasks: true if asking about tasks, to-dos, what to work on.\n"
                "   - include_reminders: true if asking about upcoming alerts, "
                "reminders, schedule.\n"
                "   - include_notes: true if asking about notes or ideas. "
                "Provide specific topic_keywords if asking about a topic.\n"
                "4. 'rag_question': The user is asking about uploaded files, documents, "
                "or technical concepts and factual topics (e.g. database concepts).\n"
                "   Set context_requirements.include_documents to true.\n"
                "5. 'conversation': General greeting, chit-chat, or questions "
                "not creating entities or asking for personal state.\n"
                "   Set all context_requirements flags to false."
            )

            classify_config = types.GenerateContentConfig(
                system_instruction=classify_instruction,
                response_mime_type="application/json",
                response_schema=CLASSIFY_SCHEMA,
                temperature=0.0,
            )

            classify_contents: list[types.Content] = []
            if request.recent_context:
                for msg in request.recent_context[-6:]:
                    classify_contents.append(
                        types.Content(
                            role="user" if msg.role == "user" else "model",
                            parts=[types.Part.from_text(text=msg.content)],
                        )
                    )
            classify_contents.append(
                types.Content(role="user", parts=[types.Part.from_text(text=request.message)])
            )

            intent_result: IntentClassificationResult | None = None
            models_to_try = [self.model_name]
            if self.fallback_model and self.fallback_model != self.model_name:
                models_to_try.append(self.fallback_model)

            active_model = self.model_name
            for model_cand in models_to_try:
                for attempt in range(3):
                    try:
                        classify_resp = await self.client.aio.models.generate_content(
                            model=model_cand,
                            contents=classify_contents,
                            config=classify_config,
                        )
                        if classify_resp.text:
                            raw_intent = json.loads(classify_resp.text)
                            cmd = raw_intent.get("command")
                            if isinstance(cmd, dict):
                                allowed_by_action = {
                                    "create_goal": {
                                        "action",
                                        "title",
                                        "description",
                                        "priority",
                                        "deadline",
                                    },
                                    "create_task": {
                                        "action",
                                        "title",
                                        "description",
                                        "priority",
                                        "due_at",
                                    },
                                    "create_tasks": {"action", "goal_title", "tasks"},
                                    "create_note": {"action", "title", "content"},
                                    "create_reminder": {
                                        "action",
                                        "title",
                                        "description",
                                        "remind_at",
                                    },
                                }
                                action = cmd.get("action")
                                allowed = (
                                    allowed_by_action.get(action)
                                    if isinstance(action, str)
                                    else None
                                )
                                if allowed is not None:
                                    raw_intent["command"] = {
                                        k: v for k, v in cmd.items() if k in allowed
                                    }
                            intent_result = IntentClassificationResult.model_validate(raw_intent)
                        active_model = model_cand
                        break
                    except Exception as exc:
                        err_str = str(exc)
                        if ("503" in err_str or "UNAVAILABLE" in err_str) and attempt < 2:
                            await asyncio.sleep(2.0)
                            continue
                        if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                            break
                        intent_result = None
                        break
                if intent_result is not None:
                    break

            # Handle clarification_needed
            if intent_result and intent_result.intent == "clarification_needed":
                clarification = (
                    intent_result.clarification_prompt or "Could you please provide more details?"
                )
                yield EngineDeltaEvent(text=clarification)
                yield EngineCompletedEvent(
                    result=EngineResult(
                        answer=clarification,
                        model=active_model,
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
                placeholder = f"Executing {intent_result.command.action}..."
                yield EngineCompletedEvent(
                    result=EngineResult(
                        answer=placeholder,
                        command=intent_result.command,
                        model=active_model,
                        prompt_version="command-v1",
                    )
                )
                return

            # 2. Context Assembly
            context_bundle = ContextBundle()
            reqs = intent_result.context_requirements if intent_result else None

            # Check if any context source is requested
            needs_context = reqs is not None and (
                reqs.include_goals
                or reqs.include_tasks
                or reqs.include_reminders
                or reqs.include_notes
                or reqs.include_documents
            )

            if needs_context and reqs is not None:
                if self.context_port is not None:
                    try:
                        context_bundle = await asyncio.to_thread(
                            self.context_port.assemble_context,
                            query_text=request.message,
                            requirements=reqs,
                            user_timezone=request.user_timezone,
                        )
                    except Exception as exc:
                        context_bundle.retrieval_errors["context_assembly"] = type(exc).__name__
                elif reqs.include_documents and self.retrieval_port is not None:
                    try:
                        query = RetrievalQuery(query_text=request.message, limit=5)
                        doc_bundle = await asyncio.to_thread(self.retrieval_port.search, query)
                        context_bundle.documents = doc_bundle.items
                        context_bundle.items = doc_bundle.items
                    except Exception as exc:
                        context_bundle.retrieval_errors["documents"] = type(exc).__name__
            elif (
                intent_result is None or intent_result.intent == "rag_question"
            ) and self.retrieval_port is not None:
                # Fallback if intent_result is None and legacy retrieval_port provided
                try:
                    query = RetrievalQuery(query_text=request.message, limit=5)
                    doc_bundle = await asyncio.to_thread(self.retrieval_port.search, query)
                    context_bundle.documents = doc_bundle.items
                    context_bundle.items = doc_bundle.items
                except Exception as exc:
                    context_bundle.retrieval_errors["documents"] = type(exc).__name__

            document_items = context_bundle.documents or context_bundle.items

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

            # Build current user message with assembled context
            context_blocks: list[str] = []

            if context_bundle.goals:
                goal_lines = ["ACTIVE GOALS:"]
                for g in context_bundle.goals:
                    deadline_str = f", deadline: {g.deadline}" if g.deadline else ""
                    goal_lines.append(
                        f"- {g.title} (priority: {g.priority}, status: {g.status}{deadline_str})"
                    )
                context_blocks.append("\n".join(goal_lines))

            if context_bundle.tasks:
                task_lines = ["PENDING / IN-PROGRESS TASKS:"]
                for t in context_bundle.tasks:
                    due_str = f", due: {t.due_at}" if t.due_at else ""
                    task_desc = f" - {t.description}" if t.description else ""
                    task_lines.append(
                        f"- {t.title} (priority: {t.priority}, status: {t.status}{due_str})"
                        f"{task_desc}"
                    )
                context_blocks.append("\n".join(task_lines))

            if context_bundle.reminders:
                reminder_lines = ["UPCOMING / RECENT REMINDERS:"]
                for r in context_bundle.reminders:
                    desc_str = f" - {r.description}" if r.description else ""
                    reminder_lines.append(
                        f"- {r.title} (at: {r.remind_at}, status: {r.status}){desc_str}"
                    )
                context_blocks.append("\n".join(reminder_lines))

            if context_bundle.notes:
                note_lines = ["RELEVANT NOTES:"]
                for n in context_bundle.notes:
                    note_lines.append(f"- [{n.title}] (updated: {n.updated_at}):\n  {n.content}")
                context_blocks.append("\n".join(note_lines))

            if document_items:
                doc_lines = ["RELEVANT DOCUMENT PASSAGES:"]
                for idx, item in enumerate(document_items, start=1):
                    doc_lines.append(
                        f"--- PASSAGE [DOC-{idx}] (Document: {item.title}) ---\n{item.text}"
                    )
                context_blocks.append("\n".join(doc_lines))

            if context_bundle.retrieval_errors:
                err_lines = ["NOTICE - Could not retrieve the following context:"]
                for src in context_bundle.retrieval_errors:
                    err_lines.append(f"- {src}: data unavailable due to a retrieval issue")
                context_blocks.append("\n".join(err_lines))

            current_user_text = ""
            if context_blocks:
                current_user_text += "Here is the user's relevant context:\n\n"
                current_user_text += "\n\n".join(context_blocks)
                current_user_text += (
                    "\n\nAnswer the user's message using the above context when relevant:\n"
                )

            current_user_text += request.message
            user_parts = [types.Part.from_text(text=current_user_text)]
            for att in request.attachments:
                user_parts.append(
                    types.Part.from_bytes(
                        data=base64.b64decode(att.data_base64),
                        mime_type=att.mime_type,
                    )
                )
            contents.append(
                types.Content(
                    role="user",
                    parts=user_parts,
                )
            )

            # System Instructions
            has_personal_context = bool(
                context_bundle.goals
                or context_bundle.tasks
                or context_bundle.reminders
                or context_bundle.notes
            )
            has_docs = bool(document_items)

            action_boundary_guard = (
                "\n\nCRITICAL ACTION & DATABASE RULES:\n"
                "- You are generating a conversational response and CANNOT create, update, "
                "or delete items in the database.\n"
                "- NEVER claim, suggest, or hallucinate that you have created, added, "
                "scheduled, or saved any tasks, goals, notes, or reminders (e.g. NEVER say "
                "'I have created these 10 tasks' or 'I added them to your goal').\n"
                "- NEVER ask 'Would you like me to add these?' or suggest that a conversational "
                "reply like 'yes' will automatically create them.\n"
                "- If you recommend or outline tasks/steps, present them strictly as "
                "suggestions. Inform the user that they can create them individually via commands "
                "(e.g. 'Add task: <title>') or in the Tasks tab."
            )

            if has_docs:
                system_instruction = (
                    "You are ORI, a helpful personal productivity and knowledge assistant.\n"
                    "Ground your answers strictly on the provided context.\n"
                    "For every sentence or statement that is grounded in a document passage, "
                    "append `[DOC-i]` at the end of the sentence (where `i` is the chunk number "
                    "1, 2, ... matching the passages presented). Do not use any citation markers "
                    "for personal goals, tasks, notes, or reminders; refer to those naturally "
                    "in conversation.\n"
                    "If document information was requested but not found in the passages, "
                    "state that clearly. If any context source is marked as unavailable in the "
                    "notices, mention that you could not retrieve that data. "
                    "Do not fabricate citations or state."
                    f"{action_boundary_guard}"
                )
                temperature = 0.0
            elif has_personal_context:
                system_instruction = (
                    "You are ORI, a helpful personal productivity and knowledge assistant.\n"
                    "Answer the user's question accurately based on their personal state provided "
                    "(goals, tasks, reminders, notes).\n"
                    "Refer to entities naturally without fabricating citations. If any context "
                    "source is noted as unavailable, inform the user rather than claiming "
                    "they have no items."
                    f"{action_boundary_guard}"
                )
                temperature = 0.2
            else:
                system_instruction = (
                    "You are ORI, a helpful personal productivity and knowledge assistant.\n"
                    "Answer the user's question directly and conversationally from your general "
                    "knowledge."
                    f"{action_boundary_guard}"
                )
                temperature = 0.7

            config = types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=temperature,
            )

            accumulated_text = ""
            input_tokens = 0
            output_tokens = 0

            gen_models_to_try = [active_model]
            if self.fallback_model and self.fallback_model not in gen_models_to_try:
                gen_models_to_try.append(self.fallback_model)

            generation_succeeded = False
            for model_cand in gen_models_to_try:
                for attempt in range(3):
                    try:
                        streamed_any = False
                        accumulated_text = ""
                        response_stream = await self.client.aio.models.generate_content_stream(
                            model=model_cand,
                            contents=contents,
                            config=config,
                        )
                        async for chunk in response_stream:
                            if chunk.text:
                                streamed_any = True
                                accumulated_text += chunk.text
                                yield EngineDeltaEvent(text=chunk.text)
                            if chunk.usage_metadata:
                                input_tokens = chunk.usage_metadata.prompt_token_count or 0
                                output_tokens = chunk.usage_metadata.candidates_token_count or 0
                        generation_succeeded = True
                        active_model = model_cand
                        break
                    except Exception as exc:
                        err_str = str(exc)
                        if streamed_any:
                            raise
                        if ("503" in err_str or "UNAVAILABLE" in err_str) and attempt < 2:
                            await asyncio.sleep(2.0)
                            continue
                        if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                            if "perday" not in err_str.lower() and attempt < 2:
                                delay = _parse_retry_delay(err_str)
                                await asyncio.sleep(delay)
                                continue
                            break
                        if attempt < 2 and ("500" in err_str or "INTERNAL" in err_str):
                            await asyncio.sleep(1.0)
                            continue
                        break
                if generation_succeeded:
                    break

            if not generation_succeeded:
                raise RuntimeError(f"All model generation attempts failed ({gen_models_to_try})")

            # 5. Clean up text and parse citations (exclusively from document items)
            clean_answer, citations = parse_citations(accumulated_text, document_items)

            prompt_version = "context-v1" if (has_personal_context or has_docs) else "chat-v1"

            # 6. Complete turn
            yield EngineCompletedEvent(
                result=EngineResult(
                    answer=clean_answer,
                    citations=citations,
                    model=active_model,
                    prompt_version=prompt_version,
                    usage={"input_tokens": input_tokens, "output_tokens": output_tokens},
                    latency_ms=round((perf_counter() - started) * 1000),
                )
            )

        except Exception as exc:
            logger.warning(
                "Gemini turn failed turn_id=%s error_type=%s", request.turn_id, type(exc).__name__
            )
            yield EngineFailedEvent(
                error=EngineFailure(
                    code="gemini_generation_failed",
                    message="The model could not complete the response.",
                    retryable=True,
                )
            )
