# Phase 2.1 results — Pocket Companion Ultra v2.1.0

Date: 2026-12-22. Branch: `feature/v2.1` (continued from `v2.1.0-dev1` @
`3b7ecf89`; RC commit `0c58fc381b4428ca57e830c58c3843a036adff1f`, tag
`v2.1.0-rc1`). Release tag: `v2.1.0`.

This document records the **2.1.0 verification evidence**, collected on the
release-candidate build and carried into the v2.1.0 release. The production
cutover record (backup, deploy, smoke checks and rollback validation) is kept in
`docs/RELEASE_ROLLBACK_2.1.md`. No hardware was flashed, no paid calls were made,
no Station inference was used, and no secrets or captured images were committed.
The preview `:7476` and production `:7475` both run the v2.1.0 code after
promotion; production keeps its own config, certificates, data and Bridge
credentials.

## 1. Vision

### Live end-to-end Compare Observations (real Portable worker)
Tested through preview `POST /api/vision/compare` against the real Portable
Qwen3-VL-8B + tesseract worker over the existing SSH transport with synthetic
320×240 PNGs:

- Snapshot A: red square + black horizontal bar on white.
- Snapshot B: red square + **blue square** + black horizontal bar.

Observed response (HTTP 200):

```json
{"ok": true, "uncertain": true, "total_ms": 35663,
 "changes": [
   "Reported only for the second snapshot: against, bar, blue, colored, side, sit, squares.",
   "Reported only for the first snapshot: centered, line, objects, plain, positioned, square, text."
 ],
 "first":  {"answer": "A solid red square is positioned above a horizontal black line, both centered on a plain white background. No text or other objects are visible.", "total_ms": 19045},
 "second": {"answer": "Two solid-colored squares, red on the left and blue on the right, sit side-by-side above a black horizontal bar against a white background.", "total_ms": 16617},
 "images_saved": false, "frame_retained": false, "context_saved": false}
```

- **Changes:** the blue square is correctly reported as new in B.
- **Uncertainty:** `uncertain: true` is always set; the answer states it is
  based on two still images.
- **Timing:** 35.7 s total for two frames (19.0 s + 16.6 s); worker reported
  prompt ~10.5 s / predict ~5.5 s for the second frame. Cache is bypassed for
  explicit compare? No — result cache still applies per image/question; use
  `!fresh` to force a new analysis.
- **Transient cleanup:** preview data dir contains only the SQLite DB/backups
  and config files — no captured images; `images_saved=false`,
  `frame_retained=false`, `save_context=false` stored nothing; context was not
  saved unless explicitly requested.
- **Prompt fix:** each image is now described with a neutral per-image prompt
  (previously the two-frame “what changed” question was sent to a single frame
  and produced “identical” answers); comparison stopwords/boilerplate are
  filtered from the change list.
- **Cancellation:** `POST /api/vision/compare` with header
  `X-KPC-Request-Id: <key>` can be stopped by
  `POST /api/vision/cancel?key=<key>` (the Life Compare and Screen pair-reader
  buttons do this). Measured: HTTP 499 with
  `"cancelled by Stop request; vision compare worker reaped"`, preview
  `active_jobs` returned to `0` within 2 s, and no Portable
  `pocket-vision-worker.py` process remained. The server also polls for client
  disconnect and cancels/reaps; explicit Stop is the verified path.

### New Vision Lab features (Life → Vision Lab)
- **Workbench Detective:** target selection + one explicit camera snapshot per
  check; verdict (yes/no/unsure) with uncertainty text and local round score.
- **I-Spy:** random clue (blue object, round object, text, cable, tool, plant,
  metallic, soft), snapshot answer and clue replacement.
- **Visual scavenger hunt:** six-item checklist, one item checked per snapshot,
  persistent local progress and reset.
