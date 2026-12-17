# Architecture — Kayock Pocket Companion v1.0

## Overview

```
┌─────────────┐   HTTPS :7475 / HTTP :7474
│ iPhone/PWA  │◄──────────────────────────┐
│ Android/Web │                           │
└─────────────┘                           ▼
                              ┌───────────────────────┐
                              │ FastAPI companion app │
                              │  static PWA + /api/*  │
                              └───────────┬───────────┘
                    ┌─────────────────────┼─────────────────────┐
                    ▼                     ▼                     ▼
             Ollama :11434         Kayock Voice :8766      SQLite memory
             /api/chat stream      POST /speak → WAV       device sync facts
                    │                     │
                    ▼                     ▼
         (optional llama.cpp)    (optional speech adapter :8768)
```

## Design principles

1. **Reuse, don't duplicate** — call existing Kayock Voice and Ollama; do not ship a second TTS engine.
2. **Honest integration** — provider status reports live probe results; unavailable services are labeled fallbacks.
3. **Local-first privacy** — camera frames stay in the browser; enrollments stored only on Station SQLite.
4. **No public admin shell** — Starship mode is read-only monitoring; no command execution endpoints.
5. **PWA, not native claims** — Safari/iOS limits (background mic, wake word) are documented, not faked.

## Components

| Path | Role |
|------|------|
| `server/main.py` | FastAPI routes: chat SSE, speak, memory, devices, starship, admin |
| `server/providers.py` | Ollama / Voice / optional probes |
| `server/memory.py` | SQLite WAL: messages, facts, devices, enrollments |
| `server/config.py` | YAML config merge + public sanitization |
| `web/js/face.js` | Canvas face engine |
| `web/js/app.js` | Modes, PTT, TTS playback, gaze, PWA hooks |
| `web/sw.js` | Offline application shell |
| `deploy/*.service` | systemd --user managed services |

## Ports (Station discovery)

| Port | Service |
|------|---------|
| **7474** | Companion HTTP (chosen unused) |
| **7475** | Companion HTTPS |
| 11434 | Ollama (existing) |
| 8766 | Kayock Voice (existing) |
| 3003 | FOXAI Homepage (existing) |

## Identity sync

Each browser generates a `deviceId` in `localStorage` and registers with `/api/devices/register`.
Conversation history and facts are stored centrally so multiple devices share companion memory
when talking to the same Station. External Samwise Memory Core was **not** wired — the MCP /
memory base URLs were empty at build time; local SQLite is the active architecture.

## Security boundary

- Optional `auth.admin_token` gates admin config and destructive memory deletes.
- Public chat may be locked with `require_token_for_chat`.
- No shell, systemd, or arbitrary file APIs are exposed to the browser.
