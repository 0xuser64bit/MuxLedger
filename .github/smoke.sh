#!/usr/bin/env bash
# Builds the image and takes the documented steps with the real compose file:
# migrate, start, back up, restore. Run it in a fresh checkout: it writes .env and data/.
set -euo pipefail

if [[ -e .env || -e data ]]; then
  echo 'Refusing to run: .env or data/ exists here.' >&2
  exit 1
fi

compose() { docker compose -p muxledger-smoke -f docker-compose.deploy.yml "$@" </dev/null; }
cleanup() {
  local status=$?
  if ((status != 0)); then compose logs --tail 50 || true; fi
  compose down --timeout 15 || true
  rm -rf .env data
  exit "$status"
}
trap cleanup EXIT

token=$(openssl rand -hex 32)
sed -e "s|^API_ACCESS_TOKEN=.*|API_ACCESS_TOKEN=${token}|" \
  -e 's|^INGESTION_ENABLED=.*|INGESTION_ENABLED=false|' .env.example >.env
mkdir -m 777 data
api() { curl -fsS -H "authorization: Bearer ${token}" "http://127.0.0.1:4410$1" "${@:2}"; }

compose build
echo '== The API refuses to start on a database without tables'
if compose run --rm api; then exit 1; fi

echo '== Migrate and start'
compose run --rm api node dist/db/migrate-cli.js
compose up -d --wait --wait-timeout 120
api /ready
api /health/worker
api /v1/customers -H 'content-type: application/json' -d '{"name":"Kept in the backup"}'

echo '== Back up, change something, restore'
compose exec -T api node dist/db/backup-cli.js /app/data/backup.db
api /v1/customers -H 'content-type: application/json' -d '{"name":"Made after the backup"}'
compose down --timeout 15
rm -f data/muxledger.db data/muxledger.db-wal data/muxledger.db-shm
cp data/backup.db data/muxledger.db
chmod 666 data/muxledger.db
compose up -d --wait --wait-timeout 120
names=$(api /v1/customers)
[[ $names == *'Kept in the backup'* && $names != *'Made after the backup'* ]]
echo 'Smoke test passed'
