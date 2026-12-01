from unittest.mock import MagicMock

import pytest
from ori_intelligence.providers.embedding import (
    EmbeddingProvider,
    GeminiEmbeddingProvider,
)


def test_gemini_embedding_provider_satisfies_protocol() -> None:
    provider = GeminiEmbeddingProvider(api_key="dummy-key")
    assert isinstance(provider, EmbeddingProvider)


def test_gemini_embedding_provider_empty_list() -> None:
    mock_client = MagicMock()
    provider = GeminiEmbeddingProvider(client=mock_client)
    result = provider.embed([])
    assert result == []
    mock_client.models.embed_content.assert_not_called()


def test_gemini_embedding_provider_calls_sdk_correctly() -> None:
    mock_client = MagicMock()
    mock_emb_1 = MagicMock()
    mock_emb_1.values = [0.1] * 1536
    mock_emb_2 = MagicMock()
    mock_emb_2.values = [0.2] * 1536

    mock_response = MagicMock()
    mock_response.embeddings = [mock_emb_1, mock_emb_2]
    mock_client.models.embed_content.return_value = mock_response

    provider = GeminiEmbeddingProvider(
        client=mock_client,
        model="gemini-embedding-2",
        dimension=1536,
    )

    texts = ["First document chunk", "Second document chunk"]
    results = provider.embed(texts)

    assert len(results) == 2
    assert len(results[0]) == 1536
    assert len(results[1]) == 1536
    assert results[0][0] == 0.1
    assert results[1][0] == 0.2

    mock_client.models.embed_content.assert_called_once()
    _, kwargs = mock_client.models.embed_content.call_args
    assert kwargs["model"] == "gemini-embedding-2"
    assert kwargs["contents"] == texts
    assert kwargs["config"].output_dimensionality == 1536


def test_gemini_embedding_provider_dimension_mismatch() -> None:
    mock_client = MagicMock()
    mock_emb = MagicMock()
    mock_emb.values = [0.1] * 768  # Wrong dimension

    mock_response = MagicMock()
    mock_response.embeddings = [mock_emb]
    mock_client.models.embed_content.return_value = mock_response

    provider = GeminiEmbeddingProvider(
        client=mock_client,
        model="gemini-embedding-2",
        dimension=1536,
    )

    with pytest.raises(ValueError, match="Expected embedding dimension 1536"):
        provider.embed(["Test text"])


def test_gemini_embedding_provider_missing_api_key() -> None:
    with pytest.raises(ValueError, match="API key must be provided"):
        GeminiEmbeddingProvider(api_key=None, client=None)


def test_gemini_embedding_provider_api_error() -> None:
    mock_client = MagicMock()
    mock_client.models.embed_content.side_effect = Exception("API quota exceeded")

    provider = GeminiEmbeddingProvider(client=mock_client)
    with pytest.raises(RuntimeError, match="Gemini embedding generation failed"):
        provider.embed(["Test"])
