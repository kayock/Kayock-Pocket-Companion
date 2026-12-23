# Kayock Pocket Companion

**v2.3.0-rc3 Echo Show, Kitchen Scan, Quiet Desk & Living Companion Edition (release candidate)** — local-first animated AI companion for iPhone, Android, tablets, Cardputer ADV, and desktop browsers.

See [docs/RELEASE_NOTES_2.3.0-rc3.md](docs/RELEASE_NOTES_2.3.0-rc3.md), [docs/LIFE_MODES_2.3.md](docs/LIFE_MODES_2.3.md), [docs/AWARENESS_2.3.md](docs/AWARENESS_2.3.md) and [docs/VOICE_BENCHMARK_2.3.md](docs/VOICE_BENCHMARK_2.3.md). Built from published `v2.3.0-rc2` (`ddd8631`). Production `:7475` remains on verified v2.2.3 until Eric completes the short hands-on acceptance pass; the candidate runs on preview `:7476`.

Inspired by LOOI, EMO, and Stack-chan — **no robotic hardware required**. Mount a phone on a magnetic charging stand and it becomes the companion.

[![License: MIT](https://img.shields.io/badge/License-MIT-6be6dd.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-2.3.0--rc3-85a7ff.svg)](CHANGELOG.md)

**Product homepage:** [GitHub Pages](https://kayock.github.io/Kayock-Pocket-Companion/) · **Releases:** [v2.3.0-rc3](https://github.com/kayock/Kayock-Pocket-Companion/releases/tag/v2.3.0-rc3) · **Getting Started:** [docs/GETTING_STARTED_2.2.md](docs/GETTING_STARTED_2.2.md)

> **Release scope:** v2.3.0-rc3 adds Echo Show/Silk small-landscape support with configurable auto-hide controls, recipe-card scanning (photo/PDF to editable draft and searchable cookbook), Quiet Desk/Meeting mode, Dining awareness coupling, an original glowing orb face, optional Mid-World personalities, and fixed outbound Wikipedia lookup/weather with imperial defaults. RC2 Smart Awareness, room learning, all 16 props and 12 Life Modes are preserved. Automated Python 268 / Node / browser suites passed on synthetic tests and real LAN chat, voice, vision, weather and lookup checks passed on preview `:7476`; physical device checks remain open; see [docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md](docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md). Production `:7475` was not modified.

## Download v2.3.0-rc3

- Source archive: [Kayock-Pocket-Companion-v2.3.0-rc3.tar.gz](https://github.com/kayock/Kayock-Pocket-Companion/releases/download/v2.3.0-rc3/Kayock-Pocket-Companion-v2.3.0-rc3.tar.gz)
- Checksums: [`releases/Kayock-Pocket-Companion-v2.3.0-rc3.sha256`](releases/Kayock-Pocket-Companion-v2.3.0-rc3.sha256) · [`releases/SHA256SUMS-2.3.0-rc3.txt`](releases/SHA256SUMS-2.3.0-rc3.txt)
- Release notes: [docs/RELEASE_NOTES_2.3.0-rc3.md](docs/RELEASE_NOTES_2.3.0-rc3.md) · Voice benchmark: [docs/VOICE_BENCHMARK_2.3.md](docs/VOICE_BENCHMARK_2.3.md) · Awareness behavior/triggers: [docs/AWARENESS_2.3.md](docs/AWARENESS_2.3.md) · Life Modes: [docs/LIFE_MODES_2.3.md](docs/LIFE_MODES_2.3.md) · Licenses: [docs/LICENSES_2.3.md](docs/LICENSES_2.3.md) · Rollback: [docs/ROLLBACK_2.3.0-rc3.md](docs/ROLLBACK_2.3.0-rc3.md) · Short checklist: [docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md](docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md)
- Android APK and Cardputer firmware are unchanged from [v2.2.0](https://github.com/kayock/Kayock-Pocket-Companion/releases/tag/v2.2.0). Cardputer Life Modes protocol is documentation only ([docs/CARDPUTER_LIFE_MODES.md](docs/CARDPUTER_LIFE_MODES.md)); no hardware is flashed or required.

Quick start on Linux:

```bash
git clone --branch v2.3.0-rc3 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
./deploy/install.sh
```

Then open `https://<your-server-ip>:7475/setup`, scan for your Ollama or llama.cpp server, choose a model, test and save. Text-only, offline, phone/tablet, local voice/vision and troubleshooting steps are in [Getting Started 2.2](docs/GETTING_STARTED_2.2.md).

## New in 2.3.0-rc3 — Echo Show, Kitchen Scan, Quiet Desk & Living Companion

- **Echo Show / Silk:** small-landscape and touch optimizations, larger type/touch targets/face proportions, configurable auto-hide controls (3–60 s) that fade to a full-screen face and restore on tap, compact dock with active recipe step/timer/camera/mic/Stop, audio unlock, permission/reconnect/wake handling and older-browser capability guards. Desktop/iPhone/Android behavior preserved.
- **Kitchen recipe-card scanning:** camera/photo or PDF scan through the LAN Portable vision/OCR pipeline into an editable draft with uncertain-reading flags, temperatures/timings, servings and attribution; full saved-recipe edits; searchable cookbook; favorites, shopping list and imports preserved; no proprietary cards/photos bundled.
- **Quiet Desk / Meeting Mode:** Quiet suppresses unsolicited speech/sounds and lowers reply volume; Meeting/manual call/optional local loudness hint suppresses all speech while keeping reminders, lab status and suggestions visual; volume slider; previous preferences restored on leaving Desk.
- **Living companion:** Dining reacts naturally to awareness food/drink/toast events without duplicate props; optional original `orb` face animated by listening/thinking/speaking/sleep states; optional Mid-World Bill/Andy profiles with exact greeting reply and fictional horoscopes; signature greeting, real giggle and robot palette preserved.
- **Internet/weather:** descriptive User-Agent with project URL fixes Wikipedia 403; 403/429 hints and sources; imperial/US default with mph wind; Pueblo, Colorado on Station/preview; UI internet indicator synced with `/api/tools/config`; outbound lookup only, not LAN exposure.
- **Verification/docs:** Python 268 passed; all Node suites passed; browser RC3 17 groups, Life Modes 14 groups, Awareness 29 groups passed; real LAN Bryce Q4 chat, Portable voice WAV, Portable Qwen3-VL-8B/Tesseract vision, Pueblo weather and Saturn lookup verified on preview; screenshots in `docs/screenshots/v2.3.0-rc3/`; VoiceStudio research in `docs/VOICE_BENCHMARK_2.3.md` (not integrated: AGPL-3.0 app, CC-BY-NC default weights).

## New in 2.3.0-rc2 — Smart Awareness & Living Companion Edition

- **Full-face props:** 16 original vector props draw on the main `#face` canvas via the existing renderer — hamburger bites with disappearing pieces/crumbs, sipping, clinking glasses, popcorn, yawn, sleep, birthday cake/candles, musical notes, playful pet reactions, curiosity, surprise, laughter, celebration, reading, clap and focus check-in. Dining/Party/Pet become immersive: large face above a bottom dock, no duplicate preview widgets.
- **Opt-in Smart Awareness:** default off; visible HUD with instant Stop; camera never auto-starts; local lightweight features plus LAN vision worker only (`station_inference:false`, no cloud, no recording, no frame retention); temporal evidence, confidence thresholds, cooldowns, repeated-object blocking, priority and "no action" when unsure; quiet-hours/focus/sleep/conversation gating and speech interruption.
- **Room learning:** confirmed visual examples saved as numeric signatures + name/tags only in SQLite; editable/forgettable; matching needs ≥2 examples and similarity evidence; unfamiliar rooms stay unnamed; overrides for mistaken room/activity; no person identification.
- **Preserved:** Bedtime/Date Night environments and content panels, Bryce Q4 default and model/host status, LAN-only policy, voice/interruption, signature greeting/giggle, robot sound palette, games, Bridge, memory, reminders, PWA, generic installer and standalone compatibility; production `:7475` untouched; no Cardputer flashing.
- **Docs and verification:** release notes, behavior/trigger list, research notes, reviewer roadmap, rollback, physical checklist, licenses/credits; Python 253 passed, Node suites passed, browser `browser_awareness_faceprops_23x` 29 groups + `browser_life_modes` 14 groups passed on preview `:7476`; screenshots in `docs/screenshots/v2.3.0-rc2/`.

## New in 2.3.0-rc1 — Life Modes Edition

- **Unified mode engine:** touch/keyboard/voice launcher on the main face, animated corner companion when a mode needs the screen, instant return to the full-screen face, per-device/profile preferences, fast switching and automatic release of timers, audio, camera and speech on exit.
- **Twelve complete modes:** Bedtime, Desk, Thinking, Kitchen, Dining, Party, Movie Night, Study Buddy, Stargazer, Adventure, Pet Companion and Date Night, each with its own layout, personality, expressions, sounds, speech and saved session state.
- **Kitchen:** original CC0 example recipes, recipe cards with readable steps, hands-free next/back/repeat, named timers, servings scaling, pantry search, substitutions, consolidated shopping lists, favorites/search/dedupe/offline fallback, and JSON/JSON-LD/public-URL import with attribution and SSRF protection. No copyrighted recipe photos/cards or HelloFresh crawler code are used.
- **Stargazer:** red-lit offline sky map from a bundled CC0 bright-star catalog (114 stars / 43 constellations), computed planet predictions, manual location/time, confidence labels and optional bright-point photo analysis. Predictions are clearly separated from photo matches; no invented identifications.
- **Expressive additions:** ten original CC0 synthesized mode sounds (19 total), eight new activity reactions, cooldowns and speech-overlap protection; signature giggle and robot palette preserved.
- **Preserved architecture:** Station UI/coordination only, LAN workers for inference, no Station fallback, selected vs actual model/host display, offline/text use without optional services, and existing faces, voices, games, memories, Bridge and Cardputer protocol compatibility.
- **Docs and verification:** release notes, licenses/credits, physical checklist, rollback and Cardputer protocol docs above; `tests/test_life_modes_23x.py`, `tests/js_life_modes_23x.test.js` and `tests/browser_life_modes.test.js` added.

## New in 2.2 — Easy Install Edition

Pocket no longer assumes the Kayock lab. A fresh install gets a generic config, a guided `/setup` wizard and a status dashboard:

- **First-run setup:** detects CPU/RAM/GPU, recommends practical model sizes, discovers local or LAN Ollama and OpenAI-compatible llama.cpp services, lists real model catalogs, and lets you select an existing model. Choose **Single computer** (local inference allowed) or **Distributed LAN** (remote-only policy).
- **Optional voice/vision:** text-only chat works without TTS, STT, vision or internet. Every capability is labeled **ready**, **not configured**, **unavailable**, or **intentionally disabled**. Offline internet mode is intentional. Includes optional local TTS `/speak` adapter and HTTP vision worker wrapper.
- **Portable installer:** `deploy/install.sh` (Linux), `deploy/install_windows.ps1`, tested Docker/Compose files, `scripts/diagnose.py`, verified certificate setup, env overrides.
- **Clients:** Android 2.2.0 APK built, signed and emulator-tested: first-run Settings prompt, clearer TLS/timeout/connection errors, generic placeholder URL, no TLS bypass.
- **Existing lab installs preserved:** [config.lab.example.yaml](config.lab.example.yaml) keeps Station remote-LAN-only policy, configured default model and lab endpoints. Production runs verified 2.2.3; preview `:7476` serves this 2.3.0-rc3 candidate.

Start here: [Getting Started 2.2](docs/GETTING_STARTED_2.2.md) · [Setup reference](docs/SETUP_2.2.md) · [Compatibility matrix](docs/COMPATIBILITY_MATRIX_2.2.md) · [Troubleshooting 2.2](docs/TROUBLESHOOTING_2.2.md) · [Prompt for Tim's AI](docs/TIM_PROMPT_2.2.md) · [Verification 2.2](docs/VERIFICATION_2.2.md) · [Release notes 2.2.0](docs/RELEASE_NOTES_2.2.0.md) · [Rollback 2.2](docs/ROLLBACK_2.2.md).

## Screenshots (synthetic test data)

These screenshots were captured from the production build using a fresh synthetic browser profile, a synthetic camera test pattern, and a synthetic device ID. No real user data, conversations, faces, or credentials are shown.

| Desktop companion | Look / gestures |
|---|---|
| ![Desktop main screen with Bryce on Portable model indicator](docs/screenshots/v2.0.0/ultra-desktop-main.png) | ![Synthetic camera snapshot and transient vision caption](docs/screenshots/v2.0.0/ultra-look-gestures.png) |

| Mobile settings | Arcade |
|---|---|
| ![Mobile settings with selected and actual model status](docs/screenshots/v2.0.0/ultra-phone-settings.png) | ![Eye Jump arcade game](docs/screenshots/v2.0.0/arcade-eye-jump.png) |

## Features

- **Life Modes (2.3.0-rc1):** unified engine with twelve modes (Bedtime, Desk, Thinking, Kitchen, Dining, Party, Movie Night, Study Buddy, Stargazer, Adventure, Pet Companion, Date Night), animated corner companion, per-device/profile saved state, original CC0 sounds/recipes/catalog, JSON/JSON-LD/URL recipe import, and honest predicted astronomy. See [docs/LIFE_MODES_2.3.md](docs/LIFE_MODES_2.3.md).
- **Ultra 2.1 memory and continuity:** structured turn digests, two-stage FTS5 recall (18/18 hit@5, MRR 0.972, profile isolation), optional remote-only semantic recall using Portable `nomic-embed-text:v1.5` (9/10 vs 3/10 FTS on paraphrases), fact provenance/edit/forget, TTL and correction/deletion propagation, Continuity Butler (where work stopped, due resurfacing), Teach Me skills, memory proposals/conflicts and profile isolation.
- **Existing lab default preserved:** Existing Station lab deployments keep their configured default model; new installs choose their own model in Setup. Selected vs actual model/provider/host is visible on the main screen and Settings.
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

## Architecture (portable)

```text
Phone / tablet / desktop browser / Android APK
        │ HTTPS :7475 (HTTP :7474 for LAN)
        ▼
FastAPI companion app (single authoritative state)
  ├─ static PWA + /api/* (chat SSE, speak, STT, memory, vision, Life, co-op, optional Bridge)
  ├─ SQLite memory (data/companion.db) — devices, conversations, messages, facts,
  │  settings, reminders, digests, continuity, teach skills, co-op rooms, embeddings
  ├─ Your chosen chat model: local Ollama :11434, local llama.cpp :8080/:11435,
  │  or a remote LAN Ollama/llama.cpp server (Distributed LAN mode)
  ├─ Optional voice: compatible /speak TTS or included OpenAI-compatible adapter
  ├─ Optional speech input: local/LAN STT worker
  ├─ Optional OCR/vision: tesseract and SSH/HTTP vision worker
  └─ Cardputer ADV (Wi-Fi client; no on-device LLM)
```

The single-computer mode allows local inference. Distributed LAN mode denies localhost/loopback inference endpoints. Existing Station lab configurations retain their remote-LAN-only policy, configured model, voices, memory and Bridge settings on upgrade.

## System requirements

- **Server:** Linux (systemd optional), Windows 10/11 (PowerShell installer), or Docker/Compose. Python 3.10+, SQLite, TLS certificate/key for HTTPS (`deploy/install.sh` can generate a local SAN certificate). macOS is not scripted or verified.
- **Model server (optional for text-only offline tools):** any local or LAN Ollama or OpenAI-compatible llama.cpp/llama-server with a model you choose. Pocket never downloads models automatically and does not call paid cloud APIs.
- **Optional services:** compatible `/speak` TTS (or local OpenAI-compatible TTS via `deploy/local_tts_speak_adapter.py`), OpenAI-compatible STT worker, OCR (`tesseract`) and SSH/HTTP vision worker, optional Samwise Bridge token, optional internet/weather (off by default).
- **Clients:** HTTPS with a certificate trusted by the device; no TLS bypass. Android APK requires Android 8.0+ (API 26). Cardputer ADV is ESP32-S3, 8 MB flash, no PSRAM, 240×135 display.
- **Dependencies:** [requirements.txt](requirements.txt); Node.js 18+ only for JS regression suites; Android build needs JDK 17 + Android SDK 34 + Gradle 8.7; firmware build needs PlatformIO `espressif32@6.7.0`.

## Install and upgrade

Start with [docs/GETTING_STARTED_2.2.md](docs/GETTING_STARTED_2.2.md). Short version on Linux:

```bash
git clone --branch v2.2.3 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
./deploy/install.sh
```

Open `https://<your-server-ip>:7475/setup`, run hardware/resource check, scan for model servers, pick a model, test and save. Existing `data/config.yaml`, `data/companion.db`, `certs/` and backups are preserved by installers and upgrades; changing config from Setup writes a timestamped `data/config.yaml.setup-<stamp>` backup.

Windows and Docker steps: [docs/WINDOWS_2.2.md](docs/WINDOWS_2.2.md), [docs/DOCKER_2.2.md](docs/DOCKER_2.2.md). Configuration reference: [docs/SETUP_2.2.md](docs/SETUP_2.2.md). Optional local voice/vision instructions: [docs/GETTING_STARTED_2.2.md](docs/GETTING_STARTED_2.2.md).

| Surface | URL |
|---|---|
| Setup wizard | `https://<your-server-ip>:7475/setup` |
| HTTPS (mic/camera requires trusted TLS) | `https://<your-server-ip>:7475/` |
| HTTP LAN | `http://<your-server-ip>:7474/` |
| Diagnostics | `scripts/diagnose.py --root . --https-check --ca certs/server.crt` |
| Health | `/api/health` |
| Capabilities | `/api/capabilities` |

Secrets come from the environment or `data/kpc-ultra.env` / `data/config.yaml` (gitignored, never committed): `KPC_STT_WORKER_TOKEN`, `KPC_SAMWISE_BRIDGE_TOKEN`, `KPC_BRIDGE_POCKET_URL` (or compatible names). Keep mode `600` on env files.

### Upgrade, uninstall and rollback

- **Upgrade:** preserve `data/`, `certs/`, backups and env; installer/deploy scripts are non-destructive. In-place upgrades of 1.x/2.x data are supported; new 2.2 tables are additive.
- **Uninstall:** `deploy/uninstall.sh` removes only user systemd units/drop-ins and keeps data, config, certs, backups and secrets. Docker: `docker compose down` keeps mounted data/certs.
- **Rollback:** see [docs/ROLLBACK_2.2.md](docs/ROLLBACK_2.2.md) for production Station backup/rollback record and disposables. Keep a pre-upgrade copy of code, DB, config, certs and env before upgrades. `scripts/rollback_looi_ultra.sh <backup>` restores the manifest deployment on systemd hosts; Data/config backups are also created under `backups/looi-ultra-<timestamp>/` by `scripts/deploy_looi_ultra.sh`.
- **Existing Station lab deployments:** keep the configured default model, remote-only policy, voices, STT, vision, Bridge token env and memory. Lab policy example is in `config.lab.example.yaml`; production preserves these settings and its v2.1.0 rollback backup.

### Android

See [docs/ANDROID_INSTALL_2.1.md](docs/ANDROID_INSTALL_2.1.md) and [docs/ANDROID_BUILD_EVIDENCE.md](docs/ANDROID_BUILD_EVIDENCE.md). Use APK `releases/android/pocket-companion-2.2.0-dev-signed.apk` (verify checksum in `releases/SHA256SUMS-2.2.0.txt`). On first run enter `https://<your-server-ip>:7475`, import your server/CA certificate on the device, and accept the OS trust prompt. No TLS errors are bypassed. Uninstall the older 2.1.0-rc1 preview APK first if it used a different test key; server data is unaffected. Physical phone/tablet testing remains open.

### Cardputer ADV

See [docs/CARDPUTER_FIRST_BOOT_2.1.md](docs/CARDPUTER_FIRST_BOOT_2.1.md) for the first-boot package: firmware artifact, checksum, stock restore method, device identification, display/keyboard, Wi-Fi, PTT/audio, microSD and IMU checklists. The firmware is **compile-only and not flashed** on hardware in 2.2; host mock tests pass 246/246. Source and detailed notes are in [firmware/cardputer-adv/README.md](firmware/cardputer-adv/README.md) and [firmware/cardputer-adv/docs/FIRMWARE-2.1.md](firmware/cardputer-adv/docs/FIRMWARE-2.1.md).

### Optional Samwise Bridge

See [integrations/samwise_bridge/README.md](integrations/samwise_bridge/README.md). Required environment/credentials:

```text
POCKET_SAMWISE_URL=https://<STATION_LAN>:7475
POCKET_SAMWISE_TOKEN=<same value as KPC_SAMWISE_BRIDGE_TOKEN>
POCKET_SAMWISE_CA_FILE=<CA bundle that trusts your Pocket server certificate>
POCKET_SAMWISE_TIMEOUT_SECONDS=10
```

Keep `pocket_status` and `pocket_read_transcript` read-only; require approval for `pocket_speak` and `pocket_stop`. Store credentials in the protected Bridge credential directory, not in source control.

## License and licensing notices

MIT — see [LICENSE](LICENSE). Third-party libraries, model/runtime names, voices and assets are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [docs/THIRD_PARTY_VOICES.md](docs/THIRD_PARTY_VOICES.md). Model weights (Bryce ALS Q4_K_M, Qwen3-VL, Ollama models, voice models) are not redistributed in this repository; operators are responsible for their own model licenses and local service installations.
