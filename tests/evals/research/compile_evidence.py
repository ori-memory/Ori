"""Assemble research observations and flat metrics without inferring unrun results."""

import argparse
import csv
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from xml.etree import ElementTree

HERE = Path(__file__).resolve().parent


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write_json(path, value):
    with path.open("x", encoding="utf-8") as out:
        out.write(json.dumps(value, indent=2) + "\n")


def scrub_machine_paths(report):
    value = report
    for location, label in ((Path.cwd(), "__REPOSITORY__"), (Path.home(), "__USER_HOME__")):
        variants = {str(location), location.as_posix()}
        variants.update(part.replace("\\", "\\\\") for part in list(variants))
        for part in sorted(variants, key=len, reverse=True):
            value = re.sub(re.escape(part), label, value, flags=re.IGNORECASE)
    return value


def summarize_tests(directory):
    executions = {}
    for file in sorted(directory.glob("suite-*.json")):
        for row in read_json(file):
            key = "web-first" if file.stem == "suite-web-first" else row["name"]
            executions[key] = row
    for key, row in executions.items():
        xml = directory / f"{key}.junit.xml"
        if xml.exists():
            root = ElementTree.parse(xml).getroot()
            cases = list(root.iter("testcase"))
            counts = dict.fromkeys(["passed", "failed", "errors", "skipped"], 0)
            details = []
            for case in cases:
                status = next(
                    (
                        name
                        for tag, name in (
                            ("failure", "failed"),
                            ("error", "errors"),
                            ("skipped", "skipped"),
                        )
                        if case.find(tag) is not None
                    ),
                    "passed",
                )
                counts[status] += 1
                details.append(
                    {
                        "class": case.get("classname"),
                        "name": case.get("name"),
                        "status": status,
                        "seconds": float(case.get("time", "0")),
                    }
                )
            row.update(counts=counts, test_cases=details)
        if key == "web-first" and row["exit_code"] != 0:
            log = (directory / "web-first.log").read_text(encoding="utf-8-sig")
            worker_errors = log.count("Failed to start forks worker for test files")
            if worker_errors:
                row["harness_errors"] = worker_errors
                row["failure_reason"] = "Vitest workers timed out during startup."
        if key in {"browser", "browser-oidc"} and (directory / f"{key}.json").exists():
            stats = read_json(directory / f"{key}.json")["stats"]
            row.update(
                counts={
                    "passed": stats["expected"],
                    "failed": stats["unexpected"],
                    "skipped": stats["skipped"],
                    "flaky": stats["flaky"],
                },
                reporter_duration_ms=stats["duration"],
            )
    return executions


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--directory", type=Path, required=True)
    cli.add_argument("--snapshot-scripts", action="store_true")
    args = cli.parse_args()
    dest = args.directory.resolve()
    repo = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip())
    if dest.is_relative_to(repo.resolve()):
        cli.error("Choose an evidence directory outside the ORI checkout.")
    if not (dest / "runs").is_dir():
        cli.error("The suite and benchmark output directory must already exist.")
    output_names = ["raw_results.json", "benchmark_queries.json", "metrics.csv"]
    if args.snapshot_scripts:
        output_names.append("scripts")
    if any((dest / name).exists() for name in output_names):
        cli.error("Choose a fresh evidence directory to preserve existing results.")
    app = read_json(dest / "runs/application.json")
    retrieval = read_json(dest / "retrieval_raw.json")
    security = read_json(dest / "runs/security.json")
    tests = summarize_tests(dest / "runs")
    git = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    branch = subprocess.check_output(["git", "branch", "--show-current"], text=True).strip()
    application_paths = ["apps", "db", "packages"]
    source_changes = subprocess.check_output(
        ["git", "status", "--porcelain=v1", "--untracked-files=all", "--", *application_paths],
        text=True,
    ).splitlines()
    source_diff = subprocess.check_output(
        ["git", "diff", "--binary", "HEAD", "--", *application_paths]
    )
    live_app = app["model_mode"] == "live_gemini"
    write_json(
        dest / "raw_results.json",
        {
            "repository": {
                "source_commit": git,
                "branch": branch,
                "application_worktree_changes": source_changes,
                "tracked_application_diff_sha256": hashlib.sha256(source_diff).hexdigest(),
            },
            "retrieval": retrieval,
            "application": app,
            "security": security,
            "test_runs": tests,
            "external_experiments": {
                "live_intent": "attempted" if live_app else "unmeasured",
                "live_grounding": "requires_adjudication" if live_app else "unmeasured",
                "live_retrieval": "measured" if retrieval["provider"] == "gemini" else "unmeasured",
                "live_prompt_injection": security["document_prompt_boundary"][
                    "live_prompt_injection_resistance"
                ]["status"],
                "live_identity": "unmeasured",
            },
        },
    )
    names = ("retrieval_benchmark.json", "application_cases.json")
    write_json(
        dest / "benchmark_queries.json",
        {
            "fixtures": {name: read_json(HERE / name) for name in names},
            "sha256": {
                name: hashlib.sha256((HERE / name).read_bytes()).hexdigest() for name in names
            },
        },
    )
    rows = []

    def add(experiment, mode, condition, metrics):
        for key, value in metrics.items():
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                rows.append((experiment, mode, condition, key, value, "measured"))
            elif value is None:
                rows.append((experiment, mode, condition, key, "", "unmeasured"))

    for method, stats in retrieval["summary"].items():
        add("retrieval", method, retrieval["provider"], stats)
    for method, stats in app["operation_summary"].items():
        add("application", method, app["operation_mode"], stats)
    add("intent", "classifier", app["model_mode"], app["intent_summary"])
    for mode, stats in app["grounding_summary"].items():
        add("grounding", mode, app["model_mode"], stats)
        add(
            "grounding",
            mode,
            "live_gemini",
            dict.fromkeys(
                ["citation_precision"]
                if live_app
                else [
                    "citation_resolution_accuracy",
                    "citation_precision",
                    "unsupported_answer_rate",
                    "correct_abstention_rate",
                ]
            ),
        )
    if not live_app:
        add(
            "intent",
            "classifier",
            "live_gemini",
            dict.fromkeys(
                [
                    "accuracy",
                    "macro_precision",
                    "macro_recall",
                    "macro_f1",
                    "schema_validation_success",
                ]
            ),
        )
    for category, cases in security["regressions"].items():
        add(
            "security",
            category,
            "native_regressions",
            {
                "selected": len(cases),
                "passed": sum(case["status"] == "passed" for case in cases),
            },
        )
    for name, row in tests.items():
        add(
            "tests",
            name,
            "native_windows",
            {
                **row.get("counts", {}),
                **({"harness_errors": row["harness_errors"]} if "harness_errors" in row else {}),
                "wall_seconds": row["wall_seconds"],
                "exit_code": row["exit_code"],
            },
        )
    with (dest / "metrics.csv").open("x", newline="", encoding="utf-8") as out:
        writer = csv.writer(out)
        writer.writerow(["experiment", "mode", "condition", "metric", "value", "status"])
        writer.writerows(rows)
    if args.snapshot_scripts:
        snapshot = dest / "scripts"
        snapshot.mkdir()
        for file in HERE.iterdir():
            if (
                file.suffix in (".py", ".ps1", ".json")
                and file.is_file()
                and (snapshot / file.name).resolve() != file.resolve()
            ):
                shutil.copy2(file, snapshot / file.name)
    for file in [dest / "raw_results.json", *sorted((dest / "runs").iterdir())]:
        if file.suffix not in (".json", ".xml", ".log"):
            continue
        original = file.read_text(encoding="utf-8-sig")
        clean = scrub_machine_paths(original)
        if clean != original:
            file.write_text(clean, encoding="utf-8")


if __name__ == "__main__":
    main()