- **Screen pair-reader:** explicit `getDisplayMedia` share button for dialog A
  and dialog B, `mode=screen` compare, button/text reading, risk-wording flags
  (password/allow/delete/install/run/trust/etc.), and multiple Stop paths:
  Stop button (`pairReaderStop`, `visionLabStop`) releases tracks and clears
  frames; closing the panel, hiding the tab, or `pagehide` also stops streams;
  Stop also sends `/api/vision/cancel` for an in-flight compare.

All snapshots use `/api/vision/analyze` with `no_save=true`, are bounded to
1024 px JPEG, and send nothing unless the user presses Capture/Share.

**Verified:** Vision Lab and Access/Devices panels render in headless Chromium
at 390×844 and 820×1180 with 11 tabs, no horizontal overflow, and no page or
console errors. **Not verified on real camera/screen hardware:** live
Detective/I-Spy/hunt verdicts and the pair-reader navigate flow were not
exercised with a physical camera or captured screen; only the panel rendering,
the real compare API path, and explicit-share/Stop logic were exercised.
`docs/MEDIA_AND_AUDIO_EVALUATION.md` remains the record for why the earlier
“pair-reader navigate” dialog-driving automation is not claimed.

## 2. Gestures — local landmarks, calibration, mapping

- Bundled verified Apache-2.0 MediaPipe Tasks Vision `1.5.0` WASM +
  `hand_landmarker.task` (float16 v1) offline in `web/vendor/mediapipe/` with
  SHA-256 pins in `docs/GESTURES_2.1.md`; no runtime CDN or download.
- `web/js/gesture-landmark.js`: explicit opt-in `load()`, local `detect()`,
  built-in + custom calibrated gestures, `kpc.gesture.*` calibration/mapping
  storage, allowlisted action mapping, ambiguity rejection.
- **Contour detector stays the default.** `GestureController` now accepts an
  optional `classify` callback; app wiring uses landmark readings only when the
  user selected landmark mode, enabled it, and the model is loaded; failures
  fall back to contour.
- Life → Access has detector select, “Load landmark model (opt-in)”, 5-sample
  calibration, action mapping, and remove-custom-gesture controls.
- Benchmarks (headless Chromium, synthetic — `docs/GESTURES_2.1.md`):
  model load 333–569 ms, +4.8 MB heap; inference p50 50–60 ms (max 80 ms) on
  640×480 synthetic frames; 0 hand detections on blank/noise/skin-blob shapes;
  90/90 correct on transformed built-in landmark fixtures; random non-hand point
  sets 2/30 fired after a geometry guard (was 6/30); contour p50 0.1–0.2 ms,
  0/20 noise false positives. Not measured: real camera accuracy, skin
  tones/lighting/gloves, phone CPU/battery, Safari/WebGL.

## 3. Voice / audio

Shipped in `web/js/voice.js` + `web/js/voice-enhance.js` and wired into
`app.js`, `ultra.js`, `index.html`, `sw.js` and Life → Access:

- **Bounded TTS prefetch:** one-sentence lookahead (2 MiB bound), cancellable
  on clear/Stop/barge-in, no overlap and no extra requests.
- **Microphone device recovery:** `devicechange` watcher without holding a mic
  stream while idle; saved device id (`kpc.voice.micDevice`); active hands-free
  reopens on the default device after unplug/removal; PTT/hands-free start
  falls back when a saved device is stale; Stop releases tracks.
- **Echo calibration:** explicit Life → Access button samples ambient RMS for
  ~1.5 s, computes bounded VAD/barge/echo-mute thresholds, stores per device,
  applies to speech echo-mute window; clear restores safe defaults.
- **Streaming STT bounds:** `HandsFreeSession` utterance/partial bounds,
  single in-flight partial/final, session-id cancellation on Stop; reusable
  `StreamSttScheduler` for other surfaces.
- **Opt-in experimental wake word:** double opt-in (`optIn: true` +
  `setEnabled(true)`), off by default, uses browser `SpeechRecognition` locally
  for phrase matching, labels status experimental, defers to other capture
  owners, bounded restarts, releases mic on Stop/tab hide; unsupported browsers
  report honestly.
