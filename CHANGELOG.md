# Changelog

All notable changes to Kayock Pocket Companion are documented here.

## [2.3.0-rc3] — 2026-12-23 — Echo Show, Kitchen Scan, Quiet Desk & Living Companion (release candidate)

### Added
- **Echo Show / Silk support:** `web/js/silk.js` + `web/css/silk.css` add Silk/Amazon and small-landscape touch detection, larger type/touch targets/face proportions, configurable auto-hide (`autoHideControls` `auto|on|off`, `autoHideSeconds` 3–60 s default 9), full-screen face with tap-to-restore, compact dock keeping recipe step, named timers, camera/mic indicators and Stop reachable, audio unlock, wake/reconnect handling and capability guards for older browsers.
- **Recipe-card scanning:** `POST /api/life/recipes/scan` accepts photos and PDFs of privately owned cards; `RECIPE_CARD_PROMPT`, dependency-free `extract_pdf_text`, `parse_recipe_card_text` with temperature/timing extraction and uncertain-reading flags; image-only PDFs return 422. Kitchen UI adds scan capture, editable draft, save to cookbook and full saved-recipe Edit via extended `PATCH /api/life/recipes/{id}`. No HelloFresh proprietary cards/photos bundled.
- **Quiet Desk / Meeting Mode:** `web/js/quiet-mode.js` (`KPCQuiet`) snapshots/restores voice volume, sound settings, spontaneous/awareness speech and quiet-hours prefs; Quiet suppresses unsolicited speech/sounds and lowers reply volume; Meeting/manual call/optional local RMS call hint suppresses all speech and strips volume; Desk Quiet card with Normal/Quiet/Meeting/In a call, volume slider, hint toggle and visual suggestions; gating through `voice.js`, `mode-engine.js`, `awareness.js` and `app.js`; main-screen Quiet toggle.
- **Living companion:** Dining reacts to `kpc-awareness-action` food/drink/toast events using existing prop counters without duplicate props; optional original `orb` face (9th theme) animated by listening/thinking/speaking/sleep/idle and audio level with `af_sky` default; optional Mid-World Bill/Andy profiles with deterministic exact greeting reply (“And may you have twice the number, sai.”) and fictional horoscopes; signature greeting/giggle/robot palette preserved.
- **Internet/weather:** descriptive User-Agent with project URL in `server/tools.py` fixes Wikipedia HTTP 403; 403/429 hints with source links; weather defaults to imperial/US with mph wind via `tools.weather_units` and `/api/tools/config`; app refreshes server config and syncs internet indicator; outbound lookup only, not public LAN exposure.
- **Tests/docs:** `tests/test_rc3_features.py` (15 tests), `tests/js_rc3_features.test.js` (94 checks), `tests/browser_echo_quiet_scan_23x.test.js` (17 groups incl. older/limited browser), `docs/VOICE_BENCHMARK_2.3.md`, `docs/RELEASE_NOTES_2.3.0-rc3.md`, `docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md`, `docs/ROLLBACK_2.3.0-rc3.md`, updated licenses/notices/credits/README/product page and screenshots in `docs/screenshots/v2.3.0-rc3/`.

### Changed
- `web/index.html`, `web/settings.html`, `web/js/app.js`, `web/sw.js` (shell `kpc-shell-v2.3.0-rc3`), `server/config.py`, `server/life_modes.py`, `server/main.py`, `server/personality.py`, `server/tools.py`; version bumped to `2.3.0-rc3` across active web/server/tests/scripts and `/api/health`.
- Fixed older-browser startup when `navigator.serviceWorker` exists without a usable `register`/`caches` implementation.
- Fixed duplicate click handlers on Desk Meeting/In a call buttons and kept Dining awareness reaction line visible after render.

### Verification (synthetic + real LAN)
- Python full suite `268 passed`; all Node suites passed (`js_rc3_features` 94 checks, `js_awareness_23x` 133 checks, `js_life_modes_23x`, etc.); browser `browser_echo_quiet_scan_23x` 17 groups, `browser_life_modes` 14 groups, `browser_awareness_faceprops_23x` 29 groups passed on preview `:7476`.
- Real LAN checks: Bryce Q4 chat HTTP 200 (`"OK"`, `als-bryce-q4km`, Portable, 6.56 s); Portable voice WAV HTTP 200 98,348 bytes/24 kHz mono in 1.00 s; Portable Qwen3-VL-8B + Tesseract OCR vision HTTP 200 with blurry/uncertain flags (18.86 s); live Pueblo weather 18.3°F overcast 5.2 mph; live Saturn lookup success.
- Physical Echo Show/device acceptance remains open; production `:7475` untouched on v2.2.3; no reboot or Cardputer flash.

## [2.3.0-rc2] — 2026-12-23 — Smart Awareness & Living Companion Edition (release candidate)

