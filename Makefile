UV := uv
PNPM := pnpm
COMPOSE := docker compose -f infra/compose.yaml

.PHONY: setup infra-up infra-down migrate migrate-local dev dev-local contracts contracts-check format format-check lint typecheck test test-intelligence test-api test-web check build e2e e2e-ci

setup:
	$(UV) sync --all-packages --group dev --frozen
	$(PNPM) install --frozen-lockfile

infra-up:
	$(COMPOSE) up -d --wait postgres

infra-down:
	$(COMPOSE) down

migrate:
	$(UV) run alembic -c apps/api/alembic.ini upgrade head

migrate-local:
	ORI_DATABASE_PROVIDER=sqlite ORI_SQLITE_PATH=data/ori.sqlite3 \
		$(UV) run alembic -c apps/api/alembic.ini upgrade head

dev: infra-up migrate
	./scripts/dev.sh

dev-local:
	migrate-local
	ORI_DATABASE_PROVIDER=sqlite ORI_SQLITE_PATH=data/ori.sqlite3 \
		ORI_STORAGE_PROVIDER=local ORI_LOCAL_STORAGE_ROOT=data/uploads \
		./scripts/dev.sh

contracts:
	$(UV) run python scripts/contracts.py generate

contracts-check:
	$(UV) run python scripts/contracts.py check

format:
	$(UV) run ruff format .
	$(UV) run ruff check --fix .
	$(PNPM) --filter @ori/web format

format-check:
	$(UV) run ruff format --check .
	$(PNPM) --filter @ori/web format:check

lint:
	$(UV) run ruff check .
	$(PNPM) --filter @ori/web lint

typecheck:
	$(UV) run mypy
	$(PNPM) --filter @ori/web typecheck

test-intelligence:
	$(UV) run pytest packages/intelligence/tests

test-api: migrate
	$(UV) run pytest apps/api/tests

test-web:
	$(PNPM) --filter @ori/web test

test: test-intelligence test-api test-web

check: contracts-check format-check lint typecheck test

build:
	$(PNPM) --filter @ori/web build

e2e: infra-up migrate
	$(PNPM) --filter @ori/web e2e

e2e-ci: migrate
	$(PNPM) --filter @ori/web e2e
