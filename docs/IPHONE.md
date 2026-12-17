# iPhone / Safari installation

Pocket Companion is a **Progressive Web App**, not a native App Store binary.
No Apple Developer account or Mac is required.

## Why HTTPS

iOS Safari only grants microphone and camera to **secure contexts** (HTTPS or localhost).
Use the Station HTTPS listener:

**`https://<STATION_LAN>:7475/`**

The certificate is a LAN self-signed cert (`certs/server.crt`). Safari will warn once.

### Trust the certificate (optional but recommended)

1. AirDrop / download `certs/server.crt` to the iPhone (or open it from Files).
2. Settings → General → VPN & Device Management → install the profile.
3. Settings → General → About → Certificate Trust Settings → enable full trust.

## Add to Home Screen

1. Open the HTTPS URL in **Safari** (not Chrome-in-app).
2. Tap Share → **Add to Home Screen**.
3. Open **Pocket** from the home screen (standalone display mode).
4. Rotate to landscape for desk-stand use; portrait is supported.
5. Tap **Hold mic** and allow microphone when prompted.
6. For Kayock Local STT, confirm Mic diag shows **Version 1.1.9** and capture mode **pcm_wav**.

## What browsers cannot do on iOS

| Desired | Reality |
|---------|---------|
| Background continuous listening | Not available — keep Safari/PWA foreground |
| System wake-word like Siri | Not available to PWAs — toggle is best-effort / labeled |
| True always-on camera in background | Not available |
| Silent push without APNs entitlements | Not claimed |

Push-to-talk and foreground continuous listening are the supported paths.

## Screen wake lock

When supported, the app requests a screen wake lock so a charging docked phone can stay awake.
iOS support varies by version; brightness/bedside mode still helps.
