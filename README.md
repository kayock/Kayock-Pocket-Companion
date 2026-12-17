# Kayock Pocket Companion

**v1.4.0 Voice Personality Edition** — local-first animated AI companion for iPhone, Android, tablets, and desktop browsers.

Inspired by LOOI, EMO, and Stack-chan — **no robotic hardware required**. Mount a phone
on a magnetic charging stand and it becomes the companion.

[![License: MIT](https://img.shields.io/badge/License-MIT-6be6dd.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.4.0-85a7ff.svg)](CHANGELOG.md)

**Product homepage:** [GitHub Pages](https://kayock.github.io/Kayock-Pocket-Companion/) · **Live LAN:** `https://<STATION_LAN>:7475/product/`

## Verified (physical acceptance)

- **iPhone** Kayock Local STT over HTTPS (PCM → 16 kHz mono WAV)
- **Windows** Kayock Local STT over the **same** HTTPS origin (MediaRecorder)
- Classic recognition, Onyx TTS, camera opt-in / hardware release, custom vocabulary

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
