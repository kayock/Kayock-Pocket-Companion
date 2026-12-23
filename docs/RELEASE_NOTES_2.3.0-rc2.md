# Pocket Companion 2.3.0-rc2 — Smart Awareness & Living Companion Edition (release candidate)

Date: 2026-12-23 · Tag: `v2.3.0-rc2` · Preview: `https://<station>:7476/`

Built from published `v2.3.0-rc1` (`d27a5cc`), whose 12 Life Modes Eric tested
physically. Production `:7475` remains untouched on verified v2.2.3 until
hands-on approval of RC2. All faces, voices, games, memories, Samwise Bridge,
Arcade, Lab Readiness, PWA behavior, LAN-only inference policy, Bryce Q4
default on Portable and standalone compatibility are preserved. No Cardputer
firmware was flashed or changed.

## Highlights

### 1. Integrated full-face props (no pop-up feel in social modes)
- Original vector props now draw **directly on the main `#face` canvas** through
  the established FaceHost renderer (`web/js/face-props.js` + post-render hook
  in `web/js/face-sdk.js`). No preview widget, extra canvas or pop-up window is
  created.
- **16 original props:** hamburger (`burger`: bites shrink the burger with
  disappearing pieces and crumbs), drink sip (`sip`: glass raise/tilt),
  clinking glasses (`cheers`), popcorn (`popcorn`), yawn (`yawn`), sleeping
  (`sleep`: Zzz), birthday cake and candles (`cake`), musical notes (`notes`),
  playful pet paw/animal reaction (`pet`), curiosity (`curious`), surprise
  (`surprise`), laughter (`laugh`), celebration (`celebrate`: hat, confetti,
  streamers), reading (`read`: open book), clap (`clap`) and focus check-in
  (`focus`).
- Props use existing original audio palette and mode sounds; all artwork is
  original procedural canvas drawing (CC0), with no third-party images,
  fonts, or added sound files.
- **Dining, Party and Pet Companion** are now `immersive` modes: the main face
  stays large and expressive above a compact bottom control dock; props animate
  on that same face. The old separate plate/glass scene, party floor/confetti
  host and pet SVG host are detached/hidden while immersive. **Bedtime and Date
  Night** environments and **Kitchen, Study, Stargazer**, etc. keep their
  content panels and animated corner companion.
- Mode switches and exits cancel any active prop, hide the mode toast and
  clear stale timers so neither a prop nor a toast bleeds into the next screen.

