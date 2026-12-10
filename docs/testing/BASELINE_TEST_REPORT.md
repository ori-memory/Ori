# ORI baseline test report

**Baseline:** `4c7b443a33851c4137d5b35a9278bb7e1ab1ad24` (`origin/master` before this contribution branch)
**Branch:** `nikhil/ori-production-ready`
**Run date:** December 10, 2026

The baseline audit and initial tests were run before the production-readiness fixes. The working copy used a native Windows toolchain and PostgreSQL with pgvector. No Docker service was used.

| Suite | Command | Collected | Passed | Failed | Skipped | Exit |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Intelligence | `.venv\Scripts\pytest.exe packages/intelligence/tests -q --tb=short` | 28 | 28 | 0 | 0 | 0 |
| API | `.venv\Scripts\pytest.exe apps/api/tests -q --tb=short` | 82 | 82 | 0 | 0 | 0 |
| Web | `pnpm --filter @ori/web test` | 35 | 35 | 0 | 0 | 0 |

Passing baseline tests did not prove release readiness. The source audit recorded ten defects or major reliability gaps in [INITIAL_AUDIT.md](../audit/INITIAL_AUDIT.md): stream recovery and stale UI ownership, event validation, HTTP error normalization, retry idempotency, an obsolete browser assertion, missing production token verification, upload authorization, recoverable ingestion, and lexical retrieval. D7 (production identity) and D8 (upload authorization) were release blockers. The baseline report deliberately makes no claim that live identity, production AI, deployment, or recovery was verified.

The final implementation and verification results are in the [test report](TEST_REPORT.md), [release audit](../audit/FINAL_AUDIT.md), and [implementation tracker](../development/IMPLEMENTATION_TRACKER.md).
