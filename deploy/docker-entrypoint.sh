#!/bin/sh
# Pocket Companion 2.2 container entrypoint.
# Always runs the HTTP app on 7474. If certs/server.crt and certs/server.key
# are mounted, also runs the single-state HTTPS proxy on 7475.
set -eu
cd /app

python run.py &
HTTP_PID=$!

if [ -f /app/certs/server.crt ] && [ -f /app/certs/server.key ]; then
  python run_tls.py &
  TLS_PID=$!
  trap 'kill "$HTTP_PID" "$TLS_PID" 2>/dev/null || true; wait 2>/dev/null || true; exit 0' INT TERM
  wait "$TLS_PID"
else
  echo "No TLS certificate mounted in /app/certs; serving HTTP on 7474 only."
  trap 'kill "$HTTP_PID" 2>/dev/null || true; wait "$HTTP_PID" 2>/dev/null || true; exit 0' INT TERM
  wait "$HTTP_PID"
fi
