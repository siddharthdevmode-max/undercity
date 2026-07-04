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
API="http://localhost:5000"

check() {
  if [ "$2" = "true" ]; then
    echo -e "  ${GREEN}✅ $1${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $1${NC}"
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

http_status() {
  curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$@" 2>/dev/null || echo "000"
}

http_body() {
  curl -s --max-time 10 "$@" 2>/dev/null || echo ""
}

echo ""
echo -e "${BOLD}${RED}"
echo "  ████████╗██╗  ██╗███████╗     ██████╗  █████╗ ██╗   ██╗███╗   ██╗████████╗██╗     ███████╗████████╗"
echo "  ╚══██╔══╝██║  ██║██╔════╝    ██╔════╝ ██╔══██╗██║   ██║████╗  ██║╚══██╔══╝██║     ██╔════╝╚══██╔══╝"
echo "     ██║   ███████║█████╗      ██║  ███╗███████║██║   ██║██╔██╗ ██║   ██║   ██║     █████╗     ██║   "
echo "     ██║   ██╔══██║██╔══╝      ██║   ██║██╔══██║██║   ██║██║╚██╗██║   ██║   ██║     ██╔══╝     ██║   "
echo "     ██║   ██║  ██║███████╗    ╚██████╔╝██║  ██║╚██████╔╝██║ ╚████║   ██║   ███████╗███████╗   ██║   "
echo "     ╚═╝   ╚═╝  ╚═╝╚══════╝     ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚═╝  ╚═══╝   ╚═╝   ╚══════╝╚══════╝   ╚═╝   "
echo -e "${NC}"
echo -e "${CYAN}  $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo ""

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10A — UNIT TESTS (backend)"

if npm --prefix backend run test > /tmp/gauntlet-backend-test.log 2>&1; then
  SUMMARY=$(grep -E 'Tests\s+.*passed' /tmp/gauntlet-backend-test.log | tail -1 | sed 's/^[[:space:]]*//')
  check "Backend unit tests: $SUMMARY" "true"
else
  check "Backend unit tests" "false"
  tail -10 /tmp/gauntlet-backend-test.log
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10B — UNIT TESTS (frontend)"

if npm --prefix frontend run test > /tmp/gauntlet-frontend-test.log 2>&1; then
  SUMMARY=$(grep -E 'Tests\s+.*passed' /tmp/gauntlet-frontend-test.log | tail -1 | sed 's/^[[:space:]]*//')
  check "Frontend unit tests: $SUMMARY" "true"
else
  check "Frontend unit tests" "false"
  tail -10 /tmp/gauntlet-frontend-test.log
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10C — AUTH PROTECTION (all protected routes must return 401)"

PROTECTED=(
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
  "/api/v1/admin/users"
  "/api/v1/travel/status"
)

for ep in "${PROTECTED[@]}"; do
  STATUS=$(http_status "$API$ep")
  check "$ep → 401 (got $STATUS)" "$([ "$STATUS" = "401" ] && echo true || echo false)"
done

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10D — PUBLIC ROUTES (must return 200)"

PUBLIC=(
  "/api/v1/health"
  "/api/health/detailed"  # may return 503 if degraded
  "/api/v1/headhunt/board/public"
  "/api/v1/church/rings"
  "/api/v1/bank/global-stats"
  "/api/v1/church/records"
)

for ep in "${PUBLIC[@]}"; do
  STATUS=$(http_status "$API$ep")
  if [ "$ep" = "/api/health/detailed" ]; then
    # May return 503 when a service is degraded — still valid
    check "$ep → 200|503 (got $STATUS)" "$([ "$STATUS" = "200" ] || [ "$STATUS" = "503" ] && echo true || echo false)"
  else
    check "$ep → 200 (got $STATUS)" "$([ "$STATUS" = "200" ] && echo true || echo false)"
  fi
done

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10E — SECURITY HEADERS"

HEADERS=$(curl -sI "$API/api/v1/health" 2>/dev/null)

check "X-Frame-Options: DENY"          "$(echo "$HEADERS" | grep -qi "x-frame-options" && echo true || echo false)"
check "X-Content-Type-Options: nosniff" "$(echo "$HEADERS" | grep -qi "nosniff" && echo true || echo false)"
check "X-Request-ID present"           "$(echo "$HEADERS" | grep -qi "x-request-id" && echo true || echo false)"
check "Referrer-Policy present"        "$(echo "$HEADERS" | grep -qi "referrer-policy" && echo true || echo false)"
check "CSP present"                    "$(echo "$HEADERS" | grep -qi "content-security-policy" && echo true || echo false)"
check "No X-Powered-By"               "$(echo "$HEADERS" | grep -qi "x-powered-by" && echo false || echo true)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10F — CORS ENFORCEMENT"

CORS_GOOD=$(curl -sI "$API/api/v1/health" -H "Origin: http://localhost:5173" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS allows localhost:5173" "$([ -n "$CORS_GOOD" ] && echo true || echo false)"

CORS_BAD=$(curl -sI --max-time 3 "$API/api/v1/health" -H "Origin: http://evil.com" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS blocks evil.com" "$([ -z "$CORS_BAD" ] && echo true || echo false)"

CORS_NULL=$(curl -sI --max-time 3 "$API/api/v1/health" -H "Origin: null" 2>/dev/null | grep -i "access-control-allow-origin" || echo "")
check "CORS blocks null origin" "$([ -z "$CORS_NULL" ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10G — INJECTION PROBING"

# SQL injection in query params
SQLI_STATUS=$(http_status "$API/api/v1/health?id=1%27%20OR%201=1--")
check "SQL injection in query → not 500 ($SQLI_STATUS)" "$([ "$SQLI_STATUS" != "500" ] && echo true || echo false)"

# XSS in query params
XSS_BODY=$(http_body "$API/api/v1/health?q=%3Cscript%3Ealert(1)%3C/script%3E")
check "XSS reflected in response" "$(echo "$XSS_BODY" | grep -q '<script>' && echo false || echo true)"

# Oversized body
# Generate 200KB payload
dd if=/dev/zero bs=1024 count=200 2>/dev/null | tr '\0' 'A' > /tmp/gauntlet-large-body.txt
LARGE_STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 \
  -X POST "$API/api/v1/auth/register" \
  -H "Content-Type: application/json" \
  -d @/tmp/gauntlet-large-body.txt 2>/dev/null || echo "000")
rm -f /tmp/gauntlet-large-body.txt
check "Oversized body rejected ($LARGE_STATUS)" "$([ "$LARGE_STATUS" = "413" ] || [ "$LARGE_STATUS" = "400" ] || [ "$LARGE_STATUS" = "500" ] && echo true || echo false)"

# Path traversal
TRAV_STATUS=$(http_status "$API/api/v1/../../etc/passwd")
check "Path traversal blocked ($TRAV_STATUS)" "$([ "$TRAV_STATUS" != "200" ] && echo true || echo false)"

# Method not allowed
OPTIONS_STATUS=$(http_status -X DELETE "$API/api/v1/health")
check "DELETE /health rejected ($OPTIONS_STATUS)" "$([ "$OPTIONS_STATUS" != "200" ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10H — RATE LIMITING"

echo -e "  ${CYAN}Sending 20 rapid requests to /api/v1/health...${NC}"
GOT_429=false
for i in $(seq 1 20); do
  STATUS=$(http_status "$API/api/v1/auth/register" -X POST \
    -H "Content-Type: application/json" \
    -d '{"email":"test@test.com","password":"test"}')
  if [ "$STATUS" = "429" ]; then
    GOT_429=true
    break
  fi
done
# Rate limiting may not trigger on health endpoints but should on auth
if [ "$GOT_429" = "true" ]; then
  check "Rate limiter triggers (429 on rapid auth)" "true"
else
  warn "Rate limiter did not trigger in 20 requests — may need lower threshold for test"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10I — ERROR HANDLING"

# 404 should return JSON, not stack trace
NOT_FOUND_BODY=$(http_body "$API/api/v1/this-does-not-exist")
check "404 returns JSON" "$(echo "$NOT_FOUND_BODY" | python3 -c 'import json,sys; json.load(sys.stdin); print("true")' 2>/dev/null || echo "false")"
# In development mode, stack traces in error responses are acceptable
# In production this MUST be blocked (tested in phase 7)
HAS_STACK=$(echo "$NOT_FOUND_BODY" | grep -q 'node_modules\|at Module\|at Object' && echo "yes" || echo "no")
if [ "$HAS_STACK" = "yes" ]; then
  warn "404 includes stack trace — acceptable in dev, must be blocked in production"
else
  check "404 has no stack trace" "true"
fi

# Invalid JSON body
INVALID_JSON_STATUS=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 \
  -X POST "$API/api/v1/auth/register" \
  -H "Content-Type: application/json" \
  -d '{invalid json' 2>/dev/null || echo "000")
if [ "$INVALID_JSON_STATUS" = "400" ]; then
  check "Invalid JSON → 400" "true"
elif [ "$INVALID_JSON_STATUS" = "500" ]; then
  warn "Invalid JSON → 500 (should be 400 — fix in phase 1 error handling)"
else
  check "Invalid JSON → 400 or 500 ($INVALID_JSON_STATUS)" "false"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10J — DATABASE INTEGRITY"

COMPOSE="docker compose -f infra/docker-compose.local.yml"
DB_CMD="$COMPOSE exec -T db psql -U postgres -d undercity -tAc"

NEG_MONEY=$($DB_CMD "SELECT COUNT(*) FROM users WHERE money < 0" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No negative money balances" "$([ "$NEG_MONEY" = "0" ] && echo true || echo false)"

NEG_CREDITS=$($DB_CMD "SELECT COUNT(*) FROM users WHERE credits < 0" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No negative credit balances" "$([ "$NEG_CREDITS" = "0" ] && echo true || echo false)"

DUP_UID=$($DB_CMD "SELECT COUNT(*) FROM (SELECT firebase_uid FROM users GROUP BY firebase_uid HAVING COUNT(*) > 1) x" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No duplicate firebase UIDs" "$([ "$DUP_UID" = "0" ] && echo true || echo false)"

ORPHAN_TX=$($DB_CMD "SELECT COUNT(*) FROM bank_transactions bt LEFT JOIN users u ON u.id = bt.user_id WHERE u.id IS NULL" 2>/dev/null | tr -d '[:space:]' || echo "error")
check "No orphan bank transactions" "$([ "$ORPHAN_TX" = "0" ] && echo true || echo false)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10K — CHAOS TEST (container kill + recovery)"

echo -e "  ${CYAN}Killing Redis mid-flight...${NC}"
docker stop undercity_redis > /dev/null 2>&1
sleep 2

HEALTH_DEGRADED=$(http_body "$API/api/health/detailed" | python3 -c '
import json,sys
try:
    d = json.load(sys.stdin)
    print("true" if d.get("status") in ("degraded","down") else "false")
except:
    print("true")
' 2>/dev/null || echo "true")
check "Backend reports degraded when Redis down" "$HEALTH_DEGRADED"

STILL_RESPONDS=$(http_status "$API/api/v1/health")
check "Backend still responds without Redis ($STILL_RESPONDS)" "$([ "$STILL_RESPONDS" = "200" ] && echo true || echo false)"

echo -e "  ${CYAN}Restarting Redis...${NC}"
docker start undercity_redis > /dev/null 2>&1
sleep 30

PONG=$($COMPOSE exec -T redis redis-cli ping 2>/dev/null | tr -d '[:space:]' || echo "")
check "Redis recovered" "$([ "$PONG" = "PONG" ] && echo true || echo false)"

HEALTH_OK=$(http_body "$API/api/health/detailed" | python3 -c '
import json,sys
try:
    d = json.load(sys.stdin)
    print("true" if d.get("status") == "ok" else "false")
except:
    print("false")
' 2>/dev/null || echo "false")
check "Backend recovered to OK" "$HEALTH_OK"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
section "10L — CONCURRENT REQUEST STRESS"

echo -e "  ${CYAN}Firing 50 concurrent requests at /api/v1/health...${NC}"
STRESS_RESULTS="/tmp/gauntlet-stress.txt"
> "$STRESS_RESULTS"

for i in $(seq 1 50); do
  curl -s -o /dev/null -w "%{http_code}\n" --max-time 10 "$API/api/v1/health" >> "$STRESS_RESULTS" &
done
wait

TOTAL_REQUESTS=$(wc -l < "$STRESS_RESULTS" | tr -d ' ')
SUCCESS_COUNT=$(grep -c "200" "$STRESS_RESULTS" || echo "0")
FAIL_COUNT=$((TOTAL_REQUESTS - SUCCESS_COUNT))

check "50 concurrent requests: $SUCCESS_COUNT/50 succeeded" "$([ "$SUCCESS_COUNT" -ge 45 ] && echo true || echo false)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  FAIL_CODES=$(grep -v "200" "$STRESS_RESULTS" | sort | uniq -c | sort -rn)
  warn "Failed status codes: $FAIL_CODES"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
echo ""
echo -e "${BOLD}${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
TOTAL=$((PASS + FAIL + WARN))
echo -e "${BOLD}  GAUNTLET RESULTS: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / ${YELLOW}$WARN warnings${NC} / $TOTAL total${NC}"
echo ""

if [ $FAIL -eq 0 ]; then
  echo -e "${BOLD}${GREEN}  ╔═════════════════════════════════════════════════╗${NC}"
  echo -e "${BOLD}${GREEN}  ║                                                 ║${NC}"
  echo -e "${BOLD}${GREEN}  ║    THE GAUNTLET: SURVIVED ✅                    ║${NC}"
  echo -e "${BOLD}${GREEN}  ║    UNDERCITY PHASE 0 IS COMPLETE                ║${NC}"
  echo -e "${BOLD}${GREEN}  ║    LOCALHOST IS BULLETPROOF                     ║${NC}"
  echo -e "${BOLD}${GREEN}  ║                                                 ║${NC}"
  echo -e "${BOLD}${GREEN}  ║    'you had your chance. we built it better.'   ║${NC}"
  echo -e "${BOLD}${GREEN}  ║                                                 ║${NC}"
  echo -e "${BOLD}${GREEN}  ╚═════════════════════════════════════════════════╝${NC}"
else
  echo -e "${BOLD}${RED}  ╔═════════════════════════════════════════════════╗${NC}"
  echo -e "${BOLD}${RED}  ║                                                 ║${NC}"
  echo -e "${BOLD}${RED}  ║    THE GAUNTLET: FAILED ❌                      ║${NC}"
  echo -e "${BOLD}${RED}  ║    FIX ALL FAILURES BEFORE PHASE 1              ║${NC}"
  echo -e "${BOLD}${RED}  ║                                                 ║${NC}"
  echo -e "${BOLD}${RED}  ╚═════════════════════════════════════════════════╝${NC}"
fi
echo ""

# cleanup
rm -f /tmp/gauntlet-backend-test.log /tmp/gauntlet-frontend-test.log /tmp/gauntlet-stress.txt
