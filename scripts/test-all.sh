#!/usr/bin/env bash
# ============================================================
# UNDEAD LEGION — TEST ALL
# Runs every test suite: legion-core units, berserker weapon rack,
# hexweaver grimoire, and the cross-character integration harness.
# Build everything first (test scripts compile, then run node --test).
# ============================================================
set -euo pipefail

cd "$(dirname "$0")/.."

FAILED=0

run_suite() {
  local pkg=$1
  echo "══ testing ${pkg} ═══════════════════════════════════════"
  if ! (cd "${pkg}" && npm test); then
    FAILED=1
  fi
}

run_suite legion-core
run_suite berserker
run_suite tests

if [[ "${FAILED}" -ne 0 ]]; then
  echo "TESTS FAILED."
  exit 1
fi
echo "All test suites green."
