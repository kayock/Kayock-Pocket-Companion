# Kayock Pocket Companion v1.3.0 — Connected Intelligence Edition

**Date:** 2026-12-17  
**Backup of v1.2:** `backups/Kayock-Pocket-Companion-v1.2.0-pre-1.3-20261217-001623.tar.gz`

## Working integrations

| Area | Status |
|------|--------|
| Face Gallery (6 themes) | Preserved from v1.2.0 |
| iPhone Local STT (PCM/WAV) | Preserved from v1.1.9 |
| Windows Local STT (MediaRecorder) | Preserved from v1.1.9 |
| Onyx / Hybrid / Device Native TTS | Healthy via Voice SDK `:8776` |
| Craft STT via Portable worker | Healthy |
| Ollama (6 chat models usable) | Healthy; profiles + failover |
| Quick / Smart / Deep profiles | Live (`GET /api/intelligence/profiles`) |
| Provider dashboard honesty | Live states including optional / auth_required / disabled |
| Local SQLite memory | Default working path |
| LocalForge companion health | Reachable; `auth_required` for `/api/*` |
| Qdrant reachability | Optional — `nomad_knowledge_base` present; companion sync off |
| Unit tests | **53 passed** |

## Remaining limitations (not claimed as live)

| Area | Status |
|------|--------|
| `als-bryce-q4km:latest` | Skipped — missing SSM tensor |
| speech_adapter `:8768` | Disabled — port is Kayock Writer |
| llama.cpp `:11436` | Unavailable — forward up, upstream empty |
| Samwise MCP Bridge | Client ready; **disabled** until verified live URL + bearer |
| Samwise Memory Core | Optional; SQLite fallback |
| Portable ALS | Disabled until auth + contract |
| ChatGPT inference via MCP | **Not available** (documented) |
| Qdrant `pocket_companion_memory` | Not created until `providers.qdrant.enabled` |

## Benchmarks → defaults

See `benchmarks/intelligence_v13.json` and `docs/CONNECTED_INTELLIGENCE_1.3.md`.

Verified failover: Quick profile returned `qwen2.5:3b` when primary reasoning model yielded empty content.

## Deploy

- Services: `kayock-pocket-companion` + TLS restarted on Station
- Health: `version: 1.3.0`
- Product: `/product/` and GitHub Pages `docs/`
