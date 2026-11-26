#!/usr/bin/env bash
# Starts a throwaway Postgres in Docker on a free local port, runs the database
# tests against it, and removes the container again (also on failure).
set -euo pipefail

IMAGE="${PSD_PG_IMAGE:-postgres:17-alpine}"
NAME="psd-test-pg-$$"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --rm --name "$NAME" \
  -e POSTGRES_PASSWORD=psd_admin -e POSTGRES_USER=psd_admin \
  -p 127.0.0.1::5432 "$IMAGE" >/dev/null
PORT="$(docker port "$NAME" 5432/tcp | head -1 | sed 's/.*://')"

for _ in $(seq 1 60); do
  if docker exec "$NAME" pg_isready -U psd_admin -h 127.0.0.1 >/dev/null 2>&1; then break; fi
  sleep 0.5
done

echo "Postgres ($IMAGE) in container $NAME on 127.0.0.1:$PORT"
PSD_TEST_DATABASE_URL="postgres://psd_admin:psd_admin@127.0.0.1:$PORT/postgres" \
  pnpm exec vitest run test/db.test.ts "$@"
