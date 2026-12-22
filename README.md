# Kayock Pocket Companion

**v2.0.1 LOOI Ultra stabilization (production) · v2.1.0-rc1 release candidate on `feature/v2.1` preview `:7476`** — local-first animated AI companion for iPhone, Android, tablets, and desktop browsers.

> Phase 2.1 candidate is available on the isolated preview `:7476`; production `:7475` remains v2.0.1. See [docs/PHASE_2.1_RC_RESULTS.md](docs/PHASE_2.1_RC_RESULTS.md), [docs/PHASE_2.1_RESULTS.md](docs/PHASE_2.1_RESULTS.md), [docs/PHYSICAL_TEST_CHECKLIST_2.1.md](docs/PHYSICAL_TEST_CHECKLIST_2.1.md), [docs/BENCHMARKS_2.1.md](docs/BENCHMARKS_2.1.md), [docs/RELEASE_ROLLBACK_2.1.md](docs/RELEASE_ROLLBACK_2.1.md), [docs/MEDIA_AND_AUDIO_EVALUATION.md](docs/MEDIA_AND_AUDIO_EVALUATION.md), [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md), and the Android/Cardputer deliverables (`android/`, `docs/ANDROID_2.1.md`, `firmware/cardputer-adv/`).


Inspired by LOOI, EMO, and Stack-chan — **no robotic hardware required**. Mount a phone
on a magnetic charging stand and it becomes the companion.

[![License: MIT](https://img.shields.io/badge/License-MIT-6be6dd.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-2.0.1-85a7ff.svg)](CHANGELOG.md)

**Product homepage:** [GitHub Pages](https://kayock.github.io/Kayock-Pocket-Companion/) · **Live LAN:** `https://<STATION_LAN>:7475/product/`

## LOOI Ultra (v2.0.1)

- **Single authoritative app state:** HTTP `:7474` runs the one FastAPI app; HTTPS `:7475` is a TLS reverse proxy to it, so HTTP and HTTPS share sessions, queue limits, reminders and Samwise Bridge state. Production default model is Bryce ALS Q4_K_M on Portable (`als-bryce-q4km`, remote LAN only; no Station/local inference fallback).
- **Voice & camera ownership:** one turn/mic owner per conversation, Stop cancels pending chat/STT/audio and releases media, bounded hands-free partial/final uploads, delayed-permission protection, and camera-off/hidden-tab cancellation of queued snapshot work.
- **Memory & dialogue:** model-aware context budget keeps essential system instructions and the newest question; expiring vision context; no-save OCR and memory-off honored; profile boundaries enforced across history, briefing, vision, facts and reminders.
- **Everyday reliability:** transactional idempotent reminder ack/snooze/delete with timezone/DST handling and atomic multi-device due claims; strict trivia/20 Questions; changed-payload Bridge conflicts return 409; offline PWA shell caches required assets; corrupt settings recover.
- **Release integrity:** manifest-based deploy/rollback covers every replaced/added file, verifies sha256, and recovers from failed or interrupted migration.

See [docs/STABILIZATION_2.0.1.md](docs/STABILIZATION_2.0.1.md) for the findings ledger, [docs/ROADMAP_2.1.md](docs/ROADMAP_2.1.md) for the next phase, and [docs/DEPLOY_ROLLBACK_2.0.0.md](docs/DEPLOY_ROLLBACK_2.0.0.md) for deployment history plus the 2.0.1 addendum.

## Verified (physical acceptance)

- **iPhone** Kayock Local STT over HTTPS (PCM → 16 kHz mono WAV)
- **Windows** Kayock Local STT over the **same** HTTPS origin (MediaRecorder)
- Classic recognition, Onyx TTS, camera opt-in / hardware release, custom vocabulary

Physical-device rechecks were not part of the v2.0.1 automated stabilization pass;
see the release report for what was and was not tested.

See [docs/STABLE_v1.1.9.md](docs/STABLE_v1.1.9.md).

## Quick start (Station)

```bash
cd ~/Kayock-Pocket-Companion
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp -n config.example.yaml data/config.yaml
# edit data/config.yaml — set lan_http / lan_https to your Station
./deploy/install.sh
```

| Surface | URL |
|---------|-----|
| HTTP | `http://<STATION_LAN>:7474/` |
| HTTPS (Safari mic/camera) | `https://<STATION_LAN>:7475/` |
| Product page | `/product/` |
| Settings | `/settings` |
| Health | `/api/health` |
| Voice SDK dashboard | `http://<STATION_LAN>:8776/` |

## Features

- **Voice Gallery (v1.4):** live Kokoro / Piper / RVC discovery, previews, favorites, per-face & per-mode voices
- **Intelligence profiles (v1.3):** Quick · Smart · Deep with automatic model failover
- **Honest provider dashboard:** healthy / degraded / unavailable / optional / auth_required / disabled
- **Face Gallery (v1.2):** Classic Samwise · Little Robot · Lens Core · Federation · Holographic · Pixel Bot
- GPU-composited expressive face (blink, gaze, emotions, audio-reactive mouth, OLED shift)
- Modes: Desktop · Bedside · Portable · Starship Computer
- Recognition: Classic · Kayock Local · Auto
- TTS: Onyx / Kayock Premium · Device Native · Hybrid
- Local AI via Ollama (streaming, interrupt, history, persistent memory)
- Optional Samwise MCP (restricted allowlist) + Qdrant semantic memory (off by default)
- PWA: manifest, service worker, standalone, wake lock, safe-area
- Camera privacy: opt-in, local processing, hardware release
- Custom recognition vocabulary

## Documentation

| Doc | Topic |
|-----|-------|
| [INSTALL.md](docs/INSTALL.md) | Install, backup, upgrade |
| [IPHONE.md](docs/IPHONE.md) | Safari HTTPS + certificate trust |
| [LOCAL_STT.md](docs/LOCAL_STT.md) | Kayock Local STT |
| [VOICE_SDK.md](docs/VOICE_SDK.md) | Voice SDK 3.x |
| [API.md](docs/API.md) | HTTP API |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design |
| [PRIVACY.md](docs/PRIVACY.md) | Privacy & security |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common failures |
| [CARDPUTER_ADV.md](docs/CARDPUTER_ADV.md) | Future Cardputer protocol (docs only) |
| [ROLLBACK.md](docs/ROLLBACK.md) | Restore known-good |
| [CHANGELOG.md](CHANGELOG.md) | Release history |

## Tests

```bash
.venv/bin/python -m pytest -q
```

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
