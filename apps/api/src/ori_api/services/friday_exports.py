"""Render approved structured content with local document writers."""

import base64
import csv
import re
from io import BytesIO, StringIO
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document
from openpyxl import Workbook  # type: ignore[import-untyped]
from ori_intelligence.gemini_tasks import InterviewGuide
from playwright.async_api import async_playwright
from pptx import Presentation
from pypdf import PdfReader
from reportlab.lib import colors  # type: ignore[import-untyped]
from reportlab.lib.styles import getSampleStyleSheet  # type: ignore[import-untyped]
from reportlab.platypus import (  # type: ignore[import-untyped]
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
)

from ori_api.friday_models import DownloadArtifact, ExportDocument


def render_interview_guide(
    guide: InterviewGuide, sources: list[dict[str, str]]
) -> tuple[DownloadArtifact, int]:
    title = "Kubernetes Interview Study Guide"
    styles = getSampleStyleSheet()
    styles["Heading2"].textColor = colors.HexColor("#17468B")
    styles["BodyText"].leading = 14
    story = [
        Paragraph(title, styles["Title"]),
        Paragraph(
            f"{len(guide.questions)} interview questions with references to Kubernetes docs.",
            styles["BodyText"],
        ),
    ]
    for number, item in enumerate(guide.questions, 1):
        citations = " ".join(f"[{source}]" for source in item.citations)
        answer = re.sub(r"\s*\[\d+(?:\s*,\s*\d+)*\]", "", item.answer).strip()
        story.append(
            KeepTogether(
                [
                    Paragraph(f"{number}. {escape(item.question.strip())}", styles["Heading2"]),
                    Paragraph(f"{escape(answer)} {citations}", styles["BodyText"]),
                ]
            )
        )
    references = [Paragraph("References", styles["Heading2"])]
    for number, source in enumerate(sources, 1):
        url = escape(source["url"], {'"': "&quot;"})
        references.append(
            Paragraph(
                f'[{number}] {escape(source["title"])}<br/><link href="{url}">{url}</link>',
                styles["BodyText"],
            )
        )
    story.append(KeepTogether(references))
    buffer = BytesIO()
    SimpleDocTemplate(buffer, title=title, author="Friday", topMargin=54, bottomMargin=54).build(
        story
    )
    reader = PdfReader(buffer)
    extracted = " ".join(" ".join(page.extract_text().split()) for page in reader.pages)
    if title not in extracted or any(source["url"] not in extracted for source in sources):
        raise ValueError("The generated PDF failed its text and citation checks.")
    return (
        DownloadArtifact(
            name="kubernetes-interview-study-guide.pdf",
            data=base64.b64encode(buffer.getvalue()).decode("ascii"),
        ),
        len(reader.pages),
    )


async def render_telugu_guide(
    guide: InterviewGuide, sources: list[dict[str, str]]
) -> tuple[DownloadArtifact, int]:
    questions = "".join(
        f"<section><h2>{number}. {escape(item.question)}</h2>"
        f"<p>{escape(item.answer)} {' '.join(f'[{citation}]' for citation in item.citations)}</p>"
        "</section>"
        for number, item in enumerate(guide.questions, 1)
    )
    references = "".join(
        f'<li><a href="{escape(source["url"], {chr(34): "&quot;"})}">'
        f"{escape(source['url'])}</a></li>"
        for source in sources
    )
    html = (
        '<!doctype html><html lang="te"><meta charset="utf-8">'
        '<meta http-equiv="Content-Security-Policy" '
        "content=\"default-src 'none'; style-src 'unsafe-inline'\">"
        "<title>Kubernetes Interview Study Guide</title><style>"
        "body{font-family:'Nirmala UI','Noto Sans Telugu',sans-serif;color:#182333;"
        "font-size:12pt;line-height:1.55}"
        "h2{font-size:15pt;color:#17468b}section{break-inside:avoid}"
        "a{color:#17468b;overflow-wrap:anywhere}</style>"
        "<h1>Kubernetes ఇంటర్వ్యూ అధ్యయన మార్గదర్శిని</h1>"
        f"{questions}<h2>మూలాలు</h2><ol>{references}</ol></html>"
    )
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            headless=True, channel="msedge" if edge.is_file() else "chromium"
        )
        try:
            page = await browser.new_page(java_script_enabled=False)
            await page.set_content(html)
            payload = await page.pdf(
                format="A4",
                margin={"top": "15mm", "right": "18mm", "bottom": "15mm", "left": "18mm"},
            )
        finally:
            await browser.close()
    pdf = PdfReader(BytesIO(payload))
    extracted = "".join(page.extract_text() for page in pdf.pages)
    if not re.search(r"[\u0C00-\u0C7F]{3}", extracted) or any(
        source["url"] not in extracted.replace("\n", "") for source in sources
    ):
        raise ValueError("The translated PDF failed its Telugu text and reference checks.")
    return DownloadArtifact(
        name="kubernetes-interview-study-guide-telugu.pdf",
        data=base64.b64encode(payload).decode("ascii"),
    ), len(pdf.pages)


def render_document(request: ExportDocument) -> DownloadArtifact:
    buffer = BytesIO()
    paragraphs = [*request.paragraphs, *[" | ".join(row) for row in request.rows]]
    if request.format in {"md", "csv"}:
        encoded_text = StringIO(newline="")
        if request.format == "md":
            encoded_text.write(f"# {request.title}\n\n" + "\n\n".join(paragraphs) + "\n")
        else:
            writer = csv.writer(encoded_text)
            for row in [[request.title], *[[line] for line in request.paragraphs], *request.rows]:
                writer.writerow(
                    [
                        "'" + cell if cell.lstrip().startswith(("=", "+", "-", "@")) else cell
                        for cell in row
                    ]
                )
        buffer.write(encoded_text.getvalue().encode("utf-8"))
    elif request.format == "pdf":
        styles = getSampleStyleSheet()
        story = [Paragraph(escape(request.title), styles["Title"])]
        story.extend(Paragraph(escape(line), styles["BodyText"]) for line in paragraphs)
        SimpleDocTemplate(buffer, title=request.title).build(story)
    elif request.format == "docx":
        document = Document()
        document.add_heading(request.title, 0)
        for paragraph in paragraphs:
            document.add_paragraph(paragraph)
        document.save(buffer)
    elif request.format == "xlsx":
        workbook = Workbook()
        sheet = workbook.active
        assert sheet is not None
        sheet.append([request.title])
        for row in [*[[text] for text in request.paragraphs], *request.rows]:
            sheet.append(row)
        for row_cells in sheet.iter_rows():
            for cell in row_cells:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
        workbook.save(buffer)
    else:
        deck = Presentation()
        for index, text in enumerate(paragraphs or [""]):
            slide = deck.slides.add_slide(deck.slide_layouts[1])
            if slide.shapes.title is not None:
                slide.shapes.title.text = (
                    request.title if index == 0 else f"{request.title} ({index + 1})"
                )
            slide.placeholders[1].text = text
        deck.save(buffer)
    return DownloadArtifact(
        name=f"friday-document.{request.format}",
        data=base64.b64encode(buffer.getvalue()).decode("ascii"),
    )
