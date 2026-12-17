#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VER="${1:-1.0.0}"
OUT="$ROOT/releases/Kayock-Pocket-Companion-v${VER}.tar.gz"
mkdir -p "$ROOT/releases"
tar -C "$(dirname "$ROOT")" \
  --exclude='Kayock-Pocket-Companion/.venv' \
  --exclude='Kayock-Pocket-Companion/data/*.db' \
  --exclude='Kayock-Pocket-Companion/data/*.db-*' \
  --exclude='Kayock-Pocket-Companion/data/config.yaml' \
  --exclude='Kayock-Pocket-Companion/certs/*.key' \
  --exclude='Kayock-Pocket-Companion/certs/*.crt' \
  --exclude='Kayock-Pocket-Companion/certs/*.pem' \
  --exclude='Kayock-Pocket-Companion/backups' \
  --exclude='Kayock-Pocket-Companion/mission-private' \
  --exclude='Kayock-Pocket-Companion/releases' \
  --exclude='Kayock-Pocket-Companion/.git' \
  --exclude='Kayock-Pocket-Companion/.pytest_cache' \
  --exclude='Kayock-Pocket-Companion/.env' \
  -czf "$OUT" Kayock-Pocket-Companion
(
  cd "$ROOT/releases"
  sha256sum "Kayock-Pocket-Companion-v${VER}.tar.gz" > "Kayock-Pocket-Companion-v${VER}.sha256"
  cat "Kayock-Pocket-Companion-v${VER}.sha256"
)
echo "Wrote $OUT"
