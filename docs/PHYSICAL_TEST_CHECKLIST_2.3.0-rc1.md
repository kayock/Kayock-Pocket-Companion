# Pocket Companion 2.3.0-rc1 — Physical Test Checklist (Life Modes Edition)

Use this checklist while the candidate is on preview `:7476` and production
`:7475` stays on verified `v2.2.3`. Automated tests already cover the synthetic
paths (see [RELEASE_NOTES_2.3.0-rc1.md](RELEASE_NOTES_2.3.0-rc1.md)); the items
below need real devices, real audio/video and human judgement. Do not flash
hardware or change production config/env/certs for this RC.

Record date, device, OS/browser version and result for every line.

## 0. Preview and production guardrails

- [ ] `curl -sk https://127.0.0.1:7476/api/health` reports `version:
      2.3.0-rc1` and `inference_mode: remote-lan-only`.
- [ ] Production `:7475` / `:7474` still reports `2.2.3`; production
      `data/config.yaml`, `data/kpc-ultra.env`, `certs/server.crt`,
      `certs/server.key` SHA-256 hashes match the rollback doc.
- [ ] `/api/life/modes` lists all 12 modes and `kpc-life-mode/1`.
- [ ] `/api/life/recipes` returns the 8 original CC0 examples; no copyrighted
      photos are shown.

## 1. Launcher and engine (desktop browser)

- [ ] Touch/click **✦ Modes** opens the launcher with 12 cards; `Close` and
      backdrop click close it.
- [ ] Keyboard: `M` opens, `Esc` closes, `1`–`9` opens the matching card.
- [ ] Voice: "open kitchen mode", "open life modes", "next", "exit mode"
      work through the selected voice path; no false triggers during normal
      chat.
- [ ] Active mode shrinks Pocket to the animated corner companion; **Full
      face** and the top return chip restore the full-screen face immediately;
      returning to the mode restores its panel and session.
- [ ] Switching between several modes quickly never leaves a stale panel,
      duplicate timers, or double audio.
- [ ] Reload restores last active mode and its saved state; leaving a mode
      clears active mode; saved faces/voices/memories/games still work.

## 2. Bedtime

- [ ] Dim/warm display is comfortable in a dark room; text remains readable.
- [ ] Original stories and lullabies play with selectable ambient sounds;
      story/lullaby text is original, no copyrighted lyrics.
- [ ] Sleep timer counts down, fades/stops audio gently and shows goodnight
      reaction; exiting stops all audio and timers.
- [ ] Respects chosen voice, sound mute/volume and quiet settings.

## 3. Desk

- [ ] Clock is readable and 12/24 h + seconds toggles persist.
- [ ] Focus timer start/pause/reset is accurate over 25 minutes; completion
      chime/sound respects mute/volume.
- [ ] Reminders are created and persist (and reuse existing reminders).
- [ ] Lab Readiness/briefing shows real worker/model status and does not
      start inference on Station; still usable when a worker is offline.

## 4. Thinking

- [ ] Text brainstorming/voice questions produce prompts; idea board
      add/move/recolor/delete works with mouse and touch.
- [ ] Notes autosave offline and sync when back online.
- [ ] Copy summary and Download `.md` contain the ideas, questions and notes.
- [ ] "Ask Pocket" works with real LAN chat and fails gracefully when the
      provider is down.

## 5. Kitchen

- [ ] Recipe cards render large, readable images (vector/emoji), ingredients
      and steps at desktop and phone widths.
- [ ] Hands-free next/back/repeat via voice advances steps; multiple named
      timers can run simultaneously and alert accurately (check a 1–2 minute
      timer against a stopwatch).
- [ ] Servings adjustment rescales ingredient quantities; pantry search finds
      expected recipes; substitutions list is useful.
- [ ] Shopping list consolidates overlapping ingredients across recipes with
      servings scaling.
- [ ] Import a user JSON file and a public schema.org URL; attribution and
      source link appear; duplicate import is detected; URL import rejects a
      private/LAN URL; imported photos are not downloaded.
- [ ] Favorites, search and offline use (disable network after load, reload
      with cached shell) work; offline fallback recipes appear.
- [ ] Search/favorites/dedupe survive server restart.

## 6. Dining

- [ ] Animated plate/drink, bite/sip counters, plate shrinking and virtual
      cheers/clink sound work; touch and voice fallback both work.
- [ ] Manual meal buttons and custom meal name work.
- [ ] Camera meal guess only starts after explicit opt-in; camera indicator
      is visible while active and is released on Stop/exit; no frames saved.
- [ ] Copy clearly says pretend play and does not claim real food recognition
      beyond the opt-in guess.
- [ ] Voice/sound mute/volume respected.

## 7. Party

- [ ] Demo beat animates without any audio source.
- [ ] Opt-in microphone or local audio file drives beat-energy animation;
      Stop releases the microphone/audio.
- [ ] Trivia, jokes and group-play turns work; cheer button/sound reacts.
- [ ] Privacy wording is visible; confirm no audio is uploaded (browser
      network tab shows no audio upload).

## 8. Movie Night

- [ ] Cinema face and dimmed screen are comfortable; quiet mode suppresses
      speech/sounds.
