"""Compare production PostgreSQL ranking paths with an isolated document corpus."""

import argparse
import hashlib
import json
import os
import re
from collections.abc import Callable
from math import ceil, log2, sqrt
from pathlib import Path
from statistics import mean, median
from time import perf_counter_ns
from typing import Any
from uuid import UUID, uuid4

from ori_api.adapters.retrieval import PostgreSQLRetrievalAdapter
from ori_api.models import Document, DocumentChunk, User
from ori_api.repositories.document import search_chunks, search_chunks_by_keyword
from ori_intelligence.ingestion.chunker import FixedWordOverlapChunker
from ori_intelligence.models import RetrievalQuery
from ori_intelligence.providers.embedding import EmbeddingProvider, GeminiEmbeddingProvider
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

BENCHMARK = Path(__file__).with_name("retrieval_benchmark.json")
K = 5
DIMENSION = 1536
MODES = ("keyword", "vector", "hybrid")
Ranker = Callable[[str, int], list[UUID]]


class TokenHashEmbedder:
    """Offline bag of words hashed into the pgvector dimension, with no supplied labels."""

    def embed(self, texts: list[str]) -> list[list[float]]:
        vectors = []
        for passage in texts:
            vector = [0.0] * DIMENSION
            for token in re.findall(r"\w+", passage.casefold()):
                digest = hashlib.sha256(token.encode("utf-8")).digest()
                vector[int.from_bytes(digest[:8], "big") % DIMENSION] += 1.0
            length = sqrt(sum(value**2 for value in vector))
            vectors.append([value / length for value in vector] if length else vector)
        return vectors


def score(top: list[str], full: list[str], relevance: dict[str, int]) -> dict[str, float]:
    hit_count = sum(key in relevance for key in top)
    reciprocal_rank = next(
        (1.0 / rank for rank, key in enumerate(full, start=1) if key in relevance), 0.0
    )
    reciprocal_rank_at_5 = next(
        (1.0 / rank for rank, key in enumerate(top, start=1) if key in relevance), 0.0
    )

    def dcg(grades: list[int]) -> float:
        return sum((2**grade - 1) / log2(rank + 1) for rank, grade in enumerate(grades, start=1))

    return {
        "precision_at_5": hit_count / K,
        "recall_at_5": hit_count / len(relevance),
        "mrr": reciprocal_rank,
        "mrr_at_5": reciprocal_rank_at_5,
        "ndcg_at_5": dcg([relevance.get(key, 0) for key in top])
        / dcg(sorted(relevance.values(), reverse=True)[:K]),
    }


def summarize(rows: list[dict[str, Any]]) -> dict[str, Any]:
    stats = {metric: mean(row["metrics"][metric] for row in rows) for metric in rows[0]["metrics"]}
    timings = sorted(value for row in rows for value in row["latency_samples_ms"])
    return {
        "queries": len(rows),
        **stats,
        "latency_sample_count": len(timings),
        "latency_mean_ms": mean(timings),
        "latency_median_ms": median(timings),
        "latency_p95_ms": timings[ceil(0.95 * len(timings)) - 1],
    }


def rankers(
    factory: sessionmaker[Session], owner: UUID, embedder: EmbeddingProvider
) -> dict[str, Ranker]:
    hybrid_adapter = PostgreSQLRetrievalAdapter(factory, owner, embedder)

    def keyword(query: str, limit: int) -> list[UUID]:
        with factory() as session:
            return [chunk.id for chunk in search_chunks_by_keyword(session, owner, query, limit)]

    def vector(query: str, limit: int) -> list[UUID]:
        embedding = embedder.embed([query])[0]
        with factory() as session:
            return [chunk.id for chunk, _ in search_chunks(session, owner, embedding, limit)]

    def hybrid(query: str, limit: int) -> list[UUID]:
        context = hybrid_adapter.search(RetrievalQuery(query_text=query, limit=limit))
        if context.retrieval_errors:
            raise RuntimeError("The hybrid retriever reported an error.")
        if any(item.chunk_id is None for item in context.items):
            raise RuntimeError("The hybrid retriever returned an item with no chunk identifier.")
        return [item.chunk_id for item in context.items if item.chunk_id is not None]

    return {"keyword": keyword, "vector": vector, "hybrid": hybrid}


