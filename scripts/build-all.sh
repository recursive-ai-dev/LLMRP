#!/usr/bin/env bash
# ============================================================
# UNDEAD LEGION — BUILD ALL
# Builds every package in dependency order.
# legion-core must be first: the characters compile against its types.
# ============================================================
set -euo pipefail

cd "$(dirname "$0")/.."

PACKAGES=(legion-core archivist bard dragon hexweaver hound warlock architect berserker tests)

for pkg in "${PACKAGES[@]}"; do
  echo "── building ${pkg} ──────────────────────────────────────"
  (cd "${pkg}" && npm install --no-audit --no-fund >/dev/null 2>&1 && npx tsc)
done

echo "All packages built."
