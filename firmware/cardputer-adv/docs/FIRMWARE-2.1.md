# Pocket Samwise Cardputer ADV — Ultra 2.1 firmware notes

Date: 2026-12-22. Target: M5Stack Cardputer ADV (ESP32-S3FN8, 8 MB flash, no
PSRAM, 240×135, TCA8418 keyboard, ES8311 audio, BMI270 IMU, microSD).
No hardware was flashed or tested in this pass.

## Recovery instructions

- **Wi-Fi drops:** firmware marks status STALE, retries with bounded backoff
  (2 s, 4 s, 8 s … capped at 60 s), and resets the schedule on success. Press
  `Fn+2` for an immediate retry, `Fn+1` to disconnect explicitly, or `Fn+3` to
  switch back to offline/mock mode.
- **Server/busy/timeout:** the failed turn is reported, never retried blindly
  (prevents duplicate chat turns). PTT WAVs are saved to the bounded queue when
  storage is available; open `Fn+4` → Queue and type `sync` after reconnect.
- **Stuck thinking/audio:** press `Esc` to stop microphone/speaker and cancel
  the active turn state; `Fn+3` returns to offline tools.
- **microSD missing or bad:** firmware never formats. It falls back to RAM
  storage and shows the reason. Re-seat a FAT/exFAT card (≥16 MB free) and
  reboot to retry; pending RAM-only notes/cards are lost on power-off.
- **Boot loop or bad flash:** follow `docs/STOCK-RESTORE.md`; do not format the
  card. Keep the pre-flash firmware backup.
- **Offline help:** in Ref mode type `recovery`, `storage` or `keys` for these
  instructions on the handheld.

## Feature status

### Compiled and host mock/unit verified (not physical proof)

| Feature | Implementation | Verification |
|---|---|---|
| Typed questions | Keyboard input → `LanSession::askText` → `/api/chat` (or mock fixture); single in-flight turn gate | 246 host tests; host simulator typed chat |
| Physical PTT state machine | Hold `BtnA`, bounded 100 ms chunks, 2 s max WAV, `/api/stt` multipart → chat → speak | Host tests for PTT API/multipart and WAV bounds; hardware capture state machine compiles only |
| LAN protocol codecs | Device register camelCase, chat JSON, STT multipart, speak WAV, model/status, health, SSE fallback, handoff join | Host tests (MockLanTransport + custom SSE transport) |
| Connection/retry/offline | WiFi supervision with bounded exponential backoff (2s→60s), Fn+2 immediate retry, explicit 429/503/409/offline errors, no silent model fallback | Mock offline/busy/503 tests + backoff/turn-gate tests; live Wi-Fi/TLS not run |
| Pixel Bot / droid expressions | Original procedural droid with Idle/Listening/Thinking/Replying/Offline/Happy/Uncertain faces | Compiles; visual check needs device |
| Top indicators | ONLINE/STALE, Wi-Fi dot, battery %, actual model@host from server | Compiles; live readings need device |
| Text-only mode | `Fn+5`; disables automatic `/api/speak` playback | Compiles; mock API evidence |
| Scrolling / text input | 15-char × 5 visible lines, Fn+up/down jump top/bottom, Fn+left/right line scroll, Fn+Up/Down works, Fn+Backspace clear, Ctrl+Backspace delete word, Fn+8 key help, 80-char input | Existing mock tests + new key-action tests |
| Offline notes | Add/list/delete, bounded 16 notes | Host tests, persistence/recovery/capacity |
| Offline flashcards | Add/list/reveal/review (SM-2-lite), subject, import/export, bounded 32 | Host tests spaced repetition/import/export/subjects |
| Clock / timer | Clock/date/duration, countdown timer, wrap-safe millis | Host tests; NTP best-effort after Wi-Fi, no RTC battery claim |
| Calculator / units | Safe recursive-descent parser (+ − × ÷ % parentheses), length/mass/volume/temperature conversions | Host tests, invalid/divide-by-zero rejected |
| Text game | Original 8-question offline quiz, score/streak | Host tests + simulator |
| Reference library | Built-in offline short references (CPR, LAN, battery, units, cable, timer, recovery, storage, keys) | Host tests + simulator |
| Queued voice notes | Bounded 4 notes / 96,000 B, atomic WAV + index, orphan/temp recovery, explicit sync | Host tests recovery/sync/limits; firmware SD backend compiles only |
| Shared-session handoff | `Fn+6` shows conversation code; `join CODE` uses `GET /api/conversation/{code}` same-profile contract | Mock transport tests; live server not probed from firmware |
| Optional motion gestures | Pick-up wake, tilt scroll, shake-to-cancel; off by default; compile flags in `pocket_config.h` | Host tests with synthetic BMI270-like samples; hardware axes need verification |
| microSD storage | Existing-filesystem mount only, never formats; StorageGuard rejects missing/tiny (<16 MB)/full cards and falls back to RAM with a visible reason; path traversal/outside-root rejected; read/write capped (≤32 KB write, ≤64 KB file, 16 KB reserve); atomic writes | Host policy/backend tests; SD pin/fs/capacity physical check pending |
| Model/host identity | Displays `selected`/`host` from `/api/model/status` and chat reply metadata; no local model claim | Host tests assert model/host fields; live display not visually checked |
| Host simulator | `sim/host_simulator.cpp` + `scripts/run-simulator.sh` | Built and smoke-tested with model/chat/PTT/handoff/notes/cards/calc/units/quiz/ref |
| Turn gate / audio budget | One in-flight turn; timeout 120s tracked; Esc cancels; capture ≤32,000 B and playback ≤86,528 B enforced; overflow rejected | New host tests |
| Incremental display | Reply rows diffed on a cached 24-line table; unchanged rows are not redrawn; ≥33 ms frame pacing | New host tests; physical smoothness needs device |
| Keyboard/recovery help | Fn+8 help; Esc stops mic/speaker/turn; reference `keys`, `recovery`, `storage` | Host tests |

