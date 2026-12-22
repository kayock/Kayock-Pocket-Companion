#!/usr/bin/env bash
# Rollback LOOI Ultra to the pre-deploy backup (keeps data/certs/venv).
# Usage: rollback_looi_ultra.sh <backup-dir>
# Manifest-based: restores every replaced file and removes every file the deploy
# added. Safe after a failed or interrupted migration (.deploy-inprogress).
set -euo pipefail
BACKUP="${1:-}"
ROOT="${KPC_ROOT:-$HOME/Kayock-Pocket-Companion}"
REHEARSAL="${KPC_REHEARSAL:-0}"
RESTORE_DATA="${KPC_RESTORE_DATA:-0}"
if [ -z "$BACKUP" ]; then
  if [ -f "$ROOT/.deploy-inprogress" ]; then
    BACKUP="$(cat "$ROOT/.deploy-inprogress")"
  elif [ -f "$ROOT/.kpc-last-backup" ]; then
    BACKUP="$(cat "$ROOT/.kpc-last-backup")"
  fi
fi
[ -n "$BACKUP" ] && [ -d "$BACKUP" ] || {
  echo "usage: $0 <backup-dir containing manifest.files or server/ and web/>"; exit 1;
}
if [ ! -f "$BACKUP/manifest.files" ] && { [ ! -f "$BACKUP/server/main.py" ] || [ ! -f "$BACKUP/web/index.html" ]; }; then
  echo "usage: $0 <backup-dir containing manifest.files or server/ and web/>"; exit 2;
fi
if [ "$REHEARSAL" != "1" ]; then
  systemctl --user stop kayock-pocket-companion-tls.service kayock-pocket-companion.service || true
fi

if [ -f "$BACKUP/manifest.files" ]; then
  while IFS= read -r line; do
    rel="${line#*  }"
    [ -n "$rel" ] || continue
    mkdir -p "$ROOT/$(dirname "$rel")"
    if [ -f "$BACKUP/$rel" ]; then
      tmp="$ROOT/$rel.kpc-rb.$$"
      cp -a "$BACKUP/$rel" "$tmp"
      mv -f "$tmp" "$ROOT/$rel"
    else
      # File did not exist before deploy: remove the added file.
      rm -f "$ROOT/$rel"
    fi
  done < "$BACKUP/manifest.files"
else
  # Legacy dir-based backup fallback.
  for d in server web deploy tests scripts docs; do
    [ -e "$BACKUP/$d" ] || continue
    rm -rf "$ROOT/$d"
    cp -a "$BACKUP/$d" "$ROOT/$d"
  done
fi
find "$ROOT/server" "$ROOT/tests" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true

if [ "$RESTORE_DATA" = "1" ]; then
  # Optional durable restore of the consistent snapshot taken at deploy time.
  # Default rollback keeps current data so messages/reminders created after
  # deploy are not lost. Use KPC_RESTORE_DATA=1 only for a full disaster restore.
  mkdir -p "$ROOT/data" "$ROOT/certs"
  if [ -f "$BACKUP/data/companion.db" ]; then
    rm -f "$ROOT/data/companion.db-wal" "$ROOT/data/companion.db-shm"
    cp -a "$BACKUP/data/companion.db" "$ROOT/data/companion.db"
  fi
  if [ -f "$BACKUP/data/config.yaml" ]; then
    cp -a "$BACKUP/data/config.yaml" "$ROOT/data/config.yaml"
  fi
  for f in "$BACKUP"/data/*.env; do [ -f "$f" ] && cp -a "$f" "$ROOT/data/"; done
  if [ -d "$BACKUP/certs" ]; then
    cp -a "$BACKUP/certs/." "$ROOT/certs/" 2>/dev/null || true
  fi
  echo "restored data/config/certs from backup"
fi

rm -f "$ROOT/.deploy-inprogress"
if [ "$REHEARSAL" = "1" ]; then
  echo "REHEARSAL=1: skipped systemctl start and live health check"
  python3 - "$ROOT" <<'PY'
import re, sys
p = sys.argv[1] + "/server/__init__.py"
print("rolled back version:", re.search(r'__version__ = "([^"]+)"', open(p).read()).group(1))
PY
  exit 0
fi
# Restore the pre-deploy unit files/environment drop-ins when the backup has them.
if [ -d "$BACKUP/systemd-user" ]; then
  UNIT_DIR="$HOME/.config/systemd/user"
  mkdir -p "$UNIT_DIR"
  for u in kayock-pocket-companion.service kayock-pocket-companion-tls.service; do
    if [ -f "$BACKUP/systemd-user/$u" ]; then cp -a "$BACKUP/systemd-user/$u" "$UNIT_DIR/"; fi
    if [ -d "$BACKUP/systemd-user/$u.d" ]; then rm -rf "$UNIT_DIR/$u.d"; cp -a "$BACKUP/systemd-user/$u.d" "$UNIT_DIR/"; fi
  done
  systemctl --user daemon-reload
  systemctl --user enable kayock-pocket-companion.service kayock-pocket-companion-tls.service
fi
systemctl --user start kayock-pocket-companion.service kayock-pocket-companion-tls.service
sleep 2
rm -f "$ROOT/.deploy-inprogress"
echo "HTTP health:"; curl -sf -m 5 http://127.0.0.1:7474/api/health; echo
echo "HTTPS health:"; curl -skf -m 5 https://127.0.0.1:7475/api/health; echo
