# Pocket Companion 2.3 RC2 — Roadmap of Stronger Ideas for Reviewers

Priority order for independent review after Eric's RC2 hands-on pass. None of
these are implemented in 2.3.0-rc2 unless noted; they are proposals, not
shipped claims. All must keep the same constraints: opt-in only, LAN-only
inference, no Station models, no cloud uploads, no frame retention, no person
identification, visible/instantly stoppable camera awareness.

## P0 — Highest value for the living companion feel
1. **Activity session memory (short, local, ephemeral)**
   - Group stable observations into activities ("dinner", "reading",
     "party") for the current session so reactions escalate naturally (e.g.
     sip → raised glass → celebrate) instead of independent one-offs.
   - Store only activity labels/timestamps in memory for the session; no
     frames. Respect cooldowns and allow "Not now".
2. **Confidence calibration + "why" transparency**
   - Expand the Awareness panel log to show the exact observed label, raw vs
     adjusted confidence, penalties applied (low light/noise/blur), room match
     score and why an action was suppressed. Add a one-tap "That was wrong"
     on the last reaction to tune local thresholds and suppress that scene for
     the session.
3. **Reviewed gesture reactions**
   - Add safe mappings for existing gestures (e.g. open palm/wave → friendly
     `curious` peek, not celebration) only after a physical false-positive
     check. Keep props priority-gated and respect speech/quiet hours.
4. **Real LAN worker integration drill + fixture gallery**
   - Add an operator script to record synthetic test fixtures and compare
     worker labels against expected scenes, with a confusion matrix for
     false positives (especially food/drink vs. everyday objects).
   - Keep fixtures synthetic (no user camera footage) and LAN-only.

## P1 — Strong expansion of props and modes
5. **Prop animation studio (data-driven keyframes)**
   - Move prop drawing into declarative keyframe tracks (in the spirit of
     RoboFaceMaker) so new props can be authored/tuned without touching the
     renderer. Keep original vector art and deterministic seeds; add a
     reduced-motion variant.
6. **More everyday behaviors in the library**
   - Morning stretch/coffee (`sip` variant), tidy-up/away reaction, "listening
     music" sway with `notes`, "cooking" with steam/utensils, "movie night"
     popcorn sharing, virtual "cheers" for two people raising glasses, and a
     gentle "wake up" stretch at the end of a low-light yawn.
   - Each with explicit thresholds, cooldown, priority and quiet/focus gates.
7. **Room-aware behavior profiles**
   - Editable room tags beyond `quiet` (e.g. `kitchen`, `study`, `party`,
     `bedroom`) that only guide local reaction preferences; never assume an
     unknown room, always allow override/forget, and keep signatures numeric.
   - Add a room-management screen with example count, last matched, rename
     and clear/export (labels + numeric signatures only, no images).
8. **Mode-aware awareness handoff**
   - When a Life Mode is active (Dining/Party/Pet), let confirmed awareness
     events nudge the mode's own prop paths (e.g. food observation → Dining
     burger) while keeping manual mode control and stopping automatic actions
     when the user is in conversation.

## P2 — Polish and platform coherence
9. **HUD and dock polish on small phones**
   - On portrait phones, collapse secondary status chips while an immersive
     mode is open and reserve a clean "face stage" above the dock; keep the
     HUD Stop always reachable.
   - Add a large-touch "Stop awareness" affordance visible while camera is
     live in every view.
10. **PWA/offline and installer polish**
    - Include RC2 docs/screenshots in the release archive index; verify the
      generic installer and standalone paths with the new modules; keep shell
      cache migration automatic.
11. **Cardputer protocol follow-up (not in RC2)**
    - Read-only `kpc-life-mode/1` already exists. Any future Cardputer work
      should remain a separate, explicitly approved task (no flashing in RC2);
      consider exposing an awareness status field without camera/vision data.
12. **Accessibility and reduced-motion**
    - Extend reduced-motion support to prop particle counts (already honors
      CSS immersive transition), add captions/ARIA labels for HUD status and
      ensure color contrast for awareness indicators.

## Explicit non-goals
- No cloud vision, no cloud uploads, no model loading on Station, no raw frame
  storage or retention, no person/animal identity recognition from appearance,
  no automatic camera start, no changes to production `:7475` without Eric's
  approval, no Comic Reader workload changes, no Cardputer flashing.
