#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE="docker compose -f $ROOT_DIR/infra/docker-compose.local.yml"

echo ""
echo -e "${BOLD}UNDERCITY — STACK HEALTH CHECK${NC}"
echo ""

SERVICES=(
  "Backend API:http://localhost:5000/api/v1/health"
  "Frontend:http://localhost:5173"
  "Nginx Proxy:http://localhost:8080/api/v1/health"
  "pgAdmin:http://localhost:5050"
  "Redis GUI:http://localhost:8081"
  "MailHog:http://localhost:8025"
  "BullBoard:http://localhost:8083/health"
  "Prometheus:http://localhost:9090/-/healthy"
)

ALL_OK=true
for service in "${SERVICES[@]}"; do
  NAME=$(echo "$service" | cut -d: -f1)
  URL=$(echo "$service" | cut -d: -f2-)
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 "$URL" 2>/dev/null || echo "000")
  if [ "$STATUS" = "200" ] || [ "$STATUS" = "302" ]; then
    echo -e "  ${GREEN}✅ $NAME${NC}"
  else
    echo -e "  ${RED}❌ $NAME ($STATUS)${NC}"
    ALL_OK=false
  fi
done

echo ""
TICK=$($COMPOSE exec -T redis redis-cli get "gametick:count" 2>/dev/null | tr -d '[:space:]' || echo "?")
USERS=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM users" 2>/dev/null | tr -d '[:space:]' || echo "?")
echo -e "  ${CYAN}Game tick: #$TICK${NC}"
echo -e "  ${CYAN}Users: $USERS${NC}"
echo ""

if [ "$ALL_OK" = true ]; then
  echo -e "${GREEN}${BOLD}All services healthy ✅${NC}"
else
  echo -e "${RED}${BOLD}Some services unhealthy ❌${NC}"
  echo -e "${CYAN}Run: docker compose -f infra/docker-compose.local.yml ps${NC}"
fi
echo ""
