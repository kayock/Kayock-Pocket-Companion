# Voice SDK integration

Pocket Companion speaks through **Kayock Voice SDK 3.x** (default `:8776`) with
fallback to production Kayock Voice (`:8766`).

## Contracts used

| Direction | Endpoint | Notes |
|-----------|----------|-------|
| TTS | `POST {sdk}/speak` | Default voice `am_onyx` |
| Health | `GET {sdk}/api/health` | SDK readiness + STT upstream |
| STT | `POST {sdk}/api/v1/stt` | Multipart audio → Portable worker |

Compatible with Voice SDK **3.1.2+** (Station verified **3.1.3**) and Craft STT **1.1.0**
(initial_prompt / vocabulary forwarding).

## Browser providers helper

`web/js/kayock-voice-providers.js` implements Onyx / Device Native / Hybrid output
modes without replacing the Classic recognizer core.

## LAN dashboard

On Station: `http://<STATION_LAN>:8776/`

Do not expose the SDK dashboard to the public internet without authentication.
