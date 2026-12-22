# Pocket Companion 2.2.0 — Easy Install Edition (verified release)

Date: 2026-12-22 · Tag: `v2.2.0` · Baseline: published v2.1.0 (`c9e537972f50bff9480698f70b77503f7274fe`)

Pocket Companion 2.2 is portable to other people's computers and home networks without the Kayock lab. It starts with a guided `/setup` wizard, discovers real local or LAN Ollama/llama.cpp models, and works as text-only chat when voice, vision or internet are not configured. Existing Station lab installs keep their remote-LAN-only policy, Bryce default, voices, memory and Bridge settings.

## Downloads and checksums

- Source archive (installable): [Kayock-Pocket-Companion-v2.2.0.tar.gz](Kayock-Pocket-Companion-v2.2.0.tar.gz) — checksum in [`releases/SHA256SUMS-2.2.0.txt`](../releases/SHA256SUMS-2.2.0.txt). Also attached to the GitHub release.
- Android APK (development-signed, v2 signature): [`releases/android/pocket-companion-2.2.0-dev-signed.apk`](../releases/android/pocket-companion-2.2.0-dev-signed.apk) — 29,641 bytes, SHA-256 `380586be864ae5d98315d024871cb8f4fe27cb2fa37c3c704776ad949ef99381`.
- Android debug APK (second app id `com.kayock.pocketcompanion.debug`): [`releases/android/pocket-companion-2.2.0-debug.apk`](../releases/android/pocket-companion-2.2.0-debug.apk) — 32,689 bytes, SHA-256 `0a90dfa4c57e5b257fe78da59235fc07006a701fad7da4e1fa83ec68f01ea002`.
- All-in-one checksum file: [`releases/SHA256SUMS-2.2.0.txt`](../releases/SHA256SUMS-2.2.0.txt) (source archive + both APKs).

Verify downloads:

```bash
sha256sum -c SHA256SUMS-2.2.0.txt
```

The APK is signed with the generic Pocket development key (`CN=Pocket Companion Dev, OU=Development`; certificate SHA-256 `bb8a7e8e4d8af34752cf35db0ccd2ad377a30e8e36f3d688e1c2d1a6a2be552c`). No keystore or password is committed. The 2.1.0-rc1 preview APK used a different test key, so uninstall that old preview before installing 2.2.0; server data stays on the server.

## Install in short

### Linux

```bash
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
./deploy/install.sh
```

Open `https://<server-ip>:7475/setup`, scan for your Ollama/llama.cpp server, pick a model, test and save. Full steps, including local voice, vision and phone/tablet setup: [GETTING_STARTED_2.2.md](GETTING_STARTED_2.2.md).

### Windows

```powershell
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1
.\.venv\Scripts\python.exe .\run.py
.\.venv\Scripts\python.exe .\run_tls.py
```

See [WINDOWS_2.2.md](WINDOWS_2.2.md). PowerShell syntax validated; full execution on Windows remains unverified.

### Docker

```bash
mkdir -p data certs backups
cp config.portable.example.yaml data/config.yaml
docker compose -f deploy/docker-compose.yml up --build -d
```

See [DOCKER_2.2.md](DOCKER_2.2.md).

## Highlights

### First-run guided setup and portability
- New `/setup` wizard and dashboard with **Single computer** vs **Distributed LAN** modes.
- Detects CPU, memory, GPU and recommends practical model sizes.
- Discovers Ollama (`/api/tags`) and OpenAI-compatible llama.cpp (`/v1/models`) servers from configured endpoints, env (`KPC_DISCOVERY_ENDPOINTS`) and common local ports; shows real model catalogs; connection test; choose an existing model.
- Generic defaults (`config.portable.example.yaml`, `config.example.yaml`) contain no lab IPs, personal names, voices, Bridge secrets or lab paths. Lab policy stays in `config.lab.example.yaml` and existing configs.
- Setup saves are atomic and write a timestamped `data/config.yaml.setup-<stamp>` backup; unrelated settings and data are preserved.
- `deployment.mode` / `allow_local_inference` enforce local vs remote-only policy; missing keys on upgrade default to remote-only.