### Added
- **Full-face props:** `web/js/face-props.js` with 16 original vector props (`burger`, `sip`, `cheers`, `popcorn`, `yawn`, `sleep`, `cake`, `notes`, `pet`, `curious`, `surprise`, `laugh`, `celebrate`, `read`, `clap`, `focus`) drawn post-render on the main `#face` canvas through `FaceHost` (`web/js/face-sdk.js`), with priority/force director, deterministic particles, bite clipping and original palette sounds. No preview widgets or extra canvases.
- **Immersive social modes:** Dining, Party and Pet now mark `immersive: true`; main face stays large above a compact bottom dock while props animate on it. Old separate plate/glass scene, party floor/confetti and pet SVG hosts are detached/hidden. Bedtime/Date Night environments and Kitchen/Study/Stargazer/etc. content panels preserved.
- **Opt-in Smart Awareness:** `web/js/awareness-core.js` (local pixel features, scene aliases/thresholds, temporal evidence, cooldowns, priority, overrides, room match, behavior engine), `web/js/awareness.js` (HUD with Stop, panel, sampling, room learning, overrides, log), `server/awareness.py` (SQLite `awareness_rooms` numeric signatures + labels only, router) and `POST /api/awareness/scene` in `server/main.py` using only the LAN vision worker (`vis.analyze`), with `station_inference:false`, `frame_retained:false`, no cloud, no recording and no person ID.
- **Room learning:** confirmed examples → numeric signature records (no images/raw frames); needs ≥2 examples and similarity ≥0.84 (≥0.90 low light); rename/clear/forget; room tags incl. `quiet`; "That's not this room" override; unfamiliar rooms stay unnamed.
- **Voice/gesture/UI:** voice "smart awareness on/off/stop" (never auto-starts camera); gesture thumbs-up/victory → celebrate; main-screen Awareness button; Settings Smart Awareness section; 16 manual prop triggers in panel; `KPC.triggerFaceProp`/`faceProp`/`cancelFaceProp`/`facePropActive`.
- **Tests:** `tests/js_awareness_23x.test.js` (133 checks), `tests/test_awareness_23x.py` (16 tests), `tests/browser_awareness_faceprops_23x.test.js` (29 groups across desktop/phone/tablet, mocked LAN worker/fake camera); screenshots in `docs/screenshots/v2.3.0-rc2/`.
- **Docs:** `RELEASE_NOTES_2.3.0-rc2.md`, `AWARENESS_2.3.md` (behavior/trigger list for Eric), `BEHAVIOR_RESEARCH_2.3.md`, `ROADMAP_2.3_RC2.md`, `PHYSICAL_TEST_CHECKLIST_2.3.0-rc2.md`, `ROLLBACK_2.3.0-rc2.md`; updated licenses/credits, third-party notices, README and changelog.

### Changed
- `web/js/mode-engine.js`: `ctx.prop`, `data-lifeModeStage` (`immersive`/`corner`), cancels active prop and hides toast on mode deactivate.
- `web/js/modes/dining.js`, `party.js`, `pet.js`: prop triggers on main face and `immersive: true`.
- `web/css/life-modes.css`: immersive face framing/bottom dock, responsive phone/tablet rules, awareness HUD/panel styles.
- `web/index.html`, `web/settings.html`, `web/sw.js` (shell cache `kpc-shell-v2.3.0-rc2`), app settings defaults (`awarenessEnabled:false`, `awarenessDeep:true`, `awarenessSpeech:false`).
- Version bumped to `2.3.0-rc2` across active web/server/tests/scripts and `/api/health`.

### Preserved
- 12 Life Modes (all physically tested by Eric on RC1), Bedtime/Date Night environments, Bryce Q4 default on Portable, actual model/host status, LAN-only inference policy, voice/interruption, signature greeting/giggle, robot sound palette, games, Samwise Bridge, memory, reminders, PWA, generic installer and standalone compatibility. Production `:7475` remains on verified v2.2.3; no Cardputer flashing.

### Verification (synthetic)
- Full Python suite `253 passed`; Node suites including `js_awareness_23x` 133 checks, `js_life_modes_23x`, `js_arcade`, `js_companion_2_1`, `js_face_eyes_only`, `js_gesture_*`, `js_sound_library`, `js_voice_*` passed; browser `browser_awareness_faceprops_23x` 29 groups and `browser_life_modes` 14 groups passed on preview `:7476` (desktop 1280×900, phone 375×667, tablet 820×1180). All recognition/worker tests are synthetic. Physical checks are pending Eric's hands-on pass.

## [2.3.0-rc1] — 2026-12-23 — Life Modes Edition (release candidate)

Release candidate deployed to preview `:7476` only; production `:7475` stays on verified v2.2.3.

