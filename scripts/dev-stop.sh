#!/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo ""
echo "🛑 Stopping Undercity dev stack..."
docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" stop
echo "✅ All services stopped. Data preserved."
echo "   Run 'bash scripts/dev-start.sh' to restart."
echo ""
