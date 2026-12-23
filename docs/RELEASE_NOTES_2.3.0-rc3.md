# Pocket Companion 2.3.0-rc3 — Echo Show, Kitchen Scan, Quiet Desk & Living Companion (release candidate)

Date: 2026-12-23 · Tag: `v2.3.0-rc3` · Preview: `https://<station>:7476/`

Built from published `v2.3.0-rc2` (`ddd8631`). RC3 is one integrated build
from RC2. Production `:7475` remains on verified v2.2.3 until Eric completes
the short hands-on acceptance checklist and approves promotion to v2.3.0.
No machine reboot or Cardputer flash is part of this release.

## Highlights

### 1. Amazon Echo Show and Silk support
- New `web/js/silk.js` detects Silk/Amazon devices and small landscape touch
  screens. It adds a compact touch-friendly dock, larger type and touch
  targets, and an optional full-screen face view.
- Auto-hide controls: `Settings` has `autoHideControls` (`auto | on | off`) and
  `autoHideSeconds` (3–60 s, default 9). In `auto`, Silk/Amazon or a small
  landscape touch screen fades the controls into a full-screen animated face.
  A tap on the face restores controls. A compact dock keeps the active recipe
  step, named timers, camera/mic indicators and Stop reachable while hidden.
- Audio unlocks on the first user gesture. Camera and mic permission failures
  show clear status and do not break the face. Sleep/wake, `pageshow`,
  `online`/`offline` and reconnect events refresh state safely.
- Capability guards protect browsers without `SpeechRecognition`, service
  worker, battery API or WebAudio.
- Desktop Windows/Ubuntu, iPhone and Android layouts keep their normal
  behavior. `web/css/silk.css` adds the touch and small-landscape rules.

### 2. Kitchen Companion recipe-card scanning
- `POST /api/life/recipes/scan` accepts a photo (JPEG/PNG/WebP) or PDF of a
  privately owned recipe card. Images use the existing camera + LAN
  Portable vision/OCR pipeline (`vis.analyze` with `RECIPE_CARD_PROMPT`).
  Text PDFs use a dependency-free PDF text extractor (`extract_pdf_text`).
  Image-only PDFs return a clear 422 message.
- The scan returns an editable draft: title, servings, prep/cook times,
  ingredients, steps, tags, attribution and source URL. Temperatures and
  timings are extracted into the description/tags because the recipe table
  has no dedicated columns. Low-confidence or unreadable tokens are flagged
  for correction; the user edits the draft before saving.
- Saved scans use the existing `POST /api/life/recipes`. `PATCH
  /api/life/recipes/{id}` now accepts full edits to title, description,
  servings, prep/cook minutes, ingredients, steps, tags, attribution and
  source URL. The kitchen library stays searchable; favorites, shopping list,
  imports and attribution are preserved.
- Kitchen mode shows the scan card, camera/file capture, the editable draft
  with uncertain-item flags, and an Edit form for saved recipes. Large-text
  hands-free cooking keeps step narration, repeat/next/back, portion scaling
  and multiple named timers.
- No HelloFresh proprietary cards, photos, trademarks or recipe text are
  bundled. The seeded examples remain project-authored CC0 recipes.

### 3. Quiet Desk and Meeting Mode
- New `web/js/quiet-mode.js` (`KPCQuiet`) provides Quiet and Meeting states
  with a snapshot/restore controller. Quiet mode suppresses unsolicited
  speech and automatic sounds and lowers reply volume. Meeting mode, manual
  call state, or the optional local call hint suppresses all speech and strips
  volume while keeping reminders, lab status and suggestions visible.
- Desk mode now includes a Quiet Desk card: Normal audio, Quiet on, Meeting
  mode, In a call, a volume slider, and an optional local call hint checkbox
  with status. The hint uses microphone loudness over time only (RMS
  classifier over the last 20 s). It captures no call content, words or
  recordings and is labeled as a hint.
- Leaving Desk restores the previous voice volume, sound settings,
  spontaneous speech, awareness speech and quiet-hours values. Quiet mode
  gates awareness reactions, presence speech and sounds through
  `web/js/awareness.js`, `web/js/voice.js` and `web/js/mode-engine.js`.
- The main screen has a Quiet toggle; voice commands and settings stay
  consistent with the visual state.

