"""Approved source inspection and a fixed project verification recipe."""

import ast
import difflib
import os
import re
import subprocess
import sys
from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryFile
from threading import Event
from time import monotonic
from typing import Any

import psutil  # type: ignore[import-untyped]

from ori_api.friday_models import FileOperation, ProjectOperation
from ori_api.services.friday_companion import checked_project_path, run_file_operation

_SOURCE = {".py", ".js", ".jsx", ".ts", ".tsx", ".css", ".html", ".md", ".toml", ".yaml", ".yml"}
_TEST_RESULT = re.compile(r"^=+ .*?\b(?:passed|failed|errors?|skipped|deselected)\b.*? in \d", re.M)


def _bounded_tests(root: Path, cancelled: Event) -> dict[str, Any]:
    checked_project_path({"tests": root}, "tests", "tests")
    environment = {
        name: value
        for name in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP", "PATH")
        if (value := os.environ.get(name))
    }
    environment.update({"PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1", "PYTHONUTF8": "1"})
    with TemporaryFile() as output:
        child = subprocess.Popen(
            [sys.executable, "-I", "-m", "pytest", "-q", "--maxfail=1", "tests"],
            cwd=root,
            env=environment,
            stdin=subprocess.DEVNULL,
            stdout=output,
            stderr=subprocess.STDOUT,
            shell=False,
            close_fds=True,
            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
        )
        deadline = monotonic() + 12
        try:
            while child.poll() is None:
                if cancelled.wait(0.1) or monotonic() >= deadline:
                    raise TimeoutError("The approved test recipe stopped before completion.")
        finally:
            if child.poll() is None:
                try:
                    worker = psutil.Process(child.pid)
                    for descendant in reversed(worker.children(recursive=True)):
                        with suppress(psutil.NoSuchProcess):
                            descendant.kill()
                except psutil.NoSuchProcess:
                    pass
                child.kill()
                child.wait(timeout=3)
        output.seek(max(0, output.tell() - 6000))
        summary = output.read().decode("utf-8", errors="replace")
    result = _TEST_RESULT.search(summary)
    if result is None:
        result = re.search(r"^\d+ .*(?:passed|failed|error|skipped).*? in \d[^\n]*$", summary, re.M)
    return {
        "recipe": "python -I -m pytest -q --maxfail=1 tests",
        "exit_code": child.returncode,
        "passed": child.returncode == 0,
        "summary": result.group(0)[:250] if result else "No pytest summary was produced.",
    }


def run_project_operation(
    roots: dict[str, Path], test_projects: set[str], operation: ProjectOperation, cancelled: Event
) -> dict[str, Any]:
    root = checked_project_path(roots, operation.project)
    if operation.action == "inspect":
        return run_file_operation(
            roots, FileOperation(kind="file", action="list", project=operation.project)
        )
    if operation.action == "run_tests":
        if operation.project not in test_projects or operation.path:
            raise ValueError("Only projects enabled for the fixed test recipe can run tests.")
        return _bounded_tests(root, cancelled)
    path = checked_project_path(roots, operation.project, operation.path)
    if not path.is_file() or path.suffix.lower() not in _SOURCE or path.stat().st_size > 120_000:
        raise ValueError("Choose a supported project source file under 120 KB.")
    with path.open(encoding="utf-8") as stream:
        text = stream.read(120_001)
    if operation.action == "read":
        return {"path": operation.path, "source": text[:8000], "truncated": len(text) > 8000}
    if operation.action == "check_syntax":
        if path.suffix.lower() != ".py":
            raise ValueError("The syntax check supports Python source.")
        try:
            ast.parse(text)
        except SyntaxError as error:
            return {
                "path": operation.path,
                "valid": False,
                "line": error.lineno,
                "issue": error.msg,
            }
        return {"path": operation.path, "valid": True}
    if not operation.original or text.count(operation.original) != 1:
        raise ValueError("The proposed source change does not match one current excerpt.")
    revised = text.replace(operation.original, operation.replacement, 1)
    patch = "".join(
        difflib.unified_diff(
            text.splitlines(keepends=True),
            revised.splitlines(keepends=True),
            fromfile=operation.path,
            tofile=operation.path,
            n=2,
        )
    )
    return {"path": operation.path, "diff": patch[:7500], "applied": False}
