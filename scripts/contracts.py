"""Generate or verify every committed M0 cross-workstream contract."""

import argparse
import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from ori_api.friday_models import FridayLogin, friday_input, friday_output
from ori_api.main import app
from ori_api.schemas import (
    AssistantDeltaEvent,
    AssistantDeltaPayload,
    TurnCompletedEvent,
    TurnCompletedPayload,
    TurnFailedEvent,
    TurnFailedPayload,
    TurnStartedEvent,
    TurnStartedPayload,
    stream_event_adapter,
)
from ori_intelligence import (
    DeterministicAssistantEngine,
    TurnRequest,
    intelligence_json_schemas,
)

ROOT = Path(__file__).resolve().parents[1]
TURN_ID = UUID("00000000-0000-4000-8000-000000000010")
CONVERSATION_ID = UUID("00000000-0000-4000-8000-000000000020")
USER_MESSAGE_ID = UUID("00000000-0000-4000-8000-000000000030")
ASSISTANT_MESSAGE_ID = UUID("00000000-0000-4000-8000-000000000040")
TIMESTAMP = datetime(2026, 8, 2, 0, 0, tzinfo=UTC)


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n"
    )


async def engine_fixture(message: str) -> tuple[TurnRequest, list[dict[str, Any]]]:
    request = TurnRequest(
        turn_id=TURN_ID,
        conversation_id=CONVERSATION_ID,
        user_message_id=USER_MESSAGE_ID,
        message=message,
    )
    events = [
        event.model_dump(mode="json")
        async for event in DeterministicAssistantEngine().run_turn(request)
    ]
    return request, events


async def fixture_documents() -> dict[str, dict[str, Any]]:
    request, engine_events = await engine_fixture("hello")
    failure_request, failure_events = await engine_fixture("__fail__")

    delta_texts = [event["text"] for event in engine_events if event["kind"] == "delta"]
    public_events = [
        TurnStartedEvent(
            event_id=UUID("00000000-0000-4000-8000-000000000101"),
            sequence=1,
            occurred_at=TIMESTAMP,
            turn_id=TURN_ID,
            payload=TurnStartedPayload(user_message_id=USER_MESSAGE_ID),
        ),
        *[
            AssistantDeltaEvent(
                event_id=UUID(f"00000000-0000-4000-8000-{102 + index:012d}"),
                sequence=2 + index,
                occurred_at=TIMESTAMP,
                turn_id=TURN_ID,
                payload=AssistantDeltaPayload(text=text),
            )
            for index, text in enumerate(delta_texts)
        ],
        TurnCompletedEvent(
            event_id=UUID("00000000-0000-4000-8000-000000000199"),
            sequence=2 + len(delta_texts),
            occurred_at=TIMESTAMP,
            turn_id=TURN_ID,
            payload=TurnCompletedPayload(assistant_message_id=ASSISTANT_MESSAGE_ID),
        ),
    ]
    failed_public_event = TurnFailedEvent(
        event_id=UUID("00000000-0000-4000-8000-000000000299"),
        sequence=2,
        occurred_at=TIMESTAMP,
        turn_id=TURN_ID,
        payload=TurnFailedPayload(
            code="mock_failure",
            message="The deterministic engine was asked to fail.",
            retryable=False,
        ),
    )
    return {
        "turn-success.json": {
            "conversation_create": {"title": "M0 integration"},
            "turn_create": {"content": "hello"},
            "intelligence_request": request.model_dump(mode="json"),
            "engine_events": engine_events,
            "stream_events": [event.model_dump(mode="json") for event in public_events],
        },
        "turn-failure.json": {
            "turn_create": {"content": "__fail__"},
            "intelligence_request": failure_request.model_dump(mode="json"),
            "engine_events": failure_events,
            "stream_events": [failed_public_event.model_dump(mode="json")],
        },
    }


