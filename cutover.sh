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
OUT_DIR="./snapshots/cutover_${STAMP}"
mkdir -p "${OUT_DIR}"

echo ">>> [1/2] Backing up current VPS DB before cutover..."
docker exec rebound-postgres pg_dump -U "${POSTGRES_USER:-rebound}" -F c "${POSTGRES_DB:-rebound_prod}" > "${OUT_DIR}/vps_pre_cutover.dump"

echo ">>> [2/2] Taking live Supabase snapshot & syncing into VPS PostgreSQL..."
docker exec -it -e SNAPSHOT_DIR="/app/backend/snapshots/cutover_${STAMP}" rebound-backend node scripts/cutover_from_supabase.js

echo "✅ All cutover proof files saved in ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