### 2. Opt-in Smart Awareness behavior engine
- Default **off**. Enabling it shows a visible HUD ("Awareness on · camera
  off/live" + **Stop**) and never starts the camera by itself. Camera remains
  an explicit second opt-in; **Stop** (HUD, panel, voice or settings) instantly
  disables awareness, cancels awareness-sourced props, stops timers and
  releases the camera track (`hardwareHeld: false`).
- Pure testable core `web/js/awareness-core.js`: local 48×36 pixel features
  (16 numeric features + low-light), temporal evidence (default 2 samples
  within 18 s and stable ≥1.2 s), confidence thresholds per scene, scene-change
  reset, repeated-object blocking, cooldowns (35–180 s), global 6 s spacing,
  priority system (celebration 10 → toast 8 → popcorn 7 → food/drink 6 →
  instrument/pet 5 → book 4 → workspace 3 → low-light wind-down 2), manual
  overrides and gating.
- Recognized scenes / reactions: food → burger, drink → sip, raised glass →
  cheers, popcorn → popcorn, workspace → focus check-in, book → read,
  instrument/music → notes, pet → pet, celebration/cake → celebrate, sustained
  low light in the late evening → soft yawn. Gestures from the existing path
  add `thumbs_up`/`victory` → celebrate. Unknown or low-confidence scenes get
  **no action**.
- Deep recognition uses **only** the existing LAN vision worker via
  `POST /api/awareness/scene` (`vis.analyze` → `server/awareness.py`). Station
  never loads inference models (`station_inference: false`) and nothing is
  uploaded to the cloud (`cloud_upload: false`). Local JSON cues cannot carry
  image data. Offline/busy worker responses fall back to local cues only with
  "no guessing" status.
- Gating respects quiet hours, focus/manual modes, sleep, speaking/listening
  conversation (props resume only after speech ends), room `quiet` tags,
  user overrides ("mute", "treat as", "not now 10 min") and the room/activity
  mismatch state. Spoken reactions are off by default and never interrupt
  speech, quiet hours or focus.
- No unrequested recording, frame retention or storage: frames are sampled
  transiently from `#camera` into a small in-memory canvas, the deep frame is
  POSTed once and discarded. No `MediaRecorder`, IndexedDB, localStorage
  frames or `toDataURL` uploads. Presence reports `recording: false`,
  `recordingToDisk: false`, `networkUpload: false`.

### 3. Room learning from confirmed examples
- Panel: **Capture visual example** → **Confirm & save room** with name and
  optional tags (`kitchen`, `quiet`, etc.). Requires two or more confirmed
  examples before a room can match (`roomMinSamples: 2`, similarity ≥0.84,
  ≥0.90 in low light, scene-tag compatibility). Unfamiliar rooms stay unnamed
  and are never assumed.
- Backend `server/awareness.py` stores only room name, tags, a numeric feature
  signature and timestamps in SQLite `awareness_rooms` (per `profile_id`).
  Records are listable, renamable, clearable, deletable ("Forget"), and expose
  `stores_images: false`, `raw_frames_stored: 0`. Tests assert no base64/image
  data appears in stored records.
- "That's not this room" overrides a match; activity override select lets the
  user mute or say what they are doing. No person identification: prompts forbid
  it, identity keys/text are discarded by normalization, and no face
  recognition is used.

### 4. Research-informed behavior library
- Added research notes in `docs/BEHAVIOR_RESEARCH_2.3.md` and a prioritized
  reviewer roadmap in `docs/ROADMAP_2.3_RC2.md`; behavior/trigger list for Eric
  in `docs/AWARENESS_2.3.md`.

## New files
- `web/js/face-props.js` — 16 original full-face props + priority director.
- `web/js/awareness-core.js` — pure features, room matching, BehaviorEngine.
- `web/js/awareness.js` — opt-in runtime, HUD, panel, rooms, overrides, logging.
- `server/awareness.py` — SQLite room records, norm/match helpers, router.
- `tests/js_awareness_23x.test.js` — 133 checks.
- `tests/test_awareness_23x.py` — 16 tests.
- `tests/browser_awareness_faceprops_23x.test.js` — synthetic Playwright test
  (29 groups) covering desktop 1280×900, phone 375×667, tablet 820×1180.
- `docs/AWARENESS_2.3.md`, `docs/BEHAVIOR_RESEARCH_2.3.md`,
  `docs/ROADMAP_2.3_RC2.md`, `docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc2.md`,
  `docs/ROLLBACK_2.3.0-rc2.md`, this file.
- Screenshots `docs/screenshots/v2.3.0-rc2/` (45 PNGs: desktop all 16 props,
  phone/tablet props and modes, awareness panel/book/low-light/room learning).

## Changed
- `web/js/face-sdk.js`: FaceHost prop director hook, update/draw after render.
- `web/js/app.js`: `KPC.triggerFaceProp` / `faceProp` / `cancelFaceProp` /
  `facePropActive`, awareness runtime, camera-state callbacks, voice commands
  "smart awareness on/off/stop" (never auto-start camera), awareness defaults.
- `web/js/mode-engine.js`: `ctx.prop`, `data-lifeModeStage` (`immersive` /
  `corner`), cleanup on deactivate.
- `web/js/modes/dining.js`, `party.js`, `pet.js`: prop triggers + `immersive: true`.
- `web/index.html`: Awareness button; loads `face-props.js`,
  `awareness-core.js`, `awareness.js` before `app.js`.
- `web/settings.html`: Smart Awareness section (defaults off, deep on, speech
  off); Voice & mic section preserved.
- `web/css/life-modes.css`: immersive face framing/dock, awareness HUD/panel,
  responsive phone/tablet rules.
- `web/sw.js`: caches new modules, shell cache `kpc-shell-v2.3.0-rc2`.
- `server/main.py`: `awareness_mod.init_db()`, router include,
  `POST /api/awareness/scene` (LAN-only, byte limit, 429/503 handling,
  `station_inference: false`, `frame_retained: false`).
- Version bumped to `2.3.0-rc2` across active web/server/tests/scripts and
  documented in `/api/health`.

## Verification (synthetic vs physical)
- **Synthetic (automated, this candidate):**
  - Python: full suite `253 passed` (includes 16 new awareness tests:
    room CRUD/validation/isolation/match evidence/scene failure/normalize/
    identity discard/router/scene endpoint mocked LAN worker/offline 503/busy
    429/oversize/local JSON image ignored/no Station inference).
  - Node: `js_awareness_23x` 133 checks, `js_life_modes_23x`, `js_arcade`,
    `js_companion_2_1`, `js_face_eyes_only`, `js_gesture_*`,
    `js_sound_library`, `js_voice_*` all passed.
  - Browser (Playwright Chromium, fake media devices, mocked
    `/api/awareness/scene`, isolated preview `:7476`):
    `browser_awareness_faceprops_23x` 29 groups passed across desktop/phone/
    tablet: all 16 props change main `#face` pixels and create no preview
    canvas; Dining/Party/Pet immersive geometry and baked props; Bedtime/Date/
    Kitchen/Study preserved; awareness panel/HUD; no auto camera; camera track
    live + indicator; temporal evidence; speech interruption/resume; offline
    worker; low-light yawn; override mute; room capture/confirm/match/override
    with numeric-only storage; instant HUD Stop releases camera and timer;
    reload keeps opt-in but never starts camera. `browser_life_modes` 14
    groups passed. Screenshots visually inspected for desktop, phone and tablet.
  - All tests are **synthetic** (scripted observations, mocked LAN worker or
    fake camera). They do not prove real-world recognition accuracy, real room
    lighting performance, physical mic/camera hardware, Cardputer behavior or
    the real LAN vision model's labels.
- **Physical (pending Eric):** see
  `docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc2.md`. No physical test is claimed
  passed in RC2. Production promotion waits for that hands-on approval.
- **Not run:** Comic Reader workloads were not touched or tested; no Cardputer
  flashing; production `:7475` hashes/health verified unchanged around deploy.

## Upgrade / rollback
- Preview: restart `kayock-pocket-companion-preview` (isolated `:7476`).
- Rollback: see `docs/ROLLBACK_2.3.0-rc2.md` (revert to `v2.3.0-rc1` tag or
  production v2.2.3 remains active on `:7475`).
