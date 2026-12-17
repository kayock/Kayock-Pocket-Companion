#!/usr/bin/env bash
set -uo pipefail
HTTP="${KPC_HTTP:-http://127.0.0.1:7474}"
HTTPS="${KPC_HTTPS:-https://127.0.0.1:7475}"
pass=0
fail=0
check() {
  local name="$1"
  shift
  if eval "$*"; then
    echo "PASS $name"
    pass=$((pass + 1))
  else
    echo "FAIL $name"
    fail=$((fail + 1))
  fi
}

check health "curl -sf '$HTTP/api/health' | grep -q '\"status\":\"ok\"'"
check index "curl -sf '$HTTP/' | grep -q 'Kayock Pocket Companion'"
check settings "curl -sf '$HTTP/settings' | grep -q 'Settings'"
check manifest "curl -sf '$HTTP/manifest.webmanifest' | grep -q 'standalone'"
check sw "curl -sf '$HTTP/sw.js' | grep -q 'kpc-shell'"
check face_js "curl -sf '$HTTP/js/face.js' | grep -q 'CompanionFace'"
check voice_js "curl -sf '$HTTP/js/voice.js?v=1.1.2' | grep -q 'ClassicRecognizer'"
check wake_bypass "curl -sf '$HTTP/js/voice.js?v=1.1.2' | grep -q 'Push-to-talk'"
check presence_js "curl -sf '$HTTP/js/presence.js?v=1.1.2' | grep -q 'PresenceTracker'"
check face_first "curl -sf '$HTTP/' | grep -q 'face-first'"
check mic_diag "curl -sf '$HTTP/' | grep -q 'mic-diag-overlay'"
check latency_js "curl -sf '$HTTP/js/latency.js?v=1.1.2' | grep -q 'PipelineTimer'"
check classic_default "curl -sf '$HTTP/js/app.js?v=1.1.2' | grep -q 'micMode: \"classic\"'"
check prewarm "curl -sf -X POST '$HTTP/api/prewarm' -H 'content-type: application/json' -d '{}' | grep -q ollama"
check icons "curl -sf -o /dev/null -w '%{http_code}' '$HTTP/icons/icon-192.png' | grep -q 200"
check providers "curl -sf '$HTTP/api/providers/status' | grep -q ollama"
check models "curl -sf '$HTTP/api/models' | grep -q models"
check starship "curl -sf '$HTTP/api/starship/snapshot' | grep -q loadavg"
check briefing "curl -sf '$HTTP/api/briefing' | grep -q text"
check remember "curl -sf -X POST '$HTTP/api/chat' -H 'content-type: application/json' -d '{\"message\":\"remember that acceptance passed\",\"stream\":false,\"device_id\":\"accept1\"}' | grep -qi remember"
check history "curl -sf '$HTTP/api/history?device_id=accept1' | grep -q acceptance"
check speak_wav "curl -sf -X POST '$HTTP/api/speak' -H 'content-type: application/json' -d '{\"text\":\"Pocket companion acceptance.\"}' -o /tmp/kpc_acc.wav && file /tmp/kpc_acc.wav | grep -qi WAVE"
check chat_stream "curl -sf -N --max-time 90 -X POST '$HTTP/api/chat' -H 'content-type: application/json' -d '{\"message\":\"Reply with the word PONG only.\",\"stream\":true,\"device_id\":\"accept2\"}' -o /tmp/kpc_stream.txt && grep -q 'data:' /tmp/kpc_stream.txt"
check tls_health "curl -skf '$HTTPS/api/health' | grep -q ok"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
check offline_sw_file "test -f '$ROOT/web/sw.js'"

echo "----"
echo "PASS=$pass FAIL=$fail"
exit "$fail"
