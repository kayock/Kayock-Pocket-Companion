# Phase 2.1 overnight results — Pocket Companion Ultra `2.1.0-dev1`

Date: 2026-12-22. Branch: `feature/v2.1`, started from published v2.0.1
(`0ed27536bda48e604b1c85221281dcb52a17924c`).

**Production `:7475` / `:7474` remains on v2.0.1 and was not modified.** The
candidate runs on the isolated preview `https://127.0.0.1:7476/` (user service
`kayock-pocket-companion-preview.service`). `server.__version__` intentionally
stays `2.0.1` for legacy compatibility tests; the candidate is exposed as
`candidate_version: "2.1.0-dev1"` in `/api/health`, `/api/briefing`, and
`/api/companion/status` (`version: "2.1"`). Asset query strings and the service
worker cache name (`kpc-shell-v2.0.1-gestures4`) were kept stable so existing
tests/updaters keep working; the new 2.1 assets are added to the SW cache list.

## What was implemented and verified

### 1. Deep memory and conversation continuity
- **Structured digests** (`conversation_digests`) update on every turn and store
  entities, decisions, preferences, open tasks, open questions, source turn
  references and a readable summary. Corrections/deletions scrub derived
  summaries, continuity and proposal text (`propagate_fact_change`).
- **Indexed FTS5 recall** (`memory_fts` + sync triggers for facts and messages,
  backfilled on migration) with profile and conversation scoping; falls back to
  a bounded LIKE scan on an unmigrated database. Recall now feeds prompt blocks.
  Optional remote embedding/Qdrant path remains config-guarded (no verified
  remote embedding worker in this pass; no silent fallback or Station inference).
- **Inspectable memory:** consent proposals (accept/reject, never auto-saved),
  conflict detection/resolution (`keep_existing`, `use_proposed`, `merge`),
  fact expiry (`ttl_seconds` / `expires_at`) and profile boundaries. Memory-off
  suppresses recall and proposal saving.
- **Continuity Butler** stores where work stopped, next step and source refs;
  supports snooze/dismiss/complete/reopen and due resurfacing with quiet-hours
  and proactive-off controls. Chat commands (`where did we stop`, `open loops`)
  and the Life 2.1 Continuity tab are wired.
- **Teach Me mode:** versioned, tested, editable skills (`process`,
  `pronunciation`, `household_routine`, `game_rule`) with version history and
  chat commands (`teach me process Name: steps`, `what did you learn about …`,
  `list skills`).
- Existing latest-question preservation, rolling summaries, profile isolation
  and time/context behavior are retained; no new background model calls.

### 2. Conversational life and expressive personality
- **Unified emotion/attention engine** (`web/js/emotion-engine.js`): curiosity,
  energy, arousal, mood, attention/gaze, decay, host states, context events,
  deterministic seeded behavior, reduced-motion/preset support
  (`off`/`subtle`/`normal`/`lively`), mischievous option and reaction previews.
  Already wired into `web/js/app.js` around the face without blocking audio/network.
- **Badgey-inspired original face** registered as the eighth theme in
  `web/js/face-themes.js` (original gold badge, expressive eyes, grin, wink,
  cheek glow, sparkle, optional mischievous fang/lidded eye). All seven previous
  faces and independent voice/personality choices are retained; Settings shows
  the Badgey option and emotion controls. Reaction previews live in Life → Access.
- Turn-taking improvements evaluated: existing PTT, Hands-free streaming,
  interrupt/Stop, quiet/text/voice controls and face/voice settings are preserved.
  No new wake-word detector, TTS prefetch, streaming STT/audio or echo
  calibration was shipped because no verified local asset or measured safe
  improvement was established in this pass (see `MEDIA_AND_AUDIO_EVALUATION.md`).

### 3. Vision, gestures and shared attention
- **Compare Observations** (`POST /api/vision/compare` + Life → Compare): two
  explicit snapshots (camera or shared screen), transient processing, no image
  storage, identical-image short circuit, explicit uncertainty and visible
  source status; optional explicit `save_context` stores only text notes.
- **Vision cache** for unchanged images (`vision.cache_ttl_sec`, default 120 s,
  bounded 32 entries, keyed by image sha256 + mode/question/context/ocr, no
  image stored, `!fresh` opt-out) and honest cache/busy/status reporting.
- Existing six gestures, snapshot modes, shutter feedback, frozen-frame retry,
  camera-off cancellation, Look screen sharing and local OCR fast path are
  preserved. MediaPipe/landmark alternative was evaluated but not shipped: no
  permissively licensed model asset was verified/benchmarked and current contour
  detection stays available (`MEDIA_AND_AUDIO_EVALUATION.md`).
- Workbench detective/I-Spy/scavenger hunt and a dedicated screen “pair-reader”
  navigate/flag-dialog flow were not added as separate features; Compare
  Observations covers two-snapshot change description (including screen), and
  the existing Look screen path covers summarize/explain/ask questions. Listed
  as remaining gaps below.

