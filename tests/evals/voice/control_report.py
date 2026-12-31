"""Summarize trusted Playwright output into a capability-by-capability audit."""

import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
REGISTRY = ROOT / "apps/web/src/lib/voice/workspace-capabilities.ts"
CONTROL = re.compile(
    r'^\s*"([a-z_.]+)":\s*\[\s*"([^"\n]+)",\s*'
    r'"(read|ui|write|destructive|browser|security)"(?:,\s*"field")?,?\s*\]',
    re.MULTILINE,
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="destination CSV")
    parser.add_argument("playwright_results", type=Path, nargs="+", help="Playwright output roots")
    args = parser.parse_args()
    registry = (
        REGISTRY.read_text(encoding="utf-8")
        .split("export const workspaceCapabilities = {", 1)[1]
        .split("} as const satisfies", 1)[0]
    )
    definitions = CONTROL.findall(registry)
    if len(definitions) != len(re.findall(r'^\s*"[^"\n]+"\s*:', registry, re.MULTILINE)):
        parser.error("a registered control was not parsed")
    evidence: dict[str, set[str]] = defaultdict(set)
    for root in args.playwright_results:
        files = list(root.rglob("voice-controls.json"))
        if not files:
            parser.error(f"no passing browser observations in {root}")
        for path in files:
            for control in json.loads(path.read_text(encoding="utf-8")):
                evidence[control].add(path.parent.name)
    if unknown := evidence.keys() - {control for control, _, _ in definitions}:
        parser.error(f"unknown capability IDs in observations: {sorted(unknown)}")

    fields = (
        "capability_id",
        "area",
        "route",
        "operation",
        "named_command",
        "numbered_command",
        "parameters",
        "authority",
        "confirmation",
        "result",
        "passing_browser_evidence",
    )
    checked = total = 0
    with args.output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(fields)
        for control, label, risk in definitions:
            restricted = risk in {"browser", "security"}
            observed = bool(evidence.get(control))
            checked += int(observed and not restricted)
            total += int(not restricted)
            field = bool(re.search(rf'"{re.escape(control)}":\s*\[[^\]]*?"field"', registry))
            writer.writerow(
                (
                    control,
                    control.split(".")[0],
                    "/",
                    label,
                    "" if restricted else f"Set {label} to <value>" if field else f"Click {label}",
                    "" if restricted else "Show numbers, then choose the visible number",
                    "Valid visible field value" if field else "Visible control or selected record",
                    "Signed-in workspace and owner-scoped API where applicable",
                    "Explicit confirmation"
                    if risk in {"write", "destructive"}
                    else "Direct gesture"
                    if restricted
                    else "None",
                    "Direct voice-generated event in a passing journey"
                    if observed
                    else "Restricted to direct interaction"
                    if restricted
                    else "No direct passing evidence",
                    " | ".join(sorted(evidence[control])),
                )
            )
    print(f"{checked}/{total} eligible capabilities observed in passing Chromium journeys")


if __name__ == "__main__":
    main()
