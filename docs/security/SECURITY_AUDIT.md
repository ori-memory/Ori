# Security audit

The signed-token integration tested the signature, issuer, audience, delegated scope, expiration, not-before, algorithm and key rotation. The protected stream and conversation tests use two distinct signed subjects. Development authentication is refused in production and cannot use the OIDC subject namespace. Local ingestion tests exercise wrong owners, incomplete upload, invalid content, size limits, overwrite refusal, expiry and deletion during embedding.

## Dependency and secret checks

| Check | Initial result | Remediation and remaining result |
| --- | --- | --- |
| `uvx --from pip-audit pip-audit --path .venv/Lib/site-packages --skip-editable --desc off --progress-spinner off` | 114 advisory records across five packages, including duplicate records in the feed | Updated pypdf, certifi, pyasn1, urllib3 and pytest. Re-scan found zero known vulnerabilities. The editable local packages are outside registry scanning. |
| `pnpm audit --json` | 52 advisories, including six critical and 22 high | Updated Next.js, its lint configuration, jsdom, Vite, Vitest, affected transitive packages, and scoped TypeScript ESLint's parser to patched `minimatch` 11.0.10. Final full-workspace audit exits 0 with zero advisories. |
| `pnpm audit --prod --json` | Production dependency subset | Exit 0 with zero reported advisories; the full workspace audit also exits 0. |
| `uvx --from detect-secrets detect-secrets scan` | 576 candidate matches across 13 files in the final staged tree | Reviewed categories: 562 package-lock integrity hashes, six migration identifiers, five local-only database examples, and three synthetic/test or retained Compose patterns. No provider tokens or live credentials were configured or found. Scanner output remained outside the repository. |

Production release requires live tenant testing, representative authorization checks against the deployed service, and approved operational protection against request floods and abusive model spend. Default logging excludes request payloads, tokens and provider exceptions. Use authenticated account-level rate controls at the hosting boundary for public exposure. Cloud storage and malware scanning need a deployment-specific verification pass.

## Threat model

The browser crosses a token boundary into FastAPI. Verified user subjects authorize SQL queries and upload slots. Document contents, prompts and model output cross an untrusted data boundary. Provider results may propose only structured in-product operations supported by the API, and citations are checked against owner-scoped storage. A document deletion removes it from ready queries before cleanup runs.

Relevant threats include token theft from a compromised browser, forged identity tokens, cross-account object references, leaked upload slots, parser resource exhaustion, prompt injection, invalid citations, stale jobs and backup disclosure. Runtime controls include verified JWTs, HTTPS configuration, user scoping, short upload slots, resource bounds, retry fencing, private storage and restricted snapshots. Browser session tokens live in tab-scoped storage and require strong control over scripts delivered from the web origin.
