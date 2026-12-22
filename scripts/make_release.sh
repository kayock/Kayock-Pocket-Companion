#!/usr/bin/env bash
# Build a clean source release archive from this worktree.
# Usage: scripts/make_release.sh 2.2.0
# Output: releases/Kayock-Pocket-Companion-v<VER>.tar.gz and .sha256
# Excludes runtime data, config, certificates, secrets, backups, build caches,
# releases, .git and local lab artifacts. Paths inside the archive start with
# Kayock-Pocket-Companion/ so users can extract and run deploy/install.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VER="${1:?usage: scripts/make_release.sh <version>}"
NAME="Kayock-Pocket-Companion"
OUT="$ROOT/releases/${NAME}-v${VER}.tar.gz"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/$NAME" "$ROOT/releases"

tar -C "$ROOT" \
  --exclude='./.git' \
  --exclude='./.gitignore' \
  --exclude='./.venv' \
  --exclude='./venv' \
  --exclude='./node_modules' \
  --exclude='./backups' \
  --exclude='./releases' \
  --exclude='./dist' \
  --exclude='./mission-private' \
  --exclude='./.pytest_cache' \
  --exclude='./.coverage' \
  --exclude='./htmlcov' \
  --exclude='./__pycache__' \
  --exclude='*/__pycache__' \
  --exclude='*.pyc' \
  --exclude='*.pyo' \
  --exclude='*.log' \
  --exclude='./data/*.db' \
  --exclude='./data/*.db-*' \
  --exclude='./data/config.yaml' \
  --exclude='./data/config.yaml.*' \
  --exclude='./data/*.env' \
  --exclude='./data/kpc-*' \
  --exclude='./certs/*.key' \
  --exclude='./certs/*.crt' \
  --exclude='./certs/*.pem' \
  --exclude='./android/.gradle' \
  --exclude='./android/.gradle-dist' \
  --exclude='./android/build' \
  --exclude='./android/app/build' \
  --exclude='./firmware/cardputer-adv/artifacts/mock-tests' \
  -cf - . | tar -C "$STAGE/$NAME" -xf -

# Sanity checks: no secrets, runtime DB, private key or .git in the archive.
if find "$STAGE/$NAME" \( -name '*.db' -o -name '*.key' -o -name '*.env' -o -name 'config.yaml' -o -name '.git' \) | grep -q .; then
  echo "ERROR: release stage contains excluded runtime/secret file" >&2
  find "$STAGE/$NAME" \( -name '*.db' -o -name '*.key' -o -name '*.env' -o -name 'config.yaml' -o -name '.git' \) >&2
  exit 1
fi

tar -C "$STAGE" -czf "$OUT" "$NAME"
(
  cd "$ROOT/releases"
  sha256sum "$(basename "$OUT")" | tee "$(basename "${OUT%.tar.gz}.sha256")"
)
echo "Wrote $OUT"
