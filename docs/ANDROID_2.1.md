# Android client (Pocket Companion Ultra 2.1)

Status: **built, signed and installed/launched on an Android 14 emulator; not
installed on any physical device.** A reproducible isolated toolchain under
`/home/kayock/android-toolchain` (JDK 17, Android SDK 34, build-tools 34.0.0,
Gradle 8.7) built and signed two APKs on 2026-12-22 (see
`docs/ANDROID_BUILD_EVIDENCE.md`). On a headless Android 14 x86_64 emulator the
APKs installed and launched; the app correctly refused the untrusted TLS
certificate. Live LAN PWA loading, CA trust, permissions and physical testing on
Eric's tablet and Tim's Android phone are still required.

## Artifacts

| File | Purpose | SHA-256 |
| --- | --- | --- |
| `releases/android/pocket-companion-2.1.0-dev1-dev-signed.apk` | Release build signed with the development key (install this one for testing) | `e455b66275f5511cc683ca556930133a0b1a072c77834b5845dc7b1af2678615` |
| `releases/android/pocket-companion-2.1.0-dev1-debug.apk` | Debug build, Android debug key, app id suffix `.debug` | `1c31f6800e0eb9a93a8d3d6f93213826029cbaff2b4f255fa889b67c89091f52` |

Both are 27–31 KB, minSdk 26 (Android 8.0+), target/compileSdk 34, version
`2.1.0-dev1` (versionCode 20100). The development key lives at
`/home/kayock/android-toolchain/dev-keystore.jks` and is **not** in Git. Do not
ship a release with the development key; build with the owner's own keystore.

## Scope and design

The Android client is a thin WebView wrapper around the existing Pocket PWA.
It does not copy server logic or create a second database:

- The PWA loaded inside the WebView talks to the single authoritative Pocket
  HTTPS app (`https://<STATION_LAN>:7475` by default example
  `https://10.0.0.202:7475`; preview candidate is `https://10.0.0.202:7476`).
  Profiles, conversation codes/handoff, reminders, memory, settings and Bridge
  stay on the server.
- The wrapper preseed the PWA's existing `localStorage["kpc.v1"]` with a stable
  `android-<uuid>` `deviceId` and a user-chosen device label. The existing PWA
  registers that device through `POST /api/devices/register` (it sends
  `device_id`, label and metadata; the server merges durable capabilities).
- The native status strip polls existing `GET /api/health` and
  `GET /api/model/status` from the loaded page and shows `Pocket <version> ·
  <selected model> · <host>`. It never invents a model or falls back silently.
  The PWA's own model indicator, `/api/config` settings and conversation-code
  handoff UI remain in use inside the WebView.
- Offline fallback is a bundled local `assets/offline.html` shown only when the
  main frame cannot be reached; it offers Retry and Open settings and does not
  fake server JSON. Normal PWA service-worker/shell caching remains available
  for previously loaded resources.
- No background camera/mic capture, no analytics, no paid services, no new
  external image/model endpoint.
- Back navigation uses WebView history first. File imports use the system
  document picker (`ACTION_OPEN_DOCUMENT`) without storage permissions.

## LAN server setup

1. Find the Station LAN address: `hostname -I` or the address shown in the
   Pocket Companion dashboard (example `10.0.0.202`).
2. Confirm the server is reachable from the Android device on the same LAN:
   browse to `https://<STATION_LAN>:7475/` (production) or
   `https://<STATION_LAN>:7476/` (2.1 preview candidate). Ports 7474/7475/7476
   must be open on the Station firewall.
3. Put the Station certificate's issuing CA (`father-fox-lan-ca.crt` /
   `father-fox-preview-ca.crt` in the Station TLS directory) onto the Android
   device. Do not use a bare untrusted self-signed leaf certificate.
4. On the device: **Settings → Security → Encryption & credentials → Install a
   certificate → CA certificate**, pick the CA file, and confirm the warning.
   Android shows a notification or security settings entry when a user CA is
   installed. The app's `network_security_config.xml` explicitly trusts user
   CAs, so the owner-managed private LAN CA is accepted while public/untrusted
   certificates are still rejected.
5. Open Pocket Companion. On first run it loads the default example URL. Press
   the **Settings** button, enter `https://<STATION_LAN>:7475` (or `:7476` for
   the preview), set a device label such as `Eric tablet` or `Tim phone`, press
   **Test connection**, then **Save**. Only `https://` base URLs without
   credentials, query or fragment are accepted.
6. If the TLS test fails with a certificate error, confirm the CA was installed
   as a CA certificate (not a VPN/Wi-Fi certificate), the URL host matches a
   name in the certificate SAN, and the Station certificate has not expired.
   The app never bypasses TLS errors.

## Permissions

- Requested only when the page asks: microphone (`RECORD_AUDIO`) for push to
  talk / hands-free voice, camera (`CAMERA`) for snapshots and gestures. The
  app maps only those two WebView permission resources and denies anything
  else or any non-Pocket origin.
- If the user denies a permission, the page receives the denial; try again from
  the page control, or enable the permission in Android **Settings → Apps →
  Pocket Companion → Permissions**. No broad storage, location or contacts
  permission is requested. File import uses the system document picker.
- `INTERNET`, `ACCESS_NETWORK_STATE`, `MODIFY_AUDIO_SETTINGS` and `WAKE_LOCK`
  complete the manifest. Cleartext HTTP is disabled (`usesCleartextTraffic=false`,
  `MIXED_CONTENT_NEVER_ALLOW`).

## Build and install (reproducible)

