# Android build evidence — Pocket Companion 2.2.0

Date: 2026-12-22 (Station, Linux x86_64). Branch: `feature/v2.2` / tag `v2.2.0`.

## Builds

| Artifact | Size | SHA-256 | Signing |
|---|---|---|---|
| `releases/android/pocket-companion-2.2.0-dev-signed.apk` | 29,641 B | `380586be864ae5d98315d024871cb8f4fe27cb2fa37c3c704776ad949ef99381` | v2; `CN=Pocket Companion Dev, OU=Development, O=Kayock`; cert SHA-256 `bb8a7e8e4d8af34752cf35db0ccd2ad377a30e8e36f3d688e1c2d1a6a2be552c` |
| `releases/android/pocket-companion-2.2.0-debug.apk` | 32,689 B | `0a90dfa4c57e5b257fe78da59235fc07006a701fad7da4e1fa83ec68f01ea002` | v2; Android debug key; app id `com.kayock.pocketcompanion.debug` |

Both APKs report `versionCode=20200`, release `versionName=2.2.0`, debug `2.2.0-debug`, `minSdkVersion 26`, `targetSdkVersion 34`, `compileSdk 34`.

## Toolchain and exact commands

Isolated toolchain outside the repo: `/home/kayock/android-toolchain` (Temurin JDK 17, Android SDK platform 34, build-tools 34.0.0, platform-tools), Gradle 8.7 downloaded by `android/gradlew`. Keystore is outside the repo and its password is not stored in Git.

```bash
cd android
export JAVA_HOME=/home/kayock/android-toolchain/jdk-17.0.21.1+2
export ANDROID_HOME=/home/kayock/android-toolchain/sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
export POCKET_KEYSTORE_FILE=<owner-held dev keystore path>
export POCKET_KEYSTORE_ALIAS=pocketdev
export POCKET_KEYSTORE_PASSWORD=<not stored>
export POCKET_KEY_PASSWORD=<not stored>
./gradlew --no-daemon clean assembleRelease assembleDebug
```

Signing verification:

```bash
apksigner verify --verbose --print-certs releases/android/pocket-companion-2.2.0-dev-signed.apk
apksigner verify --verbose --print-certs releases/android/pocket-companion-2.2.0-debug.apk
# both: Verifies; Verified using v2 scheme: true
```

## Android 14 emulator checks (AVD `pocket_test`, x86_64)

Verified on the emulator:

- Release APK clean install succeeded (`adb install ...` → Success) and launched.
- First run opened **Pocket settings** automatically with the generic placeholder `https://pocket.local:7475` and first-run/TLS/CA guidance. Screenshot: `docs/screenshots/android-2.2-first-run.png`.
- Pressing **Test connection** with the placeholder showed: `Connection failed: Server name not found. Check the host name in the URL and that this device is on the same Wi-Fi/LAN.` Screenshot: `docs/screenshots/android-2.2-connection-error.png`.
- Entering `http://example.com` and testing showed: `Use an https:// URL. Cleartext HTTP and TLS bypasses are not allowed.` Screenshot: `docs/screenshots/android-2.2-invalid-url.png`.
- Entering `https://10.0.0.202:7476` (self-signed preview certificate not trusted by the emulator) and testing showed: `Connection failed: TLS certificate is not trusted by this device... TLS errors are never bypassed.` (text verified via UI dump; no lab address screenshot committed).
- Debug APK in-place upgrade: installed `pocket-companion-2.1.0-rc1-debug.apk`, then `adb install -r pocket-companion-2.2.0-debug.apk` → Success; package reported `versionName=2.2.0-debug`, `versionCode=20200`.
- The 2.1.0-rc1 dev-signed APK used a different test key (`OU=RC1`), so an in-place update from that exact preview APK is rejected by Android signature checking. Users must uninstall the old preview APK first; Pocket server data is unaffected. 2.2.0 uses the generic `OU=Development` key for future in-place updates signed with the same key.

## Not tested on emulator/physical device

- Installing a trusted CA and loading the live HTTPS PWA in the app on a physical phone/tablet.
- Real microphone/camera permissions, capture, Stop release, rotation and file picker on physical hardware.
- Physical Android tablet/phone and iPhone/iPad Safari.

No APK has been installed on Eric's tablet or Tim's device in this release. The APK is signed with a development key and should be treated as a portable development-signed build.
