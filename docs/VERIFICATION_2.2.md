# Pocket Companion 2.2.0 — Verification report

Date: 2026-12-22 · Release commit/tag: `v2.2.0` on `feature/v2.2` (also fast-forwarded to `main`)

This report records what was actually executed in this release cycle. Items not run are listed under **Limits / not tested** and are not claimed as verified.

## Automated suites

| Check | Command / environment | Result |
|---|---|---|
| Full Python regression suite | `KPC_DATA_DIR=<tmp> .venv/bin/python -m pytest -q` | **194 passed**, 5 warnings, 31.74 s |
| Portable setup 2.2 suite | Part of pytest; `tests/test_portable_setup_2_2.py` (11 tests incl. docs presence and HTTP vision) | Included in 194 passed |
| Node JS suites | `tests/js_*.test.js` with `node` | **7/7 suites passed** |
| Android static checks | `python3 android/scripts/static_check.py` | **31/31 passed** |
| Shell syntax | `bash -n deploy/install.sh deploy/uninstall.sh scripts/make_release.sh scripts/deploy_looi_ultra.sh scripts/rollback_looi_ultra.sh` | Passed |
| Python compile checks | `py_compile` on `server/vision.py`, `deploy/portable_vision_http_worker.py`, `deploy/local_tts_speak_adapter.py`, `scripts/diagnose.py`, `scripts/rehearse_lifecycle_2_2.py`, `scripts/rehearse_fresh_install_2_2.py` | Passed |
| Cardputer host mock tests | `firmware/cardputer-adv/scripts/run-mock-tests.sh` | **246 passed** (see log; generated `test_mock` removed) |
| Windows installer syntax | PowerShell 7 parser in `mcr.microsoft.com/powershell:lts-ubuntu-22.04` on `deploy/install_windows.ps1` | `PowerShell syntax OK` (parser only; **not executed on Windows**) |

## Install and lifecycle rehearsals

| Check | Method | Result |
|---|---|---|
| Fresh-install rehearsal | `scripts/rehearse_fresh_install_2_2.py --report /tmp/rehearsal_2_2.json` (disposable temp dirs, synthetic fixtures) | **11/11 scenarios passed** (see `/tmp/rehearsal_2_2.json` output recorded below) |
| Lifecycle rehearsal | `scripts/rehearse_lifecycle_2_2.py --report /tmp/rehearsal_lifecycle_2_2.json` (temp units, `KPC_UNIT_DIR`, `KPC_SKIP_SYSTEMCTL=1`, `KPC_REHEARSAL=1`) | **7/7 passed** |
| Lifecycle contents | Fresh 2.2 install; text-only setup + memory fact; restart preserved setup/fact/config/certs; uninstall removed units/drop-in and kept config/certs/DB/fact; v2.1.0 tree upgrade preserved remote-only policy, lab default model, voice/STT/vision/Bridge token_env, config/certs/env/DB hashes and fact; rollback restored v2.1.0 code, removed added 2.2 files, kept all data hashes/fact | Passed |
| Migration rehearsal | `scripts/rehearse_migration_2_1.py` part of standard procedure; lifecycle upgrade covers v2.1.0→2.2.0 preservation | Lifecycle pass |
| TTS adapter | `deploy/local_tts_speak_adapter.py` against synthetic OpenAI-compatible `/v1/audio/speech`; `POST /speak` mapped text→input, voice/speed/model; WAV returned; `/v2/health` 200 | Passed |
| HTTP vision transport | Focused pytest test with synthetic HTTP worker: `/health` healthy, `/analyze` returns answer/OCR/mode; LAN mode marks localhost vision disabled and analyze raises unavailable | Passed |

## Setup wizard visual and functional checks

Local preview browser against a disposable HTTP server (fresh data, no lab names) and disposable HTTPS/HTTP servers:

| Viewport | Layout observation | Screenshot |
|---|---|---|
| Phone 390×844 | Single-column; scrollWidth 390 = width 390, no horizontal overflow | `docs/screenshots/setup-2.2-phone.png` |
| Tablet 820×1180 | 3-column card grid; scrollWidth 820 = width 820, no horizontal overflow | `docs/screenshots/setup-2.2-tablet.png` |
| Desktop 1440×1000 | 4-column card grid; scrollWidth 1440 = width 1440, no horizontal overflow | `docs/screenshots/setup-2.2-desktop.png` |

Functional browser flow:

- UI scan found real local Ollama with 7 chat models / 8 models; selected `qwen2.5:3b`.
- **Test connection** passed and showed the live catalog.
- **Save setup** succeeded with timestamped config backup `data/config.yaml.setup-20261222-101642` (disposable copy); dashboard showed Setup complete, chat READY, optional services not configured, internet intentionally disabled; offline tools ready.

## Real model checks

