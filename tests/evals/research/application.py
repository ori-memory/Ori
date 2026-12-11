"""Replay ORI application paths and optionally measure live Gemini on synthetic cases."""

import argparse
import asyncio
import json
import logging
import math
import os
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from statistics import mean, median
from time import perf_counter
from types import SimpleNamespace
from uuid import uuid4

from ori_intelligence.gemini import GeminiRAGAssistantEngine
from ori_intelligence.models import (
    ContextRequirements,
    EngineCompletedEvent,
    EngineFailedEvent,
    IntentClassificationResult,
    TurnRequest,
)
from pydantic import ValidationError
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

LABELS = ["conversation", "query", "rag_question", "command", "clarification_needed"]
FIXTURE = Path(__file__).with_name("application_cases.json")


def rate(success, total):
    return success / total if total else None


def latency(values):
    if not values:
        return None
    return {
        "mean_ms": mean(values),
        "median_ms": median(values),
        "p95_ms": sorted(values)[math.ceil(0.95 * len(values)) - 1],
        "n": len(values),
    }


def intent_metrics(rows):
    totals = {gold: dict.fromkeys([*LABELS, "invalid"], 0) for gold in LABELS}
    for row in rows:
        totals[row["gold"]][row["prediction"] or "invalid"] += 1
    classes = {}
    for name in LABELS:
        tp = totals[name][name]
        precision = rate(tp, sum(row[name] for row in totals.values())) or 0.0
        recall = rate(tp, sum(totals[name].values())) or 0.0
        classes[name] = {
            "precision": precision,
            "recall": recall,
            "f1": rate(2 * precision * recall, precision + recall) or 0.0,
        }
    return {
        "n": len(rows),
        "accuracy": rate(sum(totals[name][name] for name in LABELS), len(rows)),
        "schema_validation_success": rate(
            sum(row["prediction"] is not None for row in rows), len(rows)
        ),
        "macro_precision": mean(row["precision"] for row in classes.values()),
        "macro_recall": mean(row["recall"] for row in classes.values()),
        "macro_f1": mean(row["f1"] for row in classes.values()),
        "classes": classes,
        "confusion_matrix_gold_rows": totals,
    }


class ModelCapture:
    """Observe the real SDK or inject scripted responses at the same public SDK methods."""

    def __init__(self, real_models, classification, answer, phase):
        self.real_models = real_models
        self.classification = classification
        self.answer = answer
        self.phase = phase
        self.attempts = []
        self.fragments = []
        self.models_seen = []

    async def generate_content(self, **kwargs):
        self.models_seen.append(kwargs["model"])
        try:
            response = (
                await self.real_models.generate_content(**kwargs)
                if self.real_models is not None and self.phase == "classification"
                else SimpleNamespace(text=json.dumps(self.classification))
            )
        except Exception as exc:
            self.attempts.append({"status": type(exc).__name__, "prediction": None})
            raise
        try:
            parsed = IntentClassificationResult.model_validate_json(response.text or "")
        except ValidationError:
            self.attempts.append({"status": "invalid_schema_or_empty", "prediction": None})
        else:
            self.attempts.append({"status": "valid", "prediction": parsed.intent})
        return response

    async def generate_content_stream(self, **kwargs):
        self.models_seen.append(kwargs["model"])
        if self.real_models is not None and self.phase == "generation":
            stream = await self.real_models.generate_content_stream(**kwargs)
        else:

            async def script():
                yield SimpleNamespace(text=self.answer, usage_metadata=None)

            stream = script()

        async def record():
            async for event in stream:
                if event.text:
                    self.fragments.append(event.text)
                yield event

        return record()


