# Cardputer ADV preparation (documentation only)

**Scope:** Protocol notes for a future M5Stack Cardputer ADV client.  
**This release does not flash or modify Cardputer firmware.**

## Audio capture requirements

| Parameter | Value |
|-----------|-------|
| Sample rate | **16000 Hz** |
| Channels | **1 (mono)** |
| Sample format | **16-bit PCM little-endian** |
| Container | **WAV** (`audio/wav`) with standard 44-byte header |
| Suggested PTT length | 1.0–6.0 seconds |

This matches the verified iPhone Local STT upload path in Pocket Companion v1.1.9.

### Streaming format (future)

For chunked streaming (not required for v1.1.9 PTT):

- Frame size: 20–40 ms mono PCM @ 16 kHz (640–1280 bytes/frame)
- Transport: HTTPS multipart finalization **or** WebSocket binary frames (not implemented in 1.1.9)
- Always send a complete WAV (or agreed raw PCM session with explicit `Content-Type` + sample rate headers) for the existing STT path

## Local STT API contract

```http
POST /api/stt?language=en HTTP/1.1
Host: <STATION_LAN>:7475
X-KPC-Stt-Id: stt_<opaque>
X-KPC-Token: <optional>
Content-Type: multipart/form-data; boundary=...

--boundary
Content-Disposition: form-data; name="file"; filename="cardputer.wav"
Content-Type: audio/wav

<wav bytes>
--boundary
Content-Disposition: form-data; name="trace_client"

{"purpose":"cardputer_ptt","mime":"audio/wav","bytes":12345,"device":"cardputer-adv"}
--boundary--
```

### Example success response

```json
{
  "text": "hey samwise what time is it",
  "original_text": "hey samwise what time is it",
  "language": "en",
  "corr_id": "stt_abc123",
  "model": "base.en",
  "hops": [{"hop": "pocket→sdk", "status": 200}]
}
```

## Voice synthesis API contract

Prefer Voice SDK:

```http
POST /api/speak HTTP/1.1
Host: <STATION_LAN>:7474
Content-Type: application/json

{"text": "The time is three forty-two.", "voice": "am_onyx", "speed": 1.0}
```

Response: WAV audio body (or JSON error). Downstream SDK `POST /speak` remains the authoritative engine.

## Authentication

- Optional `X-KPC-Token` when `auth.admin_token` / `require_token_for_chat` enabled.
- Device registration should send a stable `deviceId` (MCU unique id / MAC hash).
  The server accepts the documented camelCase contract (`deviceId`, `name`,
  `platform`, `capabilities`) and the legacy Pocket fields (`device_id`,
  `label`, `meta`); `device_id`/`label` still work for older firmware.

## Device registration

```http
POST /api/devices/register
Content-Type: application/json

{
  "deviceId": "cardputer-adv-<id>",
  "name": "Cardputer ADV",
  "platform": "m5stack-cardputer-adv",
  "capabilities": ["ptt_wav_16k", "display", "keyboard"]
}
```

Capabilities and platform are stored durably with the device record. A later
partial registration merges new capabilities with the existing list (it does
not erase them). The response includes `id`, `label`, `last_seen` and `meta`
(with `platform` and `capabilities`). Use the same stable id as `device_id` in
chat/reminder requests so history and delivery stay scoped to the device.

## Conversation & memory sync

Architecture (existing Station SQLite):

1. Cardputer uploads STT → receives text.
2. Cardputer (or Pocket proxy) sends chat turn with same `deviceId`.
3. Facts / history persist on Station; other devices see shared companion memory when talking to the same host.

No separate Cardputer memory service is required for the first integration.

## Example end-to-end sketch

1. Record 16 kHz mono PCM on ADV mic while key held.
2. Wrap as WAV; HTTPS POST `/api/stt`.
3. Display `text` on ADV screen.
4. `POST /api/chat` with that text (or reuse Pocket chat from a paired phone).
5. `POST /api/speak` → play returned WAV on ADV speaker.

## Out of scope for v1.1.9

- Firmware images, pin maps, or flashing instructions
- Continuous always-on mic on ADV
- Opus/AAC encode on-device (PCM/WAV is the verified contract)

## Face SDK (v1.2)

See `docs/FACE_SDK.md`. Pixel Bot + `FaceHost.snapshot()` are the preferred ADV display path.