- [ ] Countdown is accurate over a short and a multi-minute run; pause/reset
      work; "Say time left" speaks only when quiet mode is off.
- [ ] Optional snack reminders fire at interval and can be dismissed/snoozed
      without interrupting playback; exiting releases timers.

## 9. Study Buddy

- [ ] Add cards, import/export CSV/JSON, and "Import existing Pocket cards".
- [ ] Spaced repetition scheduling persists; quiz feedback and adaptive
      explanations work; progress stats update.
- [ ] Encouragement respects voice/sound/quiet settings.
- [ ] Works offline after load; existing memory/games remain reachable.

## 10. Stargazer

- [ ] Red display is night-friendly; sky map redraws when changing manual
      location/time; location is stored locally only (no location request in
      network tab).
- [ ] Bright stars, planets and constellations are labeled as **predicted**
      positions; compare a few (e.g. Polaris altitude ≈ latitude, seasonal
      constellations) for plausibility.
- [ ] Confidence/evidence text is honest; low/below-horizon objects are not
      claimed visible.
- [ ] Optional photo analysis reports bright points but explicitly says it is
      not a star match/plate solve; no invented identification.
- [ ] Works offline with bundled catalog; catalog loads if fetch fails.

## 11. Adventure

- [ ] Dice rollers `d4`–`d100` give fair-looking results; sound/voice works.
- [ ] Both original campaigns start, branch on choices, handle dice checks and
      reach endings; narrator/character voices can be selected.
- [ ] Character sheet edits persist; notes save; save/resume survives reload
      and server restart.
- [ ] No copyrighted campaign text or trademarked settings.

## 12. Pet Companion

- [ ] Cat/dog switch, original animations and Pet/Play/Treat/Feed/Nap actions
      work with stats drift and cooldowns; voice reactions respect settings.
- [ ] Optional pet name requires explicit confirmation; Remove name clears it.
- [ ] Opt-in camera guess only suggests "cat or dog" during an enabled
      session and releases the camera on stop/exit; copy never claims
      individual pet recognition.

## 13. Date Night

- [ ] Candlelight theme and quiet setting reduce Pocket's presence.
- [ ] Both original instrumental loops play, volume works, Stop/leave stops
      audio immediately.
- [ ] Conversation cards next/shuffle/read-aloud work; game for two and
      shared timer behave; "Open Kitchen recipes" switches cleanly.
- [ ] No copyrighted music; tracks are original.

## 14. Expressive sounds and existing features

- [ ] New event sounds (eat/sip/cheers/sleepy/focus/appreciate/excited/dice/
      chime/timer done) play at sensible cooldowns and do not overlap speech.
- [ ] Signature greeting still plays the human giggle after the voice
      greeting; robot palette default preserved; Settings audition gallery
      includes all 19 sounds and respects mute/volume.
- [ ] Sound disabled/muted/volume 0 suppresses new mode sounds too.
- [ ] Existing faces, voices, arcade games, memories, Samwise Bridge, Lab
      Readiness and commands still work.
- [ ] Selected vs actual model/host indicator still shows real LAN worker
      info; no Station inference fallback.

## 15. Mobile / compact devices

Test on **iPhone SE (Safari/PWA)**, an **older Android phone/tablet
(Chrome)**, **Windows desktop**, **Station**, and the **Future Netbook** if
available.

- [ ] Portrait 320–375 px: no horizontal scroll in launcher or any mode;
      controls are tappable (≥ ~40 px); text remains readable; sticky headers
      do not hide content.
- [ ] Notch/safe-area insets respected; corner companion does not cover
      critical controls on small screens; scrolling reaches bottom padding.
- [ ] Rotate portrait/landscape in several modes; layout reflows and state is
      kept.
- [ ] Touch keyboard does not break the active mode; hardware keyboard
      shortcuts work on desktop/Windows.
- [ ] iOS Safari microphone requires a user gesture; start camera only after
      tap; camera/mic indicators clear on exit/background.
- [ ] Old Android/WebView: mode JS parses and renders, no blank panels;
      audio unlock works after a tap.
- [ ] PWA install/offline shell updates to `kpc-shell-v2.3.0-rc1`; offline
      reload shows cached shell and text/offline modes work; online TLS/proxy
      errors are not masked by stale cache.
- [ ] Accessibility: visible focus rings, buttons have accessible names,
      screen-reader labels for launcher/modes, reduced-motion respected.

## 16. Provider outage / reliability

- [ ] Stop or block the LAN chat/vision/TTS worker while a mode is open;
      UI stays responsive, shows a clear error/offline status, and does not
      crash or fall back to Station inference.
- [ ] Restart preview service while a mode has saved state; after restart
      state and favorites/recipes persist.
- [ ] Rapid mode switching and repeated full-face/mode toggles show no
      overlapping speech, sounds, timers or camera sessions.
- [ ] Cardputer protocol compatibility: no hardware/firmware changes; command
      map matches docs; existing Cardputer chat/offline tools unaffected.

## Sign-off

- [ ] All blocking items above pass or are documented with a known limitation.
- [ ] Production `:7475` still verified `v2.2.3` until explicit promotion.
