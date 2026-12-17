# Local STT “offline” hotfix — v1.1.6

## Exact failure

Physical iPhone (HTTPS PWA) showed **Local STT failed: offline**.

### Root causes

1. **Service worker** (`sw.js`) intercepted `POST /api/stt`. On any `fetch` rejection (common with Safari multipart via SW), it returned `503` + `{"error":"offline"}`. The UI then displayed that string as the STT failure.
2. **HTTPS Pocket (`:7475`) was not restarted** after 1.1.5 — health still reported **1.1.4** while HTTP `:7474` was 1.1.5. iPhone uses HTTPS for mic.

Backend WAV/WebM/MP4 transcription via Pocket → SDK → Portable Craft was already working when the request reached the server.

## Path (verified)

```
iPhone Safari PWA (https://<STATION_LAN>:7475)
  → POST /api/stt multipart (audio/mp4|webm)
  → Pocket Companion
  → Voice SDK :8776 /api/v1/stt
  → Portable worker :8780 (auth)
  → Craft STT :8769 faster-whisper base.en
```

## Fixes

- SW **does not intercept** non-GET `/api/*` (Safari multipart safe).
- Actionable errors instead of bare `offline` / `Failed to fetch`.
- `GET /api/stt/health` end-to-end probe + Mic diag / self-test integration.
- Restarted **both** HTTP and TLS Pocket to **1.1.6**.
- Corrupt audio returns ffmpeg convert detail (not “offline”).

## Verification (Station)

| Check | Result |
|-------|--------|
| HTTP + HTTPS health | `1.1.6` |
| `/api/stt/health` | `ok: true` |
| 4× consecutive mp4 + webm via HTTPS | all `200`, Kayock transcript |
| Classic / Auto / Onyx | preserved |
| pytest | 23 passed |

## Physical iPhone

Still required: open **https://<STATION_LAN>:7475**, hard-refresh / re-add PWA so SW `kpc-shell-v1.1.6` activates, set recognition to Kayock Local, Hold mic, confirm Mic diag shows STT path health ok and no “offline”.
