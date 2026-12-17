# Local STT iPhone diagnostic instrumentation — v1.1.8

**Not declared fixed.** This release adds correlation-ID tracing so a physical
iPhone failure can be diagnosed end-to-end. Standalone WAV benches are not acceptance.

## One test (iPhone)

1. Open **https://<STATION_LAN>:7475** and hard-refresh (or re-add PWA) until Mic diag shows **Version: 1.1.8**.
2. Open **Mic** diagnostics.
3. Tap **Local STT test**.
4. When prompted, **speak for ~3 seconds** (e.g. “Hey Samwise”).
5. Read the **STT TRACE** panel:
   - If `ok: true` and `response.text` has words → Local STT works on-device.
   - If `ok: false` → copy the entire STT TRACE (includes `corr_id`) and share it.

This path uses real microphone audio → `POST /api/stt` → Voice SDK → Portable Craft.
It does **not** call the LLM or TTS.

## Correlation ID

Every Local STT upload (Hold mic or Local STT test) sends header `X-KPC-Stt-Id`.

| Hop | Log / API |
|-----|-----------|
| Browser | STT TRACE panel + `/api/stt/client-trace` |
| Pocket | `journalctl --user -u kayock-pocket-companion*` · `GET /api/stt/traces/{corr_id}` |
| Voice SDK | `journalctl --user -u kayock-voice-sdk3` · `corr_id=` |
| Portable worker | `journalctl --user -u kayock-voice-worker` |
| Craft STT | `journalctl --user -u kayock-craft-stt` · `craft-stt: corr_id=` |

## Trace fields

Build/SW version · MIME · bytes · duration · request URL/method/headers (token redacted) ·
HTTP status · error body · SW control status · hop timings · decode/transcription errors.

## Preserved

Classic Web Speech, Onyx TTS, camera/face/intelligence unchanged in this instrumentation pass
(aside from existing free-camera-for-mic behavior).
