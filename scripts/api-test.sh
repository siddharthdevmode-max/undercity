#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

API="http://localhost:5000"
PASS=0
FAIL=0

check() {
  if [ "$2" = "true" ]; then
    echo -e "  ${GREEN}✅ $1${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $1${NC}"
    FAIL=$((FAIL + 1))
  fi
}

status() {
  curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$@" 2>/dev/null || echo "000"
}

echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}"
echo -e "${BOLD}${CYAN}  UNDERCITY — API MANUAL TEST${NC}"
echo -e "${BOLD}${CYAN}  $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}"

# ── Public endpoints (must return 200) ──────────────────────
echo -e "\n${BOLD}PUBLIC ENDPOINTS${NC}"
PUBLIC=(
  "/api/v1/health"
  "/api/health/detailed"
  "/api/v1/stats/live"
  "/api/v1/stats/tick"
  "/api/v1/headhunt/board/public"
  "/api/v1/church/rings"
  "/api/v1/church/records"
  "/api/v1/bank/global-stats"
  "/api/v1/calendar/general"
)
for ep in "${PUBLIC[@]}"; do
  CODE=$(status "$API$ep")
  check "$ep → $CODE" "$([ "$CODE" = "200" ] && echo true || echo false)"
done

# ── Protected endpoints (must return 401) ───────────────────
echo -e "\n${BOLD}PROTECTED ENDPOINTS (expect 401)${NC}"
PROTECTED=(
  "/api/v1/auth/me"
  "/api/v1/crimes"
  "/api/v1/bank/wallet"
  "/api/v1/gym"
  "/api/v1/gym/available"
  "/api/v1/gym/subscriptions"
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
  "/api/v1/referral/my-code"
  "/api/v1/referral/stats"
  "/api/v1/calendar/personal"
  "/api/v1/battle-stats"
)
for ep in "${PROTECTED[@]}"; do
  CODE=$(status "$API$ep")
  check "$ep → $CODE" "$([ "$CODE" = "401" ] && echo true || echo false)"
done

# ── POST endpoints without auth (must return 401) ──────────
echo -e "\n${BOLD}POST ENDPOINTS WITHOUT AUTH (expect 401)${NC}"
POST_PROTECTED=(
  "/api/v1/gym/train"
  "/api/v1/gym/subscribe"
  "/api/v1/bank/transfer"
  "/api/v1/church/tithe"
  "/api/v1/headhunt/place"
  "/api/v1/auth/logout"
  "/api/v1/referral/apply"
)
for ep in "${POST_PROTECTED[@]}"; do
  CODE=$(status -X POST "$API$ep" -H "Content-Type: application/json" -d '{}')
  check "POST $ep → $CODE" "$([ "$CODE" = "401" ] && echo true || echo false)"
done

# ── Error handling ─────────────────────────────────────────
echo -e "\n${BOLD}ERROR HANDLING${NC}"

CODE=$(status -X POST "$API/api/v1/auth/register" \
  -H "Content-Type: application/json" -d '{bad json')
check "Invalid JSON → 400 (got $CODE)" "$([ "$CODE" = "400" ] && echo true || echo false)"

CODE=$(status "$API/api/v1/this-does-not-exist")
check "Unknown route → 404 (got $CODE)" "$([ "$CODE" = "404" ] && echo true || echo false)"

BODY=$(curl -s --max-time 5 "$API/api/v1/this-does-not-exist")
echo "$BODY" | grep -q "node_modules\|at Module" && \
  check "No stack trace in 404" "false" || \
  check "No stack trace in 404" "true"

# ── Security headers ───────────────────────────────────────
echo -e "\n${BOLD}SECURITY HEADERS${NC}"
HEADERS=$(curl -sI --max-time 5 "$API/api/v1/health")
echo "$HEADERS" | grep -qi "x-frame-options" && check "X-Frame-Options" "true" || check "X-Frame-Options" "false"
echo "$HEADERS" | grep -qi "x-content-type-options" && check "X-Content-Type-Options" "true" || check "X-Content-Type-Options" "false"
echo "$HEADERS" | grep -qi "x-request-id" && check "X-Request-ID" "true" || check "X-Request-ID" "false"
echo "$HEADERS" | grep -qi "referrer-policy" && check "Referrer-Policy" "true" || check "Referrer-Policy" "false"
echo "$HEADERS" | grep -qi "content-security-policy" && check "CSP" "true" || check "CSP" "false"
echo "$HEADERS" | grep -qi "x-powered-by" && check "No X-Powered-By" "false" || check "No X-Powered-By" "true"

# ── CORS ───────────────────────────────────────────────────
echo -e "\n${BOLD}CORS ENFORCEMENT${NC}"
GOOD=$(curl -sI --max-time 5 "$API/api/v1/health" -H "Origin: http://localhost:5173" | grep -i "access-control-allow-origin")
[ -n "$GOOD" ] && check "CORS allows localhost:5173" "true" || check "CORS allows localhost:5173" "false"

BAD=$(curl -sI --max-time 5 "$API/api/v1/health" -H "Origin: http://evil.com" | grep -i "access-control-allow-origin")
[ -z "$BAD" ] && check "CORS blocks evil.com" "true" || check "CORS blocks evil.com" "false"

# ── Response format ────────────────────────────────────────
echo -e "\n${BOLD}RESPONSE FORMAT${NC}"
BODY=$(curl -s --max-time 5 "$API/api/v1/health")
echo "$BODY" | python3 -c "import json,sys; json.load(sys.stdin)" 2>/dev/null && \
  check "Health returns valid JSON" "true" || check "Health returns valid JSON" "false"

BODY=$(curl -s --max-time 5 "$API/api/v1/bank/global-stats")
echo "$BODY" | python3 -c "import json,sys; json.load(sys.stdin)" 2>/dev/null && \
  check "Bank stats returns valid JSON" "true" || check "Bank stats returns valid JSON" "false"

# ── Summary ────────────────────────────────────────────────
echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}"
TOTAL=$((PASS + FAIL))
echo -e "${BOLD}  API TEST RESULTS: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / $TOTAL total${NC}"
if [ $FAIL -eq 0 ]; then
  echo -e "${BOLD}${GREEN}  ALL API CHECKS PASSED ✅${NC}"
else
  echo -e "${BOLD}${RED}  FIX FAILURES BEFORE RELEASE ❌${NC}"
fi
echo ""
