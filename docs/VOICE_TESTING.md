# Ori Voice verification

Use separate disposable PostgreSQL databases. The test suite uses the local OIDC issuer and development identities on loopback, with no real provider key needed. Browser tests substitute speech events and send real HTTP requests to the local API.

```powershell
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
uv run alembic -c apps/api/alembic.ini upgrade head
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest -q
uv run python scripts/contracts.py check
pnpm --filter @ori/web typecheck
pnpm --filter @ori/web lint
pnpm --filter @ori/web test --maxWorkers=1 --pool=threads
pnpm --filter @ori/web build
pnpm --filter @ori/web e2e
$env:VOICE_ENABLED = 'true'
$env:NEXT_PUBLIC_VOICE_ENABLED = 'true'
pnpm --filter @ori/web e2e voice.spec.ts
```

`tests/evals/voice/routing-cases.json` drives `apps/web/tests/voice-routing.test.ts`. These authored prompts measure routing and typed tool selection, not natural language model quality. The mocked speech suite exercises browser permission refusal, missing microphone, recognition, playback and interruption. Use separate Chrome/Edge, Safari, Firefox, Android and iOS devices for real speech verification. Installed locale voices and recognizer support vary. The four locales are selectable, and mixed-language recognition quality is unverified.

## Recorded native checks

The archived base passed 121 Python tests, with 56 of 58 frontend tests passing. Its frontend lint and TypeScript production build failed. This branch removed a duplicated JSX block inside a goal-loading effect, corrected the task status sent to the API, typed existing local reminder links, refreshed published contracts, and fixed the related frontend fixture responses. It also corrected inherited Python attachment typing and format checks.

The feature branch passed 132 Python tests (26.36 seconds), including 11 voice tests, and 158 frontend tests (129.23 seconds). Ruff, mypy, frontend lint, formatting and TypeScript checks passed. Frontend lint retained two existing image optimization warnings. Contract regeneration checked cleanly. PostgreSQL migrated to `0005_voice_actions`. The production web build succeeded with voice enabled. Chromium passed the enabled mobile scenario against that build in a 40.6-second Playwright run. The scenario used simulated microphone events and a scripted provider stream, with real confirmation writes to native PostgreSQL. The disabled development run passed nine applicable tests in 1.3 minutes. Each run skipped the scenario for the opposite feature flag. The staged secret scan reported only local example database settings and lockfile integrity values.

The final audit passed after raising the PDF parser floor to 7.2.0 and pinning the two affected semver major lines to their patched versions. [pypdf advisory](https://github.com/py-pdf/pypdf/security/advisories/GHSA-vxwm-8m4v-3m2w) · [semver advisory](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)

An additional production build with the loopback OIDC fixture passed both browser tests in 50.1 seconds. One verified the existing sign-in, streamed turn, and second-user isolation. The other started a simulated microphone session, signed out, and verified that recognition was aborted and the voice launcher removed. This run used `ORI_E2E_OIDC=1`, `ORI_E2E_PRODUCTION_BUILD=1`, and both voice flags enabled. The fixture authority, web and API use local Playwright ports 43102, 43100 and 43101 respectively.