### 4. More expressive living companion
- RC2 Smart Awareness, room recognition, food/drink reactions and all 16
  main-face props are preserved.
- Dining now listens for `kpc-awareness-action` events and naturally eats,
  sips or cheers when awareness evidence supports it. It uses the same
  main-face prop/state counters as the manual controls, so props are not
  duplicated. Unknown/trigger-false events are ignored; cooldowns, evidence
  and manual overrides remain in the awareness engine. The awareness reaction
  line stays visible after render.
- New optional `orb` face (9th theme): an original glowing orb with
  state-driven listening, thinking, speaking, sleep and idle animation plus
  audio-level response. No external images are used. Default orb voice is
  `af_sky`.
- Optional Mid-World profiles: Stuttering Bill (`midworld_bill`) and Andy the
  Messenger Robot (`midworld_andy`). “Long days and pleasant nights” replies
  exactly “And may you have twice the number, sai.” Bill and Andy use
  deterministic original phrase/style helpers before the LLM. Andy offers
  clearly fictional, deterministic horoscopes. Profiles stay optional.
- Advanced Companion's signature greeting, real giggle and expressive robot
  sound palette are preserved. Voice research is in
  `docs/VOICE_BENCHMARK_2.3.md`: VoiceStudio is documented as AGPL-3.0 with
  non-commercial default model weights and is not integrated. Eric's approved
  voice and Comic Reader narration are unchanged.

### 5. Internet and weather
- Outbound lookup remains approved and enabled on Station production and
  preview with Pueblo, Colorado configured. This is outbound lookup only; it
  does not expose the LAN to the public internet.
- `server/tools.py` uses a descriptive User-Agent with the project URL
  (`KayockPocketCompanion/2.3.0 (+https://github.com/kayock/Kayock-Pocket-Companion;
  local LAN companion) httpx`) and HTTP 403/429 error hints with source
  links. Wikipedia HTTP 403 is fixed.
- Weather defaults to Fahrenheit/US units (`tools.weather_units: "imperial"`)
  unless set to `metric`. Wind is normalized to mph. `/api/tools/config`
  exposes `weather_units`.
- `web/js/app.js` refreshes `/api/tools/config` and keeps the UI internet
  indicator synchronized with the server and device settings.

### 6. Release qualification and docs
- Preserved: Bryce Q4 default on Portable with real model/host status
  (`als-bryce-q4km` via `http://10.0.0.45:11435`), remote-LAN-only inference
  on Station, all 12 Life Modes, arcade, memory, Samwise Bridge, reminders,
  setup wizard, existing data, voices, profiles, PWA and device settings.
- Added `tests/test_rc3_features.py` (15 tests),
  `tests/js_rc3_features.test.js` (94 checks) and
  `tests/browser_echo_quiet_scan_23x.test.js` (17 groups: Echo Show/Silk
  layout, auto-hide/dock, quiet/meeting restore, mocked scan/edit, Dining
  awareness, orb states, settings save, desktop layout and an older/limited
  browser without recognition/service worker/battery/WebAudio).
- Added `docs/VOICE_BENCHMARK_2.3.md`, this file,
  `docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md` and
  `docs/ROLLBACK_2.3.0-rc3.md`; updated licenses, notices, credits, README,
  CHANGELOG and the product page. RC1/RC2 docs remain historical.
- Screenshots for RC3 are in `docs/screenshots/v2.3.0-rc3/` (55 PNGs:
  Echo Show auto-hide/dock/kitchen, scan draft and scanned recipe, Desk quiet
  meeting, Dining awareness, orb states, and preserved desktop/phone/tablet
  awareness and face prop screens).

## Verification (exact results, 2026-12-23)

### Automated (synthetic)
- **Python full suite:** `268 passed` (includes the 15 RC3 tests and
  migration/rollback suites). Command: `pytest -q`.
- **Node suites:** all `tests/js_*.test.js` passed, including
  `js_rc3_features` 94 checks, `js_awareness_23x` 133 checks,
  `js_life_modes_23x`, `js_companion_2_1`, `js_arcade`,
  `js_face_eyes_only`, `js_gesture_*`, `js_sound_library`, `js_voice_*`.
  `node scripts/benchmark_voice_2_1.mjs` completed with synthetic timing
  results.
