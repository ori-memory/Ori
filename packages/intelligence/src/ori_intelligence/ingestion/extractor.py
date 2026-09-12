import io
import os
from typing import Protocol

from google import genai  # type: ignore[import-untyped]
from google.genai import types  # type: ignore[import-untyped]
from pypdf import PdfReader


class DocumentExtractor(Protocol):
    """Protocol defining the document extraction interface."""

    def extract(self, filename: str, content: bytes) -> str:
        """Extract text from the given document file contents."""
        ...


class TextExtractor:
    """Extracts raw text from plain text files."""

    def extract(self, filename: str, content: bytes) -> str:
        try:
            return content.decode("utf-8")
        except UnicodeDecodeError:
            return content.decode("latin-1")


class PDFExtractor:
    """Extracts text from PDF files using pypdf (fallback text-only)."""

    def extract(self, filename: str, content: bytes) -> str:
        pdf_file = io.BytesIO(content)
        reader = PdfReader(pdf_file)
        text_parts = []
        for page in reader.pages:
            page_text = page.extract_text()
            if page_text:
                text_parts.append(page_text)
        return "\n".join(text_parts)


class GeminiDocumentExtractor:
    """Extracts structural text and runs OCR on images using gemini-2.5-flash."""

    def __init__(self, api_key: str | None = None):
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY")
        if not self.api_key:
            raise ValueError(
                "GEMINI_API_KEY environment variable or argument must be set for Gemini extraction."
            )
        self.client = genai.Client(api_key=self.api_key)

    def extract(self, filename: str, content: bytes) -> str:
        mime_type = "application/pdf" if filename.lower().endswith(".pdf") else "text/plain"

        response = self.client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                types.Part.from_bytes(
                    data=content,
                    mime_type=mime_type,
                ),
                (
                    "You are a document transcription assistant. Extract all textual content from "
                    "the attached document, including tables, diagrams, charts, schemas, and "
                    "handwritten text. Convert all visual layouts and structural elements into "
                    "clear Markdown/text. Do not summarize—provide a complete, "
                    "faithful transcription."
                ),
            ],
        )
        return response.text or ""


def get_extractor(filename: str, api_key: str | None = None) -> DocumentExtractor:
    """Factory to get the appropriate extractor based on environment and file type."""
    ext = os.path.splitext(filename.lower())[1]

    # If Gemini API Key is available, use Gemini for high-fidelity extraction
    has_gemini = api_key or os.environ.get("GEMINI_API_KEY")
    if has_gemini:
        try:
            return GeminiDocumentExtractor(api_key=api_key)
        except Exception:
            # Fallback to local extractors if Gemini client setup fails
            pass

    # Fallback/Default local extractors
    if ext == ".pdf":
        return PDFExtractor()
    return TextExtractor()
