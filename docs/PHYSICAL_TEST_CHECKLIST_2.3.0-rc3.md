# Pocket Companion 2.3.0-rc3 — Short Hands-On Acceptance Checklist

## How to read this checklist

**Automated tests already passed** on preview `:7476` (2026-12-23):
Python 268 passed; all Node suites passed; Playwright Chromium
`browser_echo_quiet_scan_23x` 17 groups, `browser_life_modes` 14 groups and
`browser_awareness_faceprops_23x` 29 groups passed. Real LAN checks passed for
Portable Bryce Q4 chat, Portable voice WAV, Portable Qwen3-VL-8B + Tesseract
vision status/analyze, live Pueblo weather and live Saturn lookup.

Those tests are **synthetic** for UI/device layout and scripted events. The
items below are **physical checks** on real hardware and are still open.
Production `:7475` stays on v2.2.3 until Eric completes this pass and approves
promotion to v2.3.0.

Preview: `https://<station>:7476/` · Health should report `2.3.0-rc3`.

---

## 1. Echo Show / Silk (physical kitchen device)
- [ ] Open preview on the kitchen Echo Show in Silk. The page fits the small
      landscape screen; text and touch buttons are readable and easy to tap.
- [ ] Play a spoken reply or sound after tapping the screen once: audio
      unlocks and plays. Check that a camera/mic permission prompt (if shown)
      is understandable and denial does not break the face.
- [ ] Wait for auto-hide (default 9 s, or set 3–10 s in Settings): controls
      fade to a full-screen animated face. Tap the face once: controls come
      back and the tap does not trigger a control underneath.
- [ ] With controls hidden, start a recipe step and a named timer. Confirm the
      compact dock still shows the active step, timer and Stop, and the
      camera/mic indicators remain reachable.
- [ ] Put the Echo Show to sleep and wake it; turn Wi-Fi off/on briefly.
      Confirm state refreshes without a stuck overlay or lost controls.
- [ ] Set auto-hide to Off in Settings: controls stay visible. Confirm the
      same build still looks normal on Windows/Ubuntu, iPhone and Android.

## 2. Recipe-card scanning and cooking (Echo Show + preview)
- [ ] In Kitchen, scan a photo of a privately owned recipe card. Check that
      title, servings, ingredients, steps, temperatures and timings appear in
      an editable draft, and that uncertain readings are visibly flagged.
- [ ] Correct one flagged item, add attribution, save to the cookbook, search
      for it in the cookbook, and reopen it. Confirm favorites and shopping
      list still work.
- [ ] Upload a text PDF of a privately owned recipe card and confirm it
      produces a draft. Upload an image-only PDF and confirm the clear error
      message (no OCR for image-only PDFs).
- [ ] Open a saved recipe on the Echo Show: use large-text steps, narration,
      repeat/next/back, portion scaling and two named timers. Confirm no
      HelloFresh proprietary cards or photos appear.
- [ ] Edit the saved recipe (ingredients, steps, attribution) and confirm the
      changes persist after reload.

## 3. Idle controls and Quiet Desk / Meeting mode
- [ ] From the main face, confirm the Quiet button switches normal/quiet and
      the internet indicator matches server/device settings.
- [ ] In Desk, use Normal audio, Quiet on, Meeting mode and In a call.
      - Quiet: unsolicited speech and loud automatic sounds are suppressed;
        requested replies are quieter; reminders/lab/suggestions stay visual.
      - Meeting/In a call: all spoken replies and sounds are off; status stays
        visible.
      - Move the volume slider and confirm the saved/restored level.
- [ ] Optional: enable Local call hint, make a real call-like loudness test
      (or speak continuously for a few seconds) and confirm the hint appears
      and is clearly labeled as a hint, not call-content detection. Disable
      it afterwards.
- [ ] Leave Desk and confirm previous volume, sound, spontaneous speech,
      awareness speech and quiet-hours preferences are restored.

## 4. Living companion, internet and regression spot checks
- [ ] Dining: take a bite/sip/cheers manually; then trigger awareness food or
      drink with real camera evidence if available. Confirm the companion
      reacts naturally, props are not duplicated, and override/cooldown still
      work. Remember awareness is opt-in and never starts the camera itself.
- [ ] Select the Glow Orb face: confirm it animates while listening, thinking,
      speaking and sleeping. Select Mid-World Bill or Andy in Settings:
      “Long days and pleasant nights” returns “And may you have twice the
      number, sai.” Andy's horoscope is clearly fictional. Switch back and
      confirm the signature greeting, real giggle and robot sounds remain.
- [ ] Ask for Pueblo weather in chat (or Tools): Fahrenheit, U.S. units and
      source link/answer appear. Ask a Wikipedia lookup: no HTTP 403.
- [ ] Confirm the 12 Life Modes, arcade, memory, reminders, Bridge, PWA,
      Bryce Q4 default on Portable with actual model/host, and Station
      remote-LAN-only policy still work. Confirm no machine reboot and no
      Cardputer flash was required.

## Sign-off
- [ ] Record Echo Show model, Silk/browser version, other device models,
      LAN worker model/host and any failures or tuning changes.
- [ ] Eric explicitly approves promotion to production v2.3.0.
- [ ] Only after approval: back up production verified, promote to `:7475`,
      publish stable GitHub release, update homepage, verify persistence and
      production health. Keep `docs/ROLLBACK_2.3.0-rc3.md` ready.
