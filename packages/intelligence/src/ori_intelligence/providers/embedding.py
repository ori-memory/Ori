import hashlib
import random
from typing import Any, Protocol, runtime_checkable

try:
    from google import genai  # type: ignore[import-untyped]
    from google.genai import types  # type: ignore[import-untyped]

    HAS_GENAI = True
except ImportError:
    HAS_GENAI = False


@runtime_checkable
class EmbeddingProvider(Protocol):
    """Protocol defining the embedding provider interface."""

    def embed(self, texts: list[str]) -> list[list[float]]:
        """Generate float vector embeddings for the given list of texts."""
        ...


class FakeEmbeddingProvider:
    """Generates deterministic mock embeddings for offline testing."""

    def __init__(self, dimension: int = 1536):
        self.dimension = dimension

    def embed(self, texts: list[str]) -> list[list[float]]:
        results = []
        for text in texts:
            # Deterministically seed a random number generator using the text hash
            hasher = hashlib.sha256(text.encode("utf-8"))
            seed = int(hasher.hexdigest(), 16) % (2**32)

            rng = random.Random(seed)
            # Generate a normalized float vector of the given dimension
            vec = [rng.uniform(-1.0, 1.0) for _ in range(self.dimension)]

            # L2 Normalize the vector so cosine similarity aligns nicely
            sq_sum = sum(x**2 for x in vec)
            magnitude = sq_sum**0.5 if sq_sum > 0 else 1.0
            normalized_vec = [x / magnitude for x in vec]

            results.append(normalized_vec)
        return results


class GeminiEmbeddingProvider:
    """Generates real semantic embeddings using Google Gemini API."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str = "gemini-embedding-2",
        dimension: int = 1536,
        client: Any | None = None,
    ):
        if not HAS_GENAI:
            raise ImportError(
                "google-genai is not installed. Please run `make setup` or install it."
            )
        self.model = model
        self.dimension = dimension
        if client is not None:
            self.client = client
        else:
            if not api_key:
                raise ValueError("API key must be provided for GeminiEmbeddingProvider.")
            self.client = genai.Client(api_key=api_key)

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []

        results: list[list[float]] = []
        batch_size = 100
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            try:
                response = self.client.models.embed_content(
                    model=self.model,
                    contents=batch,
                    config=types.EmbedContentConfig(output_dimensionality=self.dimension),
                )
            except Exception as exc:
                raise RuntimeError(
                    f"Gemini embedding generation failed for model '{self.model}': {exc}"
                ) from exc

            if not response or not getattr(response, "embeddings", None):
                raise RuntimeError("Gemini embedding API returned empty or invalid response.")

            for embedding_obj in response.embeddings:
                values = getattr(embedding_obj, "values", None)
                if values is None or len(values) != self.dimension:
                    actual_dim = len(values) if values is not None else 0
                    raise ValueError(
                        f"Expected embedding dimension {self.dimension}, got {actual_dim} "
                        f"from Gemini model {self.model}"
                    )
                results.append(list(values))

        if len(results) != len(texts):
            raise RuntimeError(
                f"Expected {len(texts)} embeddings, but received {len(results)} from Gemini API."
            )

        return results

