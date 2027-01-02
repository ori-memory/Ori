"""Local Windows operations behind Friday's session and approval boundary."""

import json
import os
import re
import stat
import subprocess
import sys
from importlib import import_module
from itertools import islice
from pathlib import Path, PureWindowsPath
from threading import Event
from typing import Any

import psutil  # type: ignore[import-untyped]
from pypdf import PdfReader

from ori_api.friday_models import DesktopOperation, FileOperation

_READABLE = {".txt", ".md", ".csv", ".log", ".py", ".ts", ".tsx", ".json", ".pdf"}
_OPENABLE = _READABLE | {".docx", ".xlsx", ".pptx", ".png", ".jpg", ".jpeg"}
_EXECUTABLES = {
    "calculator": "calc.exe",
    "notepad": "notepad.exe",
    "explorer": "explorer.exe",
    "code": "Code.exe",
    "chrome": "chrome.exe",
    "edge": "msedge.exe",
    "terminal": "wt.exe",
}
_RESERVED = re.compile(r"(?i)^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)")
_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)


def configured_paths(raw: str) -> dict[str, Path]:
    try:
        values = json.loads(raw)
    except ValueError:
        return {}
    if not isinstance(values, dict):
        return {}
    return {
        alias: Path(path)
        for alias, path in values.items()
        if isinstance(alias, str)
        and re.fullmatch(r"[a-z0-9][a-z0-9 _-]{0,59}", alias)
        and isinstance(path, str)
        and re.match(r"^[a-zA-Z]:[/\\]", path)
    }


def _blocked_name(name: str) -> bool:
    return (
        name.startswith(".")
        or name.rstrip(" .") != name
        or any(char in '<>:"|?*' or ord(char) < 32 for char in name)
        or bool(_RESERVED.match(name))
        or Path(name).suffix.lower() in {".key", ".pem", ".p12", ".pfx", ".kdbx"}
    )


def checked_project_path(
    roots: dict[str, Path], project: str, relative: str = "", *, missing: bool = False
) -> Path:
    approved = roots.get(project)
    if approved is None:
        raise ValueError("Choose a configured project.")
    if approved.is_symlink() or getattr(approved.lstat(), "st_file_attributes", 0) & _REPARSE_POINT:
        raise ValueError("A project root must be a real directory.")
    root = approved.resolve(strict=True)
    if (
        root == root.parent
        or not root.is_dir()
        or (sys.platform == "win32" and not re.fullmatch(r"[a-zA-Z]:", root.drive))
    ):
        raise ValueError("Choose a local project directory.")
    parts = PureWindowsPath(relative)
    if parts.anchor or any(part == ".." or _blocked_name(part) for part in parts.parts):
        raise ValueError("Use a permitted path relative to the selected project.")
    current = root
    for index, component in enumerate(parts.parts):
        current /= component
        try:
            attributes = current.lstat()
        except FileNotFoundError:
            if missing and index == len(parts.parts) - 1:
                return current
            raise
        if (
            stat.S_ISLNK(attributes.st_mode)
            or getattr(attributes, "st_file_attributes", 0) & _REPARSE_POINT
            or (stat.S_ISREG(attributes.st_mode) and attributes.st_nlink > 1)
        ):
            raise ValueError("Linked files and directories are outside the companion boundary.")
    if not current.resolve(strict=True).is_relative_to(root):
        raise ValueError("The file is outside the selected project.")
    return current


def _read_file(path: Path) -> str:
    if not path.is_file() or path.suffix.lower() not in _READABLE:
        raise ValueError("Choose a supported text document or PDF.")
    if path.stat().st_size > 8_000_000:
        raise ValueError("Choose a document under 8 MB.")
    if path.suffix.lower() == ".pdf":
        try:
            with path.open("rb") as stream:
                pdf = PdfReader(stream)
                if pdf.is_encrypted:
                    raise ValueError("Open the encrypted PDF in your own application.")
                return "\n".join(
                    (page.extract_text() or "")[:8000] for page in islice(pdf.pages, 10)
                )[:8000]
        except (OSError, ValueError):
            raise
        except Exception as error:
            raise ValueError("The PDF could not be read.") from error
    with path.open(encoding="utf-8") as stream:
        return stream.read(8000)


