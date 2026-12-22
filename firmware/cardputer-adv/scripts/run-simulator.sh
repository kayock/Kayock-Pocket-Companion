#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/artifacts/simulator"
mkdir -p "$OUT"
g++ -std=c++17 -O2 -Wall -Wextra -I"$ROOT/include" \
  "$ROOT/src/offline_tools.cpp" \
  "$ROOT/src/lan_api.cpp" \
  "$ROOT/sim/host_simulator.cpp" \
  -o "$OUT/host_simulator"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "Built $OUT/host_simulator"
  exit 0
fi
"$OUT/host_simulator"