### 4. Practical intelligence and everyday tools
- **Allowlisted declarative routines** with editable triggers, previews,
  confirmation for consequential actions, executed-step receipts and run
  history. Unknown/script action types are rejected; extra keys are dropped; no
  model-generated scripts. Chat commands: `preview routine`, `run routine`,
  `confirm routine`, trigger phrases.
- **Briefing 2.0** (`/api/briefing/v2` + extended `/api/briefing`): local
  date/time, configured local calendar events, weather status, reminders,
  timers, open loops, tasks, remembered facts and explicit JSON `sources` with
  `connected` flags. Unconfigured calendar/weather are never claimed connected.
- **Timers** (focus/cooking/general, due claim once, ack/update), **task
  walkthroughs** (`cooking`, `departure` templates, custom steps, verify/next/
  back/reset/pause/done) with resume at the last verified step, **offline notes**
  queue with `client_id` idempotency, **flashcards** with SM2-lite spaced
  repetition on server and local tools, import/export and subject/deck support.
- **Bridge receipts** record explicitly requested Samwise speak/actions with
  text, result status and detail, plus preview endpoint. Existing
  authentication/approval flow and paired-tab loop are unchanged.
- **Life 2.1 panel** (Briefing, Memory, Continuity, Teach Me, Routines, Offline
  Tools, Flashcards, Devices & Handoff, Compare, Access): offline clock, local
  timers, notes offline queue, safe arithmetic calculator, unit conversions
  (length/mass/volume/time/temperature), large text/high contrast/captions/
  quiet/repeat-last-reply/emotion previews. Fixed a real UI bug found in preview
  testing: the Continuity tab previously called `appendChild` with multiple
  arguments, hiding its form/list; both are now rendered (verified in headless
  Chromium).

### 5. Expanded Pocket Arcade
- All eight games and their tests retained (Invisible Champ featured first,
  camera opt-in and released, no network/chat/audio calls, hidden-game pause,
  `kpc.arcade.best.*` persistence).
- Added **Memory Cards** (6 pairs, accessible touch + arrow/Space/Enter
  keyboard, fewest-moves record) and **Beat Keeper** (12 visual beats, scoring,
  combo, false-start handling, audio-free so it cannot trigger chat). Both are
  in the Ultra Play row and tested in Node.
- Teachable flashcards with spaced repetition, subjects/decks and import/export
  are in Life → Flashcards (local + server) and tested in JS/Python.
  Room-based multiplayer rooms/co-op storytelling/rhythm with sound were not
  added beyond these; listed as gaps.

### 6. One companion, multiple devices
- Additive presence + single-active-speaker lease, conversation handoff codes
  (create/get/accept/revoke, single use, same-device idempotent duplicate,
  stale/used/expired conflicts, profile check) and active speaker transfer on
  accept. Three simulated clients (desktop/phone/tablet) tested with disconnect/
  reconnect state, conflict and offline note idempotency.
- PWA: new assets in SW cache list; responsive Life panel fits 390×844 with no
  horizontal overflow; settings controls added; existing manifest/SW/offline
  shell preserved. Headless Chromium with `--ignore-certificate-errors`
  registered the SW and cached 22 assets including 2.1 assets.
- **Android client project** (`android/`, documented in `docs/ANDROID_2.1.md`):
  Gradle/Android Studio WebView wrapper, TLS-only trust anchors, no cleartext/
  mixed content/SSL bypass, mic/camera permission mapping, settings, model/host
  status strip, handoff, offline shell. Static checks 30/30 pass. **No APK was
  built:** Java/JDK/Gradle/Android SDK are not installed on this Station.

### 7. Cardputer ADV — Pocket Samwise Tricorder
- Continued at `~/Projects/pocket-samwise-adv-fw/` and copied into
  `firmware/cardputer-adv/` (source, headers, host simulator/tests, scripts,
  docs, compiled binary and result records; the ~23 MB ELF remains only in the
  original firmware project).
- Features implemented: typed questions, physical PTT, bounded LAN WAV audio
  input/output, Pixel Bot/compact status, connection/retry, battery/Wi-Fi,
  actual model/host parsing, scrolling, text-only conversation, handoff join,
  offline notes/clock/timer/calculator/flashcards/text quiz/reference library,
  queued voice notes, bounded storage index, microSD with RAM fallback,
  settings-gated optional motion gestures. No Station inference; target is
  ESP32-S3 ADV with 8 MB flash, no assumed PSRAM, 240×135.
- **Verification:** `./scripts/run-mock-tests.sh` → **176 passed, 0 failed**;
  compile-only rebuild succeeded (`pio run`), static RAM 190,312 / 327,680 B
  (58.1%), flash 1,218,517 / 3,342,336 B (36.5%); binary
  `firmware/cardputer-adv/artifacts/pocket-samwise-cardputer-adv.bin`
  1,218,880 bytes, SHA-256
  `85aebc62cfbb57c7e5ef23ce5be363c7d070386603412424b5929850dbd17137`.
  **No hardware was flashed or physically tested.**
