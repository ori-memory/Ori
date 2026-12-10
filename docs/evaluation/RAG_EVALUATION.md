# Retrieval evaluation

Run `uv run python tests/evals/run_retrieval.py` with `ORI_TEST_DATABASE_URL` set to an isolated migrated pgvector database. The runner rolls back its six synthetic documents. Each query has one relevant passage, and the development and held-out cases are fixed in `tests/evals/retrieval_cases.json`. The vectors are deliberately controlled to exercise exact identifiers, paraphrases and misleading semantic matches.

| Split | Mode | Cases | Recall@5 | MRR@5 | Mean retrieval ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Development | Vector | 3 | 1.000 | 0.750 | 16.95 |
| Development | Keyword | 3 | 1.000 | 1.000 | 9.33 |
| Development | Hybrid | 3 | 1.000 | 1.000 | 17.08 |
| Held out | Vector | 5 | 1.000 | 0.733 | 9.70 |
| Held out | Keyword | 5 | 0.400 | 0.400 | 4.93 |
| Held out | Hybrid | 5 | 1.000 | 1.000 | 16.25 |

The small corpus measures the retrieval implementation under known vector geometry. API regression tests verify owner scoping and ready-state filtering. Citation coordinate and permission tests cover stored sources. Real Gemini citation correctness, unsupported answers, prompt-injection resistance, latency, token use and cost remain unmeasured. The live smoke suite collects with an opt-in skip and needs authorized credentials. [Provider configuration](../deployment/IDENTITY.md)
