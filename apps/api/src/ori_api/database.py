from collections.abc import Iterator
from pathlib import Path
from threading import RLock
from urllib.parse import urlsplit

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import Session, sessionmaker

from ori_api.config import get_settings
from ori_api.models import Base

def normalize_database_url(database_url: str) -> str:
    if database_url.startswith("postgres://"):
        return "postgresql+psycopg://" + database_url[len("postgres://") :]
    if database_url.startswith("postgresql://"):
        return "postgresql+psycopg://" + database_url[len("postgresql://") :]
    return database_url


settings = get_settings()
provider = settings.database_provider.lower()
sqlite_write_lock = RLock()

if provider == "sqlite":
    sqlite_path = Path(settings.sqlite_path).expanduser()
    sqlite_path.parent.mkdir(parents=True, exist_ok=True)
    database_url = f"sqlite:///{sqlite_path.resolve()}"
    engine = create_engine(
        database_url,
        pool_pre_ping=True,
        connect_args={
            "check_same_thread": False,
            "timeout": settings.sqlite_busy_timeout_ms / 1000,
        },
    )

    @event.listens_for(engine, "connect")
    def _configure_sqlite(dbapi_connection, _connection_record) -> None:
        try:
            import sqlite_vec

            dbapi_connection.enable_load_extension(True)
            sqlite_vec.load(dbapi_connection)
            dbapi_connection.enable_load_extension(False)
        except Exception as error:
            raise RuntimeError("sqlite-vec could not be loaded for a SQLite connection.") from error
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute(f"PRAGMA busy_timeout={settings.sqlite_busy_timeout_ms}")
        cursor.close()
else:
    database_url = normalize_database_url(settings.database_url)
    parsed = urlsplit(database_url)
    connect_args: dict[str, object] = {
        "connect_timeout": settings.postgres_connect_timeout_seconds,
    }
    if parsed.scheme.startswith("postgresql") and parsed.hostname not in {"127.0.0.1", "localhost"}:
        connect_args["sslmode"] = "require"
    engine = create_engine(
        database_url,
        pool_pre_ping=True,
        pool_size=settings.postgres_pool_size,
        max_overflow=settings.postgres_max_overflow,
        pool_timeout=settings.postgres_pool_timeout_seconds,
        pool_recycle=settings.postgres_pool_recycle_seconds,
        connect_args=connect_args,
    )

SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def initialize_database() -> None:
    """Create portable ORM tables and verify provider-specific vector support."""
    Base.metadata.create_all(bind=engine)
    if provider == "sqlite":
        with engine.connect() as connection:
            try:
                # Connections load sqlite-vec in the SQLAlchemy connect event.
                connection.exec_driver_sql("SELECT vec_version()")
            except Exception as error:
                raise RuntimeError(
                    "sqlite-vec is unavailable. Install the compatible sqlite-vec package."
                ) from error
            connection.execute(text("SELECT 1"))
            initialize_sqlite_vectors(connection, settings.embedding_dimension)


def initialize_sqlite_vectors(connection, dimension: int) -> None:
    from ori_api.sqlite_vector import ensure_vector_tables

    ensure_vector_tables(connection, dimension)


def get_session() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