- **Synthetic benchmark** (`docs/VOICE_2.1.md`): mocked 4 sentences at 90 ms
  TTS + 120 ms playback: 844 ms serial vs 573 ms lookahead (32% less total),
  max inter-sentence gap 90 ms → 0 ms, same 4 TTS requests.
- Existing PTT, hands-free, Stop, quiet/text modes, wake gate and all voice
  tests are preserved (`tests/js_voice_controls.test.js`,
  `tests/js_voice_enhance.test.js`, pytest voice tests).
- **Not claimed:** real-device latency, echo-loop/barge accuracy, wake-word
  false-accept rate, or mic-recovery on actual unplug hardware. The optional
  wake scout depends on browser SpeechRecognition (often browser-cloud-backed)
  and stays experimental/off by default.

## 4. Memory — better FTS5 and semantic recall

- **FTS5 retrieval improved:** two-stage retrieval (all-token AND query first,
  then broader OR candidates re-ranked by rarity-weighted term coverage, exact
  numeric token bonus, phrase bonus). Synthetic benchmark:
  **18/18 hit@5, MRR 0.972** (was 15/18, MRR 0.833). The two previously
  “missed” label targets actually belonged to the `other` profile and are now
  reported as profile-isolation probes (2 probes, 0 failures) plus two valid
  replacement queries — profile isolation was never weakened to raise the
  score. Warm latency 4.6 ms p50 / 5.1 ms p95 (two-stage scan adds ~3 ms over
  the single OR query, still under 8 ms p95). Prompt block bounded 605 chars vs
  10,978 chars of all facts.
- **Optional semantic recall implemented and evaluated** using the existing
  remote Portable embedding worker (`nomic-embed-text:v1.5` via Ollama at
  `http://10.0.0.45:11434`), with explicit config
  `providers.embeddings.enabled/base_url/model`. Local vectors are stored in
  `memory_embeddings`; triggers delete vectors on fact/message update/delete and
  changed rows are re-embedded lazily. Localhost/loopback/Station endpoints are
  rejected. Disabled config returns exact FTS5 behavior with no network calls.
- **Measured real-worker benchmark**
  (`scripts/benchmark_semantic_2_1.py`): 10 synthetic facts indexed in 368 ms;
  10 paraphrased queries with little lexical overlap: **semantic 9/10 hit@5 vs
  FTS 3/10**, semantic query p50 47.2 ms / p95 60.2 ms (includes remote embed
  request). One semantic miss was the “electronics thermometer” paraphrase
  returning the solar meter instead of the greenhouse sensor cable.
- **Preview:** embeddings are explicitly enabled in the preview config (backup
  at `…/preview/data/config.yaml.bak-rc1`), `/api/companion/status` shows
  `semantic_recall.enabled: true`; `/api/memory/embeddings/reindex` embedded 32
  preview records in 2.8 s and hybrid recall returned both FTS and semantic
  hits. Production config is untouched. Memory-off still suppresses recall.
- Corrections, deletions, conflicts, continuity propagation, profile isolation
  and long-session digest/context tests pass in the existing 2.1 suite plus new
  RC tests.

## 5. Android — buildable, signed development APKs

- Isolated toolchain installed outside the repo at `/home/kayock/android-toolchain`
  (Temurin JDK 17, Android SDK platform-tools + android-34 + build-tools 34.0.0,
  emulator + Android 14 x86_64 image, Gradle 8.7 via `android/gradlew`).
- Reworked release signing to read `POCKET_KEYSTORE_FILE/ALIAS/PASSWORD` and
  `POCKET_KEY_PASSWORD`; no keystore/password committed.
