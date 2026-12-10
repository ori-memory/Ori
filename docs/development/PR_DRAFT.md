# Native ORI production-readiness work

Target the team's `master` branch from `nikhil/ori-production-ready`.

- Authenticate REST, uploads and SSE with validated OIDC access tokens. Use a native loopback issuer in automated tests.
- Normalize transport failure and replay streams from validated cursors. Serialize idempotent turn creation on PostgreSQL.
- Run ingestion and reminders in a native worker. Persist document claims, fence stale completions, and combine PostgreSQL lexical retrieval with pgvector.
- Add native Windows scripts, native PostgreSQL CI, a Linux systemd and Caddy deployment template, and evidence for migration, restore and security verification.

See the [test report](../testing/TEST_REPORT.md), [release audit](../audit/FINAL_AUDIT.md) and [contribution history](CONTRIBUTION_REPORT.md). Local verification used a disposable database and a test identity provider. Live providers and public staging remain pending.