- **Browser (Playwright Chromium, preview `:7476`, fake media devices):**
  - `browser_echo_quiet_scan_23x`: **17 groups passed**.
  - `browser_life_modes`: **14 groups passed**.
  - `browser_awareness_faceprops_23x`: **29 groups / 29 checks passed**.
  - Tests use scripted events, mocked `/api/life/recipes/scan` and mocked
    awareness where noted. They prove contracts, layout, state restore and
    cleanup. They do not prove real Silk rendering, physical touch accuracy,
    real camera/mic prompts or real recipe OCR quality.

### Real LAN checks on preview `:7476` (not synthetic)
- **Chat:** POST `/api/chat` (`"Reply with exactly: OK"`, `profile=quick`)
  returned HTTP 200 `{"reply":"OK","provider":"llama_cpp",
  "model":"als-bryce-q4km","host":"Portable"}` in 6.56 s. This used the real
  remote LAN Bryce Q4 model on Portable; Station did not run inference.
- **Voice:** POST `/api/speak` for “Long days and pleasant nights, sai.”
  returned HTTP 200, 98,348 bytes, 24 kHz mono 16-bit PCM WAV in 1.00 s via
  the real Portable LAN voice service (`https://10.0.0.45:8766`).
- **Vision:** `/api/vision/status` reported Healthy: Portable vision
  (Qwen3-VL-8B) + Tesseract OCR 5.5.0. POST `/api/vision/analyze` with a
  generated test image containing “POCKET 23” returned HTTP 200, worker
  `portable-qwen3-vl-8b+tesseract`, OCR text `PokeT23`, and correctly flagged
  `blurry:true`, `uncertain:true`, `low_res:true`, `frame_retained:false` in
  18.86 s. This is a real worker call, not a recognition-accuracy claim.
- **Weather:** POST `/api/tools/weather` for Pueblo, Colorado returned HTTP
  200, source `web`, `units:imperial`, overcast 18.3°F (feels like 10.2°F),
  wind 5.2 mph, humidity 78%, with Open-Meteo source links.
- **Lookup:** POST `/api/tools/lookup` for Saturn returned HTTP 200 with
  source `web` and a Wikipedia Saturn summary. Wikipedia HTTP 403 no longer
  occurs with the descriptive User-Agent.
- **Config/health:** `/api/health` reports `version: 2.3.0-rc3`,
  `inference_mode: remote-lan-only`; `/api/tools/config` reports
  `internet_enabled:true`, `weather_location: Pueblo, Colorado`,
  `weather_units: imperial`.

### Physical (pending Eric)
- No physical device test is claimed passed in RC3. Complete
  `docs/PHYSICAL_TEST_CHECKLIST_2.3.0-rc3.md` on the kitchen Echo Show and
  other real devices on preview `:7476` before promoting to v2.3.0.

## Known limitations / honest notes
- Recipe photos depend on the Portable vision/OCR worker. The uncertainty
  flags are heuristic; users must review the editable draft. Image-only PDFs
  do not run OCR and return a clear error.
- The local call hint is a loudness heuristic, not a call-state detector. It
  is opt-in and never captures content.
- Auto-hide and Silk support were verified with synthetic Chromium viewport
  and user-agent tests; physical Echo Show touch, wake and permission prompts
  still need Eric's hands-on pass.
- VoiceStudio was evaluated for licensing and fit, not installed or bundled.
  No audio-quality score is claimed. The approved voice and Comic Reader
  narration were not changed.
- Mid-World replies are deterministic canned behaviors for the greeting and
  horoscope examples; other replies use the existing LLM style path.
- Production `:7475` was not modified by RC3 work. No reboot or Cardputer
  flash was done.

## Upgrade / rollback
- Preview candidate only: restart `kayock-pocket-companion-preview` on the
  Ultra worktree (`:7476`).
- Rollback: see `docs/ROLLBACK_2.3.0-rc3.md` (return preview to
  `v2.3.0-rc2` / `ddd8631`; production stays on v2.2.3).
- After Eric's acceptance pass, promote the qualified build to production as
  v2.3.0 with a verified backup, publish the stable GitHub release, update the
  homepage, and verify persistence and production health.
