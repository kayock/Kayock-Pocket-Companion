# Pocket Companion Phase 2.1 — prioritized roadmap

**Implementation status (2026-12-22):** a development candidate (`2.1.0-dev1`,
`feature/v2.1`, preview `:7476`) implements the P0/P1/P2 items described here
with the gaps/blockers recorded in `docs/PHASE_2.1_RESULTS.md` (no semantic
embedding worker, no MediaPipe/assets, no physical Cardputer/Android testing,
navigate/flag screen pair-reader and several room games not added).
Production remains v2.0.1.

Scope rule: v2.0.1 is a bug-fix stabilization release. The items below are **not**
implemented in 2.0.1; they are sequenced for Phase 2.1 and later so speculative
features do not destabilize the tested candidate.

## P0 — platform foundations that unblock several features

1. **Teachable skills (explicit, inspectable recipes)**
   - User-taught "when I say X, do Y" routines stored as editable skill records
     with provenance, enable/disable and per-profile scope.
   - Reuse the existing reminder/tool allowlist and read-only defaults; no
     automatic external actions without confirmation.
   - Acceptance: teach/list/edit/delete/replay a skill; profile isolation;
     auditable invocation log; no silent network/tool activation.
2. **Semantic recall (optional, remote-only)**
   - Finish the optional embeddings path (remote LAN endpoint only, already
     guarded in 2.0.1) with deterministic chunk ids, re-index on fact edit/delete
     and migration-safe fallback to keyword/FTS recall.
   - Acceptance: recall improves on paraphrased questions without Station
     inference, and disabling embeddings returns to exact current behavior.
3. **Task handoff (device to device / conversation continuation)**
   - Conversation code handoff across browser, Cardputer and Android with
     durable ownership, expiry, and explicit accept on the target device.
   - Reuse single authoritative app state; never let two devices own one turn.
   - Acceptance: start on phone, continue on desktop with same turns/reminders;
     conflict on stale handoff; no duplicate delivery.

## P1 — richer companion interaction

4. **Stateful expressions**
   - Expression engine tracks short-lived emotional state (mood + decay +
     context events) instead of only per-event holds; persisted per profile
     preference, never recorded from raw camera into memory.
   - Acceptance: deterministic state machine tests, reduced-motion setting.
5. **Visual comparison**
   - Compare two explicit snapshots ("what changed?") with transient frame
     handling, no retention by default, bounded uploads and clear uncertainty.
   - Depends on the 2.0.1 vision queue/expiry/no-save contracts.
6. **MediaPipe gestures/face landmarks (on-device only)**
   - Optional local WASM pipeline for richer hand/face signals with explicit
     opt-in, hardware release on tab hidden, and a no-model fallback to the
     current gesture engine.
   - Acceptance: CPU/battery budget, permission lifecycle tests, offline assets.

## P2 — play, lab and clients

7. **Room-based games**
   - Multiplayer arcade/trivia rooms scoped to a household/LAN session, with
     host controls, score persistence compatible with current arcade storage,
     and no external service dependency.
8. **Badgey**
   - Optional mascot/badge progression tied to local usage achievements; fully
     local, resettable, never a paid or cloud dependency.
9. **Cardputer / Android clients**
   - Cardputer ADV: firmware-side device registration using the documented
     camelCase contract (durable capabilities merged server-side in 2.0.1),
     PTT WAV upload, chat and WAV playback; OTA-out-of-scope remains explicit.
   - Android: thin wrapper/PWA trust flow sharing the same HTTPS/HTTP authority,
     background audio lifecycle and offline shell; test overlap with 2.0.1
     interaction ownership rules.
10. **Accessibility**
    - Keyboard-only path for every Ultra control, screen-reader labels/status
      regions, captions/subtitles on by default option, reduced-motion and
      high-contrast face/animation settings, color-independent status chips.
    - Acceptance: automated axe-style checks plus manual keyboard/screen-reader
      pass; no regression to gesture/mic ownership.

## Sequencing notes
- P0 semantic recall and teachable skills depend on the 2.0.1 profile, memory
  invalidation, context-budget and tool-intent fixes.
- Visual comparison and MediaPipe depend on 2.0.1 vision queue/expiry/no-save
  and camera lifecycle cancellation.
- Room games, Badgey and clients should not alter production data schemas
  without additive migrations and manifest-based deploy/rollback rehearsal.
- Each feature needs behavioral tests and a preview `:7476` validation pass
  before any production GO decision.
