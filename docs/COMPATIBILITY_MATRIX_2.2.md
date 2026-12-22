# Pocket Companion 2.2 — Compatibility matrix

## Clients

| Client | Platform | Connection | Certificate trust | Status in 2.2 candidate |
|---|---|---|---|---|
| Web PWA | Chrome/Edge/Firefox desktop | HTTP :7474 or HTTPS :7475 | Browser trust store / HTTPS | Verified with automated tests and preview |
| Web PWA | Safari iPhone/iPad | HTTPS required for mic/camera | Trust profile + Certificate Trust Settings | Supported; physical Safari voice not re-tested in 2.2 |
| Web PWA | Android Chrome / tablet | HTTPS required for mic/camera | Android CA user store | Supported; mobile layout CSS added, physical device not re-tested |
| Android APK | Android 8.0+ (API 26+) | HTTPS only, user-entered URL | System + user CA; no TLS bypass | Static checks 31/31; APK not rebuilt/re-signed for 2.2 in this candidate; physical testing not done |
| Cardputer ADV firmware | ESP32-S3 | Wi-Fi HTTP/HTTPS to Pocket | Server URL configured on device | Unchanged compile-only firmware from 2.1; not flashed or physically tested |
| Desktop/PWA + Android without voice/vision | Any supported browser/client | Same server API | Same | Text-only chat works when TTS/STT/vision are not configured |

## Server environments

| Environment | Supported | Notes |
|---|---|---|
| Linux with systemd user session | Yes | `deploy/install.sh` installs user units |
| Linux without systemd | Yes | `KPC_INSTALL_SYSTEMD=0`, run `./run.py` / `./run_tls.py` |
| Windows 10/11 | Alternative | `deploy/install_windows.ps1`; foreground process; TLS with OpenSSL |
| Docker / Compose | Alternative | `deploy/Dockerfile`, `deploy/docker-compose.yml`; docs/DOCKER_2.2.md |
| macOS | Not scripted | Python app is expected to run (`python run.py`); installer targets Linux/Windows. Not verified in this candidate. |
| Existing Station lab upgrade | Preserved | Keeps remote-LAN-only policy, Bryce default, lab endpoints/vision config; no production change in candidate |

## Server Python dependencies

Python 3.10+, FastAPI, Uvicorn, httpx, pydantic, PyYAML, aiofiles, python-multipart; pytest for tests. Optional: Node.js 18+ for JS test suites and Android build tooling; Android needs JDK 17 + SDK 34 + Gradle 8.7.

## Models and inference

| Provider | API | Single computer | Distributed LAN | Model catalog | Notes |
|---|---|---|---|---|---|
| Ollama | `/api/tags`, `/api/chat` | Yes | Yes (remote host) | Yes | Local blocked in LAN mode |
| llama.cpp / OpenAI-compatible | `/v1/models`, `/v1/chat/completions` | Yes | Yes (remote host) | Yes | Local blocked in LAN mode |
| Existing Bryce lab default | llama.cpp alias | No (policy) | Yes | Preserved | Only when configured in existing lab config |

## Optional capabilities

| Capability | Required? | Detection / API | Missing behaviour |
|---|---|---|---|
| Text chat | Needs a chat model | Ollama / OpenAI-compatible catalog + reachability | Clear Setup guidance; offline tools still work |
| Voice output (TTS) | No | `/speak` or compatible TTS health; falls back gracefully | `not_configured`; `/api/speak` returns 503 with text-only note |
| Speech input (STT) | No | `/health` + OpenAI-compatible transcriptions | `not_configured`; typing/browser speech still available |
| OCR | No | Local `tesseract` binary or vision worker OCR | `not_configured` |
| Vision | No | SSH worker or HTTP worker `/health` | `not_configured`/off; camera local only |
| Memory / reminders | No | SQLite local | Always ready |
| Life tools, arcade, clock, flashcards | No | Local browser + SQLite | Always available offline |
| Samwise Bridge | No | Token env + paired tab | Optional, not shown as failure |
| Internet / weather | No | `tools.internet_enabled` opt-in | `intentionally_disabled` (offline mode) |

## Verification labels

| Item | Verified how |
|---|---|
| Fresh install, installer, TLS cert generation | Executed in disposable temp directory with synthetic fixtures |
| Ollama-only, llama.cpp-only, partial, missing, offline, text-only | Executed against synthetic localhost HTTP fixtures (no paid calls) |
| Config migration from current lab config | Executed against a copy; values preserved; local inference blocked |
| Restart recovery | Executed; config, memory facts, chat, TLS persisted |
| Invalid/untrusted TLS | Executed; rejected with no bypass; trusted installer cert accepted |
| Android static/TLS policy and error strings | Static check + source tests; APK not compiled in candidate |
| Physical Android/iPhone/Cardputer/audio/vision hardware | **Not tested in 2.2 candidate** |
