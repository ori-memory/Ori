from uuid import uuid4

from ori_intelligence.gemini import parse_citations
from ori_intelligence.models import ContextItem


def test_parse_citations_maps_1_based_doc_markers() -> None:
    doc_id_a = uuid4()
    chunk_id_a = uuid4()
    doc_id_b = uuid4()
    chunk_id_b = uuid4()

    context_items = [
        ContextItem(
            source_id=str(doc_id_a),
            document_id=doc_id_a,
            chunk_id=chunk_id_a,
            text="Chunk A text",
            title="docA.pdf",
        ),
        ContextItem(
            source_id=str(doc_id_b),
            document_id=doc_id_b,
            chunk_id=chunk_id_b,
            text="Chunk B text",
            title="docB.pdf",
        ),
    ]

    raw_text = "Here is a fact from doc B [DOC-2]. Another statement from doc A [DOC-1]."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "Here is a fact from doc B. Another statement from doc A."
    assert len(citations) == 2

    # DOC-2 maps to chunk B (index 1)
    assert citations[0].document_id == doc_id_b
    assert citations[0].chunk_id == chunk_id_b
    assert citations[0].source_id == doc_id_b
    assert citations[0].start is None
    assert citations[0].end is None

    # DOC-1 maps to chunk A (index 0)
    assert citations[1].document_id == doc_id_a
    assert citations[1].chunk_id == chunk_id_a
    assert citations[1].source_id == doc_id_a
    assert citations[1].start is None
    assert citations[1].end is None


def test_parse_citations_repeated_citations() -> None:
    doc_id = uuid4()
    chunk_id = uuid4()
    context_items = [
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_id,
            text="Chunk text",
            title="doc.pdf",
        )
    ]

    raw_text = "Statement one [DOC-1]. And statement two also grounded [DOC-1]."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "Statement one. And statement two also grounded."
    assert len(citations) == 2
    assert citations[0].chunk_id == chunk_id
    assert citations[1].chunk_id == chunk_id


def test_parse_citations_handles_no_citations() -> None:
    raw_text = "No document references in this answer."
    clean_text, citations = parse_citations(raw_text, [])
    assert clean_text == raw_text
    assert len(citations) == 0


def test_parse_citations_ignores_out_of_range_index() -> None:
    doc_id = uuid4()
    chunk_id = uuid4()
    context_items = [
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_id,
            text="Chunk text",
            title="doc.pdf",
        )
    ]
    raw_text = "This cites valid chunk [DOC-1] and invalid index [DOC-99]."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "This cites valid chunk and invalid index."
    assert len(citations) == 1
    assert citations[0].chunk_id == chunk_id
    assert citations[0].document_id == doc_id


def test_parse_citations_supports_0_based_fallback() -> None:
    doc_id = uuid4()
    chunk_id = uuid4()
    context_items = [
        ContextItem(
            source_id=str(doc_id),
            document_id=doc_id,
            chunk_id=chunk_id,
            text="Chunk text",
            title="doc.pdf",
        )
    ]
    raw_text = "This cites chunk index 0 [DOC-0]."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "This cites chunk index 0."
    assert len(citations) == 1
    assert citations[0].chunk_id == chunk_id