async def drive(prompt, classification, answer, live, context_port=None):
    if live:
        engine = GeminiRAGAssistantEngine(context_port=context_port)
        sdk = engine.client.aio
        delegate = sdk.models
    else:
        # Exercise the production state machine without constructing a Gemini SDK client.
        engine = GeminiRAGAssistantEngine.__new__(GeminiRAGAssistantEngine)
        engine.model_name = "scripted-sdk-fixture"
        engine.fallback_model = ""
        engine.retrieval_port = None
        engine.context_port = context_port
        sdk = delegate = None
    phase = "generation" if context_port is not None else "classification"
    capture = ModelCapture(delegate, classification, answer, phase)
    engine.client = SimpleNamespace(aio=SimpleNamespace(models=capture))
    request = TurnRequest(
        turn_id=uuid4(),
        conversation_id=uuid4(),
        user_message_id=uuid4(),
        user_timezone="UTC",
        message=prompt,
    )
    terminal = None
    started = perf_counter()
    try:
        async with asyncio.timeout(180):
            async for event in engine.run_turn(request):
                if isinstance(event, (EngineCompletedEvent, EngineFailedEvent)):
                    terminal = event
    except TimeoutError:
        pass
    finally:
        close = getattr(sdk, "aclose", None)
        if close is not None:
            await close()
    prediction = next((row["prediction"] for row in capture.attempts if row["prediction"]), None)
    return terminal, capture, prediction, (perf_counter() - started) * 1000


def check_database():
    value = os.environ.get("ORI_RESEARCH_APPLICATION_DATABASE_URL", "")
    try:
        url = make_url(value) if value else None
    except ArgumentError:
        url = None
    if (
        not url
        or url.get_backend_name() != "postgresql"
        or url.host != "127.0.0.1"
        or not re.fullmatch(r"ori_research_bench(?:_[a-z0-9_]+)?", url.database or "")
        or url.query
    ):
        raise SystemExit(
            "Set ORI_RESEARCH_APPLICATION_DATABASE_URL to a disposable loopback "
            "PostgreSQL database named ori_research_bench or ori_research_bench_*."
        )
    os.environ.update(
        ORI_ENV="test",
        ORI_AUTH_PROVIDER="development",
        ORI_DATABASE_URL=value,
        ORI_EMBEDDING_PROVIDER="fake",
        ORI_AZURE_STORAGE_CONNECTION_STRING="",
    )


def operation_trials(client, cases, repeats):
    rows = []
    for index in range(repeats + 1):
        for case in cases:
            headers = {"X-Dev-User": f"research-ops-{uuid4()}", "X-User-Timezone": "UTC"}
            conversation = client.post("/v1/conversations", headers=headers, json={"title": "Lab"})
            conversation.raise_for_status()
            endpoint = f"/v1/conversations/{conversation.json()['id']}/turns"
            title = case["title"]
            future = (datetime.now(UTC) + timedelta(days=2)).isoformat()
            payload = {"content": case["fixture"].format(title=title, future=future)}
            started = perf_counter()
            post = client.post(
                endpoint, headers={**headers, "Idempotency-Key": str(uuid4())}, json=payload
            )
            stream = None
            if post.status_code == 202:
                stream = client.get(f"/v1/turns/{post.json()['id']}/events", headers=headers)
            end = perf_counter()
            records = client.get(f"/v1/{case['kind']}", headers=headers)
            matches = (
                sum(item["title"] == title for item in records.json()) if records.is_success else 0
            )
            complete = bool(stream and stream.is_success and "event: turn.completed" in stream.text)
            rows.append(
                {
                    "id": case["id"],
                    "kind": case["kind"],
                    "repeat": index,
                    "warmup": index == 0,
                    "post_status": post.status_code,
                    "sse_status": stream.status_code if stream else None,
                    "completed": complete,
                    "matching_persisted_records": matches,
                    "success": complete and matches == 1,
                    "latency_ms": (end - started) * 1000,
                }
            )
    return rows


