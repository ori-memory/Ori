from ori_intelligence.providers.embedding import (
    EmbeddingProvider,
    FakeEmbeddingProvider,
    GeminiEmbeddingProvider,
)

from ori_api.config import Settings, get_settings


def get_embedding_provider(settings: Settings | None = None) -> EmbeddingProvider:
    """Centralized factory resolving the configured embedding provider.

    Document ingestion and query retrieval obtain their provider through this factory.
    Tests and offline environments safely inject FakeEmbeddingProvider.
    """
    resolved_settings = settings or get_settings()

    if resolved_settings.env == "test" or resolved_settings.embedding_provider == "fake":
        return FakeEmbeddingProvider(dimension=resolved_settings.embedding_dimension)

    if resolved_settings.embedding_provider == "gemini":
        if not resolved_settings.gemini_api_key:
            raise ValueError(
                "GEMINI_API_KEY must be configured when EMBEDDING_PROVIDER is 'gemini'."
            )
        return GeminiEmbeddingProvider(
            api_key=resolved_settings.gemini_api_key.get_secret_value(),
            model=resolved_settings.embedding_model,
            dimension=resolved_settings.embedding_dimension,
        )

    raise ValueError(f"Unsupported embedding provider '{resolved_settings.embedding_provider}'.")
