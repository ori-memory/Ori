"""CLI script to safely re-index existing document chunks with the configured embedding provider."""

import argparse
import logging
import sys
from uuid import UUID

from ori_api.config import get_settings
from ori_api.database import SessionLocal
from ori_api.services.document import reindex_all_documents, reindex_document
from ori_api.services.embedding import get_embedding_provider

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("reindex")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Re-index document chunks with the configured embedding provider."
    )
    parser.add_argument(
        "--document-id",
        type=str,
        default=None,
        help="Optional specific document UUID to re-index. If omitted, re-indexes all documents.",
    )
    args = parser.parse_args()

    settings = get_settings()
    logger.info(
        f"Starting re-index with provider='{settings.embedding_provider}', "
        f"model='{settings.embedding_model}', dimension={settings.embedding_dimension}"
    )

    try:
        provider = get_embedding_provider(settings)
    except Exception as exc:
        logger.error(f"Failed to initialize embedding provider: {exc}")
        return 1

    with SessionLocal() as session:
        if args.document_id:
            try:
                doc_uuid = UUID(args.document_id)
            except ValueError:
                logger.error(f"Invalid UUID: {args.document_id}")
                return 1

            try:
                chunk_count = reindex_document(session, doc_uuid, embedding_provider=provider)
                logger.info(
                    f"Successfully re-indexed document {doc_uuid} ({chunk_count} chunks)."
                )
                return 0
            except Exception as exc:
                logger.error(f"Failed to re-index document {doc_uuid}: {exc}")
                return 1
        else:
            summary = reindex_all_documents(session, embedding_provider=provider)
            logger.info(
                f"Re-index complete: total={summary['total']}, "
                f"succeeded={summary['succeeded']}, failed={summary['failed']}"
            )
            return 0 if summary["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