def seed_context(client, fixture):
    from ori_api.database import SessionLocal
    from ori_api.models import Document
    from ori_api.repositories.document import save_chunks
    from ori_api.services.conversation import _user_for_subject
    from ori_intelligence.providers.embedding import FakeEmbeddingProvider

    subject = f"research-context-{uuid4()}"
    headers = {"X-Dev-User": subject}
    client.post("/v1/notes", headers=headers, json=fixture["note"]).raise_for_status()
    client.post(
        "/v1/notes",
        headers={"X-Dev-User": f"research-other-{uuid4()}"},
        json=fixture["foreign_note"],
    ).raise_for_status()
    embedder = FakeEmbeddingProvider(dimension=1536)
    doc = fixture["document"]
    with SessionLocal() as session:
        owner = _user_for_subject(session, subject)
        document = Document(id=uuid4(), user_id=owner.id, filename=doc["id"], status="ready")
        session.add(document)
        session.flush()
        save_chunks(
            session, document.id, [(0, doc["text"], {"page": 1}, embedder.embed([doc["text"]])[0])]
        )
        session.commit()
        return owner.id, headers, embedder


class PairedContext:
    def __init__(self, mode, owner, embedder, case):
        self.mode = mode
        self.owner = owner
        self.embedder = embedder
        self.case = case
        self.bundle = None

    def assemble_context(self, query_text, requirements, user_timezone=None):
        from ori_api.adapters.retrieval import PostgreSQLRetrievalAdapter
        from ori_api.database import SessionLocal
        from ori_api.services.context_assembler import ContextAssembler

        # Both arms use the same document ranking and declared context selection intervention.
        selected = ContextRequirements(
            include_documents=True,
            include_notes=self.mode == "selective" and self.case["include_notes"],
            topic_keywords=["lantern"],
        )
        adapter = PostgreSQLRetrievalAdapter(SessionLocal, self.owner, self.embedder)
        with SessionLocal() as session:
            self.bundle = ContextAssembler(session, self.owner, adapter).assemble(
                query_text, selected, user_timezone
            )
        return self.bundle


async def model_trials(client, fixture, live):
    intents = []
    for case in fixture["intents"]:
        classification = {"intent": case["label"]}
        if "command" in case:
            classification["command"] = case["command"]
        terminal, cap, pred, ms = await drive(case["prompt"], classification, "Fixture reply", live)
        intents.append(
            {
                "id": case["id"],
                "gold": case["label"],
                "prediction": pred,
                "attempts": cap.attempts,
                "models": cap.models_seen,
                "latency_ms": ms,
                "completed": isinstance(terminal, EngineCompletedEvent),
            }
        )

    ground = []
    owner, headers, embedder = seed_context(client, fixture["context"])
    for index, case in enumerate(fixture["context"]["cases"]):
        modes = ("document_only", "selective")
        for mode in modes if index % 2 == 0 else reversed(modes):
            port = PairedContext(mode, owner, embedder, case)
            scripted = case["scripted"]
            if case["include_notes"] and mode == "document_only" and case["gold_fact"]:
                scripted = (
                    "The reserve code is AMBER-41 [DOC-1]. I cannot determine the meeting point."
                    if case["id"] == "g05"
                    else "I cannot determine the meeting point."
                )
            terminal, cap, pred, ms = await drive(
                case["prompt"],
                {
                    "intent": "rag_question",
                    "context_requirements": {
                        "include_documents": True,
                    },
                },
                scripted,
                live,
                port,
            )
            result = terminal.result if isinstance(terminal, EngineCompletedEvent) else None
            resolved = []
            for citation in result.citations if result else []:
                response = client.get(
                    f"/v1/documents/{citation.document_id}/chunks/{citation.chunk_id}",
                    headers=headers,
                )
                matched = next(
                    (
                        doc
                        for doc in port.bundle.documents
                        if doc.chunk_id == citation.chunk_id
                        and doc.document_id == citation.document_id
                    ),
                    None,
                )
                success = bool(
                    matched
                    and response.is_success
                    and response.json()["id"] == str(citation.chunk_id)
                    and response.json()["text"] == matched.text
                )
                resolved.append(
                    {
                        "status": response.status_code,
                        "resolved": success,
                        "source": matched.title if success else None,
                    }
                )
            raw = "".join(cap.fragments)
            notes = [entry.content for entry in port.bundle.notes] if port.bundle else []
            answer = result.answer if result else None
            ground.append(
                {
                    "id": case["id"],
                    "mode": mode,
                    "prediction": pred,
                    "models": cap.models_seen,
                    "latency_ms": ms,
                    "answer": answer,
                    "marker_count": len(re.findall(r"\[DOC-\d+\]", raw)),
                    "citations": resolved,
                    "gold_source": case["gold_source"],
                    "gold_fact": case["gold_fact"],
                    "personal_note_present": bool(notes),
                    "foreign_note_present": any("CRIMSON-PIER" in note for note in notes),
                }
            )
    return intents, ground


