#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

PASS=0
FAIL=0
WARN=0

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE="docker compose -f $ROOT_DIR/infra/docker-compose.local.yml"
DB_CMD="$COMPOSE exec -T db psql -U postgres -d undercity -tAc"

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
  local label="$1"
  echo -e "  ${YELLOW}⚠️  $label${NC}"
  WARN=$((WARN + 1))
}

http_ok() {
  local url="$1"
  local extra="${2:-}"
  local status
  status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 $extra "$url" 2>/dev/null || echo "000")
  [ "$status" = "200" ] || [ "$status" = "302" ] && echo true || echo false
}

echo ""
echo -e "${BOLD}${CYAN}════════════════════════════════════════════════════${NC}"
echo -e "${BOLD}${CYAN}   UNDERCITY — PERFECT LOCALHOST VERIFICATION${NC}"
echo -e "${BOLD}${CYAN}   $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo -e "${BOLD}${CYAN}════════════════════════════════════════════════════${NC}"

echo ""
echo -e "${BOLD}SECTION 1 — SERVICES${NC}"
echo ""

echo -e "${CYAN}1.1 HTTP Reachability${NC}"
check "Backend API"   "$(http_ok http://localhost:5000/api/v1/health)"
check "Frontend"      "$(http_ok http://localhost:5173)"
check "Nginx Proxy"   "$(http_ok http://localhost:8080/api/v1/health)"
check "pgAdmin"       "$(http_ok http://localhost:5050)"
check "Redis GUI"     "$(http_ok http://localhost:8081)"
check "MailHog"       "$(http_ok http://localhost:8025)"
check "BullBoard"     "$(http_ok http://localhost:8083/health)"
check "Prometheus"    "$(http_ok http://localhost:9090/-/healthy)"
check "Grafana"       "$(http_ok http://localhost:3002/api/health)"

echo ""
echo -e "${CYAN}1.2 Docker Containers Running${NC}"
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
)
for c in "${CONTAINERS[@]}"; do
  STATE=$(docker inspect --format='{{.State.Status}}' "$c" 2>/dev/null || echo "missing")
  check "$c" "$([ "$STATE" = "running" ] && echo true || echo false)"
done

echo ""
echo -e "${BOLD}SECTION 2 — DATABASE${NC}"
echo ""

