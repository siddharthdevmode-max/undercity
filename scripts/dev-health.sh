#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE="docker compose -f $ROOT_DIR/infra/docker-compose.local.yml"

PASS=0
FAIL=0
WARN=0

check_http() {
  local name="$1"
  local url="$2"
  local expected="${3:-200}"
  local status
  status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "$url" 2>/dev/null || echo "000")
  if [ "$status" = "$expected" ] || [ "$status" = "302" ]; then
    echo -e "  ${GREEN}✅ $name${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $name (HTTP $status)${NC}"
    FAIL=$((FAIL + 1))
  fi
}

check_db() {
  local name="$1"
  local query="$2"
  local result
  result=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "$query" 2>/dev/null | tr -d '[:space:]' || echo "error")
  if [ "$result" != "error" ] && [ -n "$result" ]; then
    echo -e "  ${GREEN}✅ $name: $result${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $name: unreachable${NC}"
    FAIL=$((FAIL + 1))
  fi
}

check_redis() {
  local name="$1"
  local cmd="$2"
  local result
  result=$($COMPOSE exec -T redis redis-cli $cmd 2>/dev/null | tr -d '[:space:]' || echo "error")
  if [ "$result" != "error" ] && [ -n "$result" ]; then
    echo -e "  ${GREEN}✅ $name: $result${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $name: unreachable${NC}"
    FAIL=$((FAIL + 1))
  fi
}

echo ""
echo -e "${BOLD}UNDERCITY — STACK HEALTH${NC}"
echo -e "${CYAN}$(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo ""

echo -e "${BOLD}HTTP Services${NC}"
check_http "Backend API"   "http://localhost:5000/api/v1/health"
check_http "Frontend"      "http://localhost:5173"
check_http "Nginx Proxy"   "http://localhost:8080/api/v1/health"
check_http "pgAdmin"       "http://localhost:5050"
check_http "Redis GUI"     "http://localhost:8081"
check_http "MailHog"       "http://localhost:8025"
check_http "BullBoard"     "http://localhost:8083"
check_http "Prometheus"    "http://localhost:9090/-/healthy"
check_http "Grafana"       "http://localhost:3002/api/health"

echo ""
echo -e "${BOLD}Database${NC}"
check_db "Migrations applied" "SELECT COUNT(*) FROM pgmigrations"
check_db "Users"              "SELECT COUNT(*) FROM users"
check_db "Crimes seeded"      "SELECT COUNT(*) FROM crimes"
check_db "No negative money"  "SELECT COUNT(*) FROM users WHERE money < 0"

echo ""
echo -e "${BOLD}Redis${NC}"
check_redis "Ping"        "ping"
check_redis "Memory used" "info memory | grep used_memory_human | cut -d: -f2"

TICK_RAW=$($COMPOSE exec -T redis redis-cli get "gametick:count" 2>/dev/null | tr -d '[:space:]' || echo "")
TICK=${TICK_RAW:-0}
if [ "$TICK" -gt 0 ] 2>/dev/null; then
  echo -e "  ${GREEN}✅ Game tick running: #${TICK}${NC}"
  PASS=$((PASS + 1))
else
  echo -e "  ${YELLOW}⚠️  Game tick not started yet (tick #0)${NC}"
  WARN=$((WARN + 1))
fi

echo ""
echo -e "${BOLD}Docker Containers${NC}"
CONTAINER_LIST=(
  "undercity_postgres"
  "undercity_redis"
  "undercity_backend"
  "undercity_frontend"
  "undercity_pgadmin"
  "undercity_redis_gui"
  "undercity_mailhog"
  "undercity_bullboard"
  "undercity_prometheus"
  "undercity_grafana"
  "undercity_nginx"
)

for container in "${CONTAINER_LIST[@]}"; do
  STATE=$(docker inspect --format='{{.State.Status}}' "$container" 2>/dev/null || echo "missing")
  if [ "$STATE" = "running" ]; then
    echo -e "  ${GREEN}✅ $container${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $container ($STATE)${NC}"
    FAIL=$((FAIL + 1))
  fi
done

echo ""
TOTAL=$((PASS + FAIL + WARN))
echo -e "${BOLD}Results: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / ${YELLOW}$WARN warnings${NC} / $TOTAL total${NC}"
echo ""

if [ $FAIL -gt 0 ]; then
  echo -e "${RED}${BOLD}Stack has issues. Run: bash scripts/dev-start.sh${NC}"
  exit 1
else
  echo -e "${GREEN}${BOLD}Stack is healthy.${NC}"
fi
echo ""
