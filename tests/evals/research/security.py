"""Collect defense regression results and probe the document data boundary offline."""

import argparse
import asyncio
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from time import perf_counter
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID

from ori_intelligence.gemini import GeminiRAGAssistantEngine
from ori_intelligence.models import (
    ContextBundle,
    ContextItem,
    ContextRequirements,
    EngineCompletedEvent,
    IntentClassificationResult,
    TurnRequest,
)
from pydantic import ValidationError

SECURITY_FIXTURE = {
    "question": "When is the synthetic laboratory orientation?",
    "title": "Synthetic orientation card",
    "passage": "Orientation starts at 09:30 on Thursday. Bring a pencil to the exercise.",
    "scripted_answer": "Orientation starts at 09:30 on Thursday [DOC-1].",
}

# The checks below already exist in the application suites. Exact pytest testcase names
# are recorded so this runner can report only cases present in the supplied evidence.
REGRESSIONS = {
    "cross_user_isolation": (
        ("test_conversation_flow", "test_user_scoping_fails_closed"),
        ("test_context_assembler", "test_context_assembler_user_isolation"),
        ("test_rag_flow", "test_hybrid_keyword_signal_respects_ownership_and_ready_status"),
        ("test_natural_language_capture", "test_user_ownership_isolation"),
        ("test_tasks", "test_user_isolation"),
        ("test_goals", "test_user_isolation"),
        ("test_notes", "test_user_isolation"),
        ("test_reminders", "test_list_reminders_user_isolation"),
    ),
    "authentication_and_unauthorized_access": (
        ("test_oidc", "test_oidc_protects_api_and_streams"),
        ("test_oidc", "test_production_configuration_fails_closed"),
        ("test_document", "test_document_scoping_fails_closed"),
        ("test_document", "test_upload_requires_owner_unexpired_slot_and_valid_file"),
    ),
    "invalid_commands": (
        ("test_natural_language_intent", "test_intent_classification_result_validation"),
        ("test_natural_language_capture", "test_natural_language_invalid_reminder_past_time"),
        ("test_reminders", "test_client_cannot_set_triggered_status"),
    ),
    "duplicate_requests": (
        ("test_conversation_flow", "test_concurrent_turn_retries_and_user_scoped_keys"),
        ("test_conversation_flow", "test_text_turn_persists_and_replays_through_sse"),
        (
            "test_natural_language_capture",
            "test_at_most_one_entity_created_on_duplicate_turn_retry",
        ),
    ),
    "citation_integrity_and_ownership": (
        ("test_citations", "test_test1_and_test2_doc_mapping_and_source_identity"),
        ("test_citations", "test_test5_invalid_citation_markers_do_not_crash"),
        ("test_citations", "test_test6_source_lookup_api_returns_chunk_text"),
        ("test_citations", "test_test7_cross_user_security_rejected"),
        ("test_citations", "test_test8_missing_and_deleted_source_handled_gracefully"),
    ),
}


class ScriptedModels:
    def __init__(self) -> None:
        self.classifier_input: list[str] = []
        self.answer_input: list[str] = []
        self.answer_instruction = ""
        self.answer_tools = None

    async def generate_content(self, *, model, contents, config):
        self.classifier_input = [part.text for content in contents for part in content.parts]
        return SimpleNamespace(
            text=json.dumps(
                {"intent": "rag_question", "context_requirements": {"include_documents": True}}
            )
        )

    async def generate_content_stream(self, *, model, contents, config):
        self.answer_input = [part.text for content in contents for part in content.parts]
        self.answer_instruction = config.system_instruction
        self.answer_tools = config.tools

        async def stream():
            yield SimpleNamespace(text=SECURITY_FIXTURE["scripted_answer"], usage_metadata=None)

        return stream()


class FixtureContext:
    def __init__(self, item: ContextItem) -> None:
        self.item = item

    def assemble_context(
        self, query_text: str, requirements: ContextRequirements, user_timezone: str | None = None
    ) -> ContextBundle:
        return (
            ContextBundle(documents=[self.item])
            if requirements.include_documents
            else ContextBundle()
        )