def generate(destination: Path) -> list[Path]:
    written: list[Path] = []
    contracts = destination / "packages" / "contracts"

    openapi_path = contracts / "openapi.json"
    write_json(openapi_path, app.openapi())
    written.append(openapi_path)

    stream_schema_path = contracts / "events" / "stream-event.schema.json"
    write_json(stream_schema_path, stream_event_adapter.json_schema())
    written.append(stream_schema_path)

    for filename, schema in intelligence_json_schemas().items():
        path = contracts / "intelligence" / filename
        write_json(path, schema)
        written.append(path)

    for filename, fixture in asyncio.run(fixture_documents()).items():
        path = contracts / "fixtures" / filename
        write_json(path, fixture)
        written.append(path)

    generated_types = destination / "apps" / "web" / "src" / "generated" / "api.ts"
    generated_types.parent.mkdir(parents=True, exist_ok=True)
    pnpm = shutil.which("pnpm")
    if pnpm is None:
        raise RuntimeError(
            "Install the pnpm version declared in package.json before generating contracts."
        )
    subprocess.run(
        [
            pnpm,
            "--filter",
            "@ori/web",
            "exec",
            "openapi-typescript",
            str(openapi_path),
            "--output",
            str(generated_types),
        ],
        cwd=ROOT,
        check=True,
    )
    written.append(generated_types)
    validator = generated_types.with_name("stream-validator.cjs")
    subprocess.run(
        [
            "node",
            str(ROOT / "apps/web/scripts/compile-stream-schema.mjs"),
            str(stream_schema_path),
            str(validator),
        ],
        cwd=ROOT,
        check=True,
    )
    written.append(validator)
    declaration = validator.with_suffix(".d.cts")
    declaration.write_text(
        'import type { components } from "./api";\n'
        "declare function validate(value: unknown): value is "
        'components["schemas"]["StreamEventEnvelope"];\n'
        "export = validate;\n",
        encoding="utf-8",
        newline="\n",
    )
    written.append(declaration)

    friday_schemas = {
        "FridayLogin": FridayLogin.model_json_schema(),
        "FridayInput": friday_input.json_schema(),
        "FridayOutput": friday_output.json_schema(),
    }
    friday_components: dict[str, Any] = {}
    for name, schema in friday_schemas.items():
        path = contracts / "events" / f"{name}.schema.json"
        write_json(path, schema)
        written.append(path)
        component = json.loads(json.dumps(schema).replace("#/$defs/", "#/components/schemas/"))
        friday_components.update(component.pop("$defs", {}))
        friday_components[name] = component
    friday_types = generated_types.with_name("friday.ts")
    with tempfile.TemporaryDirectory(prefix="ori-friday-contract-") as directory:
        spec = Path(directory) / "friday.json"
        write_json(
            spec,
            {
                "openapi": "3.1.0",
                "info": {"title": "Friday WebSocket", "version": "1"},
                "paths": {},
                "components": {"schemas": friday_components},
            },
        )
        subprocess.run(
            [
                pnpm,
                "--filter",
                "@ori/web",
                "exec",
                "openapi-typescript",
                str(spec),
                "--output",
                str(friday_types),
            ],
            cwd=ROOT,
            check=True,
        )
    written.append(friday_types)
    friday_validator = generated_types.with_name("friday-validator.cjs")
    subprocess.run(
        [
            "node",
            str(ROOT / "apps/web/scripts/compile-stream-schema.mjs"),
            str(contracts / "events" / "FridayOutput.schema.json"),
            str(friday_validator),
        ],
        cwd=ROOT,
        check=True,
    )
    written.append(friday_validator)
    friday_declaration = friday_validator.with_suffix(".d.cts")
    friday_declaration.write_text(
        'import type { components } from "./friday";\n'
        "declare function validate(value: unknown): value is "
        'components["schemas"]["FridayOutput"];\n'
        "export = validate;\n",
        encoding="utf-8",
        newline="\n",
    )
    written.append(friday_declaration)
    return written


def check() -> int:
    with tempfile.TemporaryDirectory(prefix="ori-contracts-") as temporary:
        destination = Path(temporary)
        generated = generate(destination)
        stale: list[str] = []
        for temporary_path in generated:
            relative = temporary_path.relative_to(destination)
            committed = ROOT / relative
            if not committed.exists() or committed.read_text(
                encoding="utf-8"
            ) != temporary_path.read_text(encoding="utf-8"):
                stale.append(str(relative))
        if stale:
            print("Generated contracts are missing or stale:", file=sys.stderr)
            for path in stale:
                print(f"  {path}", file=sys.stderr)
            print("Run `make contracts` and commit the results.", file=sys.stderr)
            return 1
    print("Generated contracts are current.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("generate", "check"))
    args = parser.parse_args()
    if args.mode == "generate":
        for path in generate(ROOT):
            print(path.relative_to(ROOT))
        return 0
    return check()


if __name__ == "__main__":
    raise SystemExit(main())
