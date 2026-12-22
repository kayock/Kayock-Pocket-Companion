# Android client (Pocket Companion Ultra 2.1)

Status: **buildable project prepared; not compiled in this environment.**
Toolchain check on the development machine found no `java`, `javac`, `gradle`,
`adb`, `sdkmanager`, or Android SDK directory. No APK was produced here. The
project is a complete Android Studio/Gradle project with a static sanity check
that was run and passed (see `android/README.md`).

## Scope and design

The Android client is a thin WebView wrapper around the existing Pocket PWA.
It does not copy server logic or create a second database:

- The PWA loaded inside the WebView talks to the single authoritative Pocket
  HTTPS app (`https://<STATION_LAN>:7475` by default example
  `https://10.0.0.202:7475`). Profiles, conversation codes/handoff, reminders,
  memory, settings and Bridge stay on the server.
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

## TLS and permissions (never bypassed)

- `AndroidManifest.xml` sets `android:usesCleartextTraffic="false"` and
  `android:networkSecurityConfig="@xml/network_security_config"`.
- `network_security_config.xml` sets `cleartextTrafficPermitted="false"` and
  trusts the system CA store plus user-installed CA certificates. This supports
  an owner-managed private LAN CA without bypassing TLS. No raw certificates,
  no certificate pinning overrides, and no `debug-overrides` are bundled.
- `MainActivity.onReceivedSslError` always calls `handler.cancel()` and shows a
  TLS error status; it never calls `proceed()`.
- URL validation (`PocketConfig.normalizeHttpsUrl`) accepts only `https://`
  base URLs with a host, no userinfo, and no query/fragment. The WebView blocks
  navigation to non-Pocket origins and disables mixed content and `file://`.
- Runtime permissions are requested only from `WebChromeClient` permission
  requests for the configured Pocket HTTPS origin: audio capture maps to
  `RECORD_AUDIO`, video capture maps to `CAMERA`. Denials are passed back to
  the page; no broad storage/location/contacts permissions are requested.
- TLS trust setup for users: install the private LAN CA under Android
  **Settings → Security → Encryption & credentials → Install a certificate →
  CA certificate**, then use the HTTPS base URL. Android 7+ apps normally
  ignore user CAs, but this project's network security config explicitly opts
  in so the owner can trust their private LAN CA. The Station certificate must
  validate against that CA; a bare untrusted self-signed leaf will be rejected.

## Layout, accessibility, compact devices

- `activity_main.xml` uses a responsive vertical LinearLayout with a compact
  wrap-friendly status strip and a weight-1 WebView. `activity_settings.xml`
  is a fill-viewport ScrollView with large touch targets.
- `minSdk 26`, `compileSdk/targetSdk 34`; orientation changes are handled with
  `configChanges` plus saved WebView state, so portrait/landscape does not lose
  the active page. `windowSoftInputMode="adjustResize"` supports text input;
  `supportsRtl=true`.
- The PWA's existing mobile/compact CSS, safe-area handling, large-text
  settings and captions run inside the WebView; the wrapper adds no fixed-size
  layout that would break older Android tablets or compact phones.
- Settings screen has labelled fields, status region, Cancel/Save, and a
  network test. No credential fields are stored by the wrapper.

## Android build and test instructions (reproducible)

Requirements: JDK 17, Android SDK Platform 34, Build-Tools 34.0.0,
platform-tools; Gradle 8.7 and Android Gradle Plugin 8.5.2 (AGP is declared in
`build.gradle.kts`). Network access is needed on the build machine to fetch
Gradle/AGP from official repositories.

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/Android/Sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
cd android
chmod +x gradlew
./gradlew clean assembleDebug lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`./gradlew` runs a system Gradle when present; otherwise it downloads Gradle
8.7 into `android/.gradle-dist/` and runs it. Android Studio can also open
`android/` directly. A standard `gradle/wrapper/gradle-wrapper.jar` is not
committed (it is a binary wrapper artifact and no Gradle was installed here);
run `gradle wrapper --gradle-version 8.7` once locally if you want the classic
wrapper jar.

Static checks runnable without SDK/JDK (run in this environment):

```bash
python3 android/scripts/static_check.py
```

The script verifies XML parsing, required files, minimal manifest permissions,
cleartext disabled, system+user trust anchors, no SSL bypass, mixed content
never allowed, `file://` disabled, https-only URL policy, runtime permission
flow, same-origin navigation guard, device-id preseed, status bridge, offline
shell, file chooser, version metadata and absence of analytics/third-party
runtime dependencies. It does not compile Java or build/run an APK.

## What still requires a build machine and real device

1. Compile the project (`./gradlew assembleDebug`) and fix any Java/AGP/lint
   findings; this could not be checked without the toolchain.
2. Build release APK with your own signing config; never commit keystores or
   passwords.
3. Install the private LAN CA, verify certificate acceptance and verify an
   untrusted certificate is rejected with a clear error.
4. Test mic/camera permission allow/deny/cancel, Stop release, backgrounding
   audio behavior, conversation-code handoff with desktop/phone/Cardputer,
   model/host indicator accuracy, offline shell/restore, file import picker,
   rotation, compact phone/tablet layouts, and absence of cleartext requests
   (Android Studio network monitor or `adb logcat`).

No physical Android device or emulator was available here; no APK, runtime or
TLS behavior is claimed as physically verified.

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
