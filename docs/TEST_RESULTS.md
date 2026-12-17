# Test results — Kayock Pocket Companion v1.0

**Date:** 2026-12-16  
**Host:** eric-UbuntuStation (LAN `<STATION_LAN>`)  
**Operator:** autonomous Cursor build session

## Unit tests

```text
.venv/bin/pytest -q
7 passed
```

Coverage: health/config sanitization, device+facts, remember shortcut, PWA assets, enrollment consent gate, SQLite memory.

## Acceptance (`./tests/acceptance.sh`)

```text
PASS=17 FAIL=0
```

| Check | Result |
|-------|--------|
| health | PASS |
| index / settings / manifest / sw / face.js / icons | PASS |
| providers / models / starship / briefing | PASS |
| remember + history persistence | PASS |
| speak → WAV (Kayock Voice) | PASS (~109 KB, 1.7 s wall) |
| chat SSE stream | PASS |
| TLS health `:7475` | PASS |
| offline SW file present | PASS |

## Browser automation (Chromium via Cursor browser tools)

| Check | Result |
|-------|--------|
| Load http://<STATION_LAN>:7474/ | PASS — face renders, PWA chrome |
| Spontaneous greeting bubble | PASS |
| Text chat → model reply | PASS — “Hi there! How can I help you today?” |
| Mode switch Desktop → Starship | PASS — amber iris + `LCARS · load … · mem …%` |
| Settings route | Served (curl + link) |

**Not physical iPhone Safari.** Owner should verify Add to Home Screen + mic on HTTPS per `docs/IPHONE.md`.

## Resource measurements (idle after warm-up)

| Process | RSS | CPU |
|---------|-----|-----|
| HTTP `:7474` | ~85 MB | ~1% |
| HTTPS `:7475` | ~64 MB | ~0.4% |
| NVIDIA GPU | None on Station (`nvidia-smi` unavailable) |
| Face animation | Client-side canvas; GPU compositing via browser |
| Network TTS sample | ~109 KB WAV / ~1.7 s |

## Provider probes (live)

| Provider | ok | Detail |
|----------|----|--------|
| Ollama | yes | 7 usable / 8 listed (`als-bryce-q4km` skipped) |
| Kayock Voice | yes | healthy; `POST /speak` verified |
| Speech adapter | no | HTTP 404 on `/v1/models` — `/speak` fallback used |
| ALS / Samwise MCP / Memory Core | disabled | not verified on Station |
| Qdrant | reachable | companion vector sync off by default |
