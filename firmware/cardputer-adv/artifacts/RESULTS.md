# Pocket Samwise Cardputer ADV — Ultra 2.1 verification results

Date: 2026-12-22. **No hardware was flashed or tested.** Labels: firmware
`compile-tested`, portable modules `mock-verified`, device run `untested`.

## Build

Command: `./scripts/rebuild.sh` (runs host mock tests, then PlatformIO compile;
compile only, does not flash).

- Target: `env:cardputer-adv`, platform `espressif32@6.7.0`, board
  `esp32-s3-devkitc-1` (ESP32-S3, 8 MB flash, no PSRAM), Arduino framework
- Result: **SUCCESS**
- RAM (static data+BSS): **190,312 / 327,680 bytes (58.1%)**
- Flash: **1,218,517 / 3,342,336 bytes (36.5%)**
- Binary: `artifacts/pocket-samwise-cardputer-adv.bin` (1,218,880 bytes)
- SHA-256: `85aebc62cfbb57c7e5ef23ce5be363c7d070386603412424b5929850dbd17137`
- ELF: `artifacts/pocket-samwise-cardputer-adv.elf` (~23 MB)
- Rebuild record: `artifacts/REBUILD.txt`

### Buffer budgets (from ELF/source)

| Buffer | Size | Type |
|---|---|---|
| Display canvas 240×135, 8-bit | 32,400 B | heap at boot |
| `gTransport` HTTP response | 86,596 B | static BSS |
| `gPttBuf` PTT WAV (2 s, 8 kHz, 16-bit + header) | 32,044 B | static BSS |
| PTT multipart body | ≤ 32,556 B | temporary heap, freed |
| `gStore` offline notes/cards/voice index | 14,264 B | static BSS |
| `gRamFs` RAM fallback index | 3,344 B | static BSS |
| `LanSession` | 1,040 B | static BSS |

Static RAM + 32,400 B canvas leaves ~104,968 B before Wi-Fi/lwIP/TLS runtime
heaps and temporary PTT multipart. First hardware pass must measure runtime
heap high-water and verify HTTPS + PTT + TTS under Wi-Fi load. No runtime CPU
or heap high-water measurement is claimed without hardware.

## Host tests

Command: `./scripts/run-mock-tests.sh`

- **176 passed, 0 failed** (`artifacts/mock-tests/RESULTS.txt`)
- Coverage:
  - Original mock protocol/status/stale/reconnect/scroll tests retained
  - Offline store: bounded notes, persistence, delete, capacity rejection,
    flashcard add/review/SM-2-lite scheduling/subject filter, TSV/pipe import,
    export, voice queue bounds, orphan WAV recovery, leftover `.tmp` cleanup,
    sync removal/persistence, corrupt row recovery, write-failure rejection
  - Offline tools: calculator precedence/parentheses/unary/modulo/errors/arbitrary
    input rejection; unit conversions length/mass/volume/temperature; clock/date
    timezone/date math; timer wrap/expiry; quiz answer accept/reject; reference lookup
  - LAN API: registration camelCase + bearer auth, model/model-host parsing,
    non-stream chat metadata, profile/device body, PTT multipart + STT transcript
    + chat, WAV speak, busy/503/offline errors, health, handoff code and
    join/profile URL encoding/missing conversation, SSE done parser, multipart shape
  - Motion: disabled default, shake cancel/debounce/re-arm, tilt up/down,
    pick-up wake/debounce, unavailable IMU gating

## Host simulator

Command: `./scripts/run-simulator.sh --build-only` then piped smoke commands.

- Built `artifacts/simulator/host_simulator`
- Smoke output verified: model `als-bryce-q4km` on `Portable` (`llama_cpp`),
  typed chat reply, PTT transcript + reply, handoff code, join `conv-shared-7`,
  note save/list, flashcard save/due, calculator `2+3*4 = 14`,
  `10 km = 6.21371 mi`, offline quiz, reference `cpr`.

## Compiled-only / physical checks pending

- Actual device flash/boot, keyboard, display canvas legibility, battery/Wi-Fi icons
- Physical PTT mic capture (ES8311 warm-up/chunks), TTS playback timing, echo
- Live Wi-Fi/HTTPS CA cert handshake and heap headroom
- microSD mount/pins/filesystem and 128 GB compatibility; firmware never formats
- BMI270 axis signs/gesture thresholds
- Live handoff against paired browser tab / server ownership rules

## Known gaps

See `docs/FIRMWARE-2.1.md`: bounded buffered audio (not true streaming),
blocking HTTP calls, no IR transmit/receive implementation (G44 TX only, no RX),
no embedded CA cert, no on-device LLM, no OTA, no RTC.
