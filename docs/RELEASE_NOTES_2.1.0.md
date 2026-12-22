# Pocket Companion Ultra v2.1.0 — release notes

Date: 2026-12-22. Production server: `https://10.0.0.202:7475/` (HTTP
`http://10.0.0.202:7474/`). Repository: https://github.com/kayock/Kayock-Pocket-Companion.
Release tag: `v2.1.0`. Default model: Portable Bryce ALS Q4_K_M
(`als-bryce-q4km`, `http://10.0.0.45:11435`), remote-only with no Station
inference and no silent fallback.

The release candidate `v2.1.0-rc1` (`0c58fc381b4428ca57e830c58c3843a036adff1f`)
was verified on preview `:7476` and confirmed working by Eric before production
promotion. The production cutover record is kept in
`docs/RELEASE_ROLLBACK_2.1.md`; final verification evidence is in
`docs/PHASE_2.1_RESULTS.md` and `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`.

## Highlights

- **Memory and continuity:** two-stage FTS5 recall (18/18 hit@5, MRR 0.972,
  profile isolation 0 failures), optional remote-only semantic recall using
  Portable `nomic-embed-text:v1.5` (9/10 vs 3/10 FTS on paraphrased queries),
  conversation digests, fact TTL/corrections/deletions, Continuity Butler,
  Teach Me, memory proposals/conflicts and profile isolation.
- **Vision:** real Portable-worker Compare Observations with neutral per-image
  prompts, uncertainty, transient frames and explicit Stop/cancel with worker
  reap. Vision Lab adds Workbench Detective, I-Spy, visual scavenger hunt and
  Screen pair-reader with explicit sharing and risk flags.
- **Gestures:** bundled offline Apache-2.0 MediaPipe Tasks Vision 1.5.0 and Hand
  Landmarker assets; opt-in landmark detector with 5-sample calibration and
  action mapping. Contour stays the default.
- **Voice:** bounded one-sentence TTS prefetch (synthetic 844 ms → 573 ms),
  microphone device recovery, explicit per-device echo calibration, bounded
  streaming STT and double opt-in experimental wake scout (off by default).
- **Life tools and play:** briefing 2.0, routines, timers, task walkthroughs,
  offline notes/timers/calculator/unit conversion, flashcards, accessibility
  controls, Badgey-inspired eighth face/emotion engine and ten arcade games
  (including Memory Cards and Beat Keeper).
- **Multi-device:** server-authoritative co-op game rooms (`story_chain`,
  `trivia`, `rhythm`) with turn ownership, single active speaker, version
  conflict, idempotent offline replay and profile isolation; conversation
  handoff codes across browser, Android and Cardputer.
- **Offline PWA and Bridge:** updated service-worker shell cache, preserved
  Samwise Bridge pairing/transcript/speak/stop approval flow, existing faces,
  voices, camera privacy and lab approvals.
- **Clients:** development-signed Android APK and compile-only Cardputer ADV
  firmware (not flashed).

## Verified checks (RC evidence; cutover record in RELEASE_ROLLBACK_2.1.md)

- `pytest -q`: **183 passed**; Node JS suites: **7/7 pass**.
- Android static checks: **30/30**; debug + dev-signed release APKs built and
  v2 signature verified; earlier Android 14 emulator launch correctly refused an
  untrusted certificate. No physical Android device test.
- Cardputer host mock tests: **246 passed, 0 failed**; compile-only binary built.
  Not flashed or run on hardware.
- Database migration rehearsal on a read-only production snapshot: exit 0;
  existing 9 table counts unchanged, 26 additive tables added, idempotent second
  run, rollback restored original tables.
- Live Portable vision compare (synthetic PNGs): correct blue-square detection,
  HTTP 200, 35.7 s, no saved frames; explicit cancel returned HTTP 499 in <2 s
  with worker reaped.
- Preview 12 s soak: 91 requests, 0 errors, p50 6.61 ms, p95 29.58 ms.
- Migration rehearsal and rollback scripts are documented in
  `docs/RELEASE_ROLLBACK_2.1.md`.

## Release assets and checksums

| Asset | Size | SHA-256 |
|---|---|---|
| `pocket-companion-2.1.0-rc1-dev-signed.apk` (Android, **development-signed**) | 27,921 B | `8d4c153d38aab1e2c0b41988e248e8285839ac9392d3ceaf18fd3f96afdd5c08` |
| `pocket-companion-2.1.0-rc1-debug.apk` (Android debug, second app id) | 30,853 B | `815e75c9bc3b87ee6df4d54f498628e27d95f10987f7eb32d711b63d4dc832d3` |
| `pocket-samwise-cardputer-adv.bin` (Cardputer ADV, **compile-only, not flashed**) | 1,221,824 B | `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e` |

The APK files keep the RC1 filename because they were built from the RC commit;
the code is the v2.1.0 release code. The Android APKs use a development signing
key kept outside Git. Build a long-term APK with an owner-held key.

## Setup, installation and rollback docs

- Install/setup: `docs/INSTALL.md`, `README.md`, `config.example.yaml`
- Android: `docs/ANDROID_INSTALL_2.1.md`, `docs/ANDROID_2.1.md`,
  `docs/ANDROID_BUILD_EVIDENCE.md`
- Cardputer ADV: `docs/CARDPUTER_FIRST_BOOT_2.1.md`,
  `firmware/cardputer-adv/README.md`, `firmware/cardputer-adv/docs/STOCK-RESTORE.md`
- Migration and rollback: `docs/RELEASE_ROLLBACK_2.1.md`,
  `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`
- Benchmarks: `docs/BENCHMARKS_2.1.md`, `docs/GESTURES_2.1.md`,
  `docs/VOICE_2.1.md`

## Known limitations and remaining physical checks

1. **Production cutover verification** is recorded in
   `docs/RELEASE_ROLLBACK_2.1.md`; this file summarizes the RC evidence.
2. **Android:** no physical tablet/phone run. CA trust, live PWA load, mic/camera,
   rotation, handoff, co-op, offline shell and old-tablet layout need device checks.
   The APK is development-signed and requires Android 8.0+.
3. **Cardputer ADV:** never flashed or tested on hardware. Heap high-water, TLS CA
   handshake, PTT/TTS timing, display/keyboard, microSD/128 GB, BMI270 and battery
   need device checks. HTTP remains synchronous inside the turn gate (UI can pause
   during a request).
4. **Vision/gestures/voice:** camera/screen gameplay, real lighting/skin tones and
   physical echo/latency/wake tests were not done; landmark gestures stay opt-in
   and voice timing numbers are synthetic.
5. **Semantic recall:** optional and remote-only; adds about 47 ms p50 per query
   when enabled and needs the Portable embedding worker reachable.
6. **No physical hardware was flashed, and no machine was rebooted.** Use
   `docs/PHYSICAL_TEST_CHECKLIST_2.1.md` for the combined physical pass.

## Rollback

Keep the pre-deploy backup created by `scripts/deploy_looi_ultra.sh` (path
recorded in `~/Kayock-Pocket-Companion/.kpc-last-backup`). Code-only rollback
keeps post-deploy messages/settings:

```bash
cd ~/Kayock-Pocket-Companion-ultra
./scripts/rollback_looi_ultra.sh <backup-dir>
```

Disaster restore of DB/config/env/certs uses `KPC_RESTORE_DATA=1` and restores
the pre-migration snapshot. v2.0.1 code ignores the additive 2.1 tables. See
`docs/RELEASE_ROLLBACK_2.1.md` for exact commands and checks.