def _project_entries(
    roots: dict[str, Path], project: str, base: Path, recursive: bool
) -> list[Path]:
    entries: list[Path] = []
    root = roots[project].resolve(strict=True)
    todo = [base]
    scanned = 0
    while todo and scanned < 300:
        directory = todo.pop()
        with os.scandir(directory) as iterator:
            for entry in islice(iterator, 300 - scanned):
                scanned += 1
                try:
                    path = checked_project_path(
                        roots, project, Path(entry.path).relative_to(root).as_posix()
                    )
                except (OSError, ValueError):
                    continue
                entries.append(path)
                if recursive and entry.is_dir(follow_symlinks=False):
                    todo.append(path)
    return entries


def run_file_operation(
    roots: dict[str, Path], request: FileOperation, cancel: Event | None = None
) -> dict[str, Any]:
    action = request.action
    source = checked_project_path(
        roots, request.project, request.path, missing=action in {"mkdir", "create_text"}
    )
    root = roots[request.project].resolve(strict=True)
    relative = source.relative_to(root).as_posix()
    if cancel is not None and cancel.is_set():
        raise InterruptedError("Friday stopped the operation.")
    if action in {"list", "find", "search_text", "organize_preview"}:
        entries = _project_entries(
            roots, request.project, source, action in {"find", "search_text"}
        )
        results: list[dict[str, Any]] = []
        query = request.text.casefold().strip()
        if action in {"find", "search_text"} and not query:
            raise ValueError("Enter a search phrase.")
        inspected = 0
        for path in entries:
            name = path.relative_to(root).as_posix()
            if action == "find" and (not path.is_file() or query not in path.name.casefold()):
                continue
            if action == "search_text":
                if path.suffix.lower() not in _READABLE or not path.is_file():
                    continue
                inspected += 1
                if inspected > 12:
                    break
                try:
                    if query not in _read_file(path).casefold():
                        continue
                except (OSError, ValueError):
                    continue
            if action == "organize_preview":
                if not path.is_file() or not path.suffix:
                    continue
                destination = source / path.suffix.removeprefix(".").lower() / path.name
                results.append(
                    {"path": name, "suggested_path": destination.relative_to(root).as_posix()}
                )
            else:
                results.append({"path": name, "directory": path.is_dir()})
            if len(results) >= 30:
                break
        return {"entries": results, "preview": action == "organize_preview"}
    if action == "read":
        return {"path": relative, "text": _read_file(source)}
    if action == "open":
        if not source.is_file() or source.suffix.lower() not in _OPENABLE:
            raise ValueError("Choose a supported document or image.")
        os.startfile(source, "open")
        return {"path": relative, "os_accepted": True}
    if action == "mkdir":
        source.mkdir()
        return {"directory": relative, "exists": source.is_dir()}
    if action == "create_text":
        if source.suffix.lower() not in {".txt", ".md", ".csv"}:
            raise ValueError("Choose a text, Markdown, or CSV filename.")
        with source.open("x", encoding="utf-8") as stream:
            stream.write(request.text)
        return {"created": relative, "bytes": source.stat().st_size}
    if not source.is_file() or source.suffix.lower() not in _OPENABLE:
        raise ValueError("Choose a supported file to change.")
    target = checked_project_path(roots, request.project, request.target, missing=True)
    if target.exists() or source.suffix.lower() != target.suffix.lower():
        raise ValueError("Choose an unused destination with the same extension.")
    if action == "rename" and target.parent != source.parent:
        raise ValueError("Use move to change the directory.")
    if action == "copy":
        if source.stat().st_size > 16_000_000:
            raise ValueError("Choose a file smaller than 16 MB.")
        with source.open("rb") as original, target.open("xb") as copy:
            try:
                while chunk := original.read(65536):
                    if cancel is not None and cancel.is_set():
                        raise InterruptedError("Friday stopped the copy.")
                    copy.write(chunk)
            except OSError:
                copy.close()
                target.unlink(missing_ok=True)
                raise
    elif sys.platform == "win32":
        source.rename(target)  # Windows rename fails if the destination exists.
    else:
        os.link(source, target)
        try:
            source.unlink()
        except OSError:
            target.unlink()
            raise
    return {
        "source": relative,
        "destination": target.relative_to(root).as_posix(),
        "bytes": target.stat().st_size,
    }


