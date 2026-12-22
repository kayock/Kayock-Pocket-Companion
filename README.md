# Kayock Pocket Companion

**v2.2.0-rc1 Easy Install Edition (development candidate)** — local-first animated AI companion for iPhone, Android, tablets, Cardputer ADV, and desktop browsers.

Inspired by LOOI, EMO, and Stack-chan — **no robotic hardware required**. Mount a phone on a magnetic charging stand and it becomes the companion.

[![License: MIT](https://img.shields.io/badge/License-MIT-6be6dd.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-2.2.0--rc1-85a7ff.svg)](CHANGELOG.md)

**Product homepage:** [GitHub Pages](https://kayock.github.io/Kayock-Pocket-Companion/) · **Pocket HTTPS:** `https://<STATION_LAN>:7475/` · **Production:** `https://10.0.0.202:7475/`

> **Release scope:** v2.1.0 is the production release, promoted on 2026-12-22 after the v2.1.0-rc1 preview passed owner verification. Automated tests, preview/emulator checks and migration/rollback rehearsals pass. **Physical Android/Cardputer tests, real camera/gesture/voice hardware measurements and a machine reboot were not done.** See [docs/PHASE_2.1_RESULTS.md](docs/PHASE_2.1_RESULTS.md), [docs/RELEASE_ROLLBACK_2.1.md](docs/RELEASE_ROLLBACK_2.1.md) and [docs/PHYSICAL_TEST_CHECKLIST_2.1.md](docs/PHYSICAL_TEST_CHECKLIST_2.1.md).

## New in 2.2 — Easy Install Edition (candidate)

Pocket no longer assumes the Kayock lab. A fresh install gets a generic config, a guided `/setup` wizard and a status dashboard:

- **First-run setup:** detects CPU/RAM/GPU, recommends practical model sizes, discovers local or LAN Ollama and OpenAI-compatible llama.cpp services, lists real model catalogs, and lets you select an existing model. Choose **Single computer** (local inference allowed) or **Distributed LAN** (remote-only policy).
- **Optional voice/vision:** text-only chat works without TTS, STT, vision or internet. Every capability is labeled **ready**, **not configured**, **unavailable**, or **intentionally disabled**. Offline internet mode is intentional.
- **Portable installer:** `deploy/install.sh` (Linux), `deploy/install_windows.ps1`, Docker/Compose files, `scripts/diagnose.py`, verified certificate setup, env overrides.
- **Clients:** Android first-run Settings prompt, clearer TLS/timeout/connection errors, generic placeholder URL, no TLS bypass. Phone/tablet instructions in [docs/GETTING_STARTED_2.2.md](docs/GETTING_STARTED_2.2.md).
- **Existing lab installs preserved:** [config.lab.example.yaml](config.lab.example.yaml) keeps Station remote-LAN-only policy, Bryce default and lab endpoints. Production `:7475` stays on v2.1.0 while 2.2 is tested on preview `:7476`.

Start here: [Getting Started 2.2](docs/GETTING_STARTED_2.2.md) · [Setup reference](docs/SETUP_2.2.md) · [Compatibility matrix](docs/COMPATIBILITY_MATRIX_2.2.md) · [Troubleshooting 2.2](docs/TROUBLESHOOTING_2.2.md) · [Prompt for Tim's AI](docs/TIM_PROMPT_2.2.md) · [Verification 2.2](docs/VERIFICATION_2.2.md) · [Release notes 2.2.0-rc1](docs/RELEASE_NOTES_2.2.0-rc1.md) · [Rollback 2.2](docs/ROLLBACK_2.2.md).

## Screenshots (synthetic test data)

These screenshots were captured from the production build using a fresh synthetic browser profile, a synthetic camera test pattern, and a synthetic device ID. No real user data, conversations, faces, or credentials are shown.

| Desktop companion | Look / gestures |
|---|---|
| ![Desktop main screen with Bryce on Portable model indicator](docs/screenshots/v2.0.0/ultra-desktop-main.png) | ![Synthetic camera snapshot and transient vision caption](docs/screenshots/v2.0.0/ultra-look-gestures.png) |

| Mobile settings | Arcade |
|---|---|
| ![Mobile settings with selected and actual model status](docs/screenshots/v2.0.0/ultra-phone-settings.png) | ![Eye Jump arcade game](docs/screenshots/v2.0.0/arcade-eye-jump.png) |

## Features

- **Ultra 2.1 memory and continuity:** structured turn digests, two-stage FTS5 recall (18/18 hit@5, MRR 0.972, profile isolation), optional remote-only semantic recall using Portable `nomic-embed-text:v1.5` (9/10 vs 3/10 FTS on paraphrases), fact provenance/edit/forget, TTL and correction/deletion propagation, Continuity Butler (where work stopped, due resurfacing), Teach Me skills, memory proposals/conflicts and profile isolation.
- **Bryce ALS Q4_K_M default:** Portable `llama.cpp` on `:11435` (`als-bryce-q4km`) is the default conversation model with no silent fallback; selected vs actual model/provider/host is visible on the main screen and Settings.
- **Remote-LAN-only inference:** Ultra chat, vision/OCR, TTS, STT and optional embeddings route to configured LAN workers (Portable); Station inference is blocked by policy. Lab Readiness verifies availability read-only without starting jobs or loading Station models.
- **Vision and Vision Lab:** camera Snapshot / Read label / user-started Live mode, explicit-screen Look, Compare Observations with neutral per-image prompts, uncertainty, transient frames and Stop/cancel that reaps the Portable worker; Life → Vision Lab adds Workbench Detective, I-Spy, visual scavenger hunt and Screen pair-reader (explicit sharing, dialog risk flags, Stop).
- **Gestures:** preserved contour gestures and opt-in offline MediaPipe Tasks Vision 1.5.0 hand landmarks (bundled Apache-2.0 assets) with 5-sample calibration and action mapping; contour remains the default and camera stays off until explicitly enabled.
- **Voice:** preserved push-to-talk PCM → 16 kHz mono WAV local STT, hands-free sessions, barge-in and spoken/visible Stop; bounded one-sentence TTS prefetch, microphone device-change recovery, explicit per-device echo calibration, bounded streaming STT and double opt-in experimental wake scout (off by default).
- **Life tools and play:** briefing 2.0, allowlisted routines, timers, task walkthroughs, offline notes queue, flashcards with spaced repetition and import/export, offline clock/timers/calculator/unit conversion, accessibility controls, Badgey-inspired eighth face/emotion engine with decay/presets/reduced motion, and ten arcade games (eight prior plus Memory Cards and Beat Keeper, no network/inference calls).
- **Multi-device and co-op:** device presence, single active-speaker lease, conversation handoff codes with expiry/single-use/conflict handling, server-authoritative co-op rooms (`story_chain`, `trivia`, `rhythm`) with turn ownership, optimistic version conflict, idempotent offline replay and profile isolation.
- **Samwise Bridge integration:** paired-tab Status, approval-gated Speak/Stop, reviewed transcript inbox (`Talk to Samwise` → `pocket_read_transcript`), duplicate suppression, expiry/disconnect recovery and fail-closed authentication; existing lab approvals preserved.
- **Faces and voices:** seven face themes including Eyes Only and Badgey-inspired theme, 70+ Voice Gallery voices, per-face/per-mode voice and face settings preserved across reloads.
- **PWA and privacy:** updated offline shell cache, service worker that never intercepts non-GET API calls, opt-in camera/microphone with hardware release, same-origin CORS default and no public admin shell.
- **Clients:** development-signed Android APK (WebView wrapper, trusted LAN TLS, offline shell) and compile-only Cardputer ADV firmware (not flashed) with LAN chat/PTT, offline tools, handoff and bounded recovery.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full component and port map. In short:

```text
Phone / tablet / desktop browser / Android APK
        │ HTTPS :7475 (HTTP :7474 for LAN)
        ▼
FastAPI companion app on Station (single authoritative state)
  ├─ static PWA + /api/* (chat SSE, speak, STT, memory, vision, Life, co-op, samwise)
  ├─ SQLite memory (data/companion.db) — devices, conversations, messages, facts,
  │  settings, reminders, digests, continuity, teach skills, co-op rooms, embeddings
  ├─ Portable llama.cpp :11435 (Bryce ALS Q4_K_M default)
  ├─ Portable Ollama :11434 (optional selectable models + optional embeddings)
  ├─ Portable Kayock Voice :8766 / voices :8768 (TTS)
  ├─ Portable STT worker :8780 (local STT)
  ├─ Portable vision worker (Qwen3-VL + tesseract OCR, SSH stdin/stdout)
  └─ Cardputer ADV (Wi-Fi HTTP/HTTPS client; no on-device LLM)
```

Windows Samwise Bridge connects to Pocket `:7475` via `integrations/samwise_bridge/pocket_samwise.py` when configured with its protected token and CA file. The Bridge uses explicit approval for speak/stop; read tools remain read-only.

## System requirements

- **Station:** Linux with Python 3.10+, SQLite, TLS certificate/key, systemd user services; reachable on the LAN at `:7474` (HTTP) and `:7475` (HTTPS). Station does not run Ultra inference.
- **Portable / LAN workers:** `llama.cpp` serving Bryce `als-bryce-q4km` on `:11435`, optional Ollama on `:11434`, Kayock Voice on `:8766`/`:8768`, STT worker on `:8780`, vision worker over SSH (`qwen3-vl-8b` + tesseract), and optional `nomic-embed-text:v1.5` for semantic recall.
- **Clients:** trusted HTTPS with the private LAN CA; microphone/camera permissions granted explicitly. Android wrapper requires Android 8.0+ (API 26). Cardputer ADV target is ESP32-S3, 8 MB flash, no PSRAM, 240×135 display.
- **Dependencies:** Python packages in [requirements.txt](requirements.txt); Node.js 18+ only for local JavaScript regression suites; Android build needs JDK 17 + Android SDK 34 + Gradle 8.7; firmware build needs PlatformIO `espressif32@6.7.0`.

## Reproducible installation

### Station

```bash
git clone https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
git checkout v2.1.0   # or use the release tarball/backup procedure
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
mkdir -p data certs
cp config.example.yaml data/config.yaml
# Edit data/config.yaml: set lan_http / lan_https, remote provider URLs,
# and keep remote-LAN-only inference settings.
./deploy/install.sh
```

Create a local TLS certificate in `certs/` for the Station LAN name/IP (or use an existing trusted LAN certificate, for example the private Father Fox LAN CA). HTTPS is required for browser microphone and camera APIs.

| Surface | URL |
|---|---|
| HTTP | `http://<STATION_LAN>:7474/` |
| HTTPS (Safari mic/camera) | `https://<STATION_LAN>:7475/` |
| Production (this deployment) | `https://10.0.0.202:7475/` |
| Preview (development) | `https://10.0.0.202:7476/` |
| Product page | `/product/` |
| Settings | `/settings` |
| Health | `/api/health` |
| Lab Readiness | `/api/lab/readiness?job=chat` |

### Configuration example

See [config.example.yaml](config.example.yaml) for every setting. Minimum production details:

- `providers.llama_cpp.base_url`: `http://<PORTABLE_LAN>:11435`, `default_model: als-bryce-q4km`, `display_name: Bryce ALS Q4_K_M`, `require_remote: true`.
- `providers.ollama.require_remote: true`; point `providers.kayock_voice`, `providers.stt`, `vision` and `samwise_bridge` at their LAN services.
- Optional embeddings: `providers.embeddings.enabled: true`, `base_url: http://<PORTABLE_LAN>:11434`, `model: nomic-embed-text:v1.5`. Localhost/loopback/Station endpoints are rejected. If disabled or unreachable, recall falls back to FTS5 with no network call. In this deployment embeddings are enabled on preview and may be enabled on production with the same remote-only Portable URL; existing config is preserved.
- Secrets are read from the environment or `data/config.yaml` (gitignored), never committed:
  - `KPC_DATA_DIR` — live data directory.
  - `KPC_STT_WORKER_TOKEN` — STT worker bearer token.
  - `KPC_SAMWISE_BRIDGE_TOKEN` — private Bridge ↔ Pocket token.
  - `KPC_BRIDGE_POCKET_URL` — Bridge target URL (`https://<STATION_LAN>:7475`).
- `data/kpc-ultra.env` uses plain `KEY=value` lines for systemd `EnvironmentFile` (do not prefix with `export`). It must be mode `600`.
- Preserve `data/`, `certs/`, `.venv`, `.git`, existing profiles, conversations, memory, scores, reminders, Bridge credentials and approvals across upgrades.

### Deploy and upgrade (manifest procedure)

```bash
cd ~/Kayock-Pocket-Companion-ultra

# 1. Optional explicit pre-deploy backup (recommended before config changes)
rsync -a --exclude '.venv' --exclude 'backups' \
  ~/Kayock-Pocket-Companion/ ~/backups/looi-ultra-pre-cutover-$(date +%Y%m%d-%H%M%S)/

# 2. Rehearse additive migration on a read-only snapshot of the live DB
PY=~/Kayock-Pocket-Companion/.venv/bin/python
$PY scripts/rehearse_migration_2_1.py

# 3. Manifest deploy: backs up code, consistent SQLite DB, config/env/certs and
#    systemd user units; applies files atomically; verifies SHA-256; restarts
#    both Pocket units; prints HTTP/HTTPS health.
./scripts/deploy_looi_ultra.sh
```

The backup path is written to `~/Kayock-Pocket-Companion/.kpc-last-backup` and
`~/Kayock-Pocket-Companion/backups/looi-ultra-<timestamp>/`. The deploy script
never overwrites `data/`, `certs/`, `.venv`, `.git`, `backups/` or `releases/`.

### Rollback

```bash
# Code-only rollback (keeps post-deploy messages/settings; v2.0.1 ignores 2.1 tables)
cd ~/Kayock-Pocket-Companion-ultra
./scripts/rollback_looi_ultra.sh "$(cat ~/Kayock-Pocket-Companion/.kpc-last-backup)"

# Full disaster restore of DB/config/env/certs from the deploy snapshot
# (only after accepting loss of post-deploy data)
KPC_RESTORE_DATA=1 ./scripts/rollback_looi_ultra.sh <backup-dir>
```

Keep the pre-deploy backup and v2.0.1 code snapshot until the release is accepted. See [docs/RELEASE_ROLLBACK_2.1.md](docs/RELEASE_ROLLBACK_2.1.md) for the complete procedure, evidence, and exact checks.

### Android

See [docs/ANDROID_INSTALL_2.1.md](docs/ANDROID_INSTALL_2.1.md) for Eric's old tablet and Tim's Android phone: APK compatibility (Android 8.0+), trusted LAN CA import, server URL `https://10.0.0.202:7475`, remote model routing, permissions, pairing/handoff, browser/PWA fallback and known limits. **No physical Android test has been done.** Build evidence is in [docs/ANDROID_BUILD_EVIDENCE.md](docs/ANDROID_BUILD_EVIDENCE.md).

### Cardputer ADV

See [docs/CARDPUTER_FIRST_BOOT_2.1.md](docs/CARDPUTER_FIRST_BOOT_2.1.md) for the first-boot package: firmware artifact, checksum, stock restore method, device identification, display/keyboard, Wi-Fi, PTT/audio, microSD and IMU checklists. The firmware is **compile-only and not flashed**. Source and detailed notes are in [firmware/cardputer-adv/README.md](firmware/cardputer-adv/README.md) and [firmware/cardputer-adv/docs/FIRMWARE-2.1.md](firmware/cardputer-adv/docs/FIRMWARE-2.1.md).

### Windows Samwise Bridge Pocket adapter

See [integrations/samwise_bridge/README.md](integrations/samwise_bridge/README.md). Required environment/credentials:

```text
POCKET_SAMWISE_URL=https://<STATION_LAN>:7475
POCKET_SAMWISE_TOKEN=<same value as KPC_SAMWISE_BRIDGE_TOKEN>
POCKET_SAMWISE_CA_FILE=<Father Fox LAN CA bundle>
POCKET_SAMWISE_TIMEOUT_SECONDS=10
```

Keep `pocket_status` and `pocket_read_transcript` read-only; require approval for `pocket_speak` and `pocket_stop`. Store credentials in the protected Bridge credential directory, not in source control.

## Tests and verification

```bash
# Python suite against a temporary data directory
KPC_DATA_DIR=/tmp/kpc-pytest-data .venv/bin/python -m pytest -q

# Node regression suites (7 suites)
for f in tests/js_*.test.js; do node "$f"; done

# Android static checks
python3 android/scripts/static_check.py

# Firmware host mock tests (no flash)
(cd firmware/cardputer-adv && ./scripts/run-mock-tests.sh)
```

Release evidence: [docs/PHASE_2.1_RESULTS.md](docs/PHASE_2.1_RESULTS.md), [docs/BENCHMARKS_2.1.md](docs/BENCHMARKS_2.1.md), [docs/RELEASE_ROLLBACK_2.1.md](docs/RELEASE_ROLLBACK_2.1.md), [docs/GESTURES_2.1.md](docs/GESTURES_2.1.md), [docs/VOICE_2.1.md](docs/VOICE_2.1.md). Physical checks are in [docs/PHYSICAL_TEST_CHECKLIST_2.1.md](docs/PHYSICAL_TEST_CHECKLIST_2.1.md). Next phase: [docs/ROADMAP_2.2.md](docs/ROADMAP_2.2.md).

## Documentation

| Doc | Topic |
|-----|-------|
| [INSTALL.md](docs/INSTALL.md) | Install, backup, upgrade |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design and ports |
| [API.md](docs/API.md) | HTTP API |
| [RELEASE_ROLLBACK_2.1.md](docs/RELEASE_ROLLBACK_2.1.md) | v2.1.0 deploy, migration, rollback |
| [PHASE_2.1_RESULTS.md](docs/PHASE_2.1_RESULTS.md) | 2.1.0 verification evidence |
| [RELEASE_NOTES_2.1.0.md](docs/RELEASE_NOTES_2.1.0.md) | v2.1.0 release notes and checksums |
| [ANDROID_INSTALL_2.1.md](docs/ANDROID_INSTALL_2.1.md) | Android install and TLS guide |
| [CARDPUTER_FIRST_BOOT_2.1.md](docs/CARDPUTER_FIRST_BOOT_2.1.md) | Cardputer ADV first-boot package |
| [GETTING_STARTED_2.2.md](docs/GETTING_STARTED_2.2.md) | Portable first-run guide |
| [SETUP_2.2.md](docs/SETUP_2.2.md) | 2.2 setup and configuration |
| [COMPATIBILITY_MATRIX_2.2.md](docs/COMPATIBILITY_MATRIX_2.2.md) | 2.2 compatibility |
| [TROUBLESHOOTING_2.2.md](docs/TROUBLESHOOTING_2.2.md) | 2.2 troubleshooting |
| [TIM_PROMPT_2.2.md](docs/TIM_PROMPT_2.2.md) | Ready-to-copy AI install prompt |
| [VERIFICATION_2.2.md](docs/VERIFICATION_2.2.md) | 2.2 verified vs simulated |
| [ROLLBACK_2.2.md](docs/ROLLBACK_2.2.md) | 2.2 preview rollout/rollback |
| [ROADMAP_2.2.md](docs/ROADMAP_2.2.md) | Next-phase roadmap |
| [DEPLOY_ROLLBACK_2.0.0.md](docs/DEPLOY_ROLLBACK_2.0.0.md) | Earlier Ultra deploy history and rollback |
| [BOOT_PERSISTENCE_2.0.0.md](docs/BOOT_PERSISTENCE_2.0.0.md) | Service dependencies, restart/boot recovery |
| [GESTURES_EXPRESSIONS_2.0.md](docs/GESTURES_EXPRESSIONS_2.0.md) | Face engine, gestures, camera behavior |
| [Samwise Bridge](integrations/samwise_bridge/README.md) | Windows Bridge Pocket adapter |
| [PRIVACY.md](docs/PRIVACY.md) | Privacy and security |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common failures |
| [CHANGELOG.md](CHANGELOG.md) | Release history |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Licensing notices |

## License and licensing notices

MIT — see [LICENSE](LICENSE). Third-party libraries, model/runtime names, voices and assets are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [docs/THIRD_PARTY_VOICES.md](docs/THIRD_PARTY_VOICES.md). Model weights (Bryce ALS Q4_K_M, Qwen3-VL, Ollama models, voice models) are not redistributed in this repository; operators are responsible for their own model licenses and local service installations.
