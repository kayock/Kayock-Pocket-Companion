# Pocket Companion 2.2 candidate — verification report

Date: 2026-12-22 · Candidate version: `2.2.0-rc1` · Baseline production: v2.1.0 on `:7475` (unchanged)

This report separates **verified** checks from **simulated** checks and **not tested** items.

## Automated checks run

| Check | Command | Result |
|---|---|---|
| Python regression + new portable tests | `KPC_DATA_DIR=<tmp> .venv/bin/python -m pytest -q` | **193 passed** |
| Node JS suites | `for f in tests/js_*.test.js; do node "$f"; done` | **7/7 passed** |
| Android static checks | `python3 android/scripts/static_check.py` | **31/31 passed** (no compiler/SDK run) |
| JS syntax check for setup | `node --check web/js/setup.js` | passed |
| Disposable fresh-install rehearsal | `scripts/rehearse_fresh_install_2_2.py` | **11/11 scenarios passed** |
| Cardputer firmware host mock tests (unchanged 2.1 firmware) | `(cd firmware/cardputer-adv && ./scripts/run-mock-tests.sh)` | **246 passed, 0 failed** |

## Disposable fresh-install rehearsal (simulated environment)

The rehearsal copies the project to a temporary directory, runs the real `deploy/install.sh` with `KPC_SKIP_PIP=1`, `KPC_INSTALL_SYSTEMD=0`, free ports and `KPC_LAN_IP=127.0.0.1`; starts a real temporary uvicorn HTTP process and the real `run_tls.py` HTTPS proxy; and uses **synthetic localhost HTTP fixtures** that implement Ollama `/api/tags`+streaming `/api/chat`, OpenAI-compatible `/v1/models`+SSE chat, TTS `/speak`, and STT `/health`. No paid calls, no lab inference, and production `:7475` was not touched.

All 11 scenarios passed:

1. **Fresh installer on disposable environment** — generic config with no lab values/Bryce/voices; verified certificate with SAN including `IP:127.0.0.1`; key mode `0600`.
2. **Fresh install status and text-only capability labels** — `version 2.2.0-rc1`, `inference_mode local-allowed`, setup incomplete, chat/voice/STT/vision `not_configured`, internet `intentionally_disabled`, offline tools `ready`, `/setup` served.
3. **Model discovery** — synthetic Ollama and llama.cpp catalogs listed with model details; in LAN mode the local endpoint is reachable but marked not usable.
4. **Ollama-only + text-only mode** — setup apply completed with config backup; chat reply from synthetic Ollama; `/api/speak` returns 503 with a text-chat-friendly message.
5. **llama.cpp-only** — model status reports selected/actual provider and model; chat reply from synthetic llama.cpp.
6. **Partial services** — chat + voice + STT ready; vision not configured; internet enabled reports ready; `/api/speak` returns WAV bytes.
7. **Missing services and offline tools** — unreachable model reports `unavailable`; chat returns actionable Setup error; games, memory, tools remain available.
8. **Offline use during model outage** — offline tools, memory and games stay ready; internet off is labeled intentional offline mode.
9. **Invalid/untrusted TLS** — HTTPS with system trust fails for the self-signed cert; HTTPS succeeds only when verifying with the installer certificate; plain HTTP to the TLS port fails; no bypass.
10. **Migration of current lab configuration** — copied the current production `data/config.yaml` (read-only) into a temp data dir. Provider URLs, Bryce default, `require_remote: true`, vision SSH settings, companion name, privacy and auth values were preserved. Deployment policy stays remote-only; local inference raises `LocalInferenceBlocked`; an explicit Setup change wrote a backup and kept unrelated sections.
11. **Recovery after restart** — after saving setup and a fact, terminated and restarted both the HTTP app and TLS proxy; setup completed state, model selection, model chat, memory fact and HTTPS persisted.

The migration scenario also read (never wrote) the real production config file to prove preservation. It did not call production endpoints.

## Verified versus simulated — plain list

### Verified with real processes/commands (on this machine)
- Installer logic, venv reuse, config creation/preservation, certificate creation/verification and key permissions.
- HTTP server + TLS proxy startup, health, setup/discovery/apply APIs, chat streaming with synthetic OpenAI/Ollama-compatible servers, capability classification, text-only behaviour, offline tools/games/memory endpoints, config backup and reload, restart persistence.
- Untrusted TLS rejection and trusted installer cert acceptance.
- Android static policy (HTTPS-only, system+user CA, no `SslErrorHandler.proceed()`, no cleartext, error strings, first-run flow, generic default URL placeholder).
- Setup wizard HTML/CSS/JS wiring and syntax; service worker shell cache; settings capability grid; main-page banner.

### Simulated
- Ollama and llama.cpp chat/model catalogs use local synthetic fixture servers, not real model weights or inference.
- TTS/STT fixtures return synthetic health/WAV responses, not real speech synthesis/recognition.
- Lab config migration uses a copy; production services were not invoked.
- Local hardware detection ran on this machine only; other OS/GPU detection paths are code-reviewed, not hardware-tested.

### Not tested in this candidate
- Physical Android phone/tablet install, permissions, audio routing, rotation, TalkBack; APK was **not rebuilt or re-signed** for 2.2.
- iPhone/iPad Safari mic/camera/CA trust on a physical device.
- Cardputer ADV flash, display, keyboard, audio, microSD, IMU; firmware is unchanged from 2.1 and not flashed.
- Windows PowerShell installer on Windows; Docker Compose with a Docker daemon; macOS.
- Real camera/screen/lighting/echo/wake-word/latency physical measurements.
- Kayock Voice public repository availability/compatibility (search found no verifiable public Kayock Voice repository; docs use generic compatible guidance only).

## Preview and production

- Isolated preview `:7476` serves this 2.2.0-rc1 candidate after restart.
- Production `:7475` remains on v2.1.0 (unchanged); no production config/data/service changes were made for this candidate.
- Rollback is documented in [ROLLBACK_2.2.md](ROLLBACK_2.2.md).