### Added
- Unified Life Modes engine (`web/js/mode-engine.js`, `web/css/life-modes.css`) with a touch/keyboard/voice launcher, animated corner companion, instant full-face return chip, per-device/profile preferences and per-mode state stored locally and synced through `/api/life/prefs` and `/api/life/state`, plus automatic release of timers, audio, camera streams, Web Audio contexts and speech on exit.
- Twelve complete Life Modes: Bedtime, Desk, Thinking, Kitchen, Dining, Party, Movie Night, Study Buddy, Stargazer, Adventure, Pet Companion and Date Night, each with its own JS module and scoped CSS theme.
- Kitchen backend (`server/life_modes.py`): SQLite tables `life_prefs`, `life_state`, `recipes`, `recipe_favorites`; 8 original CC0 example recipes; recipe search/tag/pantry/favorites/dedupe/edit/delete; substitutions; consolidated shopping lists; JSON/schema.org JSON-LD/URL import with attribution, 8 s timeout, 2 MB limit, SSRF guard and no photo downloads.
- Stargazer offline catalog `web/assets/astronomy/bright_stars.json` (114 stars, 43 constellations, CC0) with computed planet predictions, confidence/evidence labels and bright-point photo helper that never claims star matching.
- Ten original CC0 synthesized mode sounds in `web/assets/sounds/mode_*.mp3` (`scripts/generate_mode_sounds.py`), sound library expanded to 19 sounds with event mappings and cooldowns, and eight new expression reactions (`munch`, `sip`, `cheers`, `sleepy`, `concentrate`, `appreciate`, `excited`, `dice_roll`).
- Docs: `docs/RELEASE_NOTES_2.3.0-rc1.md`, `docs/LIFE_MODES_2.3.md`, `docs/LICENSES_2.3.md`, `docs/CARDPUTER_LIFE_MODES.md`, `docs/ROLLBACK_2.3.0-rc1.md`, `docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc1.md`; updated credits, sound library, third-party notices, README and product page.
- Tests: `tests/test_life_modes_23x.py` (23 tests), `tests/js_life_modes_23x.test.js`, `tests/browser_life_modes.test.js` (Playwright synthetic browser test), preview screenshots under `docs/screenshots/v2.3.0-rc1/`.
- Cardputer read-only command protocol `kpc-life-mode/1` exposed via `/api/life/modes`; no firmware flashed or hardware required.

### Changed
- Version, cache busters, service worker shell cache and docs updated to `2.3.0-rc1` / `kpc-shell-v2.3.0-rc1`.
- Service worker shell includes all Life Modes JS/CSS, astronomy catalog and new sounds for offline use.
- `app.js` voice control routes Life Modes commands (`open <mode> mode`, `open life modes`, `next`/`back`/`repeat`, `exit mode`) before general chat.

### Preserved
- Existing faces, voices, games, memories, Samwise Bridge, Arcade, Lab Readiness, PWA behavior, LAN-worker-only inference, Bryce Q4 default and production `:7475` on verified v2.2.3.
- Signature greeting giggle, robot sound palette default, speech-overlap protection and user voice/sound settings.

### Verification
- Synthetic: full Python suite `237 passed`; all Node suites passed; headless Chromium browser test 14 groups passed on preview `:7476` (desktop + 375x667 portrait, offline, provider outage, timer accuracy, persistence, media/audio cleanup). Physical device testing remains open.

## [2.2.3] — 2026-12-22 — Reliable Service-Worker and HTTPS Migration (released)

Released as tag `v2.2.3` after reproducing the Station Firefox `"Starting…"`
failure from the old `sw.js?v=1.4.1` worker and stale certificate exception.

### Fixed
- Service worker no longer falls back to a stale cached app shell on TLS, proxy
  or HTTP errors while the browser is online; offline cache fallback is used
  only when `navigator.onLine === false`.
- Main page shows a clear startup error after 8 seconds if app scripts did not
  load, instead of staying on the silent `"Starting…"` pill forever.
- Bumped shell cache to `kpc-shell-v2.2.3`, cache busters and service worker
  registration to `2.2.3`.
- Documented Firefox LAN CA trust (`certutil` into Firefox's own profile, not
  `~/.pki/nssdb`) and verified that an existing old-worker session recovers
  without clearing its cache once the CA is trusted.

### Tests
- Added `tests/test_service_worker_migration_223.py`; updated version contracts
  for 2.2.3. Existing sound library, expressive palette, greeting, settings and
  speech-overlap behavior are unchanged.

## [2.2.2] — 2026-12-22 — Expressive Robot Palette Default (released)

Released as tag `v2.2.2` and promoted to production after preview verification.

### Added
- Registered sound palette setting `soundPalette` with default `expressive_robot`; other choices are `giggles_only` and `off`. Old settings without the key get the expressive robot default.
- Natural mapping for all nine approved sounds: emotion lookup (`playForEmotion`), listening curiosity, presence return, deferred post-speech success sound, long-hidden return wake sound, startup chirp and disappointment errors.
- Face/expression reactions tied to sound playback (`delighted_greeting`, `celebrate`, `disappointed`, `thinking`, `listening`).
- Tests: `tests/test_sound_palette_222.py`; `tests/js_sound_library.test.js` extended for palette overrides, all nine event mappings, emotion mapping and giggle preservation.

### Changed
- Expressive robot palette is the default in Pocket Ultra. Users can override palette, enabled, mute and volume in Settings; overrides persist in `kpc.v1`.
- Signature Advanced Companion greeting keeps the real human giggle after the selected-voice greeting, even when the palette is `off` (unless muted/disabled/zero volume).
- Settings audition gallery remains available in every palette and shows the new palette selector.
- Version 2.2.2 across server, web shell/cache busters, product page and docs.

### Preserved
- All nine approved CC0 sounds, credits, speech-overlap protection, cooldowns, global gap, single-voice playback, no microphone access, voice engine, personalities and greeting behavior.

## [2.2.1] — 2026-12-22 — Expressive Sound Library (released)

Released as tag `v2.2.1` and promoted to production after preview verification.