- Known firmware gaps: buffered WAV not true streamed audio; blocking network
  during a turn; HTTPS needs user-provided CA (no insecure TLS); IR is TX-only
  on ADV hardware (no receiver, TX not enabled); microSD/128 GB compatibility
  and runtime heap/audio timing unverified; no RTC. See
  `firmware/cardputer-adv/docs/FIRMWARE-2.1.md` and `HARDWARE-CHECKLIST.md`.

### 8. Engineering, integration and acceptance
- Behavioral tests added in `tests/test_companion_210.py` (15 tests) and
  `tests/js_companion_2_1.test.js`; existing tests preserved.
- **Full pytest: 177 passed** (from 162 baseline; +15 new). All Node JS suites
  pass (`js_arcade`, `js_face_eyes_only`, `js_gesture_expressions`,
  `js_voice_controls`, `js_companion_2_1`).
- Benchmarks (synthetic memory + live preview/production HTTP + short soak) in
  `docs/BENCHMARKS_2.1.md`; reproducible via `scripts/benchmark_2_1.py` and
  `scripts/soak_2_1.py`.
- **Migration/rollback rehearsal** (`scripts/rehearse_migration_2_1.py`) on a
  read-only snapshot of production v2.0.1 data: all 9 existing tables kept
  identical row counts (messages 172, devices 17, facts 5, settings_kv 5,
  conversations 14, enrollments 1), 22 additive tables created, FTS index 177
  rows, second migration idempotent, digest/recall work on migrated data, and
  restoring the pre-migration copy returned the original 9 tables/counts.
  Production was untouched. Details in `RELEASE_ROLLBACK_2.1.md`.
- Preview verification: `/api/health` shows `candidate_version: 2.1.0-dev1`;
  `/api/companion/status` shows version 2.1 with 15 features;
  `/api/memory/recall` and `/api/briefing` work; Playwright headless at 390×844
  exercised Life panel tabs, offline calculator/unit conversion, Memory Cards
  and Beat Keeper input, and Settings; no page errors. One console error was
  the expected self-signed certificate rejection for service-worker fetch
  without `--ignore-certificate-errors`; with the flag, SW registered and cached
  all 22 assets.
- Production `:7475` still reports `version: 2.0.1` and no candidate fields.

## Remaining limitations / physical checks (consolidated)

1. Production v2.0.1 is untouched; promoting 2.1 requires review, deploy window,
   backup and the rollback steps in `docs/RELEASE_ROLLBACK_2.1.md`.
2. No physical Cardputer flash/boot/keyboard/display/battery/Wi-Fi/PTT/TTS/mic
   checks, no microSD or 128 GB card test, no BMI270 axis/threshold test, no
   real HTTPS CA handshake or heap high-water measurement. IR receiver absent
   by design. Firmware audio is bounded buffered, network calls block the UI.
3. No Android APK built or device-tested (missing JDK/Gradle/Android SDK);
   static checks only. Layouts checked only in headless Chromium 390×844, not
   real iPhone SE/older Android/tablet hardware or fullscreen/rotation.
4. No verified remote embedding worker/semantic recall benchmark; FTS5 keyword
   recall is the shipped path. No semantic or paraphrase-specific claim beyond
   the measured 15/18 hit@5, MRR 0.833 in the synthetic benchmark.
5. MediaPipe/landmark models not evaluated nor shipped; contour detector
   remains. No name/identity recognition by default.
6. Audio changes (wake-word detector, TTS prefetch, streaming STT, echo
   calibration, device recovery) were not shipped; no measured improvement
   claim. Existing PTT/Hands-free/wake/quiet/Stop behavior retained.
7. Screen pair-reader navigate/flag-dialog flow, workbench detective, I-Spy,
   scavenger hunt, room multiplayer/co-op storytelling games not implemented as
   dedicated features; Compare Observations and existing Look screen questions
   are available.
8. Vision compare live path was tested with a mocked analyzer / TestClient
   multipart only; no live Portable vision worker call was made. No paid calls,
   no Station inference, no hardware reboots, no production service restarts.
9. Service worker cache name and legacy server version strings were kept
   intentionally for compatibility; clients may need a hard refresh after
   updating assets.
10. Preview uses a self-signed certificate; service-worker registration in a
    browser requires trusting the certificate (or the test flag used here).

## Exact verification commands

```bash
cd ~/Kayock-Pocket-Companion-ultra
PY=~/Kayock-Pocket-Companion/.venv/bin/python
$PY -m pytest -q                                  # 177 passed
node tests/js_arcade.test.js
node tests/js_companion_2_1.test.js
python3 android/scripts/static_check.py           # 30/30 static
$PY scripts/benchmark_2_1.py --http --insecure
$PY scripts/soak_2_1.py --duration 12 --rate 8 --insecure
$PY scripts/rehearse_migration_2_1.py             # exit 0
(cd firmware/cardputer-adv && ./scripts/run-mock-tests.sh)  # requires original project build layout
# Original firmware project:
cd ~/Projects/pocket-samwise-adv-fw && ./scripts/run-mock-tests.sh  # 176 passed
sha256sum firmware/cardputer-adv/artifacts/pocket-samwise-cardputer-adv.bin
```