Requirements: JDK 17, Android SDK Platform 34, Build-Tools 34.0.0,
platform-tools; Gradle 8.7 and Android Gradle Plugin 8.5.2. On this Station
the isolated toolchain is at `/home/kayock/android-toolchain`.

```bash
export JAVA_HOME=/home/kayock/android-toolchain/jdk-17.0.21.1+2
export ANDROID_HOME=/home/kayock/android-toolchain/sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
cd ~/Kayock-Pocket-Companion-ultra/android
chmod +x gradlew
./gradlew --no-daemon assembleDebug        # app/build/outputs/apk/debug/app-debug.apk

# Development-signed release (keystore stays outside Git)
export POCKET_KEYSTORE_FILE=/home/kayock/android-toolchain/dev-keystore.jks
export POCKET_KEYSTORE_ALIAS=pocketdev
export POCKET_KEYSTORE_PASSWORD=...        # not stored in Git
export POCKET_KEY_PASSWORD=...
./gradlew --no-daemon assembleRelease lintDebug

# Install on a connected device (USB debugging enabled)
adb devices
adb install -r ../releases/android/pocket-companion-2.1.0-dev1-dev-signed.apk
adb logcat -s PocketCompanion
```

`android/gradlew` downloads Gradle 8.7 into `android/.gradle-dist/` (ignored by
Git) if no system Gradle exists. A standard `gradle-wrapper.jar` is not
committed. Without the `POCKET_KEYSTORE_*` variables, `assembleRelease`
produces an unsigned APK. For a release APK for long-term use, generate your
own keystore with `keytool -genkeypair`, keep it and its passwords outside the
repository, and export the same four variables when building. Never commit a
keystore or password.

### Fresh toolchain install (from scratch, no sudo)

```bash
mkdir -p ~/android-toolchain && cd ~/android-toolchain
curl -sSL -o jdk17.tar.gz "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse"
tar xzf jdk17.tar.gz
curl -sSL -o cmdline-tools.zip "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
unzip -q cmdline-tools.zip -d tmp && mkdir -p sdk/cmdline-tools && mv tmp/cmdline-tools sdk/cmdline-tools/latest
export JAVA_HOME=$(ls -d ~/android-toolchain/jdk-17* | head -1)
export ANDROID_HOME=~/android-toolchain/sdk
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
yes | sdkmanager --licenses
sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0"
```

Static checks runnable without SDK/JDK:

```bash
python3 android/scripts/static_check.py
```

The script verifies XML parsing, required files, minimal manifest permissions,
cleartext disabled, system+user trust anchors, no SSL bypass, mixed content
never allowed, `file://` disabled, https-only URL policy, runtime permission
flow, same-origin navigation guard, device-id preseed, status bridge, offline
shell, file chooser, version metadata and absence of analytics/third-party
runtime dependencies. It does not compile Java or build/run an APK.

## What is verified and what still requires a real device

Verified here: debug and dev-signed release APK compile, package and verify
with `apksigner`; lint has 0 errors; static checks pass; manifest permissions and
SDK/version metadata match; both APKs install and launch on the Android 14
emulator, where an untrusted certificate is refused (screenshot in
`releases/android/emulator-launch-tls-reject.png`).

Still requires physical-device testing:

1. Install on Eric's old tablet and Tim's Android phone; check Android version
   compatibility (minSdk 26), startup, rotation, compact/tablet layouts, font
   scale and dark theme.
2. Install the private LAN CA, verify certificate acceptance and verify an
   untrusted certificate is rejected with a clear error.
3. Test mic/camera permission allow/deny/cancel, Stop release, backgrounding
   audio behavior, conversation-code handoff with desktop/phone/Cardputer,
   model/host indicator accuracy, offline shell/restore, file import picker,
   and absence of cleartext requests (`adb logcat` / network monitor).
4. Confirm the development-signed APK installs alongside/over the debug build
   as expected (different application ids: `com.kayock.pocketcompanion` vs
   `.debug`).

## Source research and licensing / attribution

Original code in this directory was written for Kayock Pocket Companion Ultra
2.1 and is covered by the repository MIT license (`LICENSE`). No third-party
runtime libraries, fonts, images, audio, analytics or paid services are bundled.
The launcher icon is an original vector drawing. The offline shell is original
HTML/CSS/SVG.

Official Android documentation consulted for platform contracts:

- WebView guide and `WebViewClient` / `WebChromeClient` APIs (permissions, file
  chooser, SSL errors, mixed content):
  https://developer.android.com/develop/ui/views/layout/webapps/webview
  and https://developer.android.com/reference/android/webkit/WebViewClient
- Network Security Configuration (cleartext off, trust anchors, user CAs):
  https://developer.android.com/privacy-and-security/security-config
- Android runtime permissions:
  https://developer.android.com/training/permissions/requesting
- Manifest `usesCleartextTraffic` and application security attributes:
  https://developer.android.com/guide/topics/manifest/application-element
- Android Gradle Plugin release notes / compatibility (AGP 8.5 requires
  Gradle 8.7, JDK 17, compileSdk 34):
  https://developer.android.com/build/releases/gradle-plugin
- Android WebView `addJavascriptInterface` security notes (local trusted page
  only; wrapper blocks other origins):
  https://developer.android.com/develop/ui/views/layout/webapps/webview#Binding

Pocket server endpoints reused (existing code; no server changes in this
Android workstream): `/api/health`, `/api/model/status`, `/api/config`,
`/api/devices/register`, PWA conversation-code handoff and settings routes.
