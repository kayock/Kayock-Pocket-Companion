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
if [ "$REHEARSAL" != "1" ]; then
  mkdir -p "$BACKUP/systemd-user"
  for u in kayock-pocket-companion.service kayock-pocket-companion-tls.service; do
    [ -f "$HOME/.config/systemd/user/$u" ] && cp -a "$HOME/.config/systemd/user/$u" "$BACKUP/systemd-user/" || true
    [ -d "$HOME/.config/systemd/user/$u.d" ] && cp -a "$HOME/.config/systemd/user/$u.d" "$BACKUP/systemd-user/" || true
  done
fi
# Consistent data/config/certs backup (read-only; preserves permissions/secrets).
mkdir -p "$BACKUP/data" "$BACKUP/certs"
if [ -f "$ROOT/data/companion.db" ]; then
  python3 - "$ROOT/data/companion.db" "$BACKUP/data/companion.db" <<'SQLBK'
import sqlite3, sys
src = sqlite3.connect("file:" + sys.argv[1] + "?mode=ro", uri=True)
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
dst.close(); src.close()
SQLBK
fi
[ -f "$ROOT/data/config.yaml" ] && cp -a "$ROOT/data/config.yaml" "$BACKUP/data/config.yaml" || true
for f in "$ROOT"/data/*.env; do [ -f "$f" ] && cp -a "$f" "$BACKUP/data/"; done
if [ -d "$ROOT/certs" ]; then
  cp -a "$ROOT/certs/." "$BACKUP/certs/" 2>/dev/null || true
fi
(cd "$BACKUP" && find server web deploy tests scripts docs data certs -type f -print0 2>/dev/null | sort -z | xargs -0 sha256sum 2>/dev/null || true) > "$BACKUP/manifest.sha256"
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

# Preserve boot persistence: install unit files with optional env file and retry
# settings, then enable them before restart. Rehearsal never reaches this block.
if [ "$ROOT" = "$HOME/Kayock-Pocket-Companion" ]; then
  UNIT_DIR="$HOME/.config/systemd/user"
  mkdir -p "$UNIT_DIR"
  cp -a "$ROOT/deploy/kayock-pocket-companion.service" "$UNIT_DIR/"
  cp -a "$ROOT/deploy/kayock-pocket-companion-tls.service" "$UNIT_DIR/"
  if [ ! -f "$ROOT/data/kpc-ultra.env" ]; then
    echo "WARNING: $ROOT/data/kpc-ultra.env missing; Bridge/STT tokens will not load at boot"
  elif grep -q '^[[:space:]]*export[[:space:]]' "$ROOT/data/kpc-ultra.env"; then
    echo "WARNING: $ROOT/data/kpc-ultra.env has export lines; systemd EnvironmentFile ignores them"
  fi
  systemctl --user daemon-reload
  systemctl --user enable kayock-pocket-companion.service kayock-pocket-companion-tls.service
  LINGER="$(loginctl show-user "$USER" -p Linger --value 2>/dev/null || true)"
  if [ "$LINGER" != "yes" ]; then
    echo "WARNING: user linger is not enabled; enable it before reboot for user services"
  fi
else
  echo "WARNING: custom KPC_ROOT; skipped systemd unit install and enable"
fi

systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
sleep 2
echo "HTTP health:"; curl -sf -m 5 http://127.0.0.1:7474/api/health; echo
echo "HTTPS health:"; curl -skf -m 5 https://127.0.0.1:7475/api/health; echo
