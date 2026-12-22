# Pocket Companion Phase 2.2 — next-phase roadmap

Date: 2026-12-22. Baseline: Pocket Companion Ultra v2.1.0 (production
`https://10.0.0.202:7475/`, default `als-bryce-q4km` on Portable, remote-LAN-only
inference). This roadmap is durable across the next phase. It focuses on
seamless device handoff, shared conversation state, single active speaker,
Android usability and measured physical-hardware performance. It does not repeat
delivered 2.1 items except where they are the foundation for the next step.

Guardrails for every workstream:

- No Station inference. All chat, STT, TTS, vision and embeddings stay on remote
  LAN workers with `require_remote: true`.
- No paid/cloud dependency added; no silent fallback to another model or cloud.
- No physical flash or machine reboot without explicit approval.
- Preserve profile isolation, camera/mic privacy, Bridge fail-closed approval
  flow, additive migrations and manifest-based deploy/rollback.
- Every milestone needs automated tests, a preview `:7476` pass and a rollback
  plan before production promotion.

## P0 — Device session protocol and seamless handoff

**Goal:** start a conversation on one device and continue on another with no lost
turns, no duplicate reply and no ambiguous owner.

Current 2.1 foundation: conversation handoff codes, device presence, shared
server state, Cardputer `join CODE`, Android wrapper sharing the PWA profile.

Milestones:

1. Add a server-owned **device session** record tied to `conversation_id` and
   `profile_id`: active device, role (owner / listener / viewer), lease epoch,
   heartbeat TTL and last accepted client sequence.
2. Define explicit **take-over** and **release** transitions. A handoff is not
   complete until the target accepts and the server bumps the lease epoch.
   Stale devices receive `409 stale_session` and must refresh before sending.
3. Make handoff idempotent: repeated accept or retry returns the same session
   result; a reused or expired code is rejected. Show the active device clearly
   on every client (browser, Android, Cardputer).
4. Share conversation transcript, summary, reminders, profile settings and co-op
   room membership from the single server state; each device reconciles its
   local cache against the server sequence on reconnect.
5. Add a visible **Recently active / take over here** control and an offline
   queue that replays once with idempotency keys and respects the current lease.
6. Test matrix: browser ↔ browser, browser ↔ Android, browser ↔ Cardputer;
   online/offline transitions, double-tap accept, stale epoch, expired code,
   profile mismatch and concurrent take-over.

Acceptance metrics:

- 0 duplicate assistant replies or duplicate reminders in 500 simulated
  handoff/retry sequences.
- Handoff accept visible on target in < 1 s on LAN (p95, measured on preview).
- Stale-epoch write rejection rate 100% in tests; no silent overwrite.
- Offline messages queued while offline reconcile once; 0 lost turns after
  reconnect in the test matrix.

Risks: clock skew, lease expiry during slow networks, Cardputer synchronous HTTP
limits, old PWA cache. Mitigation: server epoch is authoritative; bounded retry;
tests with artificial delay.

## P1 — Single active speaker across devices

**Goal:** one device owns microphone/voice contribution at a time for a shared
conversation or co-op room, with clear, fast transfer of the floor.

Current 2.1 foundation: single-speaker voice lease in co-op rooms, device
presence, server-side conflict rejection (409), browser Stop/barge-in.

Milestones:

1. Generalize the co-op voice lease into a conversation **speaker floor**:
   `holder_device_id`, epoch, heartbeat, explicit release, explicit take-over
   and short TTL for abandoned holders.
2. Reject STT/voice turn uploads from a non-holder with a clear `409 speaker_busy`
   and the current holder's label. Text chat remains allowed unless the session
   policy says otherwise.
3. On non-holder browsers/Android/Cardputer, show a clear muted/listening state
   and suppress background TTS playback for turns answered to the holder, so two
   speakers never play the same reply.
4. Propagate `Stop`/cancel to the holder's in-flight turn and to other devices'
   playback state within 1 s on LAN.
5. Add an accessibility path to take the floor by keyboard/screen reader, and a
   visible release button. Preserve hands-free, PTT and barge-in behavior for
   the holder.
6. Test: simultaneous PTT/STT from two devices, holder drops Wi-Fi, holder
   backgrounded, browser take-over during Cardputer playback, co-op rhythm game
   overlap, Stop on one device during another device's TTS.

Acceptance metrics:

- 0 simultaneous accepted voice turns in a 3-device contention test.
- Non-holder STT rejection 100%; holder transfer completes in < 1 s LAN p95.
- 0 duplicate TTS playback across devices in the playback-suppression test.
- Abandoned holder floor expires within the documented TTL (target ≤ 10 s) and
  recovers without manual reload.

Risks: audio permissions on mobile browsers, echo/loopback from two speakers,
lease flapping on weak Wi-Fi. Mitigation: explicit labels, debounce/heartbeat,
disable automatic re-takeover without user action.

## P1 — Android usability and field readiness

**Goal:** make the Android app dependable for Eric's old tablet and Tim's phone.

Current 2.1 foundation: WebView wrapper, minSdk 26 / target 34, dev-signed APK,
trusted user CA support, status strip, offline shell, permission mapping.

Milestones:

1. Physical pass on both devices: install, CA trust, live HTTPS load, first-run
   settings, rotation, compact/tablet layout, font scaling, dark theme, TalkBack
   basics and back navigation.
2. Improve onboarding: a short in-app URL/CA checklist, paste-friendly server
   URL field, a clear TLS error explanation with the expected CA filename, and a
   "copy diagnostics" button that never includes tokens or private data.
