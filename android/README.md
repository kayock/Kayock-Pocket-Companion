# Pocket Companion Android client (v2.2.0)

A thin, trusted-TLS Android WebView wrapper for the existing Pocket Companion
PWA. It shares the Pocket server's single authoritative state: profiles,
conversation codes/handoff, reminders, memory, device registration and Bridge.
It does not keep a second conversation database or run any background capture.

> **Build status (2.2.0):** Rebuilt, v2-signed and installed on an Android 14
> emulator with an isolated JDK 17 / Android SDK 34 / Gradle 8.7 toolchain.
> APKs: `releases/android/pocket-companion-2.2.0-dev-signed.apk` and
> `releases/android/pocket-companion-2.2.0-debug.apk`; checksums in
> `releases/SHA256SUMS-2.2.0.txt`. Emulator checks: first-run Settings, host-not-found,
> HTTP rejection, TLS-untrusted message, and debug APK update from 2.1 debug.
> See `docs/ANDROID_BUILD_EVIDENCE.md`. No physical phone/tablet test yet.
> The 2.1.0-rc1 preview APK used a different test key; uninstall it before installing 2.2.0 dev-signed.

## What the wrapper does

- Loads the configured Pocket HTTPS base URL (default example:
  `https://pocket.local:7475` (generic placeholder — enter your own server URL)). Change it in the in-app Settings screen.
- **Trusted TLS only:** cleartext HTTP is disabled at the manifest and network
  security config levels. The app trusts the Android system CA store and
  owner-installed user CA certificates. `onReceivedSslError` always cancels; it
  never calls `proceed()`. No bundled raw certs, no debug trust overrides and no
  TLS bypass.
- **Microphone/camera permissions:** requested at runtime only when the PWA
  asks for audio/video capture (`RECORD_AUDIO` / `CAMERA`). The permission is
  mapped to the exact resource requested; audio-only requests never gain camera.
  No background capture, location, contacts or storage permissions.
- **Native status strip:** polls the existing `/api/health` and
  `/api/model/status` endpoints from the loaded page and shows version, actual
  model and host. On failure it says offline or TLS not trusted instead of
  inventing a model.
- **Device registration:** the wrapper injects a stable `android-<uuid>` device
  id into the PWA's existing `kpc.v1` settings before page scripts run. The
  existing PWA then registers that device through `/api/devices/register`, so
  capabilities/profile state stays server-side. No duplicate state.
- **Shared session/handoff:** the PWA's existing conversation codes, profile
  selector, `/api/config`-driven settings and model indicator run inside the
  WebView; the wrapper does not replace them. No automatic ChatGPT inbound-turn
  API is invented.
- **Offline shell fallback:** if the main page cannot be reached (network error)
  or TLS fails, a bundled `assets/offline.html` explains the failure honestly
  and offers Retry and Open settings. It does not fake server responses. When
  the PWA itself was loaded before, the existing service worker/shell cache is
  still used by the WebView for normal offline startup.
- **Lifecycle and audio:** WebView is paused/resumed with the Activity; pending
  permissions and file-chooser callbacks are denied/cleared on destroy. The
  PWA's own Stop/visibility handling releases media; no native recording
  service exists.
- **Imports:** system document picker (`ACTION_OPEN_DOCUMENT`) for user-chosen
  JSON/CSV/text files (flashcards, notes); no storage permission.
- **Compact layouts:** responsive LinearLayout/ScrollView, wrap-friendly status
  strip, `adjustResize`, portrait/landscape without losing WebView state,
  `minSdk 26` and `compileSdk/targetSdk 34`; works with Android phone/tablet
  layouts and the PWA's existing safe-area/mobile CSS.
- **Back navigation:** WebView history first, then exits.

## Requirements

- JDK 17 (e.g. Temurin 17)
- Android SDK Platform 34 and Build-Tools 34.0.0
- Android Gradle Plugin 8.5.2 (declared in `build.gradle.kts`; downloaded by
  Gradle from Google Maven) with Gradle 8.7
