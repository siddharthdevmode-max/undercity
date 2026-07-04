#!/usr/bin/env bash
set -euo pipefail

echo "=== ROOT LINT ==="
npm run lint

echo ""
echo "=== ROOT TYPECHECK ==="
npm run typecheck

echo ""
echo "=== BACKEND TESTS ==="
npm --prefix backend run test

echo ""
echo "=== FRONTEND TESTS ==="
npm --prefix frontend run test

echo ""
echo "=== GAUNTLET ==="
bash scripts/gauntlet.sh

echo ""
echo "=== PHASE 0 VERIFY ==="
bash scripts/phase0-verify.sh

echo ""
echo "✅ ALL RETESTS COMPLETE"
