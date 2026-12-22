# Pocket 2.0 feature — gestures, expressive Eyes Only, camera attention

**Branch:** `feature/pocket-gesture-expressions`  
**Base tag:** `ultra-rc-2026-12-22` (unchanged and recoverable)  
**Preview only:** `https://10.0.0.202:7476/`  
**Live Pocket:** unchanged at v1.4.1 on `:7475`; Comic Reader, Fleet Monitor and Windows untouched.

## What was added

### Gesture interaction (opt-in camera session only)

Dependency-free local recognizer in `web/js/gesture-engine.js`:

- Classifies 21 hand landmarks (when available) plus a lightweight 64×48
  pixel/contour classifier. OK sign falls back to hand landmarks when the pixel
  contour does not match a ring.
- Gestures require a stable confident reading and a release before another
  trigger. Unknown or ambiguous poses do nothing. There is a short cooldown.
- Sampling runs at 8 fps maximum, only while the user has explicitly enabled
  the camera. It pauses on hidden tab, missing camera, low light, camera
  shutoff or Gestures off.
- Frames are never stored, uploaded, or used for identity. The ephemeral canvas
  is cleared after every frame. No new cloud calls, no Station inference, no
  motors.

| Gesture | Action |
| --- | --- |
| Open-palm wave | Wave back |
| Thumbs up | Celebrate |
| Thumbs down | Look disappointed |
| Victory sign | Wink |
| Raised finger | Pause speech in place; Resume speech in Look |
| OK sign | One pending snapshot to Portable vision, only if armed in Look |

The older Ultra wave/cover motion watcher was retired so it cannot take
accidental snapshots or duplicate wave handling.

### Expressive Eyes Only engine

`web/js/expression-engine.js` procedurally combines eye shape, gaze, blink
speed, breathing, brightness, asymmetry, tilt, squash/stretch and timing.
Reactions are driven by context, with smooth envelopes and varied timing
rather than looping GIFs:

- Contexts: listening, thinking, speaking, confusion, success, interruption,
  silence, returning to view, games, plus a playful idle scheduler.
- Presets: Off, Subtle, Normal, Lively.
- Reaction gallery and preview in Settings; all seven existing faces remain.
- Situational gesture reactions: wave back, celebrate, disappointed, wink,
  pause speech, OK snapshot focus.

### Camera attention

With the camera explicitly on, eyes follow the existing person-position path
from `presence.js` and glance toward a detected hand. The engine uses position
only, not identity. Hand attention clears when the hand leaves view or the
camera stops. Gesture and game tracking pause on hidden tabs; returning to a
visible tab resumes the camera and gestures only if the user left the camera
on.

### Preview Fenrir voice-route fix

`server/providers.py` now retries a remote `Unknown voice` 404 with the
provider's engine profile from its `/voices` list (for example
`fenrir -> am_fenrir`, `onyx -> am_onyx`). Preview `/api/speak` with
`voice: "fenrir"` and `"onyx"` returned HTTP 200 WAV via the fallback log.
Live routes that accept the voice directly are untouched; live was not
restarted or modified.

## Verification — preview only

All checks ran against `https://10.0.0.202:7476/` with the preview service
restarted; live health stayed `v1.4.1` with the same active timestamp.

### Automated checks

- Full pytest: **137 passed**.
- Node tests: `js_gesture_expressions.test.js`, `js_voice_controls.test.js`,
  `js_face_eyes_only.test.js`, `js_arcade.test.js` — all passed.
- JavaScript syntax checks passed.

### Focused browser harness (Chromium, fake camera for deterministic cases)

`ALL OK` against preview, with zero browser errors:

- Settings: all seven faces, four presets, 21 reaction chips, gallery preview,
  Off disables procedural reactions.
- Eyes Only main view works after saving settings and reload.
- Look drawer: Gestures on/off, OK arm/disarm, Resume speech, privacy hint
  text still present.
- Explicit camera on starts gestures at 7.5 fps sampling (8 fps cap), zero
  gesture triggers and zero vision calls without a hand.
- Low-light frame pauses classification and shows the waiting status.
- Repeat/release gate: holding thumbs up triggers once, release then new
  stable pose triggers again; ambiguous frames do nothing.
- Four gesture reactions (wave, thumbs up, thumbs down, victory) update status
  and expression; wink transition ramps smoothly up and back down.
- Raised finger suspends real browser speech playback in place; Resume speech
  restores running audio. No speech text was cleared.
- OK without arming: no vision request. Armed OK: exactly one real
  `/api/vision/analyze` request reached Portable vision, returned a result,
  disarmed after use, and kept the camera/gesture session on. No frames were
  retained or stored.
