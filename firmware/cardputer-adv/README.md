# Pocket Samwise — Cardputer ADV firmware (Ultra 2.1)

Compile-tested firmware for the **M5Stack Cardputer ADV** (ESP32-S3FN8, 8 MB
flash, no PSRAM, 240×135 display, TCA8418 keyboard, ES8311 audio, BMI270 IMU,
microSD). It is the handheld companion for Pocket Companion Ultra 2.1.

**Build label:** `compile-tested` + `mock-verified` (host tests and simulator).
**Device run:** `untested` — no hardware was flashed in this pass.

Inference never runs on the handheld. Chat, STT and TTS go to the configured
Ultra LAN server; the screen shows the actual model/host reported by the server.
With no Wi-Fi configured, the device boots in offline/mock mode.

## Rebuild (does not flash)

```bash
/home/kayock/Projects/pocket-samwise-adv-fw/scripts/rebuild.sh
```

That runs the host mock tests, compiles `env:cardputer-adv`, copies artifacts to
`artifacts/`, and records the binary hash in `artifacts/REBUILD.txt`.

Host-only checks:

```bash
/home/kayock/Projects/pocket-samwise-adv-fw/scripts/run-mock-tests.sh
/home/kayock/Projects/pocket-samwise-adv-fw/scripts/run-simulator.sh --build-only
printf 'model\nchat status check\ncalc 2+3*4\nquit\n' | artifacts/simulator/host_simulator
```

## Live LAN configuration

Edit `include/pocket_config.h` (or pass `-D` build flags). Do not commit real
Wi-Fi passwords or tokens.

| Setting | Default | Notes |
|---|---|---|
| `POCKET_WIFI_SSID` / `POCKET_WIFI_PASS` | empty | Empty = offline/mock mode, no network |
| `POCKET_API_BASE` | `https://10.0.0.202:7475` | HTTPS needs `POCKET_API_CA_CERT`; never uses `setInsecure()` |
| `POCKET_API_CA_CERT` | empty | PEM for the LAN server certificate; required for HTTPS |
| `POCKET_API_TOKEN` | empty | Optional `Authorization: Bearer` token |
| `POCKET_DEVICE_NAME` / `POCKET_PROFILE_ID` | Pocket Samwise / default | Durable device registration uses `cardputer-adv-<mac>` |
| motion flags | 0 | Pick-up wake, tilt scroll, shake-to-cancel; off by default |

An explicit LAN HTTP listener (for example a lab-only `http://…:7474`) can be
set as `POCKET_API_BASE`; that is a deliberate configuration, not a TLS bypass.

## Controls (for a later flash)

| Key / button | Action |
|---|---|
| Type + Enter | Send a typed question in Chat, or a command in offline tool modes |
| Hold `BtnA` | Physical PTT in Chat: record a bounded 2 s WAV, upload STT, chat, speak |
| `Fn+1` / `Fn+2` | Mock disconnect/reconnect, or live Wi-Fi disconnect/reconnect |
| `Fn+3` | Toggle live LAN / offline mock mode (if Wi-Fi configured) |
| `Fn+4` | Cycle modes: Chat → Notes → Cards → Timer → Calc → Ref → Game → Queue |
| `Fn+5` | Toggle text-only (no automatic TTS playback) |
| `Fn+6` | Show shared-session handoff code (`join CODE` on another device, same profile) |
| `Fn+7` | Read-only model/status check (no inference) |
| `Fn+8` | Show keyboard/help summary |
| `Fn+↑` / `Fn+↓` | Jump reply to top / bottom |
| `Fn+←` / `Fn+→` | Scroll reply one line |
| `Fn+Backspace` | Clear input line |
| `Ctrl+Backspace` | Delete last word |
| `Fn+;` / `Fn+.` | Scroll reply |
| `Esc` | Stop mic/speaker if active; otherwise clear input and scroll |
| `Backspace` | Edit input |

Offline mode commands: Notes `add <text>`, `del <id>`; Cards `add front | back |
subject`, `reveal <id>`, `review <id> 0-5`, `import front | back | subject`,
`export`, `del <id>`; Timer `start 5` / `start 5m` / `stop`; Calc expressions and
`10 km to mi` / `72 f to c`; Ref topics; Game answers; Queue `sync`, `list`,
`del <id>`.

## Layout

```
src/                 firmware main + portable modules
include/             headers, pocket_config.h
sim/                 host simulator (shared portable modules)
test/native/         host mock/LAN/offline/motion tests
docs/                target, protocol, hardware checklist, stock restore, 2.1 notes
artifacts/           compiled binary/ELF/simulator, rebuild record, test results
```

See `docs/FIRMWARE-2.1.md` for the exact feature status split between
compiled/mock-verified and physical-test-needed, memory/CPU budgets, licensing,
research references and known gaps.
