# Final report — v1.1 Living Companion Edition

## Verdict

**Deployed on Station at the same URLs.** Face-first UI, wake-listen, presence greetings, sentence TTS queue, spontaneous behaviors, and quieter chrome shipped. Regression suites green.

## URLs (unchanged)

| | |
|--|--|
| HTTP | http://<STATION_LAN>:7474/ |
| HTTPS | https://<STATION_LAN>:7475/ |
| Homepage (Companions) | https://<STATION_LAN>:7475/ |
| Homepage (Family Home) | **Pocket Companion (HTTPS)** → https://<STATION_LAN>:7475/ |

## Backups / rollback

- `backups/Kayock-Pocket-Companion-v1.0.0.tar.gz`
- `backups/v1.0.0-runtime-data.tar.gz`
- `./scripts/rollback_to_v1.0.sh`

## Tests

| Suite | Result |
|-------|--------|
| pytest | 7 passed |
| acceptance | **20/20** |
| Browser | Face-first load, chat drawer, streaming reply + subtitle TTS |
| TTS bench | Sentence speaks ~0.75s / ~1.13s wall |
| RSS | ~80 MB HTTP + ~65 MB TLS |

## Integrations (honest)

| Service | Status |
|---------|--------|
| Ollama / Kayock Voice Onyx | Working (preserved) |
| Craft STT `:8769` | Not running → Web Speech |
| LocalForge `:7337` | Health OK; STT needs pairing → not wired |
| ALS / Samwise Memory | Unavailable → SQLite / disabled |

## Needs physical iPhone

Continuous listen, “Hey Samwise”, Add to Home Screen mic, swipe drawers, presence camera, background mic suspension.
