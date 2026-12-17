#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UNIT_DIR="${HOME}/.config/systemd/user"
mkdir -p "$UNIT_DIR" "$ROOT/data" "$ROOT/certs"

if [[ ! -d "$ROOT/.venv" ]]; then
  python3 -m venv "$ROOT/.venv"
fi
"$ROOT/.venv/bin/pip" install -q -r "$ROOT/requirements.txt" pillow

if [[ ! -f "$ROOT/data/config.yaml" ]]; then
  cp "$ROOT/config.example.yaml" "$ROOT/data/config.yaml"
fi

LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
LAN_IP="${LAN_IP:-127.0.0.1}"

if [[ ! -f "$ROOT/certs/server.crt" || ! -f "$ROOT/certs/server.key" ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout "$ROOT/certs/server.key" \
    -out "$ROOT/certs/server.crt" \
    -days 825 -subj "/CN=Kayock-Pocket-Companion/O=Kayock/C=US" \
    -addext "subjectAltName=DNS:localhost,DNS:$(hostname),IP:127.0.0.1,IP:${LAN_IP}"
fi

cp "$ROOT/deploy/kayock-pocket-companion.service" "$UNIT_DIR/"
cp "$ROOT/deploy/kayock-pocket-companion-tls.service" "$UNIT_DIR/"
systemctl --user daemon-reload
systemctl --user enable --now kayock-pocket-companion.service
systemctl --user enable --now kayock-pocket-companion-tls.service

# Optional homepage card (FOXAI Homepage)
SERVICES="/opt/foxai-services/homepage/config/services.yaml"
if [[ -w "$SERVICES" ]] && ! grep -q "Kayock Pocket Companion" "$SERVICES"; then
  python3 "$ROOT/scripts/add_homepage_card.py" || true
fi

echo "Installed."
echo "HTTP:  http://${LAN_IP}:7474/"
echo "HTTPS: https://${LAN_IP}:7475/  (use for iPhone Safari mic)"
echo "Product page: http://${LAN_IP}:7474/product/"
systemctl --user --no-pager --full status kayock-pocket-companion.service | head -20