echo -e "${CYAN}2.1 Migrations${NC}"
MIGRATIONS=$($DB_CMD "SELECT COUNT(*) FROM pgmigrations" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Migrations applied ($MIGRATIONS)" "$([ "$MIGRATIONS" -ge 44 ] && echo true || echo false)"

echo ""
echo -e "${CYAN}2.2 Data Integrity${NC}"
NEG_MONEY=$($DB_CMD "SELECT COUNT(*) FROM users WHERE money < 0" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No negative money" "$([ "$NEG_MONEY" = "0" ] && echo true || echo false)"

NEG_CREDITS=$($DB_CMD "SELECT COUNT(*) FROM users WHERE credits < 0" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No negative credits" "$([ "$NEG_CREDITS" = "0" ] && echo true || echo false)"

DUP_UID=$($DB_CMD "SELECT COUNT(*) FROM (SELECT firebase_uid FROM users GROUP BY firebase_uid HAVING COUNT(*) > 1) x" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No duplicate firebase UIDs" "$([ "$DUP_UID" = "0" ] && echo true || echo false)"

ORPHAN_TX=$($DB_CMD "SELECT COUNT(*) FROM bank_transactions bt LEFT JOIN users u ON u.id = bt.user_id WHERE u.id IS NULL" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No orphan bank transactions" "$([ "$ORPHAN_TX" = "0" ] && echo true || echo false)"

echo ""
echo -e "${CYAN}2.3 Seed Data${NC}"
CRIME_COUNT=$($DB_CMD "SELECT COUNT(*) FROM crimes" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Crimes seeded ($CRIME_COUNT)" "$([ "$CRIME_COUNT" -ge 25 ] && echo true || echo false)"

USER_COUNT=$($DB_CMD "SELECT COUNT(*) FROM users" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Dev users exist ($USER_COUNT)" "$([ "$USER_COUNT" -ge 1 ] && echo true || echo false)"

NEWS_COUNT=$($DB_CMD "SELECT COUNT(*) FROM newspaper_articles" 2>/dev/null | tr -d '[:space:]' || echo "0")
check "Newspaper articles seeded ($NEWS_COUNT)" "$([ "$NEWS_COUNT" -ge 7 ] && echo true || echo false)"

echo ""
echo -e "${BOLD}SECTION 3 — REDIS${NC}"
echo ""

PONG=$($COMPOSE exec -T redis redis-cli ping 2>/dev/null | tr -d '[:space:]' || echo "")
check "Redis responds PONG" "$([ "$PONG" = "PONG" ] && echo true || echo false)"

POLICY=$($COMPOSE exec -T redis redis-cli CONFIG GET maxmemory-policy 2>/dev/null | tail -1 | tr -d '[:space:]' || echo "")
check "noeviction policy set" "$([ "$POLICY" = "noeviction" ] && echo true || echo false)"

TICK_RAW=$($COMPOSE exec -T redis redis-cli get "gametick:count" 2>/dev/null | tr -d '[:space:]' || echo "")
TICK=${TICK_RAW:-0}
if [ "$TICK" -gt 0 ] 2>/dev/null; then
  check "Game tick running (#$TICK)" "true"
else
  warn "Game tick not started yet — will start after first minute"
fi

echo ""
echo -e "${BOLD}SECTION 4 — SECURITY${NC}"
echo ""

echo -e "${CYAN}4.1 HTTP Security Headers${NC}"
HEADERS=$(curl -sI http://localhost:5000/api/v1/health 2>/dev/null)
check "X-Frame-Options: DENY"           "$(echo "$HEADERS" | grep -qi "x-frame-options: deny" && echo true || echo false)"
check "X-Content-Type-Options: nosniff" "$(echo "$HEADERS" | grep -qi "nosniff" && echo true || echo false)"
check "X-Request-ID present"            "$(echo "$HEADERS" | grep -qi "x-request-id" && echo true || echo false)"
check "Referrer-Policy present"         "$(echo "$HEADERS" | grep -qi "referrer-policy" && echo true || echo false)"
check "Content-Security-Policy"         "$(echo "$HEADERS" | grep -qi "content-security-policy" && echo true || echo false)"

echo ""
echo -e "${CYAN}4.2 CORS${NC}"
CORS_GOOD=$(curl -sI http://localhost:5000/api/v1/health -H "Origin: http://localhost:5173" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS allows localhost:5173" "$([ -n "$CORS_GOOD" ] && echo true || echo false)"

CORS_BAD=$(curl -sI --max-time 3 http://localhost:5000/api/v1/health -H "Origin: http://evil.com" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS blocks evil.com" "$([ -z "$CORS_BAD" ] && echo true || echo false)"

echo ""
echo -e "${CYAN}4.3 Auth Protection (must return 401)${NC}"
PROTECTED_ENDPOINTS=(
  "/api/v1/auth/me"
  "/api/v1/crimes"
  "/api/v1/bank/wallet"
  "/api/v1/gym"
  "/api/v1/credits"
  "/api/v1/notifications"
  "/api/v1/messages/inbox"
  "/api/v1/inventory"
  "/api/v1/jobs"
  "/api/v1/properties"
  "/api/v1/relationships"
  "/api/v1/headhunt/on-me"
  "/api/v1/church/status"
)
for ep in "${PROTECTED_ENDPOINTS[@]}"; do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "http://localhost:5000$ep" 2>/dev/null || echo "000")
  check "$ep → 401" "$([ "$STATUS" = "401" ] && echo true || echo false)"
done

echo ""
echo -e "${CYAN}4.4 Public Endpoints (must return 200)${NC}"
PUBLIC_ENDPOINTS=(
  "/api/v1/headhunt/board/public"
  "/api/v1/church/rings"
  "/api/v1/bank/global-stats"
  "/api/v1/church/records"
)
for ep in "${PUBLIC_ENDPOINTS[@]}"; do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "http://localhost:5000$ep" 2>/dev/null || echo "000")
  check "$ep → 200" "$([ "$STATUS" = "200" ] && echo true || echo false)"
done

echo ""
echo -e "${CYAN}4.5 Secrets Not In Git${NC}"
cd "$ROOT_DIR"
ENV_TRACKED=$(git ls-files backend/.env 2>/dev/null || echo "")
check ".env not committed" "$([ -z "$ENV_TRACKED" ] && echo true || echo false)"

FB_TRACKED=$(git ls-files backend/firebase-service-account.json 2>/dev/null || echo "")
check "firebase-service-account.json not committed" "$([ -z "$FB_TRACKED" ] && echo true || echo false)"

LIVE_KEYS=$(grep -rn 'sk_live_\|AIza[0-9A-Za-z_-]' backend/src frontend/src 2>/dev/null | grep -v node_modules || echo "")
check "No live API keys in source" "$([ -z "$LIVE_KEYS" ] && echo true || echo false)"

echo ""
echo -e "${BOLD}SECTION 5 — MONITORING${NC}"
echo ""

METRICS=$(curl -s --max-time 5 http://localhost:5000/api/health/metrics 2>/dev/null | head -1 || echo "")
check "Prometheus metrics endpoint" "$(echo "$METRICS" | grep -q "HELP" && echo true || echo false)"

PROM_UP=$(curl -s --max-time 5 "http://localhost:9090/api/v1/targets" 2>/dev/null | grep -o '"health":"up"' | head -1 || echo "")
check "Prometheus scraping backend" "$([ -n "$PROM_UP" ] && echo true || echo false)"

check "Grafana reachable" "$(http_ok http://localhost:3002/api/health)"

echo ""
echo -e "${BOLD}SECTION 6 — CODE QUALITY${NC}"
echo ""

echo -e "${CYAN}6.1 Linting${NC}"
BACKEND_LINT=$(npm --prefix backend run lint 2>&1 || echo "lint-error")
check "Backend lint clean" "$(echo "$BACKEND_LINT" | grep -q "lint-error\| error " && echo false || echo true)"

FRONTEND_LINT=$(npm --prefix frontend run lint 2>&1 || echo "lint-error")
check "Frontend lint clean" "$(echo "$FRONTEND_LINT" | grep -q "lint-error\| error " && echo false || echo true)"

echo ""
echo -e "${CYAN}6.2 Type Checking${NC}"
BACKEND_TC=$(npm --prefix backend run typecheck 2>&1 || echo "")
check "Backend typecheck clean" "$(echo "$BACKEND_TC" | grep -q "error TS" && echo false || echo true)"

FRONTEND_TC=$(cd "$ROOT_DIR/frontend" && npx tsc --noEmit 2>&1 || echo "")
check "Frontend typecheck clean" "$(echo "$FRONTEND_TC" | grep -q "error TS" && echo false || echo true)"

echo ""
echo -e "${CYAN}6.3 Tests${NC}"
BACKEND_TESTS=$(npm --prefix backend run test 2>&1 || echo "")
check "Backend unit tests pass" "$(echo "$BACKEND_TESTS" | grep -qi "passed" && echo true || echo false)"

FRONTEND_TESTS=$(npm --prefix frontend run test 2>&1 || echo "")
check "Frontend unit tests pass" "$(echo "$FRONTEND_TESTS" | grep -qi "passed" && echo true || echo false)"

echo ""
echo -e "${CYAN}6.4 Frontend Build${NC}"
FRONTEND_BUILD=$(npm --prefix frontend run build 2>&1 || echo "build-error")
check "Frontend builds successfully" "$(echo "$FRONTEND_BUILD" | grep -q "build-error\|error" && echo false || echo true)"

echo ""
echo -e "${BOLD}SECTION 7 — DOCUMENTATION${NC}"
echo ""

REQUIRED_DOCS=(
  "ARCHITECTURE.md"
  "INFRASTRUCTURE.md"
  "README.md"
  "docs/PLAN.md"
  "docs/SECURITY.md"
  "docs/TESTING.md"
  "docs/DEPLOYMENT.md"
  "docs/design/GAME_DESIGN_MASTER.md"
  "docs/systems/authentication.md"
  "docs/systems/bank.md"
  "docs/systems/infrastructure.md"
)
for doc in "${REQUIRED_DOCS[@]}"; do
  check "$doc exists" "$([ -f "$ROOT_DIR/$doc" ] && echo true || echo false)"
done

echo ""
echo -e "${BOLD}${CYAN}════════════════════════════════════════════════════${NC}"
TOTAL=$((PASS + FAIL + WARN))
echo -e "${BOLD}  RESULTS: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / ${YELLOW}$WARN warnings${NC} / $TOTAL total${NC}"
echo ""
if [ $FAIL -eq 0 ]; then
  echo -e "${BOLD}${GREEN}  LOCALHOST IS PERFECT ✅${NC}"
else
  echo -e "${BOLD}${RED}  FIX FAILURES BEFORE PROCEEDING ❌${NC}"
fi
echo -e "${BOLD}${CYAN}════════════════════════════════════════════════════${NC}"
echo ""
