# Native deployment decision

ORI ships as a Next.js process, an ASGI process, and an independent Python worker. The primary staging and production target is an authorized Linux VM with systemd and Caddy. The three processes use loopback listeners. Caddy terminates HTTPS and flushes SSE responses as they arrive. PostgreSQL 16 or 17 must have pgvector and accept connections only from the app host or its private network. Raw documents use a backed-up directory outside the checkout or a private Azure Blob container. This uses native packages and preserves the team Compose path.

Use Python 3.12.8, Node.js 22, pnpm 10.28.1 and uv 0.13.13. Obtain capacity and pricing from the chosen host before provisioning. Actual VM sizing, staging TLS, identity, live Gemini, persistent storage on the target, and proxy behavior await authorized infrastructure.

## Stage a release

1. Prepare a host with the pinned runtimes, PostgreSQL/pgvector, a dedicated non-root `ori` service user, and Caddy. Install the PostgreSQL extension in ORI's private database with an administrative database account. Give the application account access only to that database. For production prefer separate application and migration roles.
2. Create an immutable checkout under `/opt/ori/releases/<commit>` and a persistent, service-owned `/var/lib/ori/uploads` directory. Set `ORI_LOCAL_STORAGE_ROOT=/var/lib/ori/uploads` or configure `ORI_AZURE_STORAGE_CONNECTION_STRING` and `ORI_AZURE_STORAGE_CONTAINER` for a pre-existing private container. Restrict the API environment file to systemd administrators. [Identity and Gemini configuration](IDENTITY.md)
3. As the release account, export the public web variables for the target host and run the following from the new checkout.

   ```sh
   uv sync --all-packages --no-dev --frozen
   pnpm install --frozen-lockfile
   pnpm --filter @ori/web build
   ```

4. Take a coordinated database and storage backup. Apply migrations from the new checkout with `uv run --no-dev alembic -c apps/api/alembic.ini upgrade head` using the migration-role URL. Point `/opt/ori/current` at the release directory and install the three unit files from `infra/native`. The Caddyfile expands `ORI_WEB_HOST` and `ORI_API_HOST`, so set both names for the Caddy service as well as for the validation command. These variables are hostnames, not secrets.

   ```sh
   sudo tee /etc/caddy/ori.env >/dev/null <<'EOF'
   ORI_WEB_HOST=web.staging.example.test
   ORI_API_HOST=api.staging.example.test
   EOF
   sudo chmod 0644 /etc/caddy/ori.env
   sudo systemctl edit caddy
   ```

   Add this systemd drop-in and save it:

   ```ini
   [Service]
   EnvironmentFile=/etc/caddy/ori.env
   ```

   Replace the example names with approved DNS names. Validate with the same values in the current shell, then restart Caddy once so systemd loads its environment file:

   ```sh
   sudo env ORI_WEB_HOST=web.staging.example.test ORI_API_HOST=api.staging.example.test caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   sudo systemd-analyze verify infra/native/ori-{api,worker,web}.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now ori-api ori-worker ori-web
   sudo systemctl restart caddy
   curl --fail https://api.staging.example.test/health
   curl --fail https://api.staging.example.test/ready
   ```

   Use `systemctl reload caddy` for later Caddyfile-only changes that do not change its environment.

5. Replace example hosts with actual staging hosts. Verify both test users, token refusal after expiry, upload and deletion, grounded citations, SSE interruption through Caddy, and worker restart. Record health, sanitized logs and database revision. Obtain approval before repeating the process against production.

## Roll back

Stop the workers and API before switching releases. If the previous binaries support the current schema, repoint `/opt/ori/current`, restart all three units and repeat health and browser smoke checks. For incompatible schema changes, restore the coordinated database and files to a new isolated target and verify there before routing traffic. Preserve the failed environment for investigation. [Recovery procedure](../operations/RUNBOOK.md)
