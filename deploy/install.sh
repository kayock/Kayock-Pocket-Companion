#!/usr/bin/env bash
# Pocket Companion 2.2 — reproducible Linux installer.
# Non-destructive: existing config.yaml, data, certs and user services are kept.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UNIT_DIR="${KPC_UNIT_DIR:-${HOME}/.config/systemd/user}"
INSTALL_SYSTEMD="${KPC_INSTALL_SYSTEMD:-1}"
SKIP_SYSTEMCTL="${KPC_SKIP_SYSTEMCTL:-0}"
SKIP_PIP="${KPC_SKIP_PIP:-0}"
HOMEPAGE_CARD="${KPC_HOMEPAGE_CARD:-0}"
PORT="${KPC_PORT:-7474}"
TLS_PORT="${KPC_TLS_PORT:-7475}"
PYTHON_BIN="${KPC_PYTHON:-python3}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-systemd) INSTALL_SYSTEMD=0 ;;
    --skip-pip|--no-deps) SKIP_PIP=1 ;;
    --with-homepage-card) HOMEPAGE_CARD=1 ;;
    -h|--help)
      cat <<'EOF'
Usage: deploy/install.sh [options]

Options:
  --no-systemd        Do not install/start systemd user services (print run commands).
  --skip-pip          Reuse an existing virtual environment without running pip.
  --with-homepage-card
                      Add the optional FOXAI homepage card (only if that lab file exists).
  -h, --help          Show this help.

Environment overrides:
  KPC_PORT, KPC_TLS_PORT, KPC_HOST, KPC_PYTHON, KPC_SKIP_PIP,
  KPC_INSTALL_SYSTEMD, KPC_ALLOW_LOCAL_INFERENCE, KPC_CERT_SAN,
  KPC_UNIT_DIR, KPC_SKIP_SYSTEMCTL
EOF
      exit 0
      ;;
    *) echo "Unknown option: $1 (use --help)" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '[install] %s\n' "$*"; }
fail() { printf '[install] ERROR: %s\n' "$*" >&2; exit 1; }

# ---------- 1. dependency checks ----------
say "Checking dependencies in $ROOT"
command -v "$PYTHON_BIN" >/dev/null 2>&1 || fail "Python 3.10+ is required (python3 not found)."
"$PYTHON_BIN" - <<'PY' || fail "Python 3.10 or newer is required."
import sys
if sys.version_info < (3, 10):
    print(f"Found Python {sys.version.split()[0]}")
    sys.exit(1)
print("Python", sys.version.split()[0], "OK")
PY
command -v openssl >/dev/null 2>&1 || fail "openssl is required to create or verify the HTTPS certificate."
if [[ "$SKIP_PIP" != "1" ]]; then
  "$PYTHON_BIN" -m venv --help >/dev/null 2>&1 || fail "python3-venv is required (install python3-venv)."
fi
HAS_SYSTEMD=0
if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  HAS_SYSTEMD=1
fi
if [[ "$INSTALL_SYSTEMD" == "1" && "$HAS_SYSTEMD" != "1" ]]; then
  say "systemd user session not available; continuing in standalone mode (no service install)."
  INSTALL_SYSTEMD=0
fi

# ---------- 2. directories and config (never overwrite) ----------
mkdir -p "$ROOT/data" "$ROOT/certs" "$ROOT/backups"
chmod 700 "$ROOT/data" 2>/dev/null || true

if [[ ! -f "$ROOT/data/config.yaml" ]]; then
  if [[ -f "$ROOT/config.portable.example.yaml" ]]; then
    cp "$ROOT/config.portable.example.yaml" "$ROOT/data/config.yaml"
  else
    cp "$ROOT/config.example.yaml" "$ROOT/data/config.yaml"
  fi
  chmod 600 "$ROOT/data/config.yaml"
  say "Created generic data/config.yaml from the portable template."
else
  say "Existing data/config.yaml preserved (not overwritten)."
fi

# ---------- 3. Python environment ----------
if [[ ! -d "$ROOT/.venv" ]]; then
  if [[ "$SKIP_PIP" == "1" ]]; then
    say "Skipping venv creation (--skip-pip)."
  else
    say "Creating virtual environment .venv"
    "$PYTHON_BIN" -m venv "$ROOT/.venv"
  fi
fi
if [[ "$SKIP_PIP" != "1" ]]; then
  if [[ ! -x "$ROOT/.venv/bin/python" ]]; then
    fail "Virtual environment was not created at $ROOT/.venv/bin/python"
  fi
  say "Installing Python dependencies"
  "$ROOT/.venv/bin/python" -m pip install -q --upgrade pip
  "$ROOT/.venv/bin/python" -m pip install -q -r "$ROOT/requirements.txt"
fi
if [[ -x "$ROOT/.venv/bin/python" ]]; then
  PY_RUN="$ROOT/.venv/bin/python"
else
  PY_RUN="$PYTHON_BIN"
fi

