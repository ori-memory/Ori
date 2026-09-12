from ori_intelligence.ingestion.chunker import FixedWordOverlapChunker
from ori_intelligence.ingestion.cleaner import TextCleaner
from ori_intelligence.providers.embedding import FakeEmbeddingProvider


def test_text_cleaner_collapses_whitespace() -> None:
    cleaner = TextCleaner()
    raw = "  Hello \t world!   \n\n\n  New \r\n line.  "
    cleaned = cleaner.clean(raw)
    assert cleaned == "Hello world!\n\nNew\nline."


def test_text_cleaner_removes_non_printables() -> None:
    cleaner = TextCleaner()
    raw = "Hello\x00World\x0b!"
    cleaned = cleaner.clean(raw)
    assert cleaned == "HelloWorld!"


def test_word_overlap_chunker() -> None:
    chunker = FixedWordOverlapChunker(chunk_size=5, overlap=2)
    # 10 words
    text = "one two three four five six seven eight nine ten"
    chunks = chunker.chunk(text)

    # Expected chunk boundaries:
    # Chunk 0: "one two three four five" (words 0-5)
    # Chunk 1: "four five six seven eight" (words 3-8, start index moves by size-overlap = 3)
    # Chunk 2: "seven eight nine ten" (words 6-10)
    assert len(chunks) == 3
    assert chunks[0].text == "one two three four five"
    assert chunks[0].ordinal == 0
    assert chunks[0].locator == {"word_start": 0, "word_end": 5}

    assert chunks[1].text == "four five six seven eight"
    assert chunks[1].ordinal == 1
    assert chunks[1].locator == {"word_start": 3, "word_end": 8}

    assert chunks[2].text == "seven eight nine ten"
    assert chunks[2].ordinal == 2
    assert chunks[2].locator == {"word_start": 6, "word_end": 10}


def test_fake_embedding_provider_is_deterministic_and_normalized() -> None:
    provider = FakeEmbeddingProvider(dimension=1536)
    text1 = "sample text chunk for testing embeddings"
    text2 = "another completely different text chunk"

    # Embed twice to verify determinism
    emb1_first = provider.embed([text1])[0]
    emb1_second = provider.embed([text1])[0]
    emb2 = provider.embed([text2])[0]

    assert len(emb1_first) == 1536
    assert len(emb2) == 1536

    # Verify same text yields exact same float array
    assert emb1_first == emb1_second
    # Verify different text yields different float array
    assert emb1_first != emb2

    # Verify L2 normalization (magnitude should be 1.0)
    magnitude = sum(x**2 for x in emb1_first) ** 0.5
    assert abs(magnitude - 1.0) < 1e-6
