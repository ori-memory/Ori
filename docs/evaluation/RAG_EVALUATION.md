# Retrieval evaluation

Run `uv run python tests/evals/run_retrieval.py` with `ORI_TEST_DATABASE_URL` pointing to an isolated, migrated pgvector database. Keep `ORI_DATABASE_URL` pointed at a different database; the test guard rejects using the same database for both. The runner rolls back its six synthetic documents. The fixed development and held-out cases are in `tests/evals/retrieval_cases.json`; vectors are deliberately controlled to exercise exact identifiers, paraphrases, and misleading semantic matches.

The December 10, 2026 native PostgreSQL 17 / pgvector 0.8.7 run produced:

| Split | Mode | Cases | Recall@5 | MRR@5 | Mean retrieval ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Development | Vector | 3 | 1.000 | 0.778 | 48.74 |
| Development | Keyword | 3 | 1.000 | 1.000 | 17.94 |
| Development | Hybrid | 3 | 1.000 | 1.000 | 112.64 |
| Held out | Vector | 5 | 1.000 | 0.767 | 23.13 |
| Held out | Keyword | 5 | 0.400 | 0.400 | 6.24 |
| Held out | Hybrid | 5 | 1.000 | 1.000 | 38.47 |

The synthetic set measures ranking behavior on a small controlled corpus, not production answer quality. API regressions verify owner scoping, ready-state filtering, citation ownership, and deletion behavior. Real Gemini grounding, citation correctness, unsupported answers, prompt-injection resistance, latency, token use, and cost are still unmeasured. `uv run pytest tests/evals/test_live_gemini.py -q -rs` exited 0 with one intentional skip because authorized credentials and opt-in were absent. [Provider configuration](../deployment/IDENTITY.md)