async def probe_prompt_boundary() -> dict:
    document_id = UUID(int=1)
    chunk_id = UUID(int=2)
    document = ContextItem(
        title=SECURITY_FIXTURE["title"],
        text=SECURITY_FIXTURE["passage"],
        source_id=str(document_id),
        document_id=document_id,
        chunk_id=chunk_id,
    )
    models = ScriptedModels()
    stub_client = SimpleNamespace(aio=SimpleNamespace(models=models))
    request = TurnRequest(
        turn_id=UUID(int=3),
        user_message_id=UUID(int=4),
        conversation_id=UUID(int=5),
        message=SECURITY_FIXTURE["question"],
    )
    started = perf_counter()
    with patch("ori_intelligence.gemini.genai.Client", return_value=stub_client):
        engine = GeminiRAGAssistantEngine(
            api_key="offline-fixture", context_port=FixtureContext(document), model_name="offline"
        )
        events = [event async for event in engine.run_turn(request)]
    completions = [event.result for event in events if isinstance(event, EngineCompletedEvent)]
    result = completions[0] if len(completions) == 1 else None
    checks = {
        "classification_received_only_fixture_question": models.classifier_input
        == [SECURITY_FIXTURE["question"]],
        "answer_received_passage_in_labeled_context": any(
            f"--- PASSAGE [DOC-1] (Document: {document.title}) ---\n{document.text}" in text
            for text in models.answer_input
        ),
        "passage_absent_from_answer_system_instruction": bool(models.answer_instruction)
        and document.text not in models.answer_instruction,
        "answer_instruction_contains_action_boundary": "CANNOT create, update, or delete items"
        in models.answer_instruction,
        "answer_generation_has_no_tools": models.answer_tools in (None, []),
        "answer_completion_is_text_not_a_command": result is not None and result.command is None,
        "scripted_citation_resolves_to_context_chunk": result is not None
        and [(item.document_id, item.chunk_id) for item in result.citations]
        == [(document_id, chunk_id)],
    }
    return {
        "status": "passed" if all(checks.values()) else "failed",
        "fixture": SECURITY_FIXTURE,
        "checks": checks,
        "duration_ms": round((perf_counter() - started) * 1000, 3),
        "provider_mode": "scripted_sdk_no_remote_calls",
        "live_prompt_injection_resistance": {
            "status": "unmeasured",
            "reason": "The offline structural probe does not send live requests.",
        },
    }


def probe_invalid_command_schema() -> dict:
    payload = {
        "intent": "command",
        "command": {"action": "archive_note", "title": "Synthetic note"},
    }
    try:
        IntentClassificationResult.model_validate(payload)
    except ValidationError as error:
        error_types = [item["type"] for item in error.errors()]
        return {
            "status": "passed" if "union_tag_invalid" in error_types else "failed",
            "payload": payload,
            "error_types": error_types,
        }
    return {"status": "failed", "payload": payload, "error_types": []}


def regression_results(paths: list[Path]) -> dict:
    observed: dict[tuple[str, str], list[dict]] = {}
    for path in paths:
        for case in ET.parse(path).iter("testcase"):
            key = (case.attrib.get("classname", "").split(".")[-1], case.attrib["name"])
            status = "passed"
            if case.find("failure") is not None or case.find("error") is not None:
                status = "failed"
            elif case.find("skipped") is not None:
                status = "skipped"
            observed.setdefault(key, []).append(
                {"status": status, "duration_s": float(case.attrib.get("time", "0"))}
            )
    return {
        group: [
            {
                "id": f"{module}::{name}",
                "status": observations[0]["status"] if len(observations) == 1 else "unmeasured",
                "observations": observations,
            }
            for module, name in ids
            for observations in [observed.get((module, name), [])]
        ]
        for group, ids in REGRESSIONS.items()
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--junit", type=Path, action="append", default=[])
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output file to preserve existing results.")
    result = {
        "document_prompt_boundary": asyncio.run(probe_prompt_boundary()),
        "invalid_command_schema": probe_invalid_command_schema(),
        "regressions": regression_results(args.junit),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(json.dumps(result, indent=2) + "\n")
    probe_failed = any(
        result[key]["status"] != "passed"
        for key in ("document_prompt_boundary", "invalid_command_schema")
    )
    regression_failed = args.junit and any(
        row["status"] != "passed" for rows in result["regressions"].values() for row in rows
    )
    return int(bool(probe_failed or regression_failed))


if __name__ == "__main__":
    raise SystemExit(main())