def discover_apps(configured: dict[str, Path]) -> dict[str, Path]:
    windows = Path(os.environ.get("SYSTEMROOT", r"C:\Windows"))
    program_files = [
        Path(path)
        for key in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")
        if (path := os.environ.get(key))
    ]
    candidates = {
        "calculator": [windows / "System32" / "calc.exe"],
        "notepad": [windows / "System32" / "notepad.exe"],
        "explorer": [windows / "explorer.exe"],
        "code": [
            base / prefix / "Microsoft VS Code" / "Code.exe"
            for base in program_files
            for prefix in ("", "Programs")
        ],
        "chrome": [
            base / "Google" / "Chrome" / "Application" / "chrome.exe" for base in program_files
        ],
        "edge": [
            base / "Microsoft" / "Edge" / "Application" / "msedge.exe" for base in program_files
        ],
        "terminal": [base / "Microsoft" / "WindowsApps" / "wt.exe" for base in program_files],
    }
    return {
        name: path
        for name, paths in candidates.items()
        for path in [
            next(
                (
                    entry
                    for entry in [configured.get(name), *paths]
                    if entry and entry.is_file() and entry.suffix.lower() == ".exe"
                ),
                None,
            )
        ]
        if path is not None
    }


def run_desktop_operation(
    roots: dict[str, Path], configured: dict[str, Path], request: DesktopOperation
) -> dict[str, Any]:
    if request.action == "system_status":
        battery = psutil.sensors_battery()
        memory = psutil.virtual_memory()
        return {
            "cpu_percent": psutil.cpu_percent(interval=0.1),
            "memory_percent": memory.percent,
            "battery_percent": battery.percent if battery else None,
            "plugged_in": battery.power_plugged if battery else None,
        }
    if request.action == "volume":
        com = import_module("comtypes")
        utilities = import_module("pycaw.pycaw").AudioUtilities
        com.CoInitialize()
        try:
            device = utilities.GetSpeakers()
            endpoint = device.EndpointVolume
            if request.volume is not None:
                endpoint.SetMasterVolumeLevelScalar(request.volume / 100, None)
            return {"volume_percent": round(endpoint.GetMasterVolumeLevelScalar() * 100)}
        finally:
            com.CoUninitialize()
    apps = discover_apps(configured)
    if request.action == "discover":
        return {"applications": sorted(apps)}
    if request.app is None or request.app not in apps:
        raise ValueError("That application was not discovered.")
    executable = apps[request.app]
    arguments = [str(executable)]
    if request.project:
        target = checked_project_path(roots, request.project, request.path)
        if request.app not in {"code", "explorer", "notepad"}:
            raise ValueError("That application does not take project arguments.")
        if request.app == "notepad" and (
            not target.is_file() or target.suffix.lower() not in _READABLE - {".pdf"}
        ):
            raise ValueError("Notepad requires a supported text file.")
        if target.is_file() and target.suffix.lower() not in _OPENABLE:
            raise ValueError("Choose a supported project file.")
        arguments.append(str(target))
    elif request.path:
        raise ValueError("Choose an approved project for the file.")
    process = subprocess.Popen(arguments, cwd=executable.parent, close_fds=True)  # noqa: SIM115
    try:
        code = process.wait(timeout=0.35)
    except subprocess.TimeoutExpired:
        return {"app": request.app, "pid": process.pid, "running": True}
    if code != 0:
        raise RuntimeError("Windows rejected the application launch.")
    return {"app": request.app, "os_accepted": True, "launcher_exit_code": code}
