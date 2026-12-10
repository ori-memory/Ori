#!/bin/sh
set -eu

api_pid=""
web_pid=""
worker_pid=""

cleanup() {
  if [ -n "$api_pid" ]; then
    kill "$api_pid" 2>/dev/null || true
  fi
  if [ -n "$web_pid" ]; then
    kill "$web_pid" 2>/dev/null || true
  fi
  if [ -n "$worker_pid" ]; then
    kill "$worker_pid" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

if [ -f .env ]; then
  set -a
  # This is the developer-owned, gitignored environment file created from .env.example.
  . ./.env
  set +a
fi

uv run uvicorn ori_api.main:app --reload --host 127.0.0.1 --port 8000 &
api_pid=$!

pnpm --filter @ori/web dev &
web_pid=$!

uv run python -m ori_api.worker &
worker_pid=$!

while kill -0 "$api_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null && kill -0 "$worker_pid" 2>/dev/null; do
  sleep 1
done
