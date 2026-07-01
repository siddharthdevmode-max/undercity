#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

PASS=0
FAIL=0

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

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE="docker compose -f $ROOT_DIR/infra/docker-compose.local.yml"

echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════════${NC}"
echo -e "${BOLD}${CYAN}  UNDERCITY PERFECT LOCALHOST VERIFICATION${NC}"
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════════${NC}"
echo ""

echo -e "${BOLD}SECTION 1: INFRASTRUCTURE${NC}"
echo ""

echo -e "${CYAN}1.1 Docker Stack${NC}"
for svc in "Backend API:http://localhost:5000/api/v1/health" \
           "Frontend:http://localhost:5173" \
           "Nginx:http://localhost:8080/api/v1/health" \
           "pgAdmin:http://localhost:5050" \
           "Redis GUI:http://localhost:8081" \
           "MailHog:http://localhost:8025" \
           "BullBoard:http://localhost:8083/health" \
           "Prometheus:http://localhost:9090/-/healthy"; do
  NAME=$(echo "$svc" | cut -d: -f1)
  URL=$(echo "$svc" | cut -d: -f2-)
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "$URL" 2>/dev/null || echo "000")
  check "$NAME reachable" "$([ "$STATUS" = "200" ] || [ "$STATUS" = "302" ] && echo true || echo false)"
done

echo ""
echo -e "${CYAN}1.2 Database${NC}"
DB_CMD="$COMPOSE exec -T db psql -U postgres -d undercity -tAc"
MIGRATIONS=$($DB_CMD "SELECT COUNT(*) FROM pgmigrations" 2>/dev/null | tr -d '[:space:]')
check "Migrations applied ($MIGRATIONS)" "$([ "$MIGRATIONS" -ge 44 ] && echo true || echo false)"

NEG_MONEY=$($DB_CMD "SELECT COUNT(*) FROM users WHERE money < 0" 2>/dev/null | tr -d '[:space:]')
check "No negative money ($NEG_MONEY)" "$([ "$NEG_MONEY" = "0" ] && echo true || echo false)"

NEG_CREDITS=$($DB_CMD "SELECT COUNT(*) FROM users WHERE credits < 0" 2>/dev/null | tr -d '[:space:]')
check "No negative credits ($NEG_CREDITS)" "$([ "$NEG_CREDITS" = "0" ] && echo true || echo false)"

DUP_UID=$($DB_CMD "SELECT COUNT(*) FROM (SELECT firebase_uid FROM users GROUP BY firebase_uid HAVING COUNT(*) > 1) x" 2>/dev/null | tr -d '[:space:]')
check "No duplicate UIDs ($DUP_UID)" "$([ "$DUP_UID" = "0" ] && echo true || echo false)"

ORPHAN=$($DB_CMD "SELECT COUNT(*) FROM bank_transactions bt LEFT JOIN users u ON u.id = bt.user_id WHERE u.id IS NULL" 2>/dev/null | tr -d '[:space:]')
check "No orphan bank tx ($ORPHAN)" "$([ "$ORPHAN" = "0" ] && echo true || echo false)"

echo ""
echo -e "${CYAN}1.3 Redis${NC}"
PONG=$($COMPOSE exec -T redis redis-cli ping 2>/dev/null | tr -d '[:space:]')
check "Redis responds PONG" "$([ "$PONG" = "PONG" ] && echo true || echo false)"

POLICY=$($COMPOSE exec -T redis redis-cli CONFIG GET maxmemory-policy 2>/dev/null | tail -1 | tr -d '[:space:]')
check "noeviction policy ($POLICY)" "$([ "$POLICY" = "noeviction" ] && echo true || echo false)"

QUEUES=$($COMPOSE exec -T redis redis-cli KEYS "bull:*:meta" 2>/dev/null | wc -l | tr -d '[:space:]')
check "8 BullMQ queues ($QUEUES)" "$([ "$QUEUES" = "8" ] && echo true || echo false)"

TICK=$($COMPOSE exec -T redis redis-cli get "gametick:count" 2>/dev/null | tr -d '[:space:]')
check "Game tick running (#$TICK)" "$([ "$TICK" -gt 0 ] 2>/dev/null && echo true || echo false)"

