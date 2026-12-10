"""Measure lexical, semantic and fused rankings with synthetic vector geometry."""

import json
import os
from collections import defaultdict
from pathlib import Path
from statistics import mean
from time import perf_counter
from uuid import UUID, uuid4

from ori_api.adapters.retrieval import PostgreSQLRetrievalAdapter
from ori_api.models import Document, User
from ori_api.repositories.document import save_chunks, search_chunks, search_chunks_by_keyword
from ori_intelligence.models import RetrievalQuery
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

DATA = json.loads(Path(__file__).with_name("retrieval_cases.json").read_text(encoding="utf-8"))


def main() -> None:
    url = os.getenv("ORI_TEST_DATABASE_URL")
    if not url or url == os.getenv("ORI_DATABASE_URL"):
        raise SystemExit("Set ORI_TEST_DATABASE_URL to a separate disposable database.")
    engine = create_engine(url)
    timings: dict[tuple[str, str], list[float]] = defaultdict(list)
    ranks: dict[tuple[str, str], list[int]] = defaultdict(list)
    dimension = 1536
    vectors = {}
    for index, (name, _) in enumerate(DATA["corpus"]):
        vector = [0.0] * dimension
        vector[index] = 1.0
        vectors[name] = vector

    query_geometry = {question: semantic for _, question, _, semantic in DATA["cases"]}

    class SyntheticEmbedder:
        def embed(self, texts: list[str]) -> list[list[float]]:
            return [vectors[query_geometry[query]] for query in texts]

    with engine.connect() as connection:
        transaction = connection.begin()
        try:
            factory = sessionmaker(bind=connection)
            with factory.begin() as session:
                owner = uuid4()
                session.add(User(id=owner, external_subject=f"eval-{uuid4()}"))
                session.flush()
                names: dict[UUID, str] = {}
                for index, (name, passage) in enumerate(DATA["corpus"], start=100):
                    document_id = UUID(int=index)
                    names[document_id] = name
                    session.add(
                        Document(
                            id=document_id, user_id=owner, filename=f"{name}.txt", status="ready"
                        )
                    )
                    session.flush()
                    save_chunks(session, document_id, [(0, passage, None, vectors[name])])
            adapter = PostgreSQLRetrievalAdapter(factory, owner, SyntheticEmbedder())
            for split, question, expected, semantic in DATA["cases"]:
                with factory() as session:
                    start = perf_counter()
                    vector = [
                        chunk.document_id
                        for chunk, _ in search_chunks(session, owner, vectors[semantic], 5)
                    ]
                    timings[split, "vector"].append((perf_counter() - start) * 1000)
                    start = perf_counter()
                    keyword = [
                        chunk.document_id
                        for chunk in search_chunks_by_keyword(session, owner, question, 5)
                    ]
                    timings[split, "keyword"].append((perf_counter() - start) * 1000)
                start = perf_counter()
                hybrid = [
                    item.document_id
                    for item in adapter.search(RetrievalQuery(query_text=question)).items
                ]
                timings[split, "hybrid"].append((perf_counter() - start) * 1000)
                for mode, found in (("vector", vector), ("keyword", keyword), ("hybrid", hybrid)):
                    hits = [rank for rank, doc in enumerate(found, 1) if names.get(doc) == expected]
                    ranks[split, mode].append(hits[0] if hits else 0)
        finally:
            transaction.rollback()
    for (split, mode), values in sorted(ranks.items()):
        print(
            f"{split} {mode}: n={len(values)} recall@5={mean(rank > 0 for rank in values):.3f} "
            f"mrr@5={mean(1 / rank if rank else 0 for rank in values):.3f} "
            f"mean_ms={mean(timings[split, mode]):.2f}"
        )


if __name__ == "__main__":
    main()