### Requires physical testing / review

- Actual flash/boot, ADV keyboard (TCA8418), display/rotation/8-bit canvas readability
- `BtnA` location/feel as PTT; hold/release timing; ES8311 warm-up (~1 s reported by M5Unified)
- Real PTT WAV capture chunks (100 ms), mic gain, speaker/headphone behavior and TTS timing
- Real Wi-Fi connection and HTTPS with a valid CA certificate; TLS handshake RAM headroom
- Runtime heap high-water (see budget note), battery ADC values, charging current
- microSD mount on ADV, existing FAT/exFAT filesystem, power-cut recovery, large-card behavior
- BMI270 axis signs/thresholds and accidental gesture rates
- Pair-tab/browser shared-session behavior while handheld is active

## Measured build and memory budgets

Measured from the successful `scripts/rebuild.sh` on 2026-12-22:

| Metric | Value | Source |
|---|---|---|
| PlatformIO RAM (static data+BSS) | **191,176 B / 327,680 B (58.3%)** | `pio run -t size` |
| PlatformIO Flash | **1,221,461 B / 3,342,336 B (36.5%)** | `pio run -t size` |
| `firmware.bin` | 1,221,824 B, sha256 `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e` | `artifacts/REBUILD.txt` |
| Display canvas (heap, 8-bit) | **32,400 B** (240 × 135 × 1) | source constant + M5Canvas |
| `gTransport` response buffer (static) | **86,596 B** (`kEspMaxResponse` 86,528 + object) | ELF symbols |
| `gPttBuf` PTT buffer (static) | **32,044 B** (44 B WAV header + 2 s × 8 kHz × 16-bit) | ELF symbols |
| PTT multipart heap peak | **≤ 32,556 B** (WAV + 512 B overhead), freed after request | source |
| `gStore` offline store (static) | **14,264 B** (16 notes, 32 cards, 4 voice notes) | ELF symbols |
| `gRamFs` RAM fallback (static) | **3,344 B** (32 entries; used only if SD absent/not mounted) | ELF symbols |
| UI refresh cadence | 80 ms tick (~12.5 Hz) only while active; redraw on state/input changes | source |
| PTT capture cadence | 100 ms chunks (800 samples @ 8 kHz), 2 s cap | source |
| Blocking network timeout | connect 5 s, HTTP up to 20 s per request | source |

**Headroom note:** 32,400 B canvas is allocated after boot on the heap. Static
RAM + canvas leaves ~104,968 B before Wi-Fi/lwIP/TLS runtime heaps and a
32,556 B PTT multipart allocation. This fits on paper but is tight for an HTTPS
PTT/TTS request; the first hardware pass must measure heap high-water
(`ESP.getFreeHeap()`/`getMinFreeHeap()`) and verify TLS + PTT together. If it is
tight, lower `kPttMaxSamples` (e.g. 1.5 s) or use microSD for PTT staging.

## Known gaps / blockers (honest split)

1. **True streamed audio not implemented.** Chat is non-streaming JSON; STT
   uploads a bounded WAV multipart; TTS downloads WAV and plays from RAM. No
   chunked audio streaming or incremental PCM playback. Physical latency and
   audio timing are unmeasured.
