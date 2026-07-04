#!/usr/bin/env bash
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

PASS=0
FAIL=0
WARN=0

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

check() {
  local label="$1"
  local result="$2"
  if [ "$result" = "true" ]; then
    echo -e "  ${GREEN}✅ $label${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $label${NC}"
    FAIL=$((FAIL + 1))
  fi
}

warn() {
  echo -e "  ${YELLOW}⚠️  $1${NC}"
  WARN=$((WARN + 1))
}

section() {
  echo ""
  echo -e "${BOLD}${CYAN}━━━ $1 ━━━${NC}"
}

http_ok() {
  local status
  status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "$1" 2>/dev/null || echo "000")
  [ "$status" = "200" ] || [ "$status" = "302" ] && echo true || echo false
}

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
COMPOSE="docker compose -f infra/docker-compose.local.yml"
DB_CMD="$COMPOSE exec -T db psql -U postgres -d undercity -tAc"

echo ""
echo -e "${BOLD}${RED}"
echo "  ██████╗ ██╗  ██╗ █████╗ ███████╗███████╗     ██████╗ "
echo "  ██╔══██╗██║  ██║██╔══██╗██╔════╝██╔════╝    ██╔═████╗"
echo "  ██████╔╝███████║███████║███████╗█████╗      ██║██╔██║"
echo "  ██╔═══╝ ██╔══██║██╔══██║╚════██║██╔══╝      ████╔╝██║"
echo "  ██║     ██║  ██║██║  ██║███████║███████╗     ╚██████╔╝"
echo "  ╚═╝     ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚══════╝      ╚═════╝ "
echo -e "${NC}"
echo -e "${CYAN}  FULL VERIFICATION — $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo ""

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "1. INFRASTRUCTURE — 13 SERVICES"

CONTAINERS=(
  undercity_postgres
  undercity_redis
  undercity_backend
  undercity_frontend
  undercity_pgadmin
  undercity_redis_gui
  undercity_mailhog
  undercity_bullboard
  undercity_prometheus
  undercity_grafana
  undercity_nginx
  undercity_minio
  undercity_meilisearch
)

for c in "${CONTAINERS[@]}"; do
  STATE=$(docker inspect --format='{{.State.Status}}' "$c" 2>/dev/null || echo "missing")
  check "$c" "$([ "$STATE" = "running" ] && echo true || echo false)"
done

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "2. SERVICE HEALTH CHECKS"

check "Backend API"        "$(http_ok http://localhost:5000/api/v1/health)"
check "Frontend"           "$(http_ok http://localhost:5173)"
check "Nginx Proxy"        "$(http_ok http://localhost:8080/api/v1/health)"
check "pgAdmin"            "$(http_ok http://localhost:5050)"
check "Redis Commander"    "$(http_ok http://localhost:8081)"
check "MailHog"            "$(http_ok http://localhost:8025)"
check "BullBoard"          "$(http_ok http://localhost:8083/health)"
check "Prometheus"         "$(http_ok http://localhost:9090/-/healthy)"
check "Grafana"            "$(http_ok http://localhost:3002/api/health)"
check "MinIO API"          "$(curl -sf http://localhost:9000/minio/health/live > /dev/null 2>&1 && echo true || echo false)"
check "MinIO Console"      "$(http_ok http://localhost:9001)"

