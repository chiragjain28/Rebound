#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

STAMP=$(TZ=Asia/Kolkata date +"%Y-%m-%d_%H-%M-%S")
SNAP_HOST_DIR="./snapshots/${STAMP}"

echo ">>> [1/4] Taking pre-deploy production snapshot into ${SNAP_HOST_DIR} ..."
if docker ps --format '{{.Names}}' | grep -q '^rebound-backend$'; then
  mkdir -p "${SNAP_HOST_DIR}"
  if docker exec rebound-backend test -f scripts/snapshot_prod.js; then
    docker exec -e SNAPSHOT_DIR="/app/backend/snapshots/${STAMP}" rebound-backend node scripts/snapshot_prod.js
  else
    echo "ℹ️  snapshot_prod.js not in current container yet; will be available after this rebuild."
  fi
  if docker ps --format '{{.Names}}' | grep -q '^rebound-postgres$'; then
    docker exec rebound-postgres pg_dump -U "${POSTGRES_USER:-rebound}" -F c "${POSTGRES_DB:-rebound_prod}" > "${SNAP_HOST_DIR}/rebound_prod.dump"
    echo "✅ Saved full PostgreSQL backup: ${SNAP_HOST_DIR}/rebound_prod.dump"
  fi
else
  echo "ℹ️  rebound-backend is not running yet; skipping pre-deploy snapshot."
fi

echo ">>> [2/4] Pulling latest Production branch from GitHub ..."
git pull origin Production

echo ">>> [3/4] Building & updating Docker containers ..."
docker compose up -d --build

echo ">>> [4/4] Cleaning dangling Docker build layers ..."
docker image prune -f >/dev/null 2>&1 || true

echo "🎉 Deploy complete! Live status:"
docker compose ps
