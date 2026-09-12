from typing import Any, Protocol

from pydantic import BaseModel


class TextChunk(BaseModel):
    """Represents a single processed chunk of text."""

    ordinal: int
    text: str
    locator: dict[str, Any] | None = None


class Chunker(Protocol):
    """Protocol defining the text chunking interface."""

    def chunk(self, text: str) -> list[TextChunk]:
        """Split text into structured chunks."""
        ...


class FixedWordOverlapChunker:
    """Chunks text into windows of fixed word counts with a specified overlap."""

    def __init__(self, chunk_size: int = 900, overlap: int = 150):
        if chunk_size <= 0:
            raise ValueError("chunk_size must be positive")
        if overlap < 0 or overlap >= chunk_size:
            raise ValueError("overlap must be non-negative and less than chunk_size")

        self.chunk_size = chunk_size
        self.overlap = overlap

    def chunk(self, text: str) -> list[TextChunk]:
        if not text.strip():
            return []

        words = text.split(" ")
        num_words = len(words)
        chunks = []
        ordinal = 0

        start_idx = 0
        while start_idx < num_words:
            end_idx = min(start_idx + self.chunk_size, num_words)

            # Extract words for this chunk and join them
            chunk_words = words[start_idx:end_idx]
            chunk_text = " ".join(chunk_words).strip()

            if chunk_text:
                chunks.append(
                    TextChunk(
                        ordinal=ordinal,
                        text=chunk_text,
                        locator={"word_start": start_idx, "word_end": end_idx},
                    )
                )
                ordinal += 1

            # If we reached the end of the text, we are done
            if end_idx >= num_words:
                break

            # Move start index forward by chunk_size - overlap
            start_idx += self.chunk_size - self.overlap

            # Guard against infinite loops if overlap is misconfigured
            if self.chunk_size == self.overlap:
                break

        return chunks
