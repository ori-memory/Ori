import json
from typing import Any

import sqlite_vec
from sqlalchemy import text
from sqlalchemy.engine import Connection

TABLE_NAME = "ori_document_vectors"


def ensure_vector_tables(connection: Connection, dimension: int) -> None:
    if dimension < 1 or dimension > 65535:
        raise ValueError("sqlite-vec embedding dimension must be between 1 and 65535.")
    connection.execute(
        text(
            f"""
            CREATE VIRTUAL TABLE IF NOT EXISTS {TABLE_NAME} USING vec0(
                chunk_id TEXT PRIMARY KEY,
                document_id TEXT,
                user_id TEXT PARTITION KEY,
                text TEXT,
                locator TEXT,
                embedding FLOAT[{dimension}]
            )
            """
        )
    )
    # The caller owns the SQLAlchemy transaction.


def load_sqlite_vec(connection: Connection) -> None:
    sqlite_vec.load(connection.connection.driver_connection)


def upsert_chunk_vectors(
    connection: Connection,
    *,
    chunk_id: str,
    document_id: str,
    user_id: str,
    text_value: str,
    locator: dict[str, Any] | None,
    embedding: list[float],
    dimension: int,
) -> None:
    if len(embedding) != dimension:
        raise ValueError(f"Expected {dimension}-dimensional embedding, got {len(embedding)}.")
    connection.execute(
        text(
            f"""
            DELETE FROM {TABLE_NAME} WHERE chunk_id = :chunk_id
            """
        ),
        {"chunk_id": chunk_id},
    )
    connection.execute(
        text(
            f"""
            INSERT INTO {TABLE_NAME}
                (chunk_id, document_id, user_id, text, locator, embedding)
            VALUES
                (:chunk_id, :document_id, :user_id, :text, :locator, :embedding)
            """
        ),
        {
            "chunk_id": chunk_id,
            "document_id": document_id,
            "user_id": user_id,
            "text": text_value,
            "locator": json.dumps(locator or {}, separators=(",", ":")),
            "embedding": sqlite_vec.serialize_float32(embedding),
        },
    )
    # The caller owns the SQLAlchemy transaction.


def delete_document_vectors(connection: Connection, document_id: str) -> None:
    connection.execute(
        text(f"DELETE FROM {TABLE_NAME} WHERE document_id = :document_id"),
        {"document_id": document_id},
    )


def delete_chunk_vector(connection: Connection, chunk_id: str) -> None:
    connection.execute(
        text(f"DELETE FROM {TABLE_NAME} WHERE chunk_id = :chunk_id"),
        {"chunk_id": chunk_id},
    )


def search_chunk_vectors(
    connection: Connection,
    *,
    user_id: str,
    query_vector: list[float],
    limit: int,
) -> list[tuple[str, float]]:
    if limit < 1:
        return []
    sql_definition = connection.exec_driver_sql(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name=:name",
        {"name": TABLE_NAME},
    ).scalar_one_or_none()
    partitioned = bool(sql_definition and "PARTITION KEY" in str(sql_definition).upper())
    owner_filter = "AND user_id = :user_id" if partitioned else ""
    rows = connection.execute(
        text(
            f"""
            SELECT chunk_id, distance
            FROM {TABLE_NAME}
            WHERE embedding MATCH :embedding
              AND k = :limit
              {owner_filter}
            ORDER BY distance
            """
        ),
        {
            "embedding": sqlite_vec.serialize_float32(query_vector),
            "limit": limit,
            "user_id": user_id,
        },
    ).all()
    return [(str(row.chunk_id), float(row.distance)) for row in rows]
