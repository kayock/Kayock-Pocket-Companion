# Camera lifecycle & Local STT coexistence — v1.1.7

## Physical evidence

iOS showed **“Camera Recording — Stop camera recording?”** with status-bar camera
indicator while Pocket ran, alongside **Local STT failed: offline**.

## Root cause (camera)

`PresenceTracker.pause()` previously set `track.enabled = false` **without**
`MediaStreamTrack.stop()`. On iOS that keeps the camera hardware allocated —
the system recording dialog / green indicator stay active even when preview
“looks paused.”

Saved `cameraEnabled: true` also **auto-started** the camera on load.

## Root cause (STT “offline”)

Addressed in v1.1.6 (service worker fake `offline` + HTTPS restart). Holding a
live camera track during Local STT / MediaRecorder can still stress iOS capture;
v1.1.7 **releases camera hardware before mic/STT**.

## Fixes

| Action | Behavior |
|--------|----------|
| Disable camera | `stop()` → every track `.stop()`, `srcObject=null` |
| Tab hidden / pagehide | `pause()` → full hardware release (not mute) |
| Mode switch | Release live tracks; bedside forces off |
| Mic / Local STT / Listen / self-test | `freeCameraForMic()` before capture |
| Cold load | **Never** auto-start camera; migration clears saved on |
| Mic `getUserMedia` | Always `video: false` |
| Diagnostics | `liveCapture` (OS indicator) ≠ `recordingToDisk` (always false) |

## Verification (Station)

- Source contracts: `tests/test_camera_lifecycle_117.py`
- HTTP/HTTPS health **1.1.7**; Classic + Onyx paths unchanged
- `/api/stt/health` still ok after deploy

## Physical iPhone (mandatory)

1. Hard-refresh **https://<STATION_LAN>:7475** (PWA cache `kpc-shell-v1.1.7`).
2. Confirm no camera indicator on launch.
3. Tap **Cam** on → indicator appears; Mic diag `liveCapture: YES`.
4. Tap **Cam** off → indicator **clears**; diag `liveCapture: no`, tracks empty.
5. Cam on → background Safari → indicator clears; return → stays off until Cam again (preference cleared on load).
6. Cam on → Hold mic (Local STT) → camera releases for mic; STT must not say bare `offline`.
7. Classic recognition + Onyx still work.
