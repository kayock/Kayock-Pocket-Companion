# Pocket Samwise protocols

This document covers the original fixture/mock protocol and the Ultra LAN API
used by v2.1 firmware. No Station inference and no paid APIs are used.

## 1. Mock transport envelope (v1)

Source: `/home/kayock/pocket-samwise-v0.1/docs/PROTOCOL.md`

| Field | Type | Notes |
|-------|------|-------|
| `v` | number | Protocol version, `1` |
| `type` | string | `ask` \| `reply` \| `status` \| `error` |
| `id` | string | Correlation id; replies echo the ask id |
| `ts` | number | Unix epoch ms |

Ask: `{"v":1,"type":"ask","id":"ask-001","ts":..., "mode":"text|ptt","text":"..."}`.
Reply: `{"v":1,"type":"reply","id":"ask-001","ts":..., "text":"...","status":"ok|timeout|error"}`.

Mock timeouts: `thinkMs` 900–1600, `askTimeoutMs` 4000, `heartbeatMs` 2000,
`reconnectMs` 800. Offline/reconnect keeps the last status marked **STALE**
until a fresh live status arrives. Mock mode sends no network traffic and no
audio; `ptt` maps to a fixture text.

## 2. Ultra LAN API (live mode)

Implemented in `LanSession` (`include/lan_api.h`, `src/lan_api.cpp`) and
`EspHttpTransport` (`src/main.cpp`). Transport is HTTP(S) with optional
`Authorization: Bearer <token>`. HTTPS verifies the configured CA certificate;
there is no insecure TLS fallback. Requests are bounded; responses larger than
the fixed 86,528-byte buffer are reported as overflow, never truncated silently.

| Purpose | Method / path | Request | Response used |
|---|---|---|---|
| Device registration | `POST /api/devices/register` | `{"deviceId","name","platform","capabilities":[...]}` | 2xx `{"ok":true}` |
| Model/host status | `GET /api/model/status` | — | `ok`, `state`, `selected_model`/`selected`, `provider`, `host` |
| Health/version | `GET /api/health` | — | `version` |
| Chat (non-stream) | `POST /api/chat` | `{"message","mode":"text","stream":false,"profile_id","device_id","conversation_id"?}` | `reply`, `conversation_id`, `model`, `provider`, `host`, `source` |
| STT | `POST /api/stt` | multipart: `file` (WAV, `audio/wav`, ≤ 32,044 B), `language=en` | `result.text` (fallback `text`) |
| TTS | `POST /api/speak` | `{"text","request_id":"cardputer-ptt"}` | WAV bytes (`RIFF…WAVE`, ≤ 86,521 B) |
| Shared-session join | `GET /api/conversation/{code}?profile_id=...` | — | `profile_id`; conversation code is the existing `conversation_id` |

Details:

- `POST /api/chat` uses `stream:false`. If a server returns SSE anyway, the
  parser extracts the last `done`/`error` data event.
- `429`/`503` are reported explicitly as busy/unavailable; there is no silent
  model fallback and no automatic chat retry that could duplicate a turn.
- Device registration merges durable capabilities server-side; the firmware
  advertises `text`, `audio-ptt`, `stt`, `tts`, `offline-tools`, `sd`, `imu`.
- **PTT** uploads a bounded 8 kHz, 16-bit mono WAV (100 ms chunks, 2 s max) to
  `/api/stt`, then sends the transcript to `/api/chat`. On failure the WAV can
  be queued in bounded offline storage for later `sync`.
- **Handoff** uses the existing explicit conversation code (`conversation_id`).
  Target device runs `join <code>` in the same profile; stale/unknown or
  cross-profile codes are rejected and reported. Ownership conflicts are
  enforced by the server, not invented by the handheld.
- **TTS** is disabled in text-only mode and on speak failure; playback uses the
  bounded WAV buffer. This is bounded upload/download, not true streamed audio
  (see limitations in `FIRMWARE-2.1.md`).
- Model/host shown on screen comes from chat metadata and `/api/model/status`;
  the handheld never claims local model execution.
