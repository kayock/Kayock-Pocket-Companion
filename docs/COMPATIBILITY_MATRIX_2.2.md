# Pocket Companion 2.2.0 — Compatibility matrix

## Clients

| Client | Platform | Connection | Certificate trust | Status for 2.2.0 |
|---|---|---|---|---|
| Web PWA | Chrome/Edge/Firefox desktop | HTTP :7474 or HTTPS :7475 | Browser trust store / HTTPS | Setup wizard visually checked at 390×844, 820×1180, 1440×1000 with no horizontal overflow; API flows tested |
| Web PWA | Safari iPhone/iPad | HTTPS required for mic/camera | Trust profile + Certificate Trust Settings | Supported; physical Safari voice/camera not tested in 2.2 |
| Web PWA | Android Chrome / tablet | HTTPS required for mic/camera | Android CA user store | Supported; responsive layout checked; physical device not tested |
| Android APK | Android 8.0+ (API 26+) | HTTPS only, user-entered URL | System + user CA; no TLS bypass | **Built, v2-signed, installed on Android 14 emulator**; first-run Settings, host-not-found, HTTP rejection and TLS-untrusted messages verified; physical device not tested |
| Cardputer ADV firmware | ESP32-S3 | Wi-Fi HTTP/HTTPS to Pocket | Server URL configured on device | Unchanged from 2.1; host mock tests 246 passed; not flashed/re-tested on hardware |
| Text-only / PWA without audio/vision | Any supported client | Same server API | Same | Verified with real text-only setup and API checks |

## Server environments

| Environment | Supported | Verification for 2.2.0 |
|---|---|---|
| Linux with systemd user session | Yes | Installer unit generation, path replacement, restart, uninstall and rollback rehearsed in disposable tree; production promotion uses manifest deploy |
| Linux without systemd | Yes | `--no-systemd`, `run.py`, `run_tls.py`; fresh-install rehearsal uses real uvicorn + TLS proxy |
| Windows 10/11 | Alternative | `deploy/install_windows.ps1` passed PowerShell 7 parser syntax check; **not executed on Windows** in this release |
| Docker / Compose | Alternative | **Tested with Docker 29.10.2**: build, empty image data/certs, HTTP+HTTPS, real host Ollama via `host.docker.internal`, restart persistence |
| macOS | Not scripted | Python app expected to run (`python run.py`); installer targets Linux/Windows. Not verified. |
| Existing Station lab upgrade | Preserved | v2.1.0→v2.2.0 manifest deploy + rollback rehearsed; remote-only policy, Bryce default, voices, STT, vision, Bridge token env, certs/env/DB/fact preserved |

## Server dependencies

Python 3.10+, FastAPI, Uvicorn, httpx, pydantic, PyYAML, aiofiles, python-multipart; pytest for tests. Optional: Node.js 18+ for JS tests, Docker for containers; Android build needs JDK 17 + SDK 34 + Gradle 8.7.

## Models and inference

| Provider | API | Single computer | Distributed LAN | Model catalog | 2.2 status |
|---|---|---|---|---|---|
| Ollama | `/api/tags`, `/api/chat` | Yes | Yes (remote host) | Yes | Local `qwen2.5:3b` real chat verified (standalone and in Docker via `host.docker.internal`); LAN Ollama catalog verified |
| llama.cpp / OpenAI-compatible | `/v1/models`, `/v1/chat/completions` | Yes | Yes (remote host) | Yes | LAN llama.cpp `als-bryce-q4km` real chat verified |
| Existing Bryce lab default | llama.cpp alias | Blocked in LAN mode | Yes | Preserved | v2.1.0 upgrade rehearsal preserved default and remote policy |

## Optional capabilities

| Capability | Required? | Detection / API | Missing behaviour | 2.2 status |
|---|---|---|---|---|
| Text chat | Needs a chat model | Ollama / OpenAI-compatible catalog + reachability | Clear Setup guidance; offline tools still work | Real model + text-only verified |
| Voice output (TTS) | No | `/speak` on a compatible service, or included adapter for OpenAI-compatible local TTS; health `/v2/health` or `/health` | `not_configured`; `/api/speak` returns 503 with text-only note | Adapter tested against synthetic upstream; real lab TTS preserved in lab config upgrade; optional provider tests pass |
| Speech input (STT) | No | `/health` + OpenAI-compatible `/v1/audio/transcriptions` | `not_configured`; typing/browser speech still available | Synthetic provider tests pass |
| OCR | No | Local `tesseract` binary or worker OCR | `not_configured` | Local tesseract detected in lifecycle/rehearsal environment |
| Vision | No | SSH worker or included HTTP worker (`GET /health`, `POST /analyze`) | `not_configured`/off; camera local only | HTTP analysis + LAN localhost block covered by focused test; OCR/vision worker hardware not tested |
| Memory / reminders | No | SQLite local | Always ready | Preserved across restart, upgrade, rollback, Docker restart |
| Life tools, arcade, clock, flashcards | No | Local browser + SQLite | Always available offline | Verified capabilities ready / offline tools working |
| Samwise Bridge | No | Token env + paired tab | Optional, not shown as failure | `not_configured`; lab token env preserved in upgrade rehearsal |
| Internet / weather | No | `tools.internet_enabled` opt-in | `intentionally_disabled` (offline mode) | Verified offline label |

## Verification labels

| Item | Verified how |
|---|---|
| Fresh install, installer, TLS cert generation, unit generation | Executed in disposable temp directory with synthetic fixtures |
| Ollama-only, llama.cpp-only, partial, missing, offline, text-only | Executed against synthetic localhost fixtures in 11/11 rehearsal |
| Real standalone model | Local Ollama `qwen2.5:3b` via Setup wizard + real chat reply |
| Real LAN model | LAN llama.cpp `als-bryce-q4km` + real chat reply; localhost blocked |
| Lifecycle install/restart/uninstall/upgrade/rollback | Executed in disposable tree (7/7 scenarios) |
| Docker installation | Executed with Docker 29.10.2 in disposable copy |
| Invalid/untrusted TLS | Executed in server rehearsal and Android emulator |
| Android build/sign/first-run | Gradle build, apksigner v2, emulator install/first-run/error diagnostics |
| Windows installer | PowerShell parser syntax OK only; not executed on Windows |
| Physical Android/iPhone cardputer/audio/vision hardware | **Not tested** |
