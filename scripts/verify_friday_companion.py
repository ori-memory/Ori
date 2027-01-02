"""Run a Friday demonstration with synthetic data and no cloud calls."""

import argparse
import base64
import json
from pathlib import Path
from time import perf_counter
from zipfile import ZipFile

from ori_api.friday_models import DesktopOperation, ExportDocument, FileOperation
from ori_api.services.friday_companion import (
    discover_apps,
    run_desktop_operation,
    run_file_operation,
)
from ori_api.services.friday_exports import render_document
from pypdf import PdfReader


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--launch-notepad", action="store_true")
    args = parser.parse_args()
    directory = args.output.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    roots = {"demo": directory}
    evidence = "Review how Kubernetes schedules pods and restarts failed containers."
    started = perf_counter()
    run_file_operation(
        roots,
        FileOperation(
            kind="file",
            action="create_text",
            project="demo",
            path="study-notes.txt",
            text=evidence,
        ),
    )
    read = run_file_operation(
        roots, FileOperation(kind="file", action="read", project="demo", path="study-notes.txt")
    )
    assert read["text"] == evidence
    exported = []
    containers = {
        "docx": "word/document.xml",
        "xlsx": "xl/worksheets/sheet1.xml",
        "pptx": "ppt/slides/slide1.xml",
    }
    for extension in ("pdf", "docx", "xlsx", "pptx", "md", "csv"):
        document = ExportDocument.model_validate(
            {
                "format": extension,
                "title": "Kubernetes practice plan",
                "paragraphs": [evidence, "Check your understanding with a short walkthrough."],
                "rows": [["Topic", "Practice exercise"], ["Pods", "Trace one scheduling decision"]],
            }
        )
        download = render_document(document)
        path = directory / download.name
        with path.open("xb") as output:
            output.write(base64.b64decode(download.data))
        if extension == "pdf":
            assert "Kubernetes" in PdfReader(path).pages[0].extract_text()
        elif extension in containers:
            with ZipFile(path) as archive:
                assert b"Kubernetes" in archive.read(containers[extension])
        else:
            assert evidence in path.read_text(encoding="utf-8")
        exported.append({"name": path.name, "bytes": path.stat().st_size})
    elapsed = round((perf_counter() - started) * 1000)
    status = run_desktop_operation(
        roots, {}, DesktopOperation(kind="desktop", action="system_status")
    )
    launch = None
    if args.launch_notepad:
        launch = run_desktop_operation(
            roots,
            {},
            DesktopOperation(
                kind="desktop",
                action="launch",
                app="notepad",
                project="demo",
                path="study-notes.txt",
            ),
        )
    print(
        json.dumps(
            {
                "read_verified": True,
                "generated": exported,
                "file_and_export_ms": elapsed,
                "discovered_applications": sorted(discover_apps({})),
                "system_status": status,
                "notepad": launch,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