def seed(
    factory: sessionmaker[Session], documents: list[dict[str, Any]], embedder: EmbeddingProvider
) -> tuple[UUID, dict[UUID, str]]:
    owner = uuid4()
    outsider = uuid4()
    # Fixed relative ordering makes PostgreSQL's UUID tie break reproducible per run.
    uuid_prefix = uuid4().int & ~0xFFFF
    chunker = FixedWordOverlapChunker()
    dataset = [(owner, "ready", doc["id"], doc["text"]) for doc in documents] + [
        (outsider, "ready", "excluded-other-owner", "Olympus Mons"),
        (owner, "processing", "excluded-processing", "Olympus Mons"),
    ]
    chunks_by_doc = [chunker.chunk(passage) for _, _, _, passage in dataset]
    if any(len(chunks) != 1 for chunks in chunks_by_doc):
        raise ValueError("Research retrieval labels require exactly one chunk per record.")
    chunks = [batch[0] for batch in chunks_by_doc]
    embedding_vectors = embedder.embed([chunk.text for chunk in chunks])
    ids: dict[UUID, str] = {}
    with factory.begin() as session:
        session.add_all(
            [
                User(id=owner, external_subject=f"research-{owner}"),
                User(id=outsider, external_subject=f"research-{outsider}"),
            ]
        )
        session.flush()
        for index, (row, chunk, embedding) in enumerate(
            zip(dataset, chunks, embedding_vectors, strict=True), start=1
        ):
            row_owner, status, label, _ = row
            record = Document(id=uuid4(), user_id=row_owner, filename=f"{label}.txt", status=status)
            session.add(record)
            session.flush()
            chunk_id = UUID(int=uuid_prefix | index)
            session.add(
                DocumentChunk(
                    id=chunk_id,
                    document_id=record.id,
                    ordinal=chunk.ordinal,
                    locator=chunk.locator,
                    text=chunk.text,
                    embedding=embedding,
                )
            )
            if row_owner == owner and status == "ready":
                ids[chunk_id] = label
    return owner, ids


def run_queries(
    cases: list[dict[str, Any]],
    readers: dict[str, Ranker],
    records: dict[UUID, str],
    repeats: int,
) -> list[dict[str, Any]]:
    def labels(ranking: list[UUID]) -> list[str]:
        if any(chunk_id not in records for chunk_id in ranking):
            raise RuntimeError("A ranking included a foreign or non-ready record.")
        if len(set(ranking)) != len(ranking):
            raise RuntimeError("A ranking repeated a chunk.")
        return [records[chunk_id] for chunk_id in ranking]

    results = []
    for case_index, case in enumerate(cases):
        query = case["text"]
        top = {mode: labels(read(query, K)) for mode, read in readers.items()}
        full = {mode: labels(read(query, len(records))) for mode, read in readers.items()}
        latencies: dict[str, list[float]] = {mode: [] for mode in MODES}
        stable = {mode: True for mode in MODES}
        for repeat in range(repeats):
            offset = (case_index + repeat) % len(MODES)
            for mode in MODES[offset:] + MODES[:offset]:
                start = perf_counter_ns()
                ranking = readers[mode](query, K)
                latencies[mode].append((perf_counter_ns() - start) / 1_000_000)
                stable[mode] &= labels(ranking) == top[mode]
        for mode in MODES:
            results.append(
                {
                    "query_id": case["id"],
                    "group": case["group"],
                    "mode": mode,
                    "relevant": case["relevance"],
                    "top_at_5": top[mode],
                    "full_ranking": full[mode],
                    "top_at_5_stable_across_repeats": stable[mode],
                    "metrics": score(top[mode], full[mode], case["relevance"]),
                    "latency_samples_ms": latencies[mode],
                }
            )
    return results