| Scenario | Server / model | Result |
|---|---|---|
| Standalone single-computer | Disposable server on `:17474`, local Ollama `http://127.0.0.1:11434`, `qwen2.5:3b` | `/api/chat` HTTP 200, reply `POCKET REAL MODEL OK`, 61.79 s CPU; `/api/speak` HTTP 503 with text-only message |
| Distributed LAN | Disposable server on `:17476`, discovered LAN Ollama `:11434` (35 models) and LAN llama.cpp `:11435`; local Ollama marked unusable; local apply rejected HTTP 400; applied LAN llama.cpp model `als-bryce-q4km` | `/api/chat` HTTP 200, reply `POCKET LAN OK` in 4.65 s; config backup written; `deployment.mode=lan`, `allow_local_inference=false` |
| Text-only | Disposable server on `:17475`, provider `none`; Setup completed | Chat HTTP 503 with clear text-only message; speak HTTP 503; `/api/tools/config` HTTP 200 `core_works_offline: true`; memory fact HTTP 200; offline tools ready |
| Docker Compose end-to-end | Docker 29.10.2, disposable project copy, generated cert, mapped ports 17477/17478 | Build with `.dockerignore`; image unmounted `/app/data` and `/app/certs` empty with templates only; HTTP+HTTPS health `2.2.0`; `/setup` 200; discovery of host Ollama via `http://host.docker.internal:11434` (8 models); applied standalone `qwen2.5:3b`; real chat through HTTPS HTTP 200 `POCKET DOCKER OK` in 38.55 s; config backup saved; `docker compose restart` preserved setup/chat ready/memory fact; `docker compose down` clean |
| Production promotion | Manifest deploy to live Station v2.1.0 data; see [ROLLBACK_2.2.md](ROLLBACK_2.2.md) | See production cutover section below |

## Android build and emulator checks

See [ANDROID_BUILD_EVIDENCE.md](ANDROID_BUILD_EVIDENCE.md) for exact build commands, hashes and screenshots.

- Gradle `clean assembleRelease assembleDebug`: success. Release APK 29,641 B SHA-256 `380586be864ae5d98315d024871cb8f4fe27cb2fa37c3c704776ad949ef99381`, v2 signed by generic development key (`CN=Pocket Companion Dev, OU=Development`; cert SHA-256 `bb8a7e8e4d8af34752cf35db0ccd2ad377a30e8e36f3d688e1c2d1a6a2be552c`). Debug APK 32,689 B SHA-256 `0a90dfa4c57e5b257fe78da59235fc07006a701fad7da4e1fa83ec68f01ea002`.
- Android 14 emulator (`pocket_test`, x86_64): clean release install and launch; first run opened Settings with generic `https://pocket.local:7475`; test default placeholder showed host-not-found message; `http://example.com` showed HTTPS/no-cleartext message; untrusted self-signed HTTPS endpoint showed TLS-not-trusted message (never bypassed); debug APK in-place update over 2.1 debug APK succeeded and reported `2.2.0-debug`.
- Screenshots: `docs/screenshots/android-2.2-first-run.png`, `android-2.2-connection-error.png`, `android-2.2-invalid-url.png`.
- Signing caveat: 2.1.0-rc1 dev APK used a different test key, so uninstall that preview APK before installing 2.2.0 dev-signed; Pocket server data is unaffected.

## Release packaging

- `scripts/make_release.sh 2.2.0` creates `releases/Kayock-Pocket-Companion-v2.2.0.tar.gz` with top-level `Kayock-Pocket-Companion/` and excludes `.git`, `.venv`, `data` runtime DB/config/env, `certs` keys/certs, backups, releases, build caches and private mission files; script fails if any excluded file is present in the staging tree.
- Checksums are in `releases/SHA256SUMS-2.2.0.txt` (source archive + both APKs); archive and both APKs are attached to the GitHub `v2.2.0` release.
- Archive extraction checked to contain no `*.db`, `*.key`, `*.env`, `config.yaml` or `.git`.

## Limits / not tested

- **Physical devices not tested:** Android phone/tablet, iPhone/iPad Safari, Cardputer ADV hardware flashing/audio/IMU, real microphone/camera hardware, real vision model hardware, real external TTS/Kokoro server. Adapter/worker tests used synthetic endpoints.
- **Windows installer:** parser syntax only; not executed on Windows. macOS not tested.
- **Kayock Voice public repo:** could not be verified; docs give generic compatible TTS instructions and the adapter instead.
- **Production data:** rollback restoration was rehearsed in a disposable tree; production rollback command was not executed after promotion because checks passed. Production promotion verification is recorded in [ROLLBACK_2.2.md](ROLLBACK_2.2.md).
- **Local lab inference:** only short real chat calls were made; lab services were not restarted or reconfigured and no model was downloaded.

## Production cutover verification

Recorded after the manifest deploy; exact health/count hashes and backup path are in [ROLLBACK_2.2.md](ROLLBACK_2.2.md):

- `/api/health` reports `2.2.0`; deployment mode `remote-lan-only`; local inference disallowed; `setup_completed` true.
- Existing `data/config.yaml`, `certs/`, `data/kpc-ultra.env`, providers (remote llama.cpp/ollama/voice/STT/vision/embeddings), Bridge token env and memory facts/conversations preserved from v2.1.0.
- v2.1.0 rollback backup retained under the production `backups/looi-ultra-<timestamp>/` directory; rollback command documented.
