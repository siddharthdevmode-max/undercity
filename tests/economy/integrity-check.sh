#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

PASS=0
FAIL=0
COMPOSE="docker compose -f infra/docker-compose.local.yml"
DB="$COMPOSE exec -T db psql -U postgres -d undercity -tAc"

check() {
  if [ "$2" = "true" ]; then
    echo -e "  ${GREEN}✅ $1${NC}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}❌ $1${NC}"
    FAIL=$((FAIL + 1))
  fi
}

echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}"
echo -e "${BOLD}${CYAN}  UNDERCITY — ECONOMY INTEGRITY CHECK${NC}"
echo -e "${BOLD}${CYAN}  $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}"

echo -e "\n${BOLD}BALANCE INTEGRITY${NC}"

V=$($DB "SELECT COUNT(*) FROM users WHERE money < 0" | tr -d '[:space:]')
check "No negative money balances ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM users WHERE credits < 0" | tr -d '[:space:]')
check "No negative credit balances ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM users WHERE energy < 0" | tr -d '[:space:]')
check "No negative energy ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM users WHERE nerve < 0" | tr -d '[:space:]')
check "No negative nerve ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM users WHERE life < 0" | tr -d '[:space:]')
check "No negative life ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM users WHERE strength < 0 OR speed < 0 OR defense < 0 OR dexterity < 0" | tr -d '[:space:]')
check "No negative stats ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

echo -e "\n${BOLD}REFERENTIAL INTEGRITY${NC}"

V=$($DB "SELECT COUNT(*) FROM bank_transactions bt LEFT JOIN users u ON u.id = bt.user_id WHERE u.id IS NULL" | tr -d '[:space:]')
check "No orphan bank transactions ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM gym_subscriptions gs LEFT JOIN users u ON u.id = gs.user_id WHERE u.id IS NULL" | tr -d '[:space:]')
check "No orphan gym subscriptions ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM gym_subscriptions gs LEFT JOIN gyms g ON g.id = gs.gym_id WHERE g.id IS NULL" | tr -d '[:space:]')
check "No gym subs pointing to deleted gyms ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM referrals r LEFT JOIN users u ON u.id = r.referrer_id WHERE u.id IS NULL" | tr -d '[:space:]')
check "No orphan referrals ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

echo -e "\n${BOLD}UNIQUENESS CONSTRAINTS${NC}"

V=$($DB "SELECT COUNT(*) FROM (SELECT firebase_uid FROM users WHERE deleted_at IS NULL GROUP BY firebase_uid HAVING COUNT(*) > 1) x" | tr -d '[:space:]')
check "No duplicate firebase UIDs ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM (SELECT LOWER(username) FROM users WHERE deleted_at IS NULL GROUP BY LOWER(username) HAVING COUNT(*) > 1) x" | tr -d '[:space:]')
check "No duplicate usernames ($V)" "$([ "$V" = "0" ] && echo true || echo false)"

echo -e "\n${BOLD}DATA SANITY${NC}"

V=$($DB "SELECT COUNT(*) FROM gyms" | tr -d '[:space:]')
check "50 gyms exist ($V)" "$([ "$V" = "50" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM crimes" | tr -d '[:space:]')
check "25 crimes exist ($V)" "$([ "$V" = "25" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM ring_types" | tr -d '[:space:]')
check "6 ring types exist ($V)" "$([ "$V" = "6" ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM cities" | tr -d '[:space:]')
check "Cities seeded ($V > 0)" "$([ "$V" -gt 0 ] && echo true || echo false)"

V=$($DB "SELECT COUNT(*) FROM jobs" | tr -d '[:space:]')
check "Jobs seeded ($V > 0)" "$([ "$V" -gt 0 ] && echo true || echo false)"

echo -e "\n${BOLD}ANALYTICS ISOLATION${NC}"

V=$($DB "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'analytics'" | tr -d '[:space:]')
check "Analytics schema has tables ($V)" "$([ "$V" -ge 4 ] && echo true || echo false)"

echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}"
TOTAL=$((PASS + FAIL))
echo -e "${BOLD}  ECONOMY RESULTS: ${GREEN}$PASS passed${NC} / ${RED}$FAIL failed${NC} / $TOTAL total${NC}"
[ $FAIL -eq 0 ] && \
  echo -e "${BOLD}${GREEN}  ECONOMY INTEGRITY: CLEAN ✅${NC}" || \
  echo -e "${BOLD}${RED}  ECONOMY INTEGRITY: ISSUES FOUND ❌${NC}"
echo ""
