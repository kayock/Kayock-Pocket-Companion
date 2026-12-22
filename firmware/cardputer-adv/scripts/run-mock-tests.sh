#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/artifacts/mock-tests"
mkdir -p "$OUT"
g++ -std=c++17 -O0 -g -Wall -Wextra -I"$ROOT/include" \
  "$ROOT/src/protocol.cpp" \
  "$ROOT/src/fixtures.cpp" \
  "$ROOT/src/mock_portable.cpp" \
  "$ROOT/src/ui_model.cpp" \
  "$ROOT/src/offline_tools.cpp" \
  "$ROOT/src/lan_api.cpp" \
  "$ROOT/src/motion.cpp" \
  "$ROOT/src/device_services.cpp" \
  "$ROOT/test/native/test_mock.cpp" \
  -o "$OUT/test_mock"
"$OUT/test_mock" | tee "$OUT/RESULTS.txt"
