"""Measure native loopback health and readiness requests."""

import argparse
import asyncio
import json
from statistics import mean
from time import perf_counter
from urllib.parse import urlsplit

import httpx


async def measure(origin: str, path: str, total: int, concurrent: int) -> dict[str, object]:
    samples: list[float] = []
    failures = 0
    queue: asyncio.Queue[int] = asyncio.Queue()
    for ticket in range(total):
        queue.put_nowait(ticket)
    async with httpx.AsyncClient(base_url=origin, timeout=5, trust_env=False) as client:
        warm = await client.get(path)
        warm.raise_for_status()

        async def run() -> None:
            nonlocal failures
            while not queue.empty():
                queue.get_nowait()
                started = perf_counter()
                try:
                    response = await client.get(path)
                    response.raise_for_status()
                except httpx.HTTPError:
                    failures += 1
                samples.append((perf_counter() - started) * 1000)

        started = perf_counter()
        await asyncio.gather(*(run() for _ in range(concurrent)))
        elapsed = perf_counter() - started
    ordered = sorted(samples)
    return {
        "path": path,
        "concurrency": concurrent,
        "requests": total,
        "failures": failures,
        "mean_ms": round(mean(samples), 2),
        "p95_ms": round(ordered[(95 * total + 99) // 100 - 1], 2),
        "requests_per_second": round(total / elapsed, 2),
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    if urlsplit(args.origin).hostname not in {"127.0.0.1", "::1", "localhost"}:
        parser.error("The benchmark expects a disposable loopback service.")
    for path in ("/health", "/ready"):
        for concurrency in (1, 5, 20):
            print(json.dumps(await measure(args.origin, path, 120, concurrency)))


if __name__ == "__main__":
    asyncio.run(main())
