#!/usr/bin/env bash
# ============================================================
# UNDERCITY — DEV STOP SCRIPT
# ============================================================
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE="docker compose -f $ROOT_DIR/infra/docker-compose.local.yml"

RESET=false
for arg in "$@"; do
  case $arg in
    --reset|-r) RESET=true ;;
    --help|-h)
      echo "Usage: dev-stop.sh [--reset]"
      echo "  --reset   Stop AND wipe all volumes (fresh DB on next start)"
      exit 0
      ;;
  esac
done

echo ""
echo -e "${BOLD}${RED}🛑 Stopping Undercity dev stack...${NC}"
echo ""

if [ "$RESET" = true ]; then
  echo -e "${YELLOW}⚠️  RESET MODE: All volumes will be wiped. DB will be empty on next start.${NC}"
  echo -e "${YELLOW}   Press Ctrl+C within 5 seconds to cancel...${NC}"
  sleep 5
  echo ""
  $COMPOSE down --volumes --remove-orphans 2>&1
  echo -e "${GREEN}✅ All services stopped and volumes wiped.${NC}"
  echo -e "${CYAN}   Next start will be a completely fresh database.${NC}"
else
  $COMPOSE stop 2>&1
  echo -e "${GREEN}✅ All services stopped. Data preserved.${NC}"
  echo -e "${CYAN}   Run 'bash scripts/dev-start.sh' to restart.${NC}"
  echo -e "${CYAN}   Run 'bash scripts/dev-stop.sh --reset' to wipe data.${NC}"
fi

echo ""
