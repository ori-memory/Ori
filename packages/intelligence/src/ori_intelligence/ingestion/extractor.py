import io
import os
from typing import Protocol

from google import genai
from google.genai import types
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

        primary_model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
        fallback_model = os.environ.get("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")
        models_to_try = [primary_model]
        if fallback_model and fallback_model != primary_model:
            models_to_try.append(fallback_model)

        for model_name in models_to_try:
            try:
                response = self.client.models.generate_content(
                    model=model_name,
                    contents=[
                        types.Part.from_bytes(
                            data=content,
                            mime_type=mime_type,
                        ),
                        (
                            "You are a document transcription assistant. "
                            "Extract all textual content from the attached document, "
                            "including tables, diagrams, charts, schemas, and handwritten text. "
                            "Convert all visual layouts and structural elements into clear "
                            "Markdown/text. Do not summarize—provide a complete, "
                            "faithful transcription."
                        ),
                    ],
                )
                if response.text:
                    return str(response.text)
            except Exception:
                # Try fallback model or local extractor
                continue

        if filename.lower().endswith(".pdf"):
            return PDFExtractor().extract(filename, content)
        return TextExtractor().extract(filename, content)


def get_extractor(filename: str, api_key: str | None = None) -> DocumentExtractor:
    """Factory to get the appropriate extractor based on environment and file type."""
    ext = os.path.splitext(filename.lower())[1]

    # Plain text and markdown files do not need LLM calls
    if ext in {".txt", ".md"}:
        return TextExtractor()

    # For PDFs, if Gemini API Key is available, use Gemini with fallback
    has_gemini = api_key or os.environ.get("GEMINI_API_KEY")
    if has_gemini and ext == ".pdf":
        try:
            return GeminiDocumentExtractor(api_key=api_key)
        except Exception:
            pass

    if ext == ".pdf":
        return PDFExtractor()
    return TextExtractor()
