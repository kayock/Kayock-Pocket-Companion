# Pocket Companion Ultra 2.1 — one combined physical-test checklist

Use this single checklist before promoting `v2.1.0-rc1` to production. Preview
is `:7476`, production stays `:7475` until the final sign-off. Do not flash a
device or restart production during automated testing. Record the date, device,
browser/OS version and result for each line.

## 0. Station and preview (before touching devices)

- [ ] `curl -sk https://127.0.0.1:7476/api/health` shows `candidate_version:
      2.1.0-rc1`; production `:7475` still shows `version: 2.0.1` and no
      candidate field.
- [ ] `/api/companion/status` lists 20 features and the expected
      `semantic_recall.enabled` state (currently `true` on preview via explicit
      preview config; production config remains untouched).
- [ ] Fresh backup of production code/DB/config/certs; re-run
      `scripts/rehearse_migration_2_1.py --source <fresh snapshot>`; keep the
      pre-migration backup for rollback.
- [ ] Confirm no secrets/keys are staged in Git and the preview config backup
      exists outside the repo.

## 1. Cardputer ADV firmware (do not flash until owner approves)

- [ ] Record stock firmware backup and microSD contents; confirm battery level.
- [ ] Flash `firmware/cardputer-adv/artifacts/pocket-samwise-cardputer-adv.bin`
      (SHA-256 `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e`)
      and note the exact tool/port used.
- [ ] First boot: screen upright (240×135), Pixel Bot/compact status, battery and
      Wi-Fi status, no boot loop.
- [ ] First-boot checklist from `firmware/cardputer-adv/docs/HARDWARE-CHECKLIST.md`:
      set Station host/TLS CA if HTTPS, join a conversation/handoff code, read
      actual model/host string (`als-bryce-q4km` on Portable, never invented).
- [ ] Physical keyboard: typing, Fn+8 help, Fn+arrows scroll/jump, Fn+Backspace,
      Ctrl+Backspace; off-line library commands `ref recovery`, `ref storage`,
      `ref keys`, offline clock/timer/calculator/flashcards.
- [ ] microSD: insert, remove, full-card and read-only/failed-mount cases; confirm
      bounded writes, RAM fallback message and no corruption. Test 128 GB card
      if available.
- [ ] Network: Wi-Fi loss/reconnect backoff (2 s → 60 s), server timeout, Esc
      cancel/recovery, no stuck turn gate; note UI pause during blocking HTTP.
- [ ] Audio: PTT record/upload, TTS playback, bounded buffers, headphone/speaker
      level, no clipped or leaked playback; measure turn latency and heap.
- [ ] Optional motion: enable setting and verify threshold/axis behavior; leave
      off if not reliable. IR receiver is absent on ADV; TX is not enabled.

## 2. Android — Eric’s old tablet and Tim’s Android phone

- [ ] Install the private LAN CA on the device (Settings → Security →
      Encryption & credentials → Install a certificate → CA certificate).
- [ ] Install `releases/android/pocket-companion-2.1.0-rc1-dev-signed.apk`
      (`adb install -r …`) or the debug APK for a second app id.
- [ ] First launch: Settings screen accepts `https://<station-lan>:7475` (or
      `:7476` preview) and device label; network test succeeds.
- [ ] HTTPS trust: valid private-CA URL loads; untrusted/self-signed leaf is
      refused with a clear error (no SSL bypass).
- [ ] Status strip shows `Pocket <version> · <selected model> · <host>` and
      matches `/api/model/status`; offline shell appears when server is off and
      Retry recovers.
- [ ] Microphone: hold-to-talk, hands-free, Stop; deny/cancel permission paths;
      unplug/switch headset and confirm recovery or clear message.
- [ ] Camera: opt-in camera on/off, gesture snapshots, shutter/processing,
      camera indicator clears on Stop/background; no frames written to disk.
- [ ] Screen sharing: explicit Share for Look / Compare / Screen pair-reader,
      Stop releases the capture banner; rotate portrait/landscape and confirm
      state is kept.
- [ ] Handoff: create code on desktop, accept on Android, verify turns/reminders
      continue and the Android device becomes the active speaker; stale/reused
      code rejected.
- [ ] Co-op room: create on one device, join from the other two, play a
      Story Chain turn, verify single-speaker conflict and offline queue sync.
- [ ] File picker: import/export flashcards; no broad storage permission prompt.
- [ ] Check compact old-tablet layout (no clipped buttons, readable text,
      keyboard navigation, TalkBack basics if available).

## 3. Phone / desktop browser PWA (iPhone SE and desktop)

- [ ] Load preview over trusted HTTPS (or test flag only for automation);
      service worker registers and caches the new 2.1 assets; offline reload
      shows the cached shell.
- [ ] PTT, hands-free, Stop/barge-in, quiet/text modes, wake gate behave as in
      v2.0.1; measure perceived first-audio latency and compare with the old
      build; confirm TTS prefetch does not overlap or leak after Stop.
- [ ] Echo calibration: run the explicit Life → Access calibration on speaker
      and headset, confirm noise floor/thresholds saved per device and Clear
      restores defaults; check barge-in with a short “stop”.
- [ ] Experimental wake scout (optional): only enable explicitly; confirm it
      stops on Stop/tab hide and does not compete with PTT/hands-free; note
      browser SpeechRecognition support and privacy behavior.
- [ ] Compare Observations: two camera frames and two shared-screen frames;
      confirm real Portable answer, timing, no retained frames, Cancel/Stop
      stops the worker.
- [ ] Vision Lab: Workbench Detective, I-Spy, Visual scavenger hunt with a real
      camera; Screen pair-reader with real explicit screen sharing, risk flags,
      Stop and navigation flow; verify nothing is saved and camera/screen tracks
      are released.
- [ ] Gestures: contour default still works; opt in to landmarks, verify local
      model load (no network request), run 5-sample custom calibration for at
      least two gestures, map actions, test false positives in bright/dim light
      and on both skin tones; switch back to contour and confirm recovery.
- [ ] Memory: teach/correct/delete a fact and confirm old text is gone from
      recall/summaries; run continuity/handoff and long-session chat; test
      semantic recall with preview embeddings enabled and disabled fallback.
- [ ] Briefing, routines, timers, tasks, notes offline queue, flashcards,
      Badgey face/emotion presets, all arcade games (including Memory Cards and
      Beat Keeper) on phone and tablet sizes; check keyboard-only navigation,
      captions, large text, high contrast and reduced motion.

## 4. Pass criteria

- [ ] All automated checks re-run green on the deployed commit.
- [ ] No errors or lost data in Station logs; sustained-session soak shows no
      leak or queue error.
- [ ] Every unchecked physical item is either tested or explicitly accepted as
      a known limitation in the release notes.
- [ ] Rollback procedure rehearsed and production backup verified before
      promotion.
