# Android build evidence — Pocket Companion Ultra 2.1.0-dev1

Date: 2026-12-22 (Station, Linux x86_64). Branch: `feature/v2.1`.

## Isolated toolchain used (outside the repository)

Installed under `/home/kayock/android-toolchain` without sudo:

- Temurin JDK 17: `jdk-17.0.21.1+2` (Eclipse Adoptium API latest 17 tarball)
- Android SDK command line tools: `commandlinetools-linux-11076708_latest.zip`
- Android SDK packages: `platform-tools`, `platforms;android-34`, `build-tools;34.0.0`
- Gradle 8.7 downloaded by `android/gradlew` into `android/.gradle-dist/`
  (ignored by Git)
- Development signing key: `/home/kayock/android-toolchain/dev-keystore.jks`
  (alias `pocketdev`, outside the repo, password not recorded in Git). This is a
  development-only key. Build release APKs for real use with an owner-held key.

## Exact commands

```bash
export JAVA_HOME=/home/kayock/android-toolchain/jdk-17.0.21.1+2
export ANDROID_HOME=/home/kayock/android-toolchain/sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
cd ~/Kayock-Pocket-Companion-ultra/android

# Debug APK (auto-signed with the standard Android debug key)
./gradlew --no-daemon assembleDebug

# Release APK signed with an environment-supplied dev keystore
export POCKET_KEYSTORE_FILE=/home/kayock/android-toolchain/dev-keystore.jks
export POCKET_KEYSTORE_ALIAS=pocketdev
export POCKET_KEYSTORE_PASSWORD=...   # not stored in Git
export POCKET_KEY_PASSWORD=...
./gradlew --no-daemon assembleRelease lintDebug

python3 scripts/static_check.py
```

Without the `POCKET_KEYSTORE_*` variables, `assembleRelease` produces an
unsigned APK. No keystore or password is stored in the repository; the
`android/.gitignore` excludes `.gradle/`, `.gradle-dist/`, `app/build/`,
`local.properties`, `*.jks` and `*.keystore`.

## Results

| Check | Result |
| --- | --- |
| `assembleDebug` | BUILD SUCCESSFUL |
| `assembleRelease` (dev-signed) | BUILD SUCCESSFUL |
| `lintDebug` | 0 errors, 24 warnings |
| `scripts/static_check.py` | 30/30 pass (see below) |
| `apksigner verify` debug APK | Verifies, APK Signature Scheme v2 |
| `apksigner verify` dev-signed release APK | Verifies, APK Signature Scheme v2, 1 signer |
| `aapt dump badging` | `com.kayock.pocketcompanion`, versionCode 20100, versionName `2.1.0-dev1`, minSdk 26, targetSdk/compileSdk 34 |
| Manifest permissions | INTERNET, ACCESS_NETWORK_STATE, RECORD_AUDIO, CAMERA, MODIFY_AUDIO_SETTINGS, WAKE_LOCK only |

Artifacts copied to `releases/android/`:

- `pocket-companion-2.1.0-dev1-debug.apk` — 30,857 bytes, SHA-256
  `1c31f6800e0eb9a93a8d3d6f93213826029cbaff2b4f255fa889b67c89091f52`
- `pocket-companion-2.1.0-dev1-dev-signed.apk` — 27,925 bytes, SHA-256
  `e455b66275f5511cc683ca556930133a0b1a072c77834b5845dc7b1af2678615`

The debug APK uses application id `com.kayock.pocketcompanion.debug`; the
release dev-signed APK uses `com.kayock.pocketcompanion`.

## Emulator smoke test (Android 14 x86_64, headless)

The SDK emulator and `system-images;android-34;google_apis;x86_64` were
installed under the isolated SDK. An AVD `pocket_test` (Pixel 5, 1080x2340,
Android 14) was booted headless with `-no-window -no-audio -gpu
swiftshader_indirect -no-snapshot` (KVM available).

```bash
adb install -r releases/android/pocket-companion-2.1.0-dev1-dev-signed.apk
adb shell am start -n com.kayock.pocketcompanion/.MainActivity
adb logcat -s PocketCompanion
adb install -r releases/android/pocket-companion-2.1.0-dev1-debug.apk
```

Observed on the emulator:

- Both APKs install successfully (`Success`); package list shows
  `com.kayock.pocketcompanion` and `com.kayock.pocketcompanion.debug`.
- `MainActivity` starts and is the top resumed activity; process alive.
- Status strip and SETTINGS button render (screenshot:
  `releases/android/emulator-launch-tls-reject.png`).
- Logcat: `PocketCompanion: TLS certificate error; refusing connection:
  https://10.0.0.202:7475/` — the self-signed preview/production leaf was not
  trusted by the emulator and the app correctly refused it, showing
  `Pocket · offline or TLS not trusted`. This confirms TLS is not bypassed.
- Not tested on emulator: installing the private LAN CA and loading the live
  PWA, mic/camera permission flows, file picker, rotation, physical keyboard.

## Build-only vs runtime-tested

APKs build, sign, install and launch on the Android 14 emulator. No APK has
been installed on Eric's tablet, Tim's Android device, or any physical device
yet. Live LAN PWA loading, CA trust, permissions and physical audio/video need
physical-device testing. Lint warnings are non-blocking
(deprecation/accessibility/target API notes).

## Device install quick commands

```bash
adb devices
adb install -r releases/android/pocket-companion-2.1.0-dev1-dev-signed.apk
adb logcat -s PocketCompanion
```

See `docs/ANDROID_2.1.md` for LAN server setup, TLS trust, permissions, and
the physical-test checklist.