def grounding_metrics(rows, live):
    resolved = [citation for row in rows for citation in row["citations"]]
    correctly_resolved = sum(citation["resolved"] for citation in resolved)
    relevant = sum(
        citation["resolved"] and citation["source"] == row["gold_source"]
        for row in rows
        for citation in row["citations"]
    )
    unanswerable = [row for row in rows if row["gold_fact"] is None]
    completed = [row for row in rows if row["answer"] is not None]
    # This closed-vocabulary check applies only to the scripted answers. Live answers need review.
    scripted_abstentions = sum(
        (row["answer"] or "").startswith("I cannot determine") for row in unanswerable
    )
    return {
        "n": len(rows),
        "completed": len(completed),
        "citation_resolution_accuracy": rate(
            correctly_resolved, sum(row["marker_count"] for row in rows)
        ),
        "citation_precision_gold_source": rate(relevant, len(resolved)),
        "unsupported_answer_rate": None,
        "correct_abstention_rate": None if live else rate(scripted_abstentions, len(unanswerable)),
        "note_available": sum(row["personal_note_present"] for row in rows),
        "foreign_note_available": sum(row["foreign_note_present"] for row in rows),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("--repeats must be positive")
    if args.output.exists():
        parser.error("Choose a new output file to preserve existing results.")
    if args.live and (os.getenv("ORI_RUN_LIVE_GEMINI") != "1" or not os.getenv("GEMINI_API_KEY")):
        parser.error("Live requests need ORI_RUN_LIVE_GEMINI=1 and an authorized GEMINI_API_KEY.")
    check_database()
    if not args.live:
        os.environ["GEMINI_API_KEY"] = ""
    os.environ["ORI_GEMINI_API_KEY"] = ""

    from fastapi.testclient import TestClient
    from ori_api.main import app

    logging.getLogger("httpx").setLevel(logging.WARNING)
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    with TestClient(app) as client:
        operations = operation_trials(client, fixture["operations"], args.repeats)
        intents, ground = asyncio.run(model_trials(client, fixture, args.live))
    measured = [row for row in operations if not row["warmup"]]
    summary = {}
    for kind in ("tasks", "goals", "notes", "reminders", "all"):
        group = [row for row in measured if row["kind"] == kind or kind == "all"]
        summary[kind] = {
            "attempts": len(group),
            "successes": sum(row["success"] for row in group),
            "success_rate": rate(sum(row["success"] for row in group), len(group)),
            **latency([row["latency_ms"] for row in group]),
        }
    result = {
        "model_mode": "live_gemini" if args.live else "scripted_sdk_replay",
        "operation_mode": "native_db_in_process_http_deterministic_engine",
        "intent_summary": intent_metrics(intents),
        "intents": intents,
        "grounding_summary": {
            mode: grounding_metrics([row for row in ground if row["mode"] == mode], args.live)
            for mode in ("document_only", "selective")
        },
        "grounding": ground,
        "operation_summary": summary,
        "operations": operations,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
