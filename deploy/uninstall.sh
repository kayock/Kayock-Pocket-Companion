#!/usr/bin/env bash
# Pocket Companion 2.2 — safe uninstall of services/units only.
# Keeps project files, data/, certs/, backups/ and your configuration.
# For disposable rehearsal: set KPC_UNIT_DIR=/tmp/.../units KPC_REHEARSAL=1
# (never calls systemctl and never touches real user services).
set -euo pipefail

UNIT_DIR="${KPC_UNIT_DIR:-${HOME}/.config/systemd/user}"
REHEARSAL="${KPC_REHEARSAL:-0}"

if [[ "$REHEARSAL" != "1" ]]; then
  systemctl --user disable --now kayock-pocket-companion.service 2>/dev/null || true
  systemctl --user disable --now kayock-pocket-companion-tls.service 2>/dev/null || true
fi

rm -f "$UNIT_DIR/kayock-pocket-companion.service" "$UNIT_DIR/kayock-pocket-companion-tls.service"
for u in kayock-pocket-companion.service kayock-pocket-companion-tls.service; do
  for dropin in "$UNIT_DIR/$u.d"; do
    [[ -d "$dropin" ]] && rm -rf "$dropin"
  done
done

if [[ "$REHEARSAL" != "1" ]]; then
  systemctl --user daemon-reload 2>/dev/null || true
  echo "Services stopped and user units removed. Project files and data/ were left in place."
else
  echo "REHEARSAL: unit files removed from $UNIT_DIR; no systemctl calls; project files and data/ left in place."
fi
echo "Your settings, conversations, memory, certificates, backups and Bridge env files were NOT deleted."
echo "Remove the project folder yourself only after you have made a backup if you also want to delete user data."
echo "Remove any homepage card manually if you added one."
