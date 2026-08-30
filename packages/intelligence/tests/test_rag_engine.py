from uuid import uuid4
import pytest
from ori_intelligence.models import ContextItem, Citation
from ori_intelligence.gemini import parse_citations


def test_parse_citations_extracts_and_cleans_correctly() -> None:
    doc_id_0 = uuid4()
    doc_id_1 = uuid4()
    context_items = [
        ContextItem(source_id=str(doc_id_0), text="Chunk 0 text", title="doc1.pdf"),
        ContextItem(source_id=str(doc_id_1), text="Chunk 1 text", title="doc2.pdf"),
    ]

    raw_text = "Here is a fact from document one [DOC-0]. Here is another from document two [DOC-1]."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "Here is a fact from document one. Here is another from document two."
    assert len(citations) == 2

    # First citation: should span the first sentence
    # "Here is a fact from document one." starts at 0, length is 32.
    assert citations[0].source_id == doc_id_0
    assert citations[0].start == 0
    assert citations[0].end == 32

    # Second citation: should span the second sentence
    # "Here is another from document two." starts at 34, length is 33 (34 to 67)
    assert citations[1].source_id == doc_id_1
    assert citations[1].start == 34
    assert citations[1].end == 67


def test_parse_citations_handles_no_citations() -> None:
    raw_text = "No document references in this answer."
    clean_text, citations = parse_citations(raw_text, [])
    assert clean_text == raw_text
    assert len(citations) == 0


def test_parse_citations_ignores_invalid_index() -> None:
    doc_id = uuid4()
    context_items = [
        ContextItem(source_id=str(doc_id), text="Chunk text", title="doc.pdf")
    ]
    raw_text = "This cites chunk index 0 [DOC-0] and invalid index 5 [DOC-5]."
    clean_text, citations = parse_citations(raw_text, context_items)

    assert clean_text == "This cites chunk index 0 and invalid index 5."
    assert len(citations) == 1
    assert citations[0].source_id == doc_id