- Hand attention glances right and clears; person attention updates the
  engine input; gesture controller stats report zero uploads, zero cloud
  calls, zero retained/stored frames, no identity recognition, no motors.
- Hidden tab pauses gestures with `tab_hidden`; visible tab resumes camera
  and gestures when the camera preference stayed on.
- Camera shutoff releases all video tracks (`ended`), stops gestures,
  disarms OK snapshot, and leaves OK unable to call vision.
- Layouts: 1360×900 desktop and 390×844 phone have no horizontal overflow;
  phone Look drawer is full-width and arm button is visible; phone settings
  shows seven faces and 21 reaction chips.
- Frame rate: page animation loop ~60.8 fps; gesture sampling 7.5 fps against
  an 8 fps cap.
- Station resource use: preview service about 122 MiB RSS and 0.8% CPU after
  the run; test Chromium about 225 MiB RSS and 5.1% CPU during the synthetic
  run. Vision inference ran on Portable, not Station.

### Existing feature rechecks (preview)

- Spoken **Stop**: interrupted hands-free speech and returned to listening;
  no chat request was sent after Stop; hands-free turned off cleanly.
- **Pocket bridge**: pair, status, speak, stop, disconnect passed in the
  existing extra preview harness.
- **Look**: snapshot/vision path and Look drawer controls passed, including
  the armed OK gesture snapshot described above.
- **Settings persistence**, arcade draw, phone drawer and desktop checks
  passed in the existing extra preview harness.

### Real camera vs fixtures/simulation

**Real camera (NexiGo N930AF webcam, no fake-device flag, explicit Cam click):**

- Opt-in camera session opened one real video track at 320×240.
- Gesture engine sampled it at 7.1 fps with the 8 fps cap and no false
  triggers over about 7 seconds.
- The room was low light, so the engine correctly reported low light and
  waited for more light; no gesture, vision upload, or retained/stored frame
  occurred.
- Clicking Cam off ended the real video track (`readyState: ended`) and
  stopped gestures.

**Fixtures / simulation (deterministic browser CDP tests and Node fixtures):**

- All six gesture recognitions: open-palm wave, thumbs up, thumbs down,
  victory, raised finger, OK sign (landmark and pixel/contour fixtures).
- Repeat/release gate, ambiguous pose rejection, unknown pose rejection.
- Low-light gating, camera-missing pause, hidden-tab pause, camera shutoff.
- Gesture actions: wave back, celebrate, disappointed, wink, pause/resume
  speech, armed/unarmed OK snapshot, hand/person attention and expression
  transitions.
- Reaction gallery, presets, contexts and idle reactions.

**Not verified with a real hand in front of the camera:** actual physical hand
gesture classification and real-hand OK snapshot. The agent cannot perform a
physical hand gesture; use the checklist below with Eric's hand in good light.

## Gesture demonstration checklist (Eric, preview)

1. Open `https://10.0.0.202:7476/` in good light. Confirm the camera is off
   and gestures say they wait for explicit Camera on.
2. Open **Settings → Expressive Behavior · Eyes Only**. Try Off, Subtle,
   Normal and Lively. Tap a reaction chip to preview it on the Eyes Only card.
   Confirm all seven faces are still listed.
3. Back on the main view, click **Cam** explicitly. The camera indicator turns
   on; gestures show “Gestures ready”.
4. Show each gesture clearly, hold it briefly, then lower your hand before the
   next:
   - Open-palm wave → Pocket waves back
   - Thumbs up → celebrates
   - Thumbs down → looks disappointed
   - Victory sign → winks
   - Raised finger while Pocket is speaking → speech pauses; open **Look** and
     tap **Resume speech**
   - OK sign without arming → status only, no vision request
5. Open **Look**, tap **Arm OK-sign snapshot**, then show OK. Confirm one
   snapshot is sent to Portable vision, the result appears, and the arm button
   resets to unarmed. The frame is not saved.
6. Turn your head or move a hand side to side; eyes follow position and glance
   toward the hand. **Attention** text should say position only, no identity.
7. Hold thumbs up for several seconds: only one reaction should fire until you
   release and show it again. Try an ambiguous hand shape; nothing should fire.
   Cover the camera or dim the light; tracking should wait or pause.
8. Switch to another tab, then return: gestures pause while hidden and resume
   only if the camera was left on. Click **Cam** off and confirm the hardware
   indicator clears.
9. Check phone width: main view, Look drawer and Settings gallery should fit
   without sideways scrolling.

## Attribution

Orbit's MIT-licensed `Gestures.kt` and `Expressions.kt` informed design ideas
and gesture vocabulary. Pocket's implementation is original JavaScript; no
Orbit artwork or LOOI proprietary assets are included. See
`docs/THIRD_PARTY_NOTICES.md`.