3. Harden WebView compatibility for older hardware: verify System WebView
   version requirements, graceful message when the WebView is too old, and a
   documented browser/PWA fallback path.
4. Test mic/camera allow/deny/cancel, Stop release, background/foreground audio
   behavior, device-change recovery, handoff take-over, co-op rooms, offline
   shell and file import. Fix any Android-specific layout or focus issues.
5. Measure startup and runtime on the physical devices: cold launch, PWA load,
   first chat text, first audio, memory use and crash-free sessions. Add
   lightweight local-only diagnostics if useful (no analytics network calls).
6. Decide on signing path: keep development-signed APK clearly labeled, or move
   to an owner-held long-term key with a documented upgrade/uninstall note.

Acceptance metrics:

- Both devices complete the physical checklist with 0 blocking defects.
- Cold app launch to usable chat input < 5 s p95 on old tablet over LAN; warm
  launch < 2 s; PWA first text latency recorded against server timing.
- 0 crashes in a 15-minute mixed chat/voice/rotation/offline session on each
  device; 0 cleartext requests; 0 certificate bypasses.
- All interactive controls meet 44 px minimum touch size and remain usable at
  130% font scale; keyboard/back navigation works without traps.

Risks: old Android WebView lacks APIs used by PWA, vendor CA-install wording
differs, audio focus policies. Mitigation: feature checks and honest fallback;
document vendor paths; test real devices before promising support.

## P1 — Measured physical-hardware performance

**Goal:** replace compile-only/synthetic claims with measured device and LAN
numbers for Cardputer ADV, Android, browser and remote workers.

Milestones:

1. **Cardputer ADV first boot and bring-up:** flash only when approved after the
   stock backup; run `docs/CARDPUTER_FIRST_BOOT_2.1.md` and
   `firmware/cardputer-adv/docs/HARDWARE-CHECKLIST.md`.
2. Instrument and record: free heap before/after Wi-Fi + TLS, minimum free heap
   (`ESP.getMinFreeHeap()`), Wi-Fi reconnect timings, typed chat latency, PTT
   capture → STT → reply → TTS latency, playback underruns, battery voltage/ADC
   and charging behavior, microSD mount/read/write and 128 GB behavior, BMI270
   axis signs and false-trigger rates.
3. Evaluate asynchronous network work (FreeRTOS worker or non-blocking HTTP)
   only after measuring the current synchronous turn-gate freezes; keep the
   tested path as fallback and measure both before switching.
4. **Browser/phone/desktop:** measure first text and first audio latency for
   typed chat, PTT and hands-free on real LAN clients, echo-calibration results
   on speaker vs headset, wake-word false accepts, and CPU/RAM/battery while
   camera/landmarks run. Record lighting and skin-tone conditions.
5. **Portable workers:** benchmark vision compare and semantic recall under
   concurrent normal use; record queue times/errors and confirm Station stays
   free of inference. No paid services.
6. Publish a benchmark matrix with device, OS/browser, firmware/commit, model,
   method and raw values; keep synthetic measurements labeled as synthetic.

Acceptance metrics:

- Every physical row has a recorded value and pass/fail against a stated budget:
  Cardputer heap headroom > 20 KB after TLS + PTT + TTS; no OOM over 20 mixed
  turns; PTT/TTS timing recorded; Wi-Fi reconnect recovers within 60 s cap;
  microSD mount/write/read stable over 100 cycles; battery reading error noted.
- Android/browser: startup and first-text/first-audio p50/p95 recorded on each
  device; no crash or stuck media track in a 15-minute session.
- Station: no inference process loaded; Portable worker error rate 0 in the
  measured run; resource use within documented budget.
- All release claims cite a measured result or stay marked "unmeasured".

Risks: hardware availability, testing time, variance from Wi-Fi/lighting,
instrumentation changing timing. Mitigation: fixed scripts/checklists, repeated
runs, raw logs kept outside Git if they contain private data.

## P2 — Reliability, accessibility and follow-through

- Extend offline/reconnect tests for multi-device sessions and co-op rooms under
  packet loss, server restart and browser sleep.
- Add keyboard-only and screen-reader coverage for handoff/speaker controls and
  the Android wrapper; keep captions, reduced motion and contrast settings.
- Improve honest status: show active device, floor holder, model/host and queue
  state without invented values; keep error text actionable.
- Review observability: bounded local logs/metrics for handoff conflicts, lease
  expiry and offline replay; no secrets or conversation content in logs.
- Consider IR/OTA/camera accessories only after hardware capability and license
  review; not part of 2.2 commitments.

## Sequencing and gates

1. **P0 device session protocol** first; single-speaker floor and shared state
   build on it.
2. **Engine tests + preview `:7476`** with simulated browsers/devices before any
   physical-hardware milestone signs off.
3. **Physical passes** on Android and Cardputer in parallel once devices are
   available; do not gate code tests on hardware, and do not claim physical
   results before they are measured.
4. **Production promotion** only after: all automated tests pass, migration and
   rollback rehearsal pass on a fresh production snapshot, physical checklist
   results are recorded or explicitly accepted, and a backup path is verified.

## Non-goals for 2.2

- No on-device LLM or Station inference.
- No cloud STT/TTS/vision dependency or paid API requirement.
- No automatic external actions or silent tool/network activation.
- No firmware OTA, IR receiver support, or hardware flash without approval.
- No new public internet exposure of the LAN server.
- No replacement of the original face themes or the Bryce default.