- **RC1 artifacts** (`versionCode 20100`, `versionName 2.1.0-rc1`, package
  `com.kayock.pocketcompanion`, minSdk 26, targetSdk 34):
  - `releases/android/pocket-companion-2.1.0-rc1-dev-signed.apk` — 27,921 B,
    SHA-256 `8d4c153d38aab1e2c0b41988e248e8285839ac9392d3ceaf18fd3f96afdd5c08`,
    APK Signature Scheme v2 verified; signed with a development key generated
    outside the repo (use the owner’s own key for real distribution).
  - `releases/android/pocket-companion-2.1.0-rc1-debug.apk` — 30,853 B, SHA-256
    `815e75c9bc3b87ee6df4d54f498628e27d95f10987f7eb32d711b63d4dc832d3`.
- Build/lint: `assembleDebug`, `assembleRelease`, `lintDebug` successful (0
  errors, 24 warnings in the earlier run); static checks 30/30 pass.
- Emulator: the same app code (dev1 banner at the time) installed and launched
  on an Android 14 emulator; it correctly refused the untrusted self-signed
  Station certificate and displayed `Pocket · offline or TLS not trusted`.
  Not yet exercised: trusting the private LAN CA and loading the live preview/
  production PWA, mic/camera permission flows, file picker, rotation, physical
  tablet/phone. Detailed LAN/TLS/mic/camera install steps are in
  `docs/ANDROID_2.1.md` and `docs/ANDROID_BUILD_EVIDENCE.md`.

## 6. Cardputer ADV firmware

Work continued in `~/Projects/pocket-samwise-adv-fw` and mirrored to
`firmware/cardputer-adv/`:

- Added bounded reconnect backoff (2 s → 60 s capped), a single in-flight turn
  gate with timeout/cancel/complete, Esc cancel/stop, audio capture/playback
  budgets, incremental reply-row redraw with ≥33 ms frame pacing, safe microSD
  mount/size/full fallback and path/write/read guards with RAM fallback,
  keyboard help/scrolling/word-delete shortcuts, and offline reference entries
  (`recovery`, `storage`, `keys`).
- Host mock tests: **246 passed, 0 failed** (was 176).
- Compile-only rebuild succeeded: binary
  `firmware/cardputer-adv/artifacts/pocket-samwise-cardputer-adv.bin`,
  1,221,824 bytes, SHA-256
  `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e`;
  static RAM 191,176 / 327,680 B (58.3%), flash 1,221,461 / 3,342,336 B
  (36.5%). Host simulator artifact and recovery/first-boot checklist are in
  `firmware/cardputer-adv/artifacts/` and `docs/HARDWARE-CHECKLIST.md`.
- **Honest limit:** HTTP requests still run synchronously inside the single
  bounded turn gate, so the UI can still pause during a network call. True
  async streaming needs hardware timing. No flash, boot, display, keyboard,
  audio, microSD/128 GB, BMI270 or TLS CA test was possible without the device.

## 7. Multi-device, co-op games, polish

- New server-authoritative **co-op game rooms** (`coop_rooms`,
  `coop_members`, `coop_actions`, APIs under `/api/coop/rooms`): games
  `story_chain`, `trivia`, `rhythm`; create/join/read/action; round-robin turn
  ownership; shared/per-member scores; host/active-speaker controls;
  **voice contributions require the single active-speaker lease** (second
  speaker or non-owner rejected); optimistic version conflicts return 409;
  idempotent replay via `idempotency_key`; profile isolation.
- Life → Devices has a **Co-op game rooms** card with create/join, prompt/line
  entry, pass turn, score, finish/reset, Sync now, and an offline action queue
  (`kpc.coop.queue.v1`) that replays with the same idempotency key once.
- Tested with three simulated devices (`desktop`, `phone`, `tablet`):
  turn order, out-of-turn rejection, single-speaker conflict (409), offline
  idempotent replay (no duplicate contribution), stale version (409), host-only
  reset, finish blocking play, profile isolation, unknown game/action reject.