# ---------- 4. HTTPS certificate (verified, non-destructive) ----------
LAN_IP="${KPC_LAN_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
LAN_IP="${LAN_IP:-127.0.0.1}"
HOST_NAME="$(hostname 2>/dev/null || echo localhost)"
CERT="$ROOT/certs/server.crt"
KEY="$ROOT/certs/server.key"
if [[ ! -f "$CERT" || ! -f "$KEY" ]]; then
  say "Generating self-signed HTTPS certificate for localhost, $HOST_NAME, 127.0.0.1, $LAN_IP"
  SAN="DNS:localhost,DNS:${HOST_NAME},IP:127.0.0.1,IP:${LAN_IP}"
  if [[ -n "${KPC_CERT_SAN:-}" ]]; then SAN="${SAN},${KPC_CERT_SAN}"; fi
  openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout "$KEY" -out "$CERT" -days 825 \
    -subj "/CN=Pocket-Companion" \
    -addext "subjectAltName=${SAN}" >/dev/null 2>&1
  chmod 600 "$KEY"
  chmod 644 "$CERT"
else
  say "Existing TLS certificate/key preserved."
fi
openssl x509 -in "$CERT" -noout >/dev/null 2>&1 || fail "certs/server.crt is not a valid certificate. Fix or move it, then re-run."
openssl pkey -in "$KEY" -noout >/dev/null 2>&1 || fail "certs/server.key is not a valid private key. Fix or move it, then re-run."
CERT_PUB="$(openssl x509 -in "$CERT" -noout -pubkey | openssl sha256 2>/dev/null | awk '{print $2}')"
KEY_PUB="$(openssl pkey -in "$KEY" -pubout 2>/dev/null | openssl sha256 2>/dev/null | awk '{print $2}')"
if [[ -n "$CERT_PUB" && -n "$KEY_PUB" && "$CERT_PUB" != "$KEY_PUB" ]]; then
  fail "certs/server.crt and certs/server.key do not match. Replace them with a matching pair."
fi
CERT_SHA="$(openssl x509 -in "$CERT" -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2-)"
say "HTTPS certificate verified (SHA-256: ${CERT_SHA:-unknown})."
say "Clients must trust this certificate. Import data/certs/server.crt as a trusted CA, or use a certificate from your own CA."

# Optional: apply port overrides to a brand-new config only.
if [[ "${KPC_PORT:-}" != "" || "${KPC_TLS_PORT:-}" != "" || "${KPC_HOST:-}" != "" ]]; then
  "$PY_RUN" - "$ROOT/data/config.yaml" <<'PY'
import os, sys, yaml
from pathlib import Path
p = Path(sys.argv[1])
data = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
filename = p.name
changed = False
if os.environ.get("KPC_PORT") and not data.get("_ports_preserved"):
    data["port"] = int(os.environ["KPC_PORT"]); changed = True
if os.environ.get("KPC_TLS_PORT"):
    data["tls_port"] = int(os.environ["KPC_TLS_PORT"]); changed = True
if os.environ.get("KPC_HOST"):
    data["host"] = os.environ["KPC_HOST"]; changed = True
if changed:
    p.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    os.chmod(p, 0o600)
PY
fi

# ---------- 5. service setup ----------
if [[ "$INSTALL_SYSTEMD" == "1" ]]; then
  mkdir -p "$UNIT_DIR"
  for unit in kayock-pocket-companion.service kayock-pocket-companion-tls.service; do
    SRC="$ROOT/deploy/$unit"
    DEST="$UNIT_DIR/$unit"
    if [[ -f "$DEST" ]] && ! cmp -s "$SRC" "$DEST"; then
      cp "$DEST" "$DEST.bak-$(date +%Y%m%d-%H%M%S)"
      say "Backed up existing $unit"
    fi
    sed \
      -e "s|%h/Kayock-Pocket-Companion|$ROOT|g" \
      -e "s|%h|$HOME|g" \
      "$SRC" > "$DEST"
  done
  if [[ "$SKIP_SYSTEMCTL" == "1" ]]; then
    say "systemd unit files written to $UNIT_DIR (enable/start skipped for rehearsal)."
  else
    systemctl --user daemon-reload
    systemctl --user enable --now kayock-pocket-companion.service
    systemctl --user enable --now kayock-pocket-companion-tls.service
    say "systemd user services enabled and started."
  fi
else
  say "Standalone mode: start the server yourself with:"
  echo "  cd \"$ROOT\" && ./run.py"
  echo "  cd \"$ROOT\" && ./run_tls.py"
fi

# Optional homepage card is opt-in and only touches an existing lab homepage file.
SERVICES="/opt/foxai-services/homepage/config/services.yaml"
if [[ "$HOMEPAGE_CARD" == "1" && -w "$SERVICES" ]]; then
  "$PY_RUN" "$ROOT/scripts/add_homepage_card.py" || true
fi

# ---------- 6. verification ----------
if [[ -f "$ROOT/scripts/diagnose.py" ]]; then
  "$PY_RUN" "$ROOT/scripts/diagnose.py" --root "$ROOT" || say "Diagnostics reported items to review (see above)."
fi

echo
echo "Installed Pocket Companion 2.2.0."
echo "HTTP:    http://${LAN_IP}:${PORT}/"
echo "HTTPS:   https://${LAN_IP}:${TLS_PORT}/"
echo "Setup:   https://${LAN_IP}:${TLS_PORT}/setup"
echo "Android/iPhone: enter your HTTPS URL in the client settings and install the server certificate as a trusted CA."
echo "Next: open the Setup page, scan for a model server, and pick an existing model."