2. **Network requests are still synchronous** inside the firmware's single
   turn gate: the UI freezes for up to the HTTP connect/read timeout while
   thinking/speaking; `drawForWait()` paints the thinking state first. The turn
   gate rejects overlapping turns, tracks elapsed time and rejects completion
   after cancel/timeout; WiFi reconnect uses bounded exponential backoff.
   A true FreeRTOS worker with incremental PCM streaming remains the next step
   and must be measured on hardware before replacing the tested loop.
3. **TLS** requires `POCKET_API_CA_CERT`; `setInsecure()` is never used. No CA
   certificate is embedded (none supplied/verified in this pass).
4. **microSD/128 GB** compatibility is unverified. Firmware mounts only an
   existing filesystem and never formats. FAT/exFAT support, card power, and
   large-capacity behavior must be checked on the physical ADV before using the
   owner's 128 GB card. Pin map is from the official ADV docs/examples and still
   needs a hardware mount check.
5. **IR:** official hardware has a single IR emitter on **G44 TX only** and
   **no receiver**. IR transmit is not enabled (no user-owned device codes or
   verified remote library chosen/integrated in this pass); IR receive requires
   extra hardware and is not claimed. `IRremote` exists only as a transitive
   M5Cardputer dependency in this environment.
6. **Live server handoff:** uses existing conversation-code contract via
   `GET /api/conversation/{code}?profile_id=...` and chat `conversation_id`.
   No dedicated accept/expiry handshake was added in firmware; server ownership
   rules remain authoritative. Live pair-tab/handheld conflict testing pending.
7. **No physical test, flash, OTA, or hardware performance measurements.**
   All runtime claims above are compiled/mock-verified only.
8. **No RTC**: offline clock uses build base epoch + millis, then best-effort
   NTP after Wi-Fi connect. Timezone is a compile setting (`POCKET_TZ_OFFSET_MIN`).

## Stock restore and first-device procedure

See `docs/STOCK-RESTORE.md` and `docs/HARDWARE-CHECKLIST.md`.

## Licensing / attribution

Project code and original UI/game/reference content: original for Pocket
Samwise (no copied commercial artwork, audio, or game assets). No external
model, image, or audio assets were added.

Build-time libraries (existing `platformio.ini`):
- **M5Cardputer** 1.1.1 — MIT; bundles keyboard/TCA8418 (BSD-3-Clause for
  Adafruit TCA8418 driver) — https://github.com/m5stack/M5Cardputer
- **M5Unified** 0.3.1 — MIT — https://github.com/m5stack/M5Unified
- **M5GFX** — MIT — https://github.com/m5stack/M5GFX
- **IRremote** 4.7.1 — MIT (transitive dependency of M5Cardputer; not directly
  used by our code)
- Arduino-ESP32 core 2.0.16 (`WiFi`, `HTTPClient`, `WiFiClientSecure`, `SD`,
  `SPI`, `time`) — LGPL-2.1 / BSD/GPL components as shipped by Espressif;
  see framework licenses in `.platformio/packages/framework-arduinoespressif32`.
- Toolchain: PlatformIO (Apache-2.0), Espressif toolchains (GPL/LGPL as shipped).

## Verification commands

```bash
cd /home/kayock/Projects/pocket-samwise-adv-fw
./scripts/run-mock-tests.sh          # 246 passed, 0 failed
./scripts/rebuild.sh                 # host tests + compile + artifacts (no flash)
./scripts/run-simulator.sh --build-only
printf 'model\nchat status check\ncalc 2+3*4\nquit\n' | artifacts/simulator/host_simulator
```

## Research references used

- M5Stack Cardputer-Adv product/spec/pin map:
  https://docs.m5stack.com/en/core/Cardputer-Adv
  and official PDF (2026-12-12):
  https://m5stack.oss-cn-shenzhen.aliyuncs.com/resource/docs/static/pdf/static/en/core/Cardputer-Adv.pdf
- Cardputer-Adv IMU (ADV-only BMI270; use `M5.Imu`):
  https://docs.m5stack.com/en/arduino/m5cardputer/imu
- Cardputer speaker/WAV playback/SD sample notes:
  https://docs.m5stack.com/en/arduino/m5cardputer/speaker
- Arduino/PlatformIO target:
  https://docs.m5stack.com/en/arduino/m5cardputer/program
- Verifiable community hardware notes (cross-checked against M5 docs/source):
  https://github.com/developing-today/hardware-doc/tree/main/devices/m5stack/cardputer-adv
  (microSD pins, audio pins, IR G44 TX only/no RX).
- Existing server API contract (read-only reference, Ultra repo):
  `server/main.py` models/endpoints for `/api/devices/register`, `/api/chat`,
  `/api/stt`, `/api/speak`, `/api/model/status`, `/api/conversation/{conv_id}`.