def run(provider: str, repeats: int) -> dict[str, Any]:
    address = os.getenv("ORI_RESEARCH_DATABASE_URL")
    if not address:
        raise SystemExit("Set ORI_RESEARCH_DATABASE_URL to a separate migrated loopback database.")
    url = make_url(address)
    if (
        url.get_backend_name() != "postgresql"
        or url.host not in {"127.0.0.1", "localhost", "::1"}
        or not (url.database or "").startswith("ori_research_")
        or url.query
        or any(
            other
            and make_url(other).database == url.database
            and make_url(other).host in {"127.0.0.1", "localhost", "::1"}
            and (make_url(other).port or 5432) == (url.port or 5432)
            for other in (os.getenv("ORI_DATABASE_URL"), os.getenv("ORI_TEST_DATABASE_URL"))
        )
    ):
        raise SystemExit("Use an isolated loopback PostgreSQL database named ori_research_*.")
    model = None
    embedder: EmbeddingProvider = TokenHashEmbedder()
    if provider == "gemini":
        key = os.getenv("GEMINI_API_KEY")
        model = os.getenv("EMBEDDING_MODEL")
        if not key or not model or os.getenv("ORI_RUN_LIVE_GEMINI") != "1":
            raise SystemExit("Live Gemini requires a configured key, model, and explicit opt-in.")
        embedder = GeminiEmbeddingProvider(api_key=key, model=model, dimension=DIMENSION)
    dataset = json.loads(BENCHMARK.read_text(encoding="utf-8"))
    documents = dataset["documents"]
    queries = dataset["queries"]
    doc_ids = {doc["id"] for doc in documents}
    unique_queries = {case["id"] for case in queries}
    if (
        not K <= len(doc_ids) <= 50
        or len(doc_ids) != len(documents)
        or not unique_queries
        or len(unique_queries) != len(queries)
        or any(
            not case["relevance"]
            or not case["relevance"].keys() <= doc_ids
            or set(case["relevance"].values()) - {1, 2}
            for case in queries
        )
    ):
        raise ValueError("Invalid retrieval benchmark labels.")
    engine = create_engine(url)
    try:
        with engine.connect() as connection, connection.begin() as transaction:
            version = connection.scalar(text("SHOW server_version"))
            vector_version = connection.scalar(
                text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
            )
            revision = connection.scalar(text("SELECT version_num FROM alembic_version"))
            if revision != "0004_lexical_search" or not vector_version:
                raise RuntimeError("The benchmark database is missing the expected migration.")
            factory = sessionmaker(bind=connection)
            owner, records = seed(factory, documents, embedder)
            observations = run_queries(queries, rankers(factory, owner, embedder), records, repeats)
            transaction.rollback()
    finally:
        engine.dispose()

    groups = sorted({case["group"] for case in queries})
    return {
        "benchmark": dataset["version"],
        "dataset_sha256": hashlib.sha256(BENCHMARK.read_bytes()).hexdigest(),
        "provider": provider,
        "embedding_model": model,
        "embedding_dimension": DIMENSION,
        "retrieval_limit": K,
        "full_ranking_limit": len(documents),
        "timed_repeats_per_query_per_mode": repeats,
        "document_count": len(documents),
        "public_source_count": sum("url" in doc for doc in documents),
        "query_count": len(queries),
        "database": {
            "server_version": version,
            "pgvector_version": vector_version,
            "alembic_revision": revision,
        },
        "summary": {
            mode: summarize([row for row in observations if row["mode"] == mode]) for mode in MODES
        },
        "by_group": {
            group: {
                mode: summarize(
                    [row for row in observations if row["mode"] == mode and row["group"] == group]
                )
                for mode in MODES
            }
            for group in groups
        },
        "isolation": {
            "sentinel_records": 2,
            "foreign_or_non_ready_returned": 0,
            "ranking_calls_checked": len(observations) * (repeats + 2),
        },
        "observations": observations,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=9)
    parser.add_argument("--provider", choices=("token_hash", "gemini"), default="token_hash")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("--repeats must be positive")
    if args.output.exists():
        parser.error("Choose a new output file to preserve existing results.")
    try:
        result = run(args.provider, args.repeats)
    except Exception as exc:
        # DB connection exceptions can include connection details and provider errors can log input.
        raise SystemExit(f"Retrieval benchmark failed ({type(exc).__name__}).") from None
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    print(f"Wrote {len(result['observations'])} retrieval observations to {args.output}.")


if __name__ == "__main__":
    main()
