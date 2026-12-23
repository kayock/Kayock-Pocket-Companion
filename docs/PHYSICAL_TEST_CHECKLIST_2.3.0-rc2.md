# Pocket Companion 2.3.0-rc2 — Physical Test Checklist

## How to read this checklist

- **Synthetic tests (automated, already run for RC2):** scripted Node/Python
  tests and Playwright headless Chromium with fake media devices and a mocked
  `/api/awareness/scene` response. They prove contracts, layout geometry at
  1280×900, 375×667 and 820×1180, prop pixel changes on the main `#face`
  canvas, cleanup and privacy gates. They do **not** prove real-world camera
  recognition, the real LAN vision model's labels, physical audio output or
  device performance.
- **Physical tests (below, pending Eric):** run on the preview `:7476` with
  real hardware. Nothing in this section is claimed passed. Production
  `:7475` remains on v2.2.3 until these pass and Eric approves promotion.

Synthetic results for RC2:
- Python suite `253 passed`; Node suites including `js_awareness_23x` 133
  checks and `js_life_modes_23x` passed; browser
  `browser_awareness_faceprops_23x` 29 groups and `browser_life_modes` 14
  groups passed on preview `:7476`.
- Screenshots in `docs/screenshots/v2.3.0-rc2/` were visually inspected for
  desktop, phone and tablet (footer/face separation, props on main face, no
  preview widget).

---

## 1. Build / preview sanity (physical station)
- [ ] `/api/health` on `:7476` reports `version: 2.3.0-rc2` and
      `inference_mode: remote-lan-only`; production `:7475` still reports
      `2.2.3`.
- [ ] PWA shell cache is `kpc-shell-v2.3.0-rc2`; offline shell loads.
- [ ] Generic installer/standalone path unaffected; no data/config changes.

## 2. Social modes on real devices (Dining / Party / Pet)
- [ ] Open Dining: the main face is large above the bottom dock; no old plate,
      glass, party floor, confetti widget or pet SVG appears elsewhere.
- [ ] **Take a bite**: burger animates on the main face, shrinks with crumbs;
      sound plays with the robot palette. Repeat bites/sips/cheers/finish;
      check phone + tablet aspect ratios.
- [ ] **Party**: Cheer shows celebrate; Birthday cake shows lit cake; music
      demo/mic shows notes; joke shows laugh; correct trivia shows clap.
- [ ] **Pet**: Pet/Play/Treat/Feed show playful pet reactions; Nap shows
      sleep/Zzz; visuals stay on the main face.
- [ ] Switch Dining → Party → Pet → Bedtime → Date Night → Study mid-prop:
      no stale prop or toast bleeds across; Bedtime/Date Night environments
      and content panels are unchanged.
- [ ] Reduced-motion setting: no jarring transitions; audio/speech unaffected.

## 3. Smart Awareness opt-in + camera lifecycle (physical camera)
- [ ] Fresh load: Awareness off, HUD hidden, camera not started.
- [ ] Click Awareness → tick opt-in: HUD appears, camera still off,
      `hardwareHeld:false`.
- [ ] Turn camera on: HUD says camera live, camera indicator is on; no
      recording indicator; stop from HUD releases camera promptly (check
      hardware light/track).
- [ ] Reload with awareness on: HUD shows ready/camera off; camera does not
      start automatically.
- [ ] Voice "smart awareness on" does not start camera; "smart awareness off"
      / "stop awareness" stops awareness and releases camera.
- [ ] Quiet hours/focus/sleep/speaking gates visibly suppress actions;
      physical conversation stops triggers and resumes after speech ends.
- [ ] Panel body scrolls on phone and Stop/Close remain reachable.

## 4. Real LAN vision worker checks (real camera, real worker)
- [ ] Confirm requests go only to LAN worker via `/api/awareness/scene`; no
      Station model load, no cloud traffic. Check server log for
      `station_inference:false`, `frame_retained:false`.
- [ ] Live scene trials: food, drink, raised glass, popcorn, workspace, book,
      instrument, pet, celebration. Record false positives/false negatives.
- [ ] Stability: brief glance never triggers; sustained context triggers once;
      repeated same object does not retrigger during cooldown; scene change
      resets; noisy background/blurry/low light suppress or debounce.
- [ ] Worker offline: status reports offline/local cues only; no invented
      actions. Worker busy (429): busy status, no crash.
- [ ] Speech interruption: speaking blocks; stale prop does not overlap speech.
- [ ] Low light in the late evening: only sustained dimness gives soft yawn;
      daytime dimness gives no yawn unless allowed.

## 5. Room learning (real rooms)
- [ ] Capture two confirmed examples of a real room with name/tags; record
      shows `no images stored`; verify DB contains numeric features only and
      no image/base64 blobs.
- [ ] Matching works with evidence; low-light matching ≥0.90; unfamiliar room
      stays unnamed; "That's not this room" clears a wrong match.
- [ ] Rename, clear examples, forget remove/update records; `quiet` tag
      suppresses automatic actions.
- [ ] Two different profiles/rooms do not leak records across profile ids.

## 6. Overrides and preferences
- [ ] Override "Mute automatic actions" stops reactions; "Only treat as:
      <scene>" maps activity; "Not now (10 min)" pauses; auto restores.
- [ ] Manual mode selection and social-mode manual props still work while
      overrides are active.
- [ ] Settings privacy toggles match runtime; voice/sound preferences, Bryce
      Q4 default on Portable, model/host status preserved.

## 7. Existing features regression (hands-on)
- [ ] Signature greeting and giggle, robot sound palette, voice interruption.
- [ ] Games/Arcade, Samwise Bridge, memory, reminders, PWA, cardputer
      read-only mode list unchanged.
- [ ] Media cleanup after mode exit/awareness stop: mic/camera tracks stop,
      audio contexts/elements released, no orphan timers or sounds.
- [ ] Resource use: no runaway CPU/memory during a 10-minute awareness on
      session and during repeated mode switches.
- [ ] Comic Reader workloads untouched; no Cardputer flashing performed.

## 8. Sign-off
- [ ] Eric hands-on review complete on preview `:7476`.
- [ ] Record device models, OS/browser versions, worker model/host and any
      failures or tuning changes.
- [ ] Only after explicit approval: promote RC2 to production `:7475`; keep
      `docs/ROLLBACK_2.3.0-rc2.md` ready.
