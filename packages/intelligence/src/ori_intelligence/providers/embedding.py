import hashlib
import random
from typing import Protocol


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