MEILI=$(curl -sf http://localhost:7700/health 2>/dev/null | grep -c "available" || echo "0")
check "Meilisearch"        "$([ "$MEILI" -ge 1 ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "3. PROMETHEUS TARGETS"

PROM_JSON="$TMP_DIR/prom-targets.json"
curl -sf http://localhost:9090/api/v1/targets > "$PROM_JSON"

PROM_BACKEND=$(
python3 - <<'PY' "$PROM_JSON"
import json, sys
with open(sys.argv[1]) as f:
    data = json.load(f)
ok = any(
    t.get("labels", {}).get("job") == "undercity-backend"
    and t.get("health") == "up"
    for t in data.get("data", {}).get("activeTargets", [])
)
print("true" if ok else "false")
PY
)
check "Prometheus → Backend UP" "$PROM_BACKEND"

PROM_SELF=$(
python3 - <<'PY' "$PROM_JSON"
import json, sys
with open(sys.argv[1]) as f:
    data = json.load(f)
ok = any(
    t.get("labels", {}).get("job") == "prometheus"
    and t.get("health") == "up"
    for t in data.get("data", {}).get("activeTargets", [])
)
print("true" if ok else "false")
PY
)
check "Prometheus → Self UP" "$PROM_SELF"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "4. GRAFANA PROVISIONING"

GF_DS=$(
curl -sf -u "${GRAFANA_USER:-admin}:${GRAFANA_PASS:-undercity_admin}" http://localhost:3002/api/datasources \
| python3 -c 'import json,sys; data=json.load(sys.stdin); print("true" if any(ds.get("name")=="Prometheus" for ds in data) else "false")'
)
check "Grafana datasource: Prometheus" "$GF_DS"

GF_DASH_COUNT=$(
curl -sf -u "${GRAFANA_USER:-admin}:${GRAFANA_PASS:-undercity_admin}" "http://localhost:3002/api/search?type=dash-db" \
| python3 -c 'import json,sys; data=json.load(sys.stdin); print(len(data))'
)
check "Grafana dashboards provisioned ($GF_DASH_COUNT)" "$([ "$GF_DASH_COUNT" -ge 2 ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "5. METRICS ENDPOINT"

METRICS=$(curl -sf http://localhost:5000/api/health/metrics 2>/dev/null || echo "")
check "Metrics: db_up"               "$(echo "$METRICS" | grep -q 'db_up' && echo true || echo false)"
check "Metrics: redis_up"            "$(echo "$METRICS" | grep -q 'redis_up' && echo true || echo false)"
check "Metrics: process_uptime"      "$(echo "$METRICS" | grep -q 'process_uptime' && echo true || echo false)"
check "Metrics: http_requests_total" "$(echo "$METRICS" | grep -q 'http_requests_total' && echo true || echo false)"
check "Metrics: db_pool_main_total"  "$(echo "$METRICS" | grep -q 'db_pool_main_total' && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "6. DATABASE"

MIGRATIONS=$($DB_CMD "SELECT COUNT(*) FROM pgmigrations" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Migrations applied ($MIGRATIONS)" "$([ "$MIGRATIONS" -ge 44 ] && echo true || echo false)"

ANALYTICS_SCHEMA=$($DB_CMD "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='analytics'" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Analytics schema exists" "$([ "$ANALYTICS_SCHEMA" -ge 1 ] && echo true || echo false)"

ANALYTICS_TABLES=$($DB_CMD "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='analytics'" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Analytics tables ($ANALYTICS_TABLES)" "$([ "$ANALYTICS_TABLES" -ge 4 ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "7. REDIS"

PONG=$($COMPOSE exec -T redis redis-cli ping 2>/dev/null | tr -d '[:space:]' || echo "")
check "Redis PONG" "$([ "$PONG" = "PONG" ] && echo true || echo false)"

POLICY=$($COMPOSE exec -T redis redis-cli CONFIG GET maxmemory-policy 2>/dev/null | tail -1 | tr -d '[:space:]' || echo "")
check "Redis noeviction policy" "$([ "$POLICY" = "noeviction" ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "8. SECURITY"

HEADERS=$(curl -sI http://localhost:5000/api/v1/health 2>/dev/null)
check "X-Frame-Options"        "$(echo "$HEADERS" | grep -qi "x-frame-options" && echo true || echo false)"
check "X-Content-Type-Options" "$(echo "$HEADERS" | grep -qi "nosniff" && echo true || echo false)"
check "X-Request-ID"           "$(echo "$HEADERS" | grep -qi "x-request-id" && echo true || echo false)"
check "Referrer-Policy"        "$(echo "$HEADERS" | grep -qi "referrer-policy" && echo true || echo false)"

CORS_GOOD=$(curl -sI http://localhost:5000/api/v1/health -H "Origin: http://localhost:5173" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS allows localhost:5173" "$([ -n "$CORS_GOOD" ] && echo true || echo false)"

CORS_BAD=$(curl -sI --max-time 3 http://localhost:5000/api/v1/health -H "Origin: http://evil.com" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS blocks evil.com" "$([ -z "$CORS_BAD" ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "9. SECRETS & REPO HYGIENE"

ENV_TRACKED=$(git ls-files backend/.env 2>/dev/null || echo "")
check ".env not committed" "$([ -z "$ENV_TRACKED" ] && echo true || echo false)"

FB_TRACKED=$(git ls-files backend/firebase-service-account.json 2>/dev/null || echo "")
check "firebase SA not committed" "$([ -z "$FB_TRACKED" ] && echo true || echo false)"

LIVE_KEYS=$(grep -rn 'sk_live_\|AIza[0-9A-Za-z_-]' backend/src frontend/src 2>/dev/null | grep -v node_modules || echo "")
check "No live API keys in source" "$([ -z "$LIVE_KEYS" ] && echo true || echo false)"

check ".env.example exists" "$( [ -f .env.example ] && echo true || echo false )"
check "turbo.json exists"   "$( [ -f turbo.json ] && echo true || echo false )"
check "pnpm-workspace.yaml" "$( [ -f pnpm-workspace.yaml ] && echo true || echo false )"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10. MODULE ARCHITECTURE"

MOD_COUNT=$(find backend/src/modules -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')
check "Module folders ($MOD_COUNT)" "$([ "$MOD_COUNT" -ge 10 ] && echo true || echo false)"

BARRELS=$(find backend/src/modules -name "index.ts" | wc -l | tr -d ' ')
check "Barrel exports ($BARRELS)" "$([ "$BARRELS" -ge 10 ] && echo true || echo false)"

check "EventBus exists"      "$( [ -f backend/src/common/events/EventBus.ts ] && echo true || echo false )"
check "DomainEvent exists"   "$( [ -f backend/src/common/events/DomainEvent.ts ] && echo true || echo false )"
check "shared-types package" "$( [ -f packages/shared-types/src/index.ts ] && echo true || echo false )"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "11. CODE QUALITY"

echo -e "  ${CYAN}Running backend typecheck...${NC}"
if npm --prefix backend run typecheck >"$TMP_DIR/backend-typecheck.log" 2>&1; then
  check "Backend typecheck" "true"
else
  tail -20 "$TMP_DIR/backend-typecheck.log"
  check "Backend typecheck" "false"
fi

echo -e "  ${CYAN}Running backend lint...${NC}"
if npm --prefix backend run lint >"$TMP_DIR/backend-lint.log" 2>&1; then
  check "Backend lint" "true"
else
  tail -20 "$TMP_DIR/backend-lint.log"
  check "Backend lint" "false"
fi

echo -e "  ${CYAN}Running module boundary lint...${NC}"
if npm --prefix backend run lint:modules >"$TMP_DIR/backend-modules-lint.log" 2>&1; then
  check "Module boundaries" "true"
else
  tail -20 "$TMP_DIR/backend-modules-lint.log"
  check "Module boundaries" "false"
fi

echo -e "  ${CYAN}Running backend tests...${NC}"
if npm --prefix backend run test >"$TMP_DIR/backend-test.log" 2>&1; then
  BACKEND_TEST_SUMMARY=$(grep -E 'Tests\s+[0-9]+ passed' "$TMP_DIR/backend-test.log" | tail -1 | sed 's/^[[:space:]]*//')
  [ -z "$BACKEND_TEST_SUMMARY" ] && BACKEND_TEST_SUMMARY="Backend tests passed"
  check "$BACKEND_TEST_SUMMARY" "true"
else
  tail -30 "$TMP_DIR/backend-test.log"
  check "Backend tests" "false"
fi

echo -e "  ${CYAN}Running frontend tests...${NC}"
if npm --prefix frontend run test >"$TMP_DIR/frontend-test.log" 2>&1; then
  FRONTEND_TEST_SUMMARY=$(grep -E 'Tests\s+[0-9]+ passed' "$TMP_DIR/frontend-test.log" | tail -1 | sed 's/^[[:space:]]*//')
  [ -z "$FRONTEND_TEST_SUMMARY" ] && FRONTEND_TEST_SUMMARY="Frontend tests passed"
  check "$FRONTEND_TEST_SUMMARY" "true"
else
  tail -30 "$TMP_DIR/frontend-test.log"
  check "Frontend tests" "false"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "12. TURBO PIPELINE"

TURBO_V=$(./node_modules/.bin/turbo --version 2>/dev/null || echo "missing")
check "Turbo installed ($TURBO_V)" "$([ "$TURBO_V" != "missing" ] && echo true || echo false)"

if ./node_modules/.bin/turbo run lint --dry-run >"$TMP_DIR/turbo-dry.log" 2>&1; then
  TURBO_PKG=$(grep -c "Packages in scope" "$TMP_DIR/turbo-dry.log" || true)
  check "Turbo sees workspace packages" "$([ "$TURBO_PKG" -ge 1 ] && echo true || echo false)"
else
  tail -20 "$TMP_DIR/turbo-dry.log"
  check "Turbo sees workspace packages" "false"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
echo ""
echo -e "${BOLD}${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
TOTAL=$((PASS + FAIL + WARN))
echo -e "${BOLD}  RESULTS: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / ${YELLOW}$WARN warnings${NC} / $TOTAL total${NC}"
echo ""

if [ $FAIL -eq 0 ]; then
  echo -e "${BOLD}${GREEN}  ╔═══════════════════════════════════════════╗${NC}"
  echo -e "${BOLD}${GREEN}  ║    PHASE 0 VERIFICATION: PASSED ✅       ║${NC}"
  echo -e "${BOLD}${GREEN}  ║    READY FOR THE GAUNTLET                ║${NC}"
  echo -e "${BOLD}${GREEN}  ╚═══════════════════════════════════════════╝${NC}"
else
  echo -e "${BOLD}${RED}  ╔═══════════════════════════════════════════╗${NC}"
  echo -e "${BOLD}${RED}  ║    PHASE 0 VERIFICATION: FAILED ❌       ║${NC}"
  echo -e "${BOLD}${RED}  ║    FIX FAILURES BEFORE THE GAUNTLET      ║${NC}"
  echo -e "${BOLD}${RED}  ╚═══════════════════════════════════════════╝${NC}"
fi
echo ""
