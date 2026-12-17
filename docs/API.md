# API — Kayock Pocket Companion

Base URL (LAN): `http://<STATION_LAN>:7474` or `https://<STATION_LAN>:7475`

Optional header: `X-KPC-Token: <admin_token>` when configured.

## Health

`GET /api/health` → `{ "status": "ok", "version": "1.3.0", ... }`

## Chat

`POST /api/chat` — SSE or JSON chat against configured LLM provider.

Body fields include `message`, optional `model`, optional `profile` (`quick`|`smart`|`deep`),
`stream`, `device_id`, `mode`, `conversation_id`. Profile selects verified Ollama defaults with failover.

## Intelligence (v1.3)

- `GET /api/intelligence/profiles` — active profile + Quick/Smart/Deep definitions
- `POST /api/intelligence/mcp/call` — admin-gated restricted Samwise MCP `tools/call` (allowlisted memory tools only)
- `GET /api/providers/status` — honest states (`healthy`|`degraded`|`unavailable`|`optional`|`auth_required`|`disabled`)

## Speak (TTS proxy)

`POST /api/speak` — proxies to Voice SDK / Kayock Voice (`am_onyx` default).

## Local STT

`POST /api/stt?language=en`

Multipart form:

| Field | Type | Notes |
|-------|------|-------|
| `file` | audio upload | `audio/wav` (iOS), `audio/webm` (Windows), or `audio/mp4` |
| `trace_client` | optional JSON string | client diagnostics (`corr_id`, mime, bytes, captureMode) |

Request header: `X-KPC-Stt-Id: <corr_id>` (optional but recommended).

Success JSON includes `text`, `original_text`, `corr_id`, `hops`, model/stage metadata.

## STT diagnostics

- `GET /api/stt/health`
- `POST /api/stt/client-trace`
- `GET /api/stt/traces/{corr_id}`
- `GET /api/stt/traces?limit=50`

## Memory / devices

- `POST /api/devices/register`
- Memory fact and history endpoints under `/api/memory/*` (token may be required)

## Config

- `GET /api/config` — sanitized public config (`admin_token` never returned in clear)
- `PUT /api/config` — admin token required when set

## Static

| Path | Purpose |
|------|---------|
| `/` | Companion app |
| `/settings` | Settings UI |
| `/product/` | Product homepage |
| `/sw.js` | Service worker |
| `/manifest.webmanifest` | PWA manifest |
