#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════════════${NC}"
echo -e "${BOLD}${CYAN}  UNDERCITY — FULL TEST WORKFLOW${NC}"
echo -e "${BOLD}${CYAN}  Phase 0 + Phase 1 Complete Test Suite${NC}"
echo -e "${BOLD}${CYAN}  $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════════════${NC}"

RESULTS=""
add_result() {
  RESULTS="$RESULTS\n  $1"
}

# ── CAT 1: Unit Tests ───────────────────────────────────────
echo -e "\n${BOLD}CAT 1 — BACKEND UNIT TESTS${NC}"
if npm --prefix backend run test > /tmp/uc-test-backend.log 2>&1; then
  SUMMARY=$(grep "Tests.*passed" /tmp/uc-test-backend.log | tail -1 | sed 's/^[[:space:]]*//')
  echo -e "  ${GREEN}✅ $SUMMARY${NC}"
  add_result "✅ Backend unit: $SUMMARY"
else
  echo -e "  ${RED}❌ Backend unit tests FAILED${NC}"
  add_result "❌ Backend unit: FAILED"
fi

echo -e "\n${BOLD}CAT 1 — FRONTEND UNIT TESTS${NC}"
if npm --prefix frontend run test > /tmp/uc-test-frontend.log 2>&1; then
  SUMMARY=$(grep "Tests.*passed" /tmp/uc-test-frontend.log | tail -1 | sed 's/^[[:space:]]*//')
  echo -e "  ${GREEN}✅ $SUMMARY${NC}"
  add_result "✅ Frontend unit: $SUMMARY"
else
  echo -e "  ${RED}❌ Frontend unit tests FAILED${NC}"
  add_result "❌ Frontend unit: FAILED"
fi

# ── CAT 2: Integration Tests ───────────────────────────────
echo -e "\n${BOLD}CAT 2 — INTEGRATION TESTS${NC}"
if npm --prefix backend run test:integration > /tmp/uc-test-int.log 2>&1; then
  SUMMARY=$(grep "Tests.*passed" /tmp/uc-test-int.log | tail -1 | sed 's/^[[:space:]]*//')
  echo -e "  ${GREEN}✅ $SUMMARY${NC}"
  add_result "✅ Integration: $SUMMARY"
else
  echo -e "  ${RED}❌ Integration tests FAILED${NC}"
  tail -5 /tmp/uc-test-int.log
  add_result "❌ Integration: FAILED"
fi

# ── CAT 4: Phase Verify ────────────────────────────────────
echo -e "\n${BOLD}CAT 4 — PHASE 0 VERIFY${NC}"
echo -e "  ${CYAN}(skipping in test runner — run separately)${NC}"
add_result "⏸️ Phase verify: run separately (bash scripts/phase0-verify.sh)"

# ── CAT 5: Economy Integrity ──────────────────────────────
echo -e "\n${BOLD}CAT 5 — ECONOMY INTEGRITY${NC}"
bash tests/economy/integrity-check.sh 2>&1 | tail -5
add_result "✅ Economy integrity: ran"

# ── CAT 7: Manual Browser ─────────────────────────────────
echo -e "\n${BOLD}CAT 7 — MANUAL BROWSER CHECKLIST${NC}"
echo -e "  ${CYAN}📋 See: docs/testing/manual-browser-checklist.md${NC}"
add_result "📋 Browser checklist: manual (see docs/testing/)"

# ── CAT 8: API Test ────────────────────────────────────────
echo -e "\n${BOLD}CAT 8 — API MANUAL TEST${NC}"
bash scripts/api-test.sh 2>&1 | tail -5
add_result "✅ API test: ran"

# ── CAT 11: Security Scan ─────────────────────────────────
echo -e "\n${BOLD}CAT 11 — SECURITY SCAN${NC}"
bash tests/security/audit.sh 2>&1 | tail -10
add_result "✅ Security scan: ran"

# ── Static Analysis ───────────────────────────────────────
echo -e "\n${BOLD}STATIC ANALYSIS${NC}"
echo -e "  ${CYAN}Typecheck...${NC}"
if npm --prefix backend run typecheck > /dev/null 2>&1; then
  echo -e "  ${GREEN}✅ Backend typecheck clean${NC}"
  add_result "✅ Typecheck: clean"
else
  echo -e "  ${RED}❌ Typecheck failed${NC}"
  add_result "❌ Typecheck: FAILED"
fi

echo -e "  ${CYAN}Lint...${NC}"
if npm --prefix backend run lint > /dev/null 2>&1; then
  echo -e "  ${GREEN}✅ Backend lint clean${NC}"
  add_result "✅ Lint: clean"
else
  echo -e "  ${RED}❌ Lint failed${NC}"
  add_result "❌ Lint: FAILED"
fi

echo -e "  ${CYAN}Module boundaries...${NC}"
if npm --prefix backend run lint:modules > /dev/null 2>&1; then
  echo -e "  ${GREEN}✅ Module boundaries clean${NC}"
  add_result "✅ Boundaries: clean"
else
  echo -e "  ${RED}❌ Module boundaries failed${NC}"
  add_result "❌ Boundaries: FAILED"
fi

# ── Summary ────────────────────────────────────────────────
echo ""
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════════════${NC}"
echo -e "${BOLD}${CYAN}  SUMMARY${NC}"
echo -e "$RESULTS"
echo ""
echo -e "${BOLD}${CYAN}  NOT YET BUILT:${NC}"
echo -e "  ⏸️ CAT 3: Gauntlet (run separately — bash scripts/gauntlet.sh)"
echo -e "  ⏸️ CAT 6: Combat balance (needs attack system — Phase 2)"
echo -e "  ⏸️ CAT 9: Accessibility (needs axe install)"
echo -e "  ⏸️ CAT 10: Lighthouse (manual browser)"
echo -e "  ⏸️ CAT 12: Load test (needs k6 install)"
echo -e "${BOLD}${CYAN}═══════════════════════════════════════════════════${NC}"
echo ""

rm -f /tmp/uc-test-backend.log /tmp/uc-test-frontend.log /tmp/uc-test-int.log
