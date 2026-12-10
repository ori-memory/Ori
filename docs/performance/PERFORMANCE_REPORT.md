# Native HTTP performance

Run the API as a single native Uvicorn process against a disposable PostgreSQL instance, then run `uv run python scripts/measure_http.py --origin http://127.0.0.1:43301`.

The run on December 10, 2026 used a 64-bit Windows host, Intel i5-10210U, 15.8 GiB RAM, Python 3.12.8, PostgreSQL 17 and pgvector 0.8.7. The API process peaked at 115.7 MiB working set and accumulated 11.77 CPU seconds. Other local verification work was active during this run.

| Route | Concurrent requests | Requests | Errors | Mean ms | p95 ms | Requests/sec |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| /health | 1 | 120 | 0 | 16.96 | 21.53 | 58.92 |
| /health | 5 | 120 | 0 | 85.28 | 185.50 | 57.90 |
| /health | 20 | 120 | 0 | 598.33 | 1850.86 | 31.63 |
| /ready | 1 | 120 | 0 | 22.34 | 29.14 | 44.73 |
| /ready | 5 | 120 | 0 | 91.78 | 169.18 | 53.80 |
| /ready | 20 | 120 | 0 | 639.13 | 2097.44 | 29.50 |

Both endpoints had higher tail latency at 20 concurrent requests. This run cannot attribute saturation to database I/O because liveness also slowed. The measurement excludes live models, SSE throughput, upload and ingestion concurrency, and large retrieval corpora.
