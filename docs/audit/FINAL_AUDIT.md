# Release gate assessment

**Highest verified status: `LOCAL_PRODUCTION_BUILD_VERIFIED`.** The native Windows setup, PostgreSQL/pgvector integration, complete local verification suite, production web build, local OIDC browser flow, and Linux deployment-file syntax checks passed. ORI is not deployment-ready: real Entra authentication, live Gemini, managed storage, hosted CI, and an authorized staging host remain unverified. No paid resources were provisioned, and no branch was published. The local browser identity test used an isolated issuer with generated signing keys. See the [test report](../testing/TEST_REPORT.md), [implementation tracker](../development/IMPLEMENTATION_TRACKER.md), and [contribution report](../development/CONTRIBUTION_REPORT.md).

| Initial finding | Resolution and verification | Remaining risk |
| --- | --- | --- |
| D1 SSE interruption | Valid event IDs advance the replay cursor. Retries back off, and the terminal message reloads from the API. Stream unit and persisted browser tests pass. | Recovery through the target TLS proxy awaits staging. |
| D2 Conversation switching | Selection generations and AbortController protect stream ownership. A late POST acknowledgement test verifies the other conversation stays unchanged. | An accepted turn can continue on the server after navigation. |
| D3 Invalid events | The runtime validator is generated from the published schema. Tests cover invalid JSON, event version, payload, sequence and mismatched turn ID. | The public schema version remains 1. |
| D4 HTTP errors | REST client preserves gateway status, reports invalid responses, normalizes timeouts and transport failures. Thirteen focused tests pass. | Gateway retry behavior varies by route and logical operation. |
| D5 Duplicate turns | PostgreSQL serializes the user-scoped creation transaction. The client retains the logical key on an ambiguous error. Concurrent requests and conflicting reuse are tested. | Restart recovery of in-flight chat generation remains open. |
| D6 Browser baseline | The browser suite uses dedicated ports and exercises persisted messages, native ingestion and the loopback login lifecycle. | Live identity and grounded answer acceptance require staging. |
| D7 Production identity | RS256 verification uses trusted issuer, audience, expiry, delegated scope and rotating keys. Browser tests use authorization code with PKCE and local logout. | Real Entra requires authorized registrations and tenant configuration. |
| D8 Upload controls | Owner-scoped 15-minute slots, bounded request bodies, UUID keys, content validation and exclusive writes. SQL and storage regressions exercise overwrite, expiry and ownership. | Managed Blob integration and hostile-file controls need staging exercises. |
| D9 Lost ingestion work | Native worker claims persistent document rows, fences stale writers and recovers expired attempts. Tests exercise recovery and deletion during embedding. | Live worker supervision and restore of raw files need a staging rehearsal. |
| D10 Vector-only retrieval | PostgreSQL keyword index, vector search and reciprocal rank fusion. Synthetic ranking and deletion/isolation tests pass. | Real-model quality, prompt resistance and large-corpus query plans remain open. |

## Outstanding release gates

- External Entra login with an authorized tenant and registrations, live Gemini with an authorized API key/model endpoint, and managed Azure Blob integration.
- Full browser grounding, unsupported-answer, interrupted backend and process-restart scenarios against an authorized deployed stack.
- Representative load, resource and abuse limits, end-to-end observability, and coordinated raw-file recovery rehearsal.
- Public staging URL, Linux service startup, and deployed TLS/proxy smoke tests.

The exact later configuration steps are documented in [IDENTITY.md](../deployment/IDENTITY.md) and [DEPLOYMENT_DECISION.md](../deployment/DEPLOYMENT_DECISION.md). External verification remains pending by design until those resources are authorized and configured.
