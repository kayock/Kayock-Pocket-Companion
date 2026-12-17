#!/usr/bin/env bash
# Rollback Pocket Companion to the backed-up v1.0.0 tree (same ports/URLs).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BK="$ROOT/backups/v1.0.0-runtime-data.tar.gz"
if [[ ! -f "$BK" ]]; then
  echo "Missing $BK"
  exit 1
fi
systemctl --user stop kayock-pocket-companion.service kayock-pocket-companion-tls.service || true
tar -C "$ROOT" -xzf "$BK"
systemctl --user start kayock-pocket-companion.service kayock-pocket-companion-tls.service
echo "Rolled back runtime web/server/data from v1.0.0 snapshot."
curl -sf http://127.0.0.1:7474/api/health || true
echo
