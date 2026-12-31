# Database and storage architecture

ORI supports two database providers selected with `ORI_DATABASE_PROVIDER`:

- `postgresql`: SQLAlchemy, Alembic, pgvector, and Supabase/PostgreSQL.
- `sqlite`: SQLite/WAL, SQLAlchemy, and sqlite-vec.

The provider is selected centrally in `ori_api.database`. Application services use the same
SQLAlchemy session interface and do not contain provider selection logic.

## SQLite

Set:

```text
ORI_DATABASE_PROVIDER=sqlite
ORI_SQLITE_PATH=/absolute/path/to/ori.sqlite3
ORI_STORAGE_PROVIDER=local
ORI_LOCAL_STORAGE_ROOT=/absolute/path/to/ori-data/uploads
ORI_LOCAL_DATA_DIR=/absolute/path/to/ori-data
```

On startup ORI creates the user-data directories, enables SQLite foreign keys and WAL, creates the
ORM schema, loads sqlite-vec, and verifies/creates the `ori_document_vectors` virtual table.

The vector table uses the configured embedding dimension, default `1536`. It stores owner and
document metadata together with vectors. Retrieval verifies both document ownership and ready status
after the sqlite-vec distance query.

SQLite startup and migration:

```bash
ORI_DATABASE_PROVIDER=sqlite ORI_SQLITE_PATH=data/ori.sqlite3 \
  uv run alembic -c apps/api/alembic.ini upgrade head
```

No separate sqlite3 executable or extension installation is required by Python installations that
include the locked `sqlite-vec` package and loadable extension.

## Supabase/PostgreSQL

Set:

```text
ORI_DATABASE_PROVIDER=postgresql
ORI_DATABASE_URL=postgresql+psycopg://postgres.PROJECT_REF:PASSWORD@HOST:5432/postgres
ORI_DATABASE_MIGRATION_URL=postgresql+psycopg://postgres.PROJECT_REF:PASSWORD@HOST:5432/postgres
ORI_STORAGE_PROVIDER=supabase
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_SECRET_KEY=...
SUPABASE_STORAGE_BUCKET=ori-private
```

Use the Supabase session pooler for application traffic and a direct/session connection for migrations
when the project policy requires it. PostgreSQL connections use bounded pools, pre-ping,
`pool_recycle`, connect timeout, and TLS `sslmode=require` for non-loopback hosts.

Never expose `SUPABASE_SECRET_KEY` in `NEXT_PUBLIC_*` variables.

Run migrations only after reviewing the target:

```bash
uv run alembic -c apps/api/alembic.ini upgrade head
uv run alembic -c apps/api/alembic.ini current
```

Downgrades are intentionally operator-reviewed. Never run a downgrade against data that must be retained.

## Docker migration: PostgreSQL to Supabase

Do not overwrite or import data automatically. Stop application workers, take a verified backup, and
provision the destination before importing.

```bash
docker compose -f infra/compose.yaml up -d postgres
pg_dump --format=custom --no-owner --no-acl \
  postgresql://ori:ori@127.0.0.1:54329/ori \
  > ori-postgres.dump
```

Restore with an explicit operator action:

```bash
pg_restore --clean --if-exists --no-owner --no-acl \
  --dbname="$ORI_DATABASE_URL" ori-postgres.dump
```

Then run migrations and verify:

```bash
uv run alembic -c apps/api/alembic.ini upgrade head
psql "$ORI_DATABASE_URL" -c "select count(*) from users;"
psql "$ORI_DATABASE_URL" -c "select count(*) from documents;"
psql "$ORI_DATABASE_URL" -c "select count(*) from document_chunks;"
```

Verify foreign keys, sequences, timestamps, ownership, and vector values separately in the destination
database before switching application traffic.

## Docker migration: PostgreSQL to SQLite

Automatic SQL conversion is not implemented. PostgreSQL-specific types, JSONB, full-text search,
pgvector values, row locks, and partial indexes require review. A supported export/import utility must
map users and every user-owned table, preserve UUIDs and timestamps, and re-create embeddings with the
configured provider. The operator must verify all record counts and foreign-key integrity.

Until that utility exists, use SQLite for fresh local data or explicitly approved, application-specific
exports. Never import or overwrite personal data silently.

## Backup and recovery

For a consistent SQLite backup, stop writers or use the backup utility:

```bash
uv run python scripts/backup_sqlite.py data/ori.sqlite3 data/ori-backup.sqlite3
```

Restore by copying the backup to `ORI_SQLITE_PATH` only after stopping ORI. Database encryption and
OS-keychain integration are future work; backups therefore contain personal data and must be protected
by operating-system permissions and external backup encryption.

## Windows and Linux development

Linux:

```bash
make setup
make dev-local
```

Windows PowerShell:

```powershell
uv sync --all-packages --group dev --frozen
pnpm install --frozen-lockfile
$env:ORI_DATABASE_PROVIDER = "sqlite"
$env:ORI_SQLITE_PATH = "$PWD\data\ori.sqlite3"
uv run alembic -c apps/api/alembic.ini upgrade head
.\scripts\dev.ps1
```

No packaged application is currently an EXE. A future Windows desktop shell will bundle Python, Node
frontend assets, the SQLite runtime, sqlite-vec, backend dependencies, and an application-managed
user-data directory. Recommended architecture: Tauri or Electron shell plus the existing FastAPI
backend, SQLite initialized outside the install directory, OS secure storage for future encryption
keys, signed application updates, and an explicit model-download confirmation.

## Storage

Local storage is user-scoped under `ORI_LOCAL_STORAGE_ROOT/<owner-id>/` and never uses the installation
directory. Upload size and file type validation are preserved. Supabase Storage uses private bucket
objects under `<owner-id>/<blob-key>` and backend-held privileged credentials.

Database encryption and OS-backed key storage are not yet implemented. Application updates must not
remove `ORI_SQLITE_PATH` or local storage directories. Back up the SQLite file only while no writer
is active or use SQLite's backup API.

## External data

Gemini embeddings and Groq voice services receive source text/audio for those configured providers.
Local database storage does not imply offline privacy. Local embeddings are optional and can avoid
sending text to an external embedding provider, but require a model download and local model cache.
