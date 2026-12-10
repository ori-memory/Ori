# Native HTTP performance

Run the native stack with `pwsh -NoProfile -File scripts/dev.ps1 -WebPort 43210 -ApiPort 43211`, then run `uv run python scripts/measure_http.py --origin http://127.0.0.1:43211`. On December 10, 2026, `/health` and `/ready` each returned HTTP 200 before the benchmark. The API was a single Uvicorn process backed by the disposable PostgreSQL 17 / pgvector 0.8.7 database; Next.js and the worker were also running. The Windows host was 64-bit with an Intel i5-10210U and 15.8 GiB RAM, using Python 3.12.8. The benchmark sent 120 requests per route and concurrency level.

| Route | Concurrent requests | Requests | Errors | Mean ms | p95 ms | Requests/sec |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| /health | 1 | 120 | 0 | 13.01 | 15.17 | 76.79 |
| /health | 5 | 120 | 0 | 63.27 | 107.94 | 78.23 |
| /health | 20 | 120 | 0 | 502.22 | 1569.79 | 37.81 |
| /ready | 1 | 120 | 0 | 16.74 | 18.48 | 59.71 |
| /ready | 5 | 120 | 0 | 64.90 | 107.21 | 76.03 |
| /ready | 20 | 120 | 0 | 476.87 | 1537.83 | 39.70 |

There were zero request failures. Tail latency increased materially at concurrency 20, including for liveness, so this loopback run is not a production capacity claim and does not isolate a database bottleneck. CPU and peak memory were not sampled in this rerun. It does not measure live-model latency or spend, SSE throughput, upload/ingestion concurrency, or retrieval on a large corpus.
