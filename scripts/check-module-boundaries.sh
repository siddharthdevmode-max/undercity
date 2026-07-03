#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/backend"

echo "=== LINT THE VIOLATION FILE (should FAIL) ==="
npx eslint src/modules/analytics/boundary-violation-test.ts || true

echo ""
echo "=== LINT THE CLEAN FILE (should PASS) ==="
npx eslint src/modules/analytics/index.ts

echo ""
echo "=== LINT THE ECONOMY BARREL (should PASS) ==="
npx eslint src/modules/economy/index.ts
