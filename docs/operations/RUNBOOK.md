# ORI native operations

## Health and restart

Check API `/health` for process liveness and `/ready` for database, migration table and vector availability. Check the systemd units for the web, API and worker. Inspect structured request IDs and status totals, worker retry warnings and retrieval timing in the service logs. Monitor confirmed user routes independently of liveness. Worker retries are bounded and expired claims recover after ten minutes. Interrupted in-process chat generation remains an open restart case.

## Backup and restore

Coordinate a database snapshot with a raw-document snapshot while writes are paused. Retain both generations together with the release commit and migration revision. Restrict backup access and record retention separately from online deletion. For Azure use approved private storage backup facilities. For native filesystem storage, include the persistent upload directory and record a file hash manifest.

```sh
pg_dump --format=custom --file=ori.dump "$ORI_BACKUP_PG_URL"
pg_restore --exit-on-error --dbname="$ORI_DISPOSABLE_RESTORE_PG_URL" ori.dump
```

Use PostgreSQL connection URLs for these tools and keep credentials in a protected password file or secret configuration. Restore into a new empty database. Verify revision, extension, row counts and document hashes before switching traffic. Restore raw files into an isolated directory and smoke-test retrieval and deletion before resuming writes.

The local rehearsal restored a custom-format archive into a disposable database with revision `0004_lexical_search`, pgvector 0.8.7, 19 conversations and 37 messages matching the source snapshot. A separate filesystem rehearsal restored two synthetic upload objects and matched their SHA-256 hashes. A coordinated cloud or production restore remains pending.

## Incident handling

Capture observed symptoms, service revisions and sanitized request IDs. Stop traffic or worker consumption if access control or durable data integrity is in doubt. Rotate provider credentials in the service environment or secret store, restart relevant units and check authenticated and unauthenticated requests. Rehearse model credential rotation in staging before production. For recovery after a bad release, follow the restore and rollback steps in the [deployment decision](../deployment/DEPLOYMENT_DECISION.md).