### Added
- Local CC0 expressive sound library in `web/assets/sounds/` (9 trimmed, normalized, mono 44.1 kHz MP3 files) and `web/js/sound-library.js`.
- Human giggle variants for Advanced Companion greeting, matched to selected voice style: soft (Freesound #252218), cute (#19260) and warm chuckle (#459455).
- Robot vocalizations (#401934), startup chirps (#266166) and disappointment (#538150) with verified CC0 1.0 source credits in `web/assets/sounds/CREDITS.md`, `CREDITS.json`, `docs/SOUND_LIBRARY.md` and `docs/THIRD_PARTY_NOTICES.md`.
- Sound sync with faces/emotions and gestures/events; per-sound cooldowns, global gap, single-voice playback, speech-overlap blocking and no microphone access.
- Settings → Sound Library audition gallery with enable, mute, volume and stop controls; new settings keys `soundEnabled`, `soundMuted`, `soundVolume`.
- Service-worker offline cache for the sound module and all bundled sounds.
- Tests: `tests/js_sound_library.test.js` and `tests/test_sound_library_221.py`.

### Changed
- Advanced Companion greeting now plays a short human giggle after the selected-voice greeting instead of the synthesized bubble effect.
- Version 2.2.1 across server, web shell/cache busters, product page and docs.
- Preview verified all sound flows; production deployed with backup and rollback record (`docs/ROLLBACK_2.2.1.md`).

### Preserved
- Signature greeting text and once-per-session behavior, selected-voice TTS engine, other personalities, voices/faces, setup and existing features.

## [2.2.0] — 2026-12-22 — Easy Install Edition (released)

Released as tag `v2.2.0` and promoted to production after checks passed. Rollback
to v2.1.0 is preserved with a manifest backup (see `docs/ROLLBACK_2.2.md`).

### Added
- First-run `/setup` wizard and status dashboard: Single computer vs Distributed LAN, CPU/RAM/GPU detection with practical model recommendations, Ollama/llama.cpp discovery with real model catalogs, model selection, connection test, and config backup on save.
- Generic portable defaults (`config.portable.example.yaml`, `config.example.yaml`) with no lab IPs, personal names, voices, Bridge secrets or lab paths. `config.lab.example.yaml` preserves Station remote-only lab policy; existing configs keep their values and policy on upgrade.
- `deployment.mode` / `allow_local_inference` policy; missing keys default remote-only. Text-only chat works without TTS/STT/vision/internet; capability labels ready / not_configured / unavailable / intentionally_disabled via `/api/capabilities`; `/api/speak` returns a clear 503 when TTS is not configured; chat readiness follows the selected provider.
- Optional local TTS adapter `deploy/local_tts_speak_adapter.py` (OpenAI-compatible `/v1/audio/speech` -> Pocket `/speak`, tested with synthetic upstream) and optional HTTP vision worker `deploy/portable_vision_http_worker.py`. `server/vision.py` now supports HTTP `/analyze` in addition to SSH and enforces the LAN localhost block. Optional STT guidance, tesseract OCR detection, optional Bridge, internet/weather off by default (offline intentional). Kayock Voice public repo could not be verified; docs give generic compatible instructions and the adapter.
- Portable installer `deploy/install.sh` rewrite (dependency checks, venv, non-destructive generic config, SAN cert + key verification, path-aware systemd units, standalone mode, diagnostics), `deploy/install_windows.ps1` with LAN IP SAN detection, `deploy/uninstall.sh` that removes only user units and keeps data, `scripts/diagnose.py`, new env overrides.
- Docker support: `deploy/Dockerfile`, `deploy/docker-entrypoint.sh`, `deploy/docker-compose.yml`, `.dockerignore` excluding runtime data/config/certs/secrets; optional TLS proxy runs when certs are mounted; configurable host ports; `host.docker.internal` mapping. Verified with Docker 29.10.2 including real host Ollama chat and restart persistence.
- Android 2.2.0 APK (`releases/android/pocket-companion-2.2.0-dev-signed.apk`, debug APK too): rebuilt and v2-signed, generic `https://pocket.local:7475` placeholder, first-run Settings prompt, clearer TLS/host/timeout/connection errors, generic signing key for future updates. Emulator-verified first run, host-not-found, HTTP rejection, TLS-untrusted message, and debug APK update over 2.1 debug.
- Main shell Setup button + guided banner; Settings capability grid; setup assets in service-worker shell.
- Docs: Getting Started with phone/tablet/desktop screenshots and SVG flow, Setup, Compatibility Matrix, Troubleshooting, Linux/Windows/Docker guides, Tim's ready-to-copy AI prompt, Verification, Release Notes, Android build evidence, Rollback.
- Release script `scripts/make_release.sh` builds a clean source archive excluding data/config/certs/secrets/backups/caches.
- Tests/rehearsals: portable setup suite including HTTP vision test (synthetic localhost fixtures), revised fresh-install rehearsal (11/11), new lifecycle rehearsal install/restart/uninstall/upgrade/rollback (7/7), Android static 31/31, firmware host mocks 246 passed, 7/7 Node suites, full Python suite passing.

### Changed
- Version 2.2.0 across server, web shell/cache, Android and docs.
- Verified wizard layout at 390×844, 820×1180 and 1440×1000 with no horizontal overflow.
- Real inference checks: standalone local Ollama `qwen2.5:3b`, Distributed-LAN llama.cpp `als-bryce-q4km`, Docker host Ollama `qwen2.5:3b`, and text-only mode.
- Production promoted to 2.2.0 with existing data/config/certs/env preserved; v2.1.0 rollback backup retained.

### Known limits
- Physical Android/iPhone/Cardputer/audio/vision hardware checks were not done.
- Windows installer syntax validated only; not executed on Windows. macOS not tested.
- Real external Kokoro/TTS and real vision model hardware were not run; adapter/worker tested with synthetic endpoints.
- Existing production Station policy/model/voice/vision/Bridge values remain configured and untouched.

## [2.1.0] — 2026-12-22 — Phase 2.1 production release

Released on `feature/v2.1` / tag `v2.1.0` and promoted to production
`https://10.0.0.202:7475/` after the `v2.1.0-rc1` preview passed owner
verification. Continues the `v2.1.0-dev1` candidate. Existing settings,
profiles, conversations, memory, scores, reminders, certificates, Bridge
credentials and lab approvals are preserved; v2.0.1 remains recoverable from
the pre-deploy backup. Automated tests, migration/rollback rehearsal and preview
checks pass; physical Android/Cardputer/camera/voice hardware checks remain open
(see `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`).

### Added
- **Vision:** real Portable-worker Compare Observations verified with synthetic
  images (neutral per-image prompts, stopword-filtered changes, uncertainty,
  transient/non-retained frames, timing, explicit Stop/cancel with worker reap);
  Vision Lab with Workbench Detective, I-Spy, visual scavenger hunt and Screen
  pair-reader (explicit sharing, dialog risk flags, reliable Stop).
- **Gestures:** verified Apache-2.0 MediaPipe Tasks Vision 1.5.0 + Hand
  Landmarker assets bundled offline under `web/vendor/mediapipe/`; opt-in
  landmark detector, 5-sample calibration, custom gesture-to-action mapping;
  contour detector remains default; Life → Access controls; capability guard.
- **Voice:** bounded one-sentence TTS prefetch (cancellable, 2 MiB bound),
  microphone device-change recovery without holding an idle stream, explicit
  per-device echo/noise calibration, bounded streaming STT scheduler, double
  opt-in experimental wake-word scout (browser SpeechRecognition, off by
  default); existing PTT/hands-free/Stop preserved.
- **Memory:** two-stage FTS5 re-ranking (18/18 hit@5, MRR 0.972, profile
  isolation probes 0 failures); optional remote-only semantic recall using
  Portable `nomic-embed-text:v1.5` (9/10 vs 3/10 FTS on paraphrased queries),
  local vector table with update/delete cleanup, localhost guard, explicit
  config and FTS fallback; preview embeddings enabled via preview-only config.
- **Android:** isolated JDK 17/Android SDK/Gradle build; signed development
  APK and debug APK for `2.1.0-rc1` with v2 signature; Android 14 emulator
  launch verified previously (TLS refusal correct); build evidence and LAN/TLS
  install instructions updated.
- **Cardputer ADV:** bounded reconnect/backoff, single turn gate with
  cancel/timeout, audio budgets, paced incremental display redraw, safe
  microSD/RAM fallback, keyboard help/scroll shortcuts, offline recovery/storage
  reference entries; 246 host mock tests; compile-only binary rebuilt (not
  flashed); recovery and first-boot docs updated.
- **Multi-device & games:** server-authoritative co-op game rooms
  (`story_chain`, `trivia`, `rhythm`) with create/join, turn ownership, shared
  scores, single-active-speaker voice contributions, optimistic version
  conflict, idempotent offline action replay and profile isolation; Life →
  Devices co-op card with offline queue; tested with three simulated devices.
- **Life tools / play:** briefing 2.0, allowlisted routines, timers, task
  walkthroughs, offline notes queue, flashcards with spaced repetition and
  import/export, offline clock/timers/calculator/unit conversion, accessibility
  controls, Badgey-inspired eighth face/emotion engine with decay/presets and
  reduced motion, and ten arcade games (eight prior plus Memory Cards and Beat
  Keeper).
- **Docs/tests:** `docs/PHASE_2.1_RESULTS.md`,
  `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`, `docs/GESTURES_2.1.md`,
  `docs/VOICE_2.1.md`, `docs/ANDROID_BUILD_EVIDENCE.md`,
  `docs/ANDROID_INSTALL_2.1.md`, `docs/CARDPUTER_FIRST_BOOT_2.1.md`,
  `docs/RELEASE_NOTES_2.1.0.md`, `docs/RELEASE_ROLLBACK_2.1.md`,
  `docs/ROADMAP_2.2.md`, `scripts/benchmark_semantic_2_1.py`,
  `tests/test_phase_2_1_rc.py`; pytest 183 passed, 7 Node suites pass.

### Fixed
- Compare Observations previously sent a two-frame question to each single
  image, producing false “identical” answers; neutral describe prompts and
  stopword filtering now produce reliable change reports.
- Compare cancellation now stops/reaps the Portable worker (explicit cancel
  endpoint keyed by `X-KPC-Request-Id`, plus disconnect polling).
- Android release signing is configurable via environment variables with no
  committed keystore/secrets.

### Preserved
- Existing faces/voices, six contour gestures (landmarks opt-in), camera
  privacy, PTT/hands-free/wake/Stop, Bridge approval flow, profile isolation,
  `als-bryce-q4km` default on Portable, no Station inference, no paid calls, no
  hardware flashing, existing production data/config/certs/Bridge credentials
  and lab approvals; preview and rollback entries retained.

## [2.1.0-dev1] — 2026-12-22 — Phase 2.1 development candidate

Development candidate on `feature/v2.1` / preview `:7476` only. Production
`:7475` remains v2.0.1. `server.__version__` stays `2.0.1` for legacy tests;
`candidate_version` is `2.1.0-dev1` in `/api/health` and `/api/briefing`, and
`/api/companion/status` reports version `2.1`.

### Added
- **Deep memory:** per-turn structured conversation digests (entities, decisions, preferences, open tasks/questions, source refs); FTS5 indexed recall with profile scoping and bounded prompt blocks; consented memory proposals; conflict detection/resolution; fact TTL/expiry; correction/deletion propagation to derived summaries and continuity.
- **Continuity Butler:** where work stopped/next step, due resurfacing, snooze/dismiss/complete/reopen, quiet-hours/proactive controls, chat commands and Life tab.
- **Teach Me:** versioned, tested teachable skills (process/pronunciation/household routine/game rule), version history and chat commands.
- **Emotion/attention engine** with decay, presets, reduced motion, mischievous option and reaction previews; original Badgey-inspired eighth face theme while retaining seven prior faces.
- **Compare Observations:** two explicit transient snapshots (camera/screen) with uncertainty, identical-image shortcut and no image retention; result cache for unchanged vision images.
- **Everyday tools:** allowlisted declarative routines with previews, confirmation and receipts; Briefing 2.0 with honest source status; focus/cooking timers; task walkthrough templates with resume; offline notes queue with idempotent sync; flashcards with spaced repetition and import/export; Bridge receipts; Life 2.1 panel with offline clock/timers/notes/calculator/unit conversion and accessibility controls.
- **Expanded arcade:** all eight games retained; added Memory Cards and audio-free Beat Keeper.
- **Multi-device:** device presence, single active-speaker lease, conversation handoff codes with expiry/single-use/idempotent same-device accept/conflict handling; three-client simulation tests.
- **Clients:** Cardputer ADV firmware deliverable (`firmware/cardputer-adv/`, 176 mock tests, compile-only binary SHA-256 recorded, not flashed); Android WebView project (`android/`, 30/30 static checks, no APK built due to missing SDK/JDK/Gradle).
- **Docs/benchmarks:** `docs/PHASE_2.1_RESULTS.md`, `docs/BENCHMARKS_2.1.md`, `docs/RELEASE_ROLLBACK_2.1.md`, `docs/MEDIA_AND_AUDIO_EVALUATION.md`, `docs/ATTRIBUTION.md`, `docs/ANDROID_2.1.md`; benchmark/soak/migration-rehearsal scripts; 15 new behavioral pytest tests and new Node suite.

### Preserved
- Production :7475/:7474 on v2.0.1; existing face themes, voices/personality options, six gestures, snapshot modes, Look screen sharing, PTT/Hands-free/wake/Stop audio paths, Bridge auth/approval loop, profile isolation, exact default model `als-bryce-q4km` on Portable, no Station inference, no paid calls.

## [2.0.1] — 2026-12-22 — LOOI Ultra stabilization (released)

### Fixed
- **Interaction ownership:** one owned turn and mic session per conversation; newest turn supersedes/aborts old responses server- and client-side; Stop cancels pending chat/STT/audio and releases media; delayed mic permission and double-start guarded; hands-free partial/final uploads bounded and late finals ignored.
- **Camera/vision lifecycle:** camera-off, Stop and hidden-tab cancel queued and delayed snapshot work/speech; one-shot tracks released; upload bound and queue state honest; SSH child reaping; expiring observation context; no-save OCR and memory-off honored; derived recall invalidated on fact correction/deletion.
- **Profiles, config and security:** consistent profile checks across history, briefing, conversation, vision, facts and reminders; atomic thread claim; atomic validated config writes with last-known-good recovery and env secrets never persisted; TLS verification honored in voice/STT/embeddings; same-origin CORS default with explicit config for cross-origin (server-side Bridge unaffected).
- **Routing and state:** HTTPS now terminates TLS in a reverse proxy to the single HTTP app (one authoritative state, same URLs); effective chat limits follow the default provider; exact llama.cpp model/health evidence; parallel cached probes; bounded deadlines; Bryce Q4 remains default and embeddings reject Station/localhost.
- **Memory/dialogue:** model-aware context budget preserving system instructions and newest question, bounded reads, error-free dialogue context, maintained summary ranges, date/time/timezone, stricter accidental-tool/reminder intent handling and DST-aware reminders.
- **Everyday reliability:** transactional idempotent reminder ack/snooze/delete and atomic multi-device due claims; offline PWA shell asset cache; corrupt settings recovery; SSE parsing hardening; Bridge changed-payload idempotency 409; version/docs/config/Cardputer contract alignment; strict trivia matching and tri-state 20 Questions.
- **Release:** manifest-based deploy/rollback covering every replaced/added file, hash verification, failure/interrupted-migration recovery; behavioral regressions in `tests/test_stabilization_201.py`; findings ledger and Phase 2.1 roadmap.

## [2.0.0] — 2026-12-22 — LOOI Ultra (released)

### Added
- **Reliable live conversation:** explicit Hands-free session (streaming interim STT over 16 kHz mono WAV, sentence TTS, barge-in, visible Stop), persistent conversation ids and reload-surviving voice/face selection, separate first-text and first-audio latency, long-conversation context with rolling summary + early/relevant turn retention.
- **Look at this:** camera Snapshot / Read label / user-started Live mode (samples only as needed), visible camera state, instant Stop, no frame retention, blur/uncertainty warnings, manual profile switch, wave / look-closer gestures, follow-up questions about the same object.
- **Look at my screen + PC assistance:** native `getDisplayMedia` picker, visible shared surface, fresh capture per question, instant Stop and auto-stop on track end, screen content treated as data (never instructions), read-only PC diagnostics, explicit Samwise Bridge status/task path (Bridge not configured on Station).
- **Memory & personality:** fact provenance, edit/forget, memory off switch, profile isolation, explicit conversation code for cross-device continuation, dismissible check-ins respecting quiet hours, expressive face reactions.
- **Tools & play:** weather (Open-Meteo) and web lookup (Wikipedia) with opt-in internet + visible Web/Local labels and sources; persistent reminders with confirmed save, retry poll and ack; trivia, riddles, 20 questions, camera wave game, standby clock.
- **Integration:** availability chips with honest degradation, text-first tablet layout, machine/feature map, roadmap/checkpoint, deploy/rollback scripts (rehearsed), acceptance probe.

### Preserved
- Live push-to-talk, PCM→16 kHz mono WAV capture, duplicate-hold guard, saved voices/faces (incl. J.A.R.V.I.S./Lens Core), active-model warmup, Kayock Voice/Craft pipeline, local Ollama, Memory Core SQLite, Samwise MCP allowlist.
- Live v1.4.1 service untouched until release approval.

### Verified production release (2026-12-22)
- Promoted to production HTTPS `:7475` with Portable Bryce ALS Q4_K_M (`als-bryce-q4km`) as default; `remote-lan-only` inference verified and Station inference remained blocked.
- Live browser/API smoke passed: typed chat, PTT, hands-free voice/STT/stop, settings persistence, camera/gestures, arcade, reminder create/delete, Lab Readiness, and Bridge pair/transcript/speak/stop/recovery.
- Windows Samwise Bridge Pocket adapter was migrated to production URL `:7475` and verified with its protected token/CA for status, transcript read/drain/replay, speak, duplicate suppression, and mid-playback stop.
- Existing settings, devices, messages, facts, conversations, certificates and database were preserved; synthetic smoke-test records were removed after verification.
- Both FOXAI homepage and Command Center now show Ultra as primary, keep a clearly labeled v1.4.1 rollback card, and retain the `:7476` development preview. No unrelated cards were removed.
- Full pytest and Node suites passed; physical cold-reboot, browser permission-after-reboot, and hands-on device/speaker checks were deferred (not claimed).
- v1.4.1 remains recoverable via `v1.4.1` tag and `scripts/rollback_looi_ultra.sh`.

## [1.4.1] — 2026-12-17 — Speech recognition repair

### Fixed
- **Local STT** defaults to the proven **PCM → 16 kHz mono WAV** capture on all platforms (not only iPhone). Physical Windows v1.4.0 sessions uploaded corrupt MediaRecorder webm that Craft STT rejected (`EBML header parsing failed` / audio convert 502).
- **Auto** recognition prefers Classic browser STT when available, with Kayock Local as fallback — avoids trapping Windows on a failing Local-only path.
- Push-to-talk / Local STT finals are **no longer dropped** during TTS echo-mute windows.
- STT convert failures surface explicit Craft/ffmpeg diagnostics instead of generic offline wording.
- MediaRecorder Local STT remains available for debug (`localStorage.kpc_force_mediarecorder=1`) and now stops without timeslice chunks.

### Preserved
- Six Face Gallery themes; 73+ Voice Gallery voices; HAL / Lens Core; personality profiles; Connected Intelligence.
- Classic continuous, PTT, wake listening; iPhone PCM/WAV; Windows can still use MediaRecorder when forced.
- Service worker still bypasses non-GET `/api/*` (no fake offline STT JSON).

### Verified
- Live Pocket → Voice SDK 3.2.0 → Portable Craft STT transcription of spoken WAV (not health-only).

## [1.4.0] — 2026-12-17 — Voice Personality Edition

### Added
- **Voice Gallery** in Settings: live discovery of Kokoro / Piper / RVC voices, previews, favorites, speed control, per-face and per-mode voice overrides, restore defaults.
- Suggested face→voice defaults (Classic→onyx, Little Robot→af_sky, Lens Core→`lens_core`, Federation→federation_computer, Holographic→fenrir, Pixel Bot→data).
- Optional **personality style profiles** (independent of face, voice, and intelligence).
- `GET /api/voices`, `GET /api/voices/defaults`, `POST /api/voices/preview`.
- Optional Piper **Lens Core** voice (`lens_core`) via Portable HAL-9000 ONNX (Apache-2.0 weights; film-data rights noted).

### Integrates
- Kayock Voice SDK **3.2.0** network voice discovery + portable routing for non-Station voices.

### Preserved
- Six Face Gallery themes; Connected Intelligence profiles; iPhone PCM/WAV + Windows Local STT; camera privacy; Hybrid/Premium/Native TTS modes.

## [1.3.0] — 2026-12-17 — Connected Intelligence Edition

### Added
- Intelligence profiles: **Quick** (`deepseek-r1:1.5b`), **Smart** (`llama3.1:8b-instruct-q2_K`), **Deep** (`deepseek-r1:latest`) with failover chains.
- Settings Intelligence profile selector; chat requests send `profile` for routing.
- Provider dashboard states: `healthy` | `degraded` | `unavailable` | `optional` | `auth_required` | `disabled`, plus latency, capabilities, and actionable diagnostics.
- Restricted Samwise MCP client (memory_* allowlist only; admin-gated `tools/call`; no shell/admin).
- Optional Qdrant semantic memory helpers (`pocket_companion_memory`); local SQLite remains default.
- `GET /api/intelligence/profiles`, `POST /api/intelligence/mcp/call` (admin).
- Station model latency bench: `benchmarks/intelligence_v13.json`.

### Fixed / clarified
- `speech_adapter` retired as critical: Station `:8768` is Kayock Writer → disabled / optional.
- Ollama `als-bryce-q4km:latest` remains skipped (missing SSM tensor) with explicit skip reason.
- llama.cpp `:11436` reported honestly when forward is up but upstream returns empty.
- LocalForge companion shown as `auth_required` (pairing), not a hard failure.
- DeepSeek-R1 empty-content (thinking-only) responses fail over instead of blank bubbles.

### Preserved
- All six Face Gallery themes from v1.2.0.
- iPhone PCM/WAV Local STT and Windows MediaRecorder from v1.1.9.
- Onyx / Hybrid / Device Native TTS; camera privacy + hardware release.
- No mandatory paid APIs; no invented live endpoints; no ChatGPT inference via MCP claims.

### Notes
- Samwise MCP Bridge and ALS stay **disabled** until a live verified base_url + token are configured.
- Qdrant is reachable with `nomad_knowledge_base` only; companion collection stays off until enabled.

## [1.2.0] — 2026-12-17 — Personality Edition

### Added
- Face SDK with shared emotion/state model (`face-sdk.js`).
- Six selectable faces: Classic Samwise, Little Robot, Lens Core, Federation Computer, Holographic AI, Pixel Bot.
- Settings Face Gallery with live previews, accent/glow/animation/idle/scale controls.
- Optional per-mode face overrides (Desktop / Bedside / Portable / Starship).
- Product homepage Face Gallery section; Pixel Bot documented as Cardputer-ready.
- `docs/FACE_SDK.md` architecture + Cardputer mapping notes.

### Preserved
- iOS PCM/WAV Local STT and Windows MediaRecorder pathways from v1.1.9.
- Classic / Kayock Local / Auto recognition; Onyx / Device Native / Hybrid TTS.
- Camera privacy + hardware release; vocabulary; Voice SDK / Craft STT contracts.

### Notes
- Face themes are render-only — no coupling to mic, STT, TTS, or memory.
- Physical iPhone Face Gallery UX should be spot-checked after hard-refresh to SW `kpc-shell-v1.2.0`.

## [1.1.9] — 2026-12-17 — Stable

### Verified
- Physical **iPhone** Kayock Local STT works (PCM → 16 kHz mono WAV capture).
- Physical **Windows** Kayock Local STT works over the same HTTPS origin.
- Classic recognition, Auto mode, Onyx / Device Native / Hybrid TTS preserved.
- Camera opt-in + hardware release preserved.
- Custom Kayock vocabulary preserved.
- Voice SDK 3.1.x + Craft STT 1.1.0 compatibility preserved.

### Changed
- iOS / mobile Safari Local STT uses ScriptProcessor PCM→WAV (avoids incomplete Safari `audio/mp4` MediaRecorder containers).
- Windows / Chromium keeps MediaRecorder (webm/opus preferred).
- MediaRecorder stop waits for final `dataavailable` chunk.
- Product homepage at `/product/` (GitHub Pages mirror under `docs/`).
- Public docs use `<STATION_LAN>` placeholders instead of private addresses.

### Not claimed in this freeze
- Cardputer ADV hardware integration (documentation only).
- Long-session continuous listen stress on iOS.
- Public internet exposure hardening beyond LAN assumptions.

## [1.1.8] — 2026-12-16
- Local STT test button + corr_id traces for iPhone evidence gathering.

## [1.1.7] — 2026-12-16
- Camera lifecycle: release hardware tracks before mic/STT; no silent re-open.

## [1.1.6] — 2026-12-16
- Service worker no longer intercepts non-GET `/api/*` (fixes fake `offline` on Safari multipart STT).
- HTTPS Pocket restarted in lockstep with HTTP.

## [1.1.5] — 2026-12-16
- Speech intelligence: Kayock vocabulary corrections + Whisper initial_prompt.
- Latency helpers and history/context tuning.

## [1.1.4] — 2026-12-15
- Mic reliability edition; camera privacy defaults; hybrid recognition defaults repaired.

## [1.1.3] — 2026-12-15
- Hybrid device-native + Kayock Premium voice providers (introduced mic regressions later repaired).

## [1.1.2] — 2026-12-14
- Responsiveness / latency pass; known-good Classic recognizer baseline for later restores.

## [1.1.1] — 2026-12-14
- Microphone regression repair from 1.1.0 wake-word / dual-SR defaults.

## [1.1.0] — 2026-12-13
- Wake word + dual recognition experiments (later rolled back as defaults).

## [1.0.0] — 2026-12-12
- Initial local-first companion: face engine, modes, Ollama chat, Kayock Voice TTS, PWA shell.
