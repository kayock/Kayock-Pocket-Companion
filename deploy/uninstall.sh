#!/usr/bin/env bash
set -euo pipefail
UNIT_DIR="${HOME}/.config/systemd/user"
systemctl --user disable --now kayock-pocket-companion.service 2>/dev/null || true
systemctl --user disable --now kayock-pocket-companion-tls.service 2>/dev/null || true
rm -f "$UNIT_DIR/kayock-pocket-companion.service" "$UNIT_DIR/kayock-pocket-companion-tls.service"
systemctl --user daemon-reload
echo "Services stopped. Project files and data/ were left in place."
echo "Remove the homepage card manually from services.yaml if desired."