### Modular voice and vision
- `/api/capabilities` and dashboard label each feature `ready`, `not_configured`, `unavailable`, or `intentionally_disabled`.
- Text-only chat works without TTS, STT, vision or internet; `/api/speak` gives a clear 503 message when TTS is not configured; chat readiness follows the selected provider.
- Optional local TTS adapter `deploy/local_tts_speak_adapter.py` maps OpenAI-compatible local TTS (`/v1/audio/speech`) to Pocket `/speak` (tested with a synthetic upstream).
- Optional HTTP vision worker `deploy/portable_vision_http_worker.py` provides `/health` and `/analyze`; `server/vision.py` now actually supports HTTP analysis (previously only SSH) and enforces the LAN localhost block.
- Optional STT guidance for OpenAI-compatible local servers; `tesseract` OCR detected locally; optional Samwise Bridge token env; internet/weather off by default with intentional offline labeling.
- **Kayock Voice public repository could not be verified**; docs give generic compatible TTS instructions and the local adapter instead.

### Installer and configuration portability
- Rewritten `deploy/install.sh` with dependency checks, non-destructive generic config, venv setup, verified SAN certificate/key pair, path-aware systemd units, standalone/no-systemd mode, optional settings, and diagnostics.
- `deploy/uninstall.sh` removes only user unit files/drop-ins and keeps data, config, certs, backups and secrets; supports safe rehearsal mode.
- `deploy/install_windows.ps1` adds auto-detected LAN IP SAN entries and clearer output.
- `deploy/Dockerfile`, `deploy/docker-entrypoint.sh`, `deploy/docker-compose.yml`, `.dockerignore`: no live data/certs baked into the image; optional TLS proxy runs when certs are mounted; configurable host ports; `host.docker.internal` mapping for host inference. Verified with Docker 29.10.2.
- `scripts/diagnose.py` read-only diagnostics; env overrides for model/provider/mode/vision/TTS/STT.
- Android: generic `https://pocket.local:7475` placeholder, first-run Settings prompt, clearer TLS/host/timeout/connection errors, no TLS bypass, version 2.2.0 (versionCode 20200), rebuilt and v2-signed APK.

### Release tooling and docs
- `scripts/make_release.sh` builds a clean source archive excluding data, config, certs, secrets, backups, build caches and `.git`.
- New/updated docs: Getting Started with screenshots and SVG flow, setup reference, compatibility matrix, troubleshooting, Linux/Windows/Docker guides, Tim's ready-to-copy AI prompt, verification report, release/rollback procedure, Android build evidence.
- New lifecycle rehearsal `scripts/rehearse_lifecycle_2_2.py`: install, restart, uninstall, v2.1.0→v2.2.0 upgrade, rollback without data loss (7/7 passed).

## Verification summary

- Python suite: see [VERIFICATION_2.2.md](VERIFICATION_2.2.md) for the exact final count (new HTTP vision test and updated portable tests included).
- Node JS suites: 7/7 passed.
- Android static checks: 31/31 passed; Gradle `assembleRelease` + `assembleDebug` successful; `apksigner` v2 verified.
- Android 14 emulator: 2.2 APK installed, first-run Settings opened, host-not-found, HTTP rejection and TLS-untrusted messages verified; debug APK update over 2.1 debug APK verified.
- Fresh-install rehearsal: 11/11 scenarios passed with synthetic localhost fixtures.
- Lifecycle rehearsal: 7/7 scenarios passed (fresh install, text-only setup, restart, uninstall, v2.1.0 upgrade preservation, rollback, data kept).
- Real model checks: standalone local Ollama `qwen2.5:3b` real chat; Distributed LAN llama.cpp `als-bryce-q4km` real chat; Docker real Ollama via `host.docker.internal` real chat; text-only server checks.
- Setup wizard visually checked at 390×844, 820×1180 and 1440×1000 with no horizontal overflow.
- Cardputer firmware unchanged from 2.1; host mock tests 246 passed.
- Station production was promoted to 2.2.0 after checks passed; the v2.1.0 rollback backup is retained (see [ROLLBACK_2.2.md](ROLLBACK_2.2.md)).

## Not done / limits

- Physical Android phone/tablet, iPhone/iPad Safari, Cardputer and camera/audio hardware were not tested in this release.
- Windows installer executed only under PowerShell parser validation, not on Windows.
- macOS not tested.
- Real external TTS/Kokoro server and real vision model hardware were not run; adapter/worker tests used synthetic endpoints.
- Production lab services were used only for short real chat checks (local Ollama and LAN llama.cpp) and were not restarted or reconfigured.

## Rollback

Production was promoted with a manifest backup of v2.1.0 code, DB, config, certs and env files. See [ROLLBACK_2.2.md](ROLLBACK_2.2.md) for the exact rollback command, preview rollback and config backup instructions.