echo ""
echo -e "${CYAN}1.4 Express + Security${NC}"
HEADERS=$(curl -sI http://localhost:5000/api/v1/health 2>/dev/null)
check "X-Frame-Options: DENY" "$(echo "$HEADERS" | grep -qi "X-Frame-Options: DENY" && echo true || echo false)"
check "X-Content-Type-Options: nosniff" "$(echo "$HEADERS" | grep -qi "nosniff" && echo true || echo false)"
check "X-Request-ID present" "$(echo "$HEADERS" | grep -qi "X-Request-ID" && echo true || echo false)"
check "X-API-Version present" "$(echo "$HEADERS" | grep -qi "X-API-Version" && echo true || echo false)"
check "Referrer-Policy present" "$(echo "$HEADERS" | grep -qi "Referrer-Policy" && echo true || echo false)"
check "CSP present" "$(echo "$HEADERS" | grep -qi "Content-Security-Policy" && echo true || echo false)"

CORS_OK=$(curl -sI http://localhost:5000/api/v1/health -H "Origin: http://localhost:5173" 2>/dev/null | grep -i "access-control-allow-origin" | head -1)
check "CORS allows localhost:5173" "$([ -n "$CORS_OK" ] && echo true || echo false)"

CORS_EVIL=$(curl -sI --max-time 3 http://localhost:5000/api/v1/health -H "Origin: http://evil.com" 2>/dev/null | grep -i "access-control-allow-origin" || true)
check "CORS blocks evil origin" "$([ -z "$CORS_EVIL" ] && echo true || echo false)"

echo ""
echo -e "${CYAN}1.5 Auth Protection${NC}"
for ep in /api/v1/auth/me /api/v1/crimes /api/v1/bank/wallet /api/v1/gym \
          /api/v1/credits /api/v1/relationships /api/v1/headhunt/on-me \
          /api/v1/church/status /api/v1/notifications /api/v1/messages/inbox \
          /api/v1/inventory /api/v1/jobs /api/v1/properties; do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "http://localhost:5000$ep" 2>/dev/null)
  check "$ep → 401" "$([ "$STATUS" = "401" ] && echo true || echo false)"
done

echo ""
echo -e "${CYAN}1.6 Public Endpoints${NC}"
for ep in "/api/v1/headhunt/board/public" "/api/v1/church/rings" "/api/v1/bank/global-stats" "/api/v1/church/records"; do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "http://localhost:5000$ep" 2>/dev/null)
  check "$ep → 200" "$([ "$STATUS" = "200" ] && echo true || echo false)"
done

echo ""
echo -e "${CYAN}1.7 Metrics${NC}"
METRICS=$(curl -s --max-time 5 http://localhost:5000/api/health/metrics 2>/dev/null | head -1)
check "Prometheus metrics endpoint" "$(echo "$METRICS" | grep -q "HELP" && echo true || echo false)"

PROM_TARGET=$(curl -s --max-time 5 http://localhost:9090/api/v1/targets 2>/dev/null | grep -o '"health":"up"' | head -1)
check "Prometheus scraping backend" "$([ -n "$PROM_TARGET" ] && echo true || echo false)"

echo ""
echo -e "${CYAN}1.8 Security (git)${NC}"
cd "$ROOT_DIR"
check ".env not committed" "$(git ls-files backend/.env | grep -q . && echo false || echo true)"
check "firebase SA not committed" "$(git ls-files backend/firebase-service-account.json | grep -q . && echo false || echo true)"
check "No API keys in source" "$(grep -rn 'sk_live_\|AIza[0-9A-Za-z_-]' backend/src frontend/src 2>/dev/null | grep -v node_modules | head -1 | grep -q . && echo false || echo true)"

echo ""
echo -e "${BOLD}SECTION 3: CODE QUALITY${NC}"
echo ""

LINT=$(npm --prefix backend run lint 2>&1 | tail -1)
check "Backend lint clean" "$(echo "$LINT" | grep -q "error" && echo false || echo true)"

TC=$(npm --prefix backend run typecheck 2>&1 | tail -1)
check "Backend typecheck clean" "$(echo "$TC" | grep -q "error" && echo false || echo true)"

FLINT=$(npm --prefix frontend run lint 2>&1 | tail -1)
check "Frontend lint clean" "$(echo "$FLINT" | grep -q "error" && echo false || echo true)"

FBUILD=$(npm --prefix frontend run build 2>&1 | tail -1)
check "Frontend build clean" "$(echo "$FBUILD" | grep -q "built in" && echo true || echo false)"

BTESTS=$(npm --prefix backend run test 2>&1 | grep "Tests" | tail -1)
check "Backend tests pass" "$(echo "$BTESTS" | grep -q "passed" && echo true || echo false)"

FTESTS=$(npm --prefix frontend run test 2>&1 | grep "Tests" | tail -1)
check "Frontend tests pass" "$(echo "$FTESTS" | grep -q "passed" && echo true || echo false)"

echo ""
echo -e "${BOLD}SECTION 4: DOCUMENTATION${NC}"
echo ""

for doc in docs/NAMING.md docs/design/GAME_DESIGN_MASTER.md INFRASTRUCTURE.md \
           docs/systems/infrastructure.md docs/systems/authentication.md \
           docs/systems/bank.md docs/systems/pillar.md \
           docs/systems/headhunt.md docs/systems/credits.md; do
  check "$doc exists" "$([ -f "$ROOT_DIR/$doc" ] && echo true || echo false)"
done

echo ""
echo -e "${BOLD}═══════════════════════════════════════════════${NC}"
TOTAL=$((PASS + FAIL))
echo -e "${BOLD}  RESULTS: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / $TOTAL total${NC}"
if [ $FAIL -eq 0 ]; then
  echo -e "${BOLD}${GREEN}  ALL CHECKS PASSED ✅${NC}"
else
  echo -e "${BOLD}${RED}  SOME CHECKS FAILED ❌${NC}"
fi
echo -e "${BOLD}═══════════════════════════════════════════════${NC}"
echo ""