- A device/emulator running Android 8.0+ (API 26+) with network access to the
  Station LAN; or Android Studio to open `android/`.

No third-party runtime libraries are used beyond the Android framework itself.

## Build (reproducible)

On a machine with JDK 17 and Android SDK installed:

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/Android/Sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"

cd android
chmod +x gradlew
./gradlew clean assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

`./gradlew` uses a system `gradle` if present; otherwise it downloads Gradle
8.7 into `android/.gradle-dist/` and runs it. This download is build tooling
from `services.gradle.org`, not a runtime app dependency. Android Studio can
open the `android/` folder directly and build it. If you prefer the standard
wrapper jar, run `gradle wrapper --gradle-version 8.7` once with a local Gradle.

Release build: configure your own signing config/keystore in
`app/build.gradle.kts` or Android Studio, then run `./gradlew assembleRelease`.
Do not distribute an unsigned APK as a release. No signing keys, keystores or
credentials are included in this repository; keep any keystore and passwords
out of Git.

Install on a connected device/emulator:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.kayock.pocketcompanion.debug/com.kayock.pocketcompanion.MainActivity
```

## Device setup and TLS trust

1. Install your private LAN CA certificate on the Android device:
   **Settings → Security → Encryption & credentials → Install a certificate →
   CA certificate** (wording varies by vendor). The certificate must be a real
   CA that can sign the Pocket HTTPS certificate; a bare self-signed leaf
   certificate may be rejected unless your Station cert is a CA or you use a
   trusted LAN CA. If you use a local CA, create it under your own control and
   keep its key private.
2. Connect the device to the Pocket LAN/Wi-Fi (no Station public exposure).
3. Open the app. If needed, tap **Settings**, enter the HTTPS base URL (for
   example `https://<STATION_LAN>:7475`) and a device label, tap **Test
   connection**, then **Save**.
4. First microphone/camera use triggers Android's runtime permission dialog.
   If you previously denied, enable it in Android App Settings. Camera remains
   opt-in in the PWA; deny if you do not need it.

**Do not** use `adb reverse`/cleartext HTTP, certificate pinning bypasses,
`onReceivedSslError().proceed()`, or Android's "trust all certificates" debug
hooks. The wrapper rejects `http://` URLs and blocks navigation outside the
configured HTTPS Pocket origin.

## Static checks (run here)

```bash
python3 android/scripts/static_check.py
```

This checks XML well-formedness, manifest permissions, cleartext disabled,
network security config system+user anchors, no `SslErrorHandler.proceed()`,
no mixed-content allow, https-only URL validation, runtime permission flow,
same-origin guard, model/host status bridge, offline shell, file chooser, and
no analytics/third-party runtime dependencies. It is **not** a compiler or APK
build and does not prove runtime behavior.

## Exact build steps still needed (blockers here)

1. Install JDK 17, Android SDK Platform 34, Build-Tools 34.0.0, platform-tools
   (`adb`) on a build machine.
2. Run `./gradlew clean assembleDebug` in `android/` (first run downloads
   Android Gradle Plugin/Gradle tooling).
3. Run `./gradlew lintDebug` and fix any Android Studio lint findings.
4. Install the APK on a real phone/tablet or emulator; verify:
   - trusted LAN CA certificate loads `https://<STATION_LAN>:7475/`;
   - untrusted/expired certificate is rejected and shows TLS error status;
   - mic/camera runtime permission grant/deny/cancel and Stop release;
   - model/host indicator matches `/api/model/status`;
   - PWA settings, conversation-code handoff and profiles match server state;
   - offline launch shows offline shell, and reloading after network returns;
   - file import picker and back navigation work; rotation/compact layout works;
   - no cleartext network requests (inspect via Android Studio network monitor
     or `adb logcat`).

## Source research and licensing notes

See `docs/ANDROID_2.1.md` for API references, official Android documentation
links, design decisions, and licensing/attribution. The wrapper source is
original and covered by the repository's MIT license. It bundles no third-party
libraries, fonts, sounds, images or analytics SDKs; the launcher icon is an
original vector drawing from this project.