- Existing handoff codes, presence lease, offline notes queue, arcade games
  (8 old + Memory Cards + Beat Keeper), Badgey theme/emotion engine, Life
  tools and accessibility controls are retained. Phone 390×844 and tablet
  820×1180 layouts render with no horizontal overflow or console errors.
  Real multi-device LAN play, real Co-op turn timing and screen-reader hardware
  passes remain physical tests.

## Verification summary

| Check | Result |
| --- | --- |
| `pytest -q` | **183 passed** (177 prior + 6 new RC tests) |
| Node JS suites | 7/7 pass (`js_arcade`, `js_face_eyes_only`, `js_gesture_expressions`, `js_voice_controls`, `js_companion_2_1`, `js_gesture_landmark`, `js_voice_enhance`) |
| FTS5 benchmark | 18/18 hit@5, MRR 0.972, isolation 0 failures |
| Semantic benchmark | 9/10 vs 3/10 FTS on paraphrases (real Portable nomic worker) |
| Soak 12 s preview vs production | preview 91 req / 0 errors p50 6.61 ms p95 29.58 ms (max 804.8 ms first burst); production 96 req / 0 errors p50 11.98 ms p95 15.95 ms |
| Migration/rollback rehearsal (read-only production snapshot) | exit 0; 26 new tables, existing 9 table counts unchanged, FTS 177 rows, idempotent second run, rollback restores original 9 tables |
| Android | 30/30 static, gradle debug+release success, v2 signature verified, emulator launch verified previously; no physical device |
| Cardputer firmware | 246/246 host mock tests, compile-only rebuild; not flashed |
| Preview (RC) | `2.0.1` + `candidate_version: 2.1.0-rc1`, 20 features, semantic enabled (explicit preview config); production remained `2.0.1` during RC testing |
| Headless UI | 11 Life tabs, Vision Lab / Access / Co-op render at 390×844 and 820×1180, 0 page/console errors |

Repro commands:

```bash
cd ~/Kayock-Pocket-Companion-ultra
PY=~/Kayock-Pocket-Companion/.venv/bin/python
$PY -m pytest -q
for f in tests/js_*.test.js; do node "$f"; done
$PY scripts/benchmark_2_1.py
$PY scripts/benchmark_semantic_2_1.py --base-url http://10.0.0.45:11434 --model nomic-embed-text:v1.5
$PY scripts/soak_2_1.py --duration 12 --rate 8 --insecure
$PY scripts/rehearse_migration_2_1.py
python3 android/scripts/static_check.py
(cd ~/Projects/pocket-samwise-adv-fw && ./scripts/run-mock-tests.sh)
```

## Remaining limitations / not claimed

1. Verification above was collected on the RC commit in preview and isolated
   rehearsals. Production cutover checks and backup/rollback records are in
   `docs/RELEASE_ROLLBACK_2.1.md`. Physical items below remain open.
2. Vision Lab camera/screen gameplay and pair-reader were not exercised on
   physical camera/screen hardware; the live compare API path was exercised
   against the real Portable worker only with synthetic PNGs.
3. Gesture landmarks were not tested with a real camera/lighting/skin-tone set
   or on mobile CPUs; contour remains the default.
4. Voice numbers are synthetic Node timings; no physical echo/wake/latency
   measurement. Experimental wake scout is browser-capability dependent and
   off by default.
5. Semantic recall uses a remote Portable embedding worker and is optional;
   it adds ~47 ms p50 per query when enabled and needs the worker reachable.
6. Android has no physical tablet/phone run yet; CA trust/live PWA/mic/camera
   flows need real-device checks. RC APKs use a development signing key.
7. Cardputer firmware remains unflashed; network calls still block during a
   turn; microSD/128 GB, heap, audio timing and BMI270 need hardware checks.
   First-boot package: `docs/CARDPUTER_FIRST_BOOT_2.1.md`.
8. Combined physical checklist: `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`.
