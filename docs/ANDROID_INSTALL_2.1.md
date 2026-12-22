# Android installation guide — Pocket Companion Ultra v2.1.0

For **Eric's old tablet** and **Tim's Android phone**. Read this before installing.
No physical Android device has been tested yet. The APKs built and launched on an
Android 14 emulator only, and the emulator correctly refused an untrusted TLS
certificate. See `docs/ANDROID_2.1.md` and `docs/ANDROID_BUILD_EVIDENCE.md` for
build details and `docs/PHYSICAL_TEST_CHECKLIST_2.1.md` for the device checks.

## 1. What the Android app is

Pocket Companion Android is a thin WebView wrapper around the existing Pocket
Companion PWA. It does not run a model, a database or server logic on the
device. It stores only a stable device id, the device label and the server URL.
All profiles, conversations, reminders, memory, settings, co-op rooms and Bridge
pairing stay on the Station server (single authoritative state).

The wrapper requires HTTPS, trusts the Android system CA store and owner-installed
user CA certificates, and never bypasses a TLS error.

## 2. Compatibility

| Item | Value |
|---|---|
| Minimum Android version | **Android 8.0 (API 26)** |
| Target / compile SDK | Android 14 (API 34) |
| Device layouts | Phone and tablet, portrait and landscape |
| WebView requirement | Current Android System WebView strongly recommended |
| Release APK package | `com.kayock.pocketcompanion` (dev-signed) |
| Debug APK package | `com.kayock.pocketcompanion.debug` (can install beside release) |
| APK version | `2.1.0-rc1` (versionCode `20100`), built from the v2.1.0 release code |
| Signing | **Development-signed** with a dev key kept outside Git; not an owner production key |

If a device is older than Android 8.0, or its WebView is too old to run the PWA,
use the **browser/PWA fallback** in section 7 instead of side-loading the APK.

## 3. Download the APK

From GitHub release `v2.1.0`:

- `pocket-companion-2.1.0-rc1-dev-signed.apk` — install this one for testing.
  SHA-256: `8d4c153d38aab1e2c0b41988e248e8285839ac9392d3ceaf18fd3f96afdd5c08`
- `pocket-companion-2.1.0-rc1-debug.apk` — optional debug build for a second app id.
  SHA-256: `815e75c9bc3b87ee6df4d54f498628e27d95f10987f7eb32d711b63d4dc832d3`

Check the file hash before installing. Do not install an APK from an unknown
source. The development key means later owner-signed builds may need an uninstall
before installing; back up notes/flashcards first (they live on the server or can
be exported in the app).

## 4. Trusted LAN TLS certificate (required)

The app rejects `http://` and rejects untrusted certificates. Install the private
LAN CA that signed the Station certificate (`father-fox-lan-ca.crt`).

1. Copy `father-fox-lan-ca.crt` from the Station to the Android device (USB,
   nearby share or local file — do not email private files to public services).
2. Open **Settings → Security → Encryption & credentials → Install a
   certificate → CA certificate**. Wording differs by vendor (some tablets use
   **Settings → Security → More security settings → Install from storage**).
3. Pick the CA file and confirm the warning. Android shows a user CA entry.
4. Do **not** install it as a VPN/Wi-Fi certificate. Do **not** disable SSL
   verification or install a "trust all" app.

If the test fails with a certificate error, confirm the CA is the issuing CA, the
certificate SAN includes `10.0.0.202`, and the Station certificate is not expired.

## 5. First run and server URL

1. Connect the Android device to the same LAN/Wi-Fi as Station (`10.0.0.202`).
2. Open **Pocket Companion**.
3. Tap **Settings** in the wrapper.
4. Enter the server URL: `https://10.0.0.202:7475`
5. Enter a clear device label, for example `Eric tablet` or `Tim phone`.
6. Tap **Test connection**, then **Save**.

Only an `https://` URL without credentials, query or fragment is accepted. The
wrapper blocks navigation outside this Pocket origin. The status strip shows
`Pocket <version> · <model> · <host>` from the server, for example
`Pocket 2.1.0 · als-bryce-q4km · Portable`. If the server is unreachable or TLS
fails, it shows offline or TLS-not-trusted; it never invents a model.

## 6. Local model routing and pairing

- **No on-device model.** Chat, vision, STT and TTS run on the configured remote
  LAN workers (Portable Bryce `als-bryce-q4km` on `10.0.0.45`). Station inference
  is disabled for Ultra. The Android app only displays the server's actual
  model/host.
- **Profiles and shared state.** Select the same profile on Android and desktop
  to see the same conversations, memory, reminders and scores. Profile isolation
  is enforced by the server.
- **Device registration.** On first PWA load the wrapper provides a stable
  `android-<uuid>` device id; the existing PWA registers it with the server.
  No second conversation database is created.
- **Pairing / handoff.** Pocket pairing with Samwise Bridge is done in a browser
  on the server's trusted origin (Bridge pairing is approval-gated on the server).
  The Android wrapper shares the server's state, so a paired conversation and
  its Bridge tabs are visible after you use the same profile. For device-to-device
  continuation, use the PWA **conversation handoff code** (create a code on one
  device and accept it on the other). There is no separate native Android Bridge
  pairing screen.
- **Co-op rooms.** Use the same profile on each device; join or create a room in
  **Life → Devices → Co-op game rooms**. Turn ownership, single active speaker
  and offline queue sync are enforced by the server.

## 7. Permissions

Permissions are requested only when the page asks for them:

| Permission | When asked | If denied |
|---|---|---|
| Microphone (`RECORD_AUDIO`) | Push-to-talk, hands-free, voice controls | Allow again from the page control, or **Settings → Apps → Pocket Companion → Permissions** |
| Camera (`CAMERA`) | Opt-in camera snapshot, gestures, Vision Lab | Camera stays off; read-only features still work |
| Notifications | Browser/system prompt for installed PWA alerts (if used) | Optional; the app works without it |

No broad storage, location or contacts permission is requested. File imports use
the Android document picker. Stop releases mic and camera tracks; the app has no
background capture. Cleartext HTTP is disabled.

## 8. Fallback browser/PWA path for older hardware

Use this if the Android version is below 8.0, the WebView is old, the APK will
not install, or the tablet is slow:

1. Update **Android System WebView** and **Chrome** (or the vendor browser) from
   the Play Store or an approved update path.
2. Install the same private LAN CA in the device settings as above.
3. Open `https://10.0.0.202:7475/` in Chrome.
4. Optional: Chrome menu → **Add to Home screen** to install the PWA.
5. For microphone and camera, Chrome needs the trusted HTTPS origin. If the
   browser does not expose mic/camera over this LAN URL, use text chat and the
   Life tools; do not use HTTP as a workaround.

The PWA has the full 11-tab Life panel, offline shell and arcade games. The
wrapper adds only the native status strip, device id and offline fallback page.

## 9. What still needs a physical check

- Install on Eric's old tablet and Tim's Android phone.
- Trust the CA and load the live HTTPS page; confirm an untrusted cert is refused.
- Test mic, camera, Stop, unplug/replug headset, rotation, background/foreground,
  handoff code, co-op room, offline shell, file import and old-tablet layout.
- No physical Android test is claimed by v2.1.0. Record results in
  `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`.
