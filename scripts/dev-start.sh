#!/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" up -d --build 2>&1

docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T backend npm run migrate 2>&1

docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T backend npm run seed:crimes 2>&1 || true
docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T backend npm run seed:specials 2>&1 || true
docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T backend npm run seed:dev 2>&1 || true

for i in $(seq 1 30); do
  if curl -s http://localhost:5000/api/v1/health > /dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "Frontend:  http://localhost:5173"
echo "Backend:   http://localhost:5000"
echo "Health:    http://localhost:5000/api/v1/health"
echo "pgAdmin:   http://localhost:8080"
echo "Redis GUI: http://localhost:8081"
echo "Mailhog:   http://localhost:8025"
echo "Bull Board: http://localhost:8082"
