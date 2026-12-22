# Attribution and source references — Phase 2.1

## Original work

All new faces, games, prompts, icons, CSS and documentation in this candidate
are original procedural/browser code created for Pocket Companion. The
Badgey-inspired Starfleet-badge face is an original procedural design inspired
only by the general idea of an expressive badge; no commercial artwork, audio,
fonts, sprites or protected layouts were copied. It is not affiliated with or
endorsed by any franchise.

The two new arcade games (Memory Cards, Beat Keeper) are original local games
with original drawn shapes and no external assets or audio.

## New runtime/library usage

- **SQLite FTS5** (via Python standard-library `sqlite3`): full-text recall
  table/triggers. SQLite is public domain; FTS5 documentation:
  https://www.sqlite.org/fts5.html
- No new Python packages or JavaScript npm packages were added for 2.1. The
  frontend uses existing browser APIs and existing project modules.
- **Android client** (`android/`): Android framework/WebView only; no
  third-party runtime dependencies (checked by `android/scripts/static_check.py`).
  Build requires the Android SDK/Gradle/JDK externally; none are vendored.

## Evaluated but not shipped

- **MediaPipe Tasks Vision 1.5.0 + Hand Landmarker model** (Apache-2.0,
  Copyright Google LLC): bundled locally as an **opt-in, off-by-default**
  prototype in `web/vendor/mediapipe/` (`vision_bundle.mjs`, wasm runtime,
  `hand_landmarker.task` float16 v1, `LICENSE`, `NOTICE`, `VERSION.json` with
  SHA-256 pins). Exact upstream URLs, tarball/model hashes and prompt-snippet
  integration notes are in `docs/GESTURES_2.1.md`. The existing contour detector
  remains the default. No runtime CDN or download is used.
- **Audio streaming/wake-word libraries:** none selected or bundled; decision
  and blockers are documented in `MEDIA_AND_AUDIO_EVALUATION.md`.

## Cardputer ADV firmware

Firmware source is in `firmware/cardputer-adv/` (copied from
`~/Projects/pocket-samwise-adv-fw/`). Its own `docs/FIRMWARE-2.1.md` records:

- Project code, UI/game/reference content: original for Pocket Samwise; no
  copied commercial artwork/audio or external model assets.
- Build-time libraries from existing `platformio.ini`: M5Cardputer 1.1.1
  (MIT; includes Adafruit TCA8418 driver, BSD-3-Clause), M5Unified 0.3.1 (MIT),
  M5GFX (MIT), IRremote 4.7.1 (MIT transitive dependency, not directly used),
  Arduino-ESP32 core 2.0.16 (Espressif framework components under their
  respective LGPL-2.1/BSD/GPL licences as shipped). Links:
  https://github.com/m5stack/M5Cardputer, https://github.com/m5stack/M5Unified,
  https://github.com/m5stack/M5GFX.
- Hardware/API references: official M5Stack Cardputer ADV documentation and
  M5Stack examples (pin map, display, ES8311 audio, BMI270 IMU, microSD, IR
  emitter). Verification status and physical checks are listed in
  `firmware/cardputer-adv/docs/HARDWARE-CHECKLIST.md` and `TARGET.md`.

## Research references for memory design

- SQLite FTS5 bm25 ranking and external-content/triggers (above).
- SM-2-style spaced repetition simplification (SM2-lite) implemented in
  `server/companion.py` and `web/js/life-tools.js`; no external deck content
  bundled. User-created decks stay local/user-owned.

## Secrets / privacy

No credentials, tokens, private memory, captured images or user data are
included in this deliverable. Preview secrets live outside the repository.
Synthetic data was used for tests, benchmarks, and UI checks.
