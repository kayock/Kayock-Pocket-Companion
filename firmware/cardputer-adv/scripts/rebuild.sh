#!/usr/bin/env bash
# Exact rebuild for the Cardputer ADV firmware prototype. Compile only — does not flash.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PLATFORMIO_CORE_DIR="$ROOT/.platformio"
PIO="$ROOT/.venv/bin/pio"
if [[ ! -x "$PIO" ]]; then
  echo "Missing $PIO — recreate with: uv venv -p 3.12 .venv && uv pip install --python .venv/bin/python platformio" >&2
  exit 1
fi
cd "$ROOT"
"$ROOT/scripts/run-mock-tests.sh"
"$PIO" run -e cardputer-adv
mkdir -p "$ROOT/artifacts"
cp -f "$ROOT/.pio/build/cardputer-adv/firmware.bin" "$ROOT/artifacts/pocket-samwise-cardputer-adv.bin"
cp -f "$ROOT/.pio/build/cardputer-adv/firmware.elf" "$ROOT/artifacts/pocket-samwise-cardputer-adv.elf" || true
{
  echo "rebuild_command: $ROOT/scripts/rebuild.sh"
  echo "pio_env: cardputer-adv"
  echo "board: esp32-s3-devkitc-1 (official Cardputer-Adv PlatformIO snippet)"
  echo "flash_size: 8MB"
  echo "psram: disabled"
  echo "partitions: default_8MB.csv"
  echo "platform: espressif32@6.7.0"
  echo "built_at: $(date -Iseconds)"
  sha256sum "$ROOT/artifacts/pocket-samwise-cardputer-adv.bin"
} | tee "$ROOT/artifacts/REBUILD.txt"
"$PIO" run -e cardputer-adv -t size || true
echo "Firmware binary: $ROOT/artifacts/pocket-samwise-cardputer-adv.bin"
echo "Not flashed."
