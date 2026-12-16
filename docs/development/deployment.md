# Production Deployment

MuxLedger runs as two small server processes and a static server-side console:

```text
Browser ──HTTPS──▶ apps/web on Vercel (Next.js server-side session + API proxy)
                        │ HTTPS, bearer token (server-only)
                        ▼
            Caddy on the Oracle VM (TLS, HSTS)
                        │ 127.0.0.1:4410
                        ▼
            Docker: muxledger api (Fastify)  ◀── SQLite WAL volume ./data
                    muxledger worker         ──▶ Stellar testnet RPC
```

- The browser only talks to the Next.js app. It holds an HMAC-signed HttpOnly
  session cookie, never the API bearer token.
- The Fastify API binds to `127.0.0.1:4410` on the VM and is published through
  Caddy over HTTPS. Port 3001 is never exposed publicly.
- The worker shares the same SQLite database volume and is the only process
  that writes ingestion cursor telemetry or polls Stellar RPC.

## 1. Production configuration

Generate unique secrets (never commit them):

```bash
openssl rand -hex 32   # API_ACCESS_TOKEN
openssl rand -hex 24   # DASHBOARD_PASSWORD
openssl rand -hex 32   # SESSION_SECRET
```

### API / worker `.env` (server on the VM)

```dotenv
NODE_ENV=production
HOST=0.0.0.0
PORT=3001
LOG_LEVEL=info
DATABASE_PATH=/app/data/muxledger.db
API_ACCESS_TOKEN=<64+ random hex chars>
STELLAR_NETWORK=testnet
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_CONTRACT_ID=<deployed pooled C... contract>
STELLAR_ASSET_CONTRACT_ID=<SAC C... contract>
INGESTION_ENABLED=true
INGESTION_POLL_INTERVAL_MS=5000
INGESTION_CONFIRMATION_LAG=1
```

Production startup rejects the example token/contracts. RPC URLs must be HTTPS
(or loopback HTTP for local development) and must not embed credentials.

### Web `.env` (Vercel project environment variables)

```dotenv
API_BASE_URL=https://muxledger-api.92-4-67-109.sslip.io
API_ACCESS_TOKEN=<same token as the API>
DASHBOARD_PASSWORD=<operator sign-in password, 12+ chars>
SESSION_SECRET=<32+ random chars>
ASSET_CODE=XLM
ASSET_DECIMALS=7
```

All of these are server-only. Never use `NEXT_PUBLIC_*` for tokens, secrets, or
the private API URL. Production rejects the example values and requires HTTPS
for non-loopback API URLs. `ASSET_CODE`/`ASSET_DECIMALS` are optional
display-only metadata; amounts in the API and ledger stay exact integer base
units.

## 2. Deploy the API and worker (Oracle VM)

The VM (Ubuntu, arm64) already runs Caddy on ports 80/443 and Docker.

```bash
# From the repository root on your workstation:
rsync -az --delete \
  --exclude node_modules --exclude .git --exclude .next \
  --exclude apps/api/dist --exclude apps/api/data --exclude contracts/target \
  --exclude .env --exclude 'apps/api/.env' --exclude 'apps/web/.env.local' \
  ./ ubuntu@92.4.67.109:/home/ubuntu/muxledger/

ssh ubuntu@92.4.67.109
cd /home/ubuntu/muxledger
# Create deploy/.env (or .env in this directory) with the API/worker values above.
mkdir -p data && chmod 700 data
# The container runs as uid 1000 (node); make the volume writable by that uid.
sudo chown -R 1000:1000 data

docker compose -f docker-compose.deploy.yml build
docker compose -f docker-compose.deploy.yml run --rm api node dist/db/migrate-cli.js
docker compose -f docker-compose.deploy.yml up -d
docker compose -f docker-compose.deploy.yml ps
curl -fsS http://127.0.0.1:4410/health
curl -fsS http://127.0.0.1:4410/ready
```

Migrations are explicit and never run automatically on API or worker startup.
Re-run the `run --rm api node dist/db/migrate-cli.js` step for every deploy that
includes a new migration, before `up -d`.

### Caddy site block

`/etc/caddy/Caddyfile`:

```caddyfile
muxledger-api.92-4-67-109.sslip.io {
	reverse_proxy 127.0.0.1:4410
	header Strict-Transport-Security "max-age=63072000; includeSubDomains"
}
```

Reload with `sudo systemctl reload caddy` (or `sudo caddy reload --config
/etc/caddy/Caddyfile`). Verify from outside the VM:

```bash
curl -fsS https://muxledger-api.92-4-67-109.sslip.io/health
curl -fsS https://muxledger-api.92-4-67-109.sslip.io/ready
```

## 3. Deploy the web console (Vercel)

From `apps/web` with the Vercel CLI logged in:

```bash
vercel link --yes --project muxledger
vercel env add API_BASE_URL production
vercel env add API_ACCESS_TOKEN production
vercel env add DASHBOARD_PASSWORD production
vercel env add SESSION_SECRET production
vercel env add ASSET_CODE production
vercel env add ASSET_DECIMALS production
vercel --prod
```

Set the same variables for `preview` if preview deployments are needed. Do not
add `NEXT_PUBLIC_*` equivalents. After deployment, verify:

1. `https://<web-domain>/` redirects to `/login` without a session.
2. A wrong password shows the safe inline error; repeated failures throttle.
3. A correct password sets `muxledger_session` with `HttpOnly`, `Secure`,
   `SameSite=Lax` and redirects to the overview.
4. `/invoices`, `/payments`, and `/network` load server-side using the bearer
   token; the token never appears in browser HTML, JS bundles, or cookies.

## 4. Backups and operations

SQLite runs in WAL mode with a 5s busy timeout. The `./data` directory is the
single source of truth for off-chain attribution state.

```bash
# On the VM (online, consistent SQLite backup API):
docker compose -f docker-compose.deploy.yml run --rm api \
  node dist/db/backup-cli.js /app/data/backups/muxledger-$(date -u +%Y%m%dT%H%M%SZ).db

# Locally (development database):
pnpm db:backup ./data/backup.db
```

Copy backups off the VM; they contain customer names, invoices, and payment
records. Do not put backups in Git or a public storage bucket.

Useful commands:

```bash
docker compose -f docker-compose.deploy.yml logs -f --tail=100 api worker
docker compose -f docker-compose.deploy.yml restart worker
docker compose -f docker-compose.deploy.yml ps
```

`GET /v1/status` (authenticated) and `/network` surface the worker cursor,
last poll time, last status, and last stable error code. A stale or missing
report means the worker is down, ingestion is disabled, or the last poll failed
closed; inspect `worker` logs for `ingestion.*` events.

Secret rotation requires updating `.env` on the VM and the web environment
variables on Vercel, then restarting the API/worker and redeploying the web app.
Rotating `SESSION_SECRET` invalidates existing operator sessions. Rotating
`API_ACCESS_TOKEN` requires updating both sides.

## 5. What is intentionally not in this deployment

- No custody keys, signing, transaction submission, or fee sponsorship.
- No public API exposure: only `/health` and `/ready` are reachable without a
  bearer token, and the API is firewalled behind Caddy/localhost.
- No multi-tenant identity, mainnet, webhooks, or archival backfill. See the
  product non-goals and ADRs.
