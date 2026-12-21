#!/usr/bin/env bash
# Deploy LOOI Ultra v2.0.0 into the live Pocket tree (preserves data/certs/venv).
# Set KPC_REHEARSAL=1 and KPC_ROOT=<tmp copy> for a non-destructive rehearsal.
set -euo pipefail
SRC="${1:-$HOME/Kayock-Pocket-Companion-ultra}"
ROOT="${KPC_ROOT:-$HOME/Kayock-Pocket-Companion}"
BACKUP="${KPC_BACKUP_DIR:-$ROOT/backups/looi-ultra-$(date +%Y%m%d-%H%M%S)}"
REHEARSAL="${KPC_REHEARSAL:-0}"

[ -f "$SRC/server/main.py" ] || { echo "source tree missing: $SRC"; exit 1; }
[ -f "$ROOT/server/main.py" ] || { echo "target tree missing: $ROOT"; exit 1; }
mkdir -p "$BACKUP"
for d in server web deploy tests scripts docs; do
  [ -e "$ROOT/$d" ] && cp -a "$ROOT/$d" "$BACKUP/$d"
done
if [ -d "$ROOT/.git" ]; then
  git -C "$ROOT" rev-parse HEAD > "$BACKUP/git_head.txt" 2>/dev/null || true
fi
(cd "$ROOT" && sha256sum data/config.yaml 2>/dev/null || true) > "$BACKUP/config.sha256" || true
echo "backup: $BACKUP"

for d in server web deploy tests scripts docs; do
  [ -e "$SRC/$d" ] || continue
  rm -rf "$ROOT/$d"
  cp -a "$SRC/$d" "$ROOT/$d"
done
cp -a "$SRC/requirements.txt" "$ROOT/requirements.txt" 2>/dev/null || true
cp -a "$SRC/config.example.yaml" "$ROOT/config.example.yaml" 2>/dev/null || true
find "$ROOT/server" "$ROOT/tests" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true

if [ "$REHEARSAL" = "1" ]; then
  echo "REHEARSAL=1: skipped systemctl restart and live health check"
  python3 - "$ROOT" <<'PY'
import re, sys
p = sys.argv[1] + "/server/__init__.py"
print("deployed version:", re.search(r'__version__ = "([^"]+)"', open(p).read()).group(1))
PY
  exit 0
fi

systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
sleep 2
echo "HTTP health:"; curl -sf -m 5 http://127.0.0.1:7474/api/health; echo
echo "HTTPS health:"; curl -skf -m 5 https://127.0.0.1:7475/api/health; echo
