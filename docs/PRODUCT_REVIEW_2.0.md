# Product Review — LOOI Ultra v2.0.0 RC2 (2026-12-22)

Scope: every Pocket screen, control, voice path, camera/gesture/snapshot path,
arcade, Lab Readiness, Samwise Bridge, mobile layout, accessibility and
reliability behavior. Live `:7475` stayed on v1.4.1; all browser checks ran on
the preview `:7476`.

## Confirmed defects fixed in this pass

| Area | Defect found | Fix |
|------|--------------|-----|
| Wink (physical discrepancy) | Only Eyes Only rendered a one-eye wink. Classic and the other themes looked like a plain blink; Classic victory also changed emotion to happiness at the same time. | Shared `winkInfo()` in `face-sdk.js` / `face-themes.js`; one closed happy lid + lash on the wink side while the other eye stays fully open; natural blink is suppressed for the whole wink envelope in every theme. Classic, Little Robot, Federation, Holographic, Pixel Bot draw distinct asymmetric winks. Lens Core is a single-lens face and draws a clear happy arc instead. |
| Cache/assets | Two `c=gestures3` references remained in `index.html`; HTML/SW could be cached. | All assets use `2.0.0-gestures4`; server sends `Cache-Control: no-cache` for `/`, `/settings`, `/sw.js`, `/manifest.webmanifest`, `/product`. SW cache is `kpc-shell-v2.0.0-gestures4`. |
| Vision latency | Portable Qwen3-VL ran CPU with `--image-min-tokens 1024`; warm request ~48.5 s. | Tuned CPU-only inference: `--image-min-tokens 256 --threads 6 --no-mmproj-offload` (0 GPU layers; VRAM stays free for Comic Reader), worker `max_tokens 64`. Station reports queue, transport, worker, prompt/vision and predict timings; UI shows elapsed seconds while waiting. Fresh image 22–29 s, same-image prompt-cache warm 22.7 s (prompt 0.9 s, prediction varied 7–21 s under concurrent load). |
| Settings | Duplicate `cameraEnabled` default (false then true); placeholder Enroll sent 32 random numbers; stale version labels; `voiceMode` / `voicePitch` looked active but were inert in companion speech. | Single default; Enroll disabled and honest ("not implemented yet", handler no longer sends fake data); labels updated to v2.0.0; speech mode and pitch marked preview-only/disabled; reaction preview only triggers the Eyes Only face card; `for` labels added; status regions use `role=status`/`aria-live`. |
| Accessibility | Drawer/mic/arcade lacked dialog focus handling; missing labels on Ultra inputs; small touch targets; inconsistent focus rings; voice/face galleries used wrong roles; standby clock not keyboard accessible. | Drawer is `role=dialog`, `aria-modal`, labelled, focuses Close, traps Tab, closes on Escape and restores focus; Ultra inputs have `aria-label`; all dialogs/buttons use visible `:focus-visible`; phone dock uses 44 px targets; galleries use `group` + `aria-pressed` (faces) and `list`/`listitem` (voice cards); standby clock exits with Enter/Space/Escape; viewport zoom restriction removed. |
| Mobile layout | Phone footer grid had 7 areas but ~15 children, so controls overlapped and the 363 px footer covered the subtitle. | Portrait dock is a compact scrollable 4-column flex layout capped at 31 vh with 44 px buttons and full-width input; subtitle sits above it (verified 6 px gap at 390×844 with no horizontal overflow). |
| Voice | Raised-finger pause was ignored for audio starting after pause; `speechSynthesis` pause was skipped whenever an AudioContext existed; classic PTT release did not stop classic capture; hands-free could be restarted by classic continuous listen after Stop/interrupt; hands-free face stayed idle; `_finishUtterance` dropped a new utterance while a previous final was in flight. | Pause state survives loading (audio context suspended before playback starts); speechSynthesis paused independently; classic PTT release stops recognizer; hands-free clears continuous listen and visibility/interrupt paths never restart it while hands-free owns the mic; face shows listening; audio chunks are not cleared while final is in flight. |
| Reminders | Snooze acked before creating the new reminder (network failure lost it); retry poll repeated toast/speech; Delete had no error handling; poll ran in hidden tabs. | Create succeeds before ack; per-page shown-ID dedupe; Delete error surfaced; polls skip hidden tabs. |
| Games | `_answer_matches("e","elephant")` matched on 1-char substring; riddle could repeat; 20 Questions answered "yes" to "land animal" for penguin and ignored qualifiers. | Minimum 3-char substring matching; riddle rotation avoids recent repeats; 20Q uses attribute aliases with true/false values (penguin: land=false, flies=false, swims=true). |
| Reliability/security | Legacy v1.4.1 `messages` had no `conversation_id` and would be invisible after upgrade; `_interrupt_flags` grew forever; memory/cable/reminder write routes lacked auth dependencies; background availability/reminder polls ran in hidden tabs; Samwise/audio pause edge cases. | `init_db()` backfills legacy messages into `legacy-<device>` conversations (idempotent); interrupt flags are removed after each turn; write routes use `Depends(require_chat_auth)`; hidden-tab polls skip; Samwise hidden-tab TTL remains 12 s and polling is corrected. |
| Deploy/rollback | No consistent DB snapshot or cert backup; rollback could not restore data. | Deploy takes a SQLite backup (`.backup` API), copies config/env/certs with modes preserved and writes a manifest; rollback keeps current data by default and supports explicit `KPC_RESTORE_DATA=1` disaster restore. |
| Homepage | Script still wrote v1.1.9/v1.2.0 cards, had no dry-run/backup/rollback. | Rewritten script makes v2.0.0 Ultra primary, keeps a labelled v1.4.1 rollback card, supports `--dry-run` (default), `--apply` with backup, `--rollback`, `--list-backups`, `--yaml`. |

## Verified behavior (automation + preview browser harnesses)

- Python: **146 passed**; Node: `js_arcade`, `js_face_eyes_only`, `js_gesture_expressions`, `js_voice_controls` all exit 0.
- Preview browser harnesses: all 7 themes rendered wink pixels (Classic/others asymmetric; Lens Core single-lens arc); snapshot one-shot/continuous, frozen frame, retry, shutter, release gating passed; gesture suite passed; settings save/reload/sync passed; Samwise Bridge pair/speak/stop/disconnect passed; release/hands-free suite passed; desktop 1360×900 and phone 390×844 passed with no horizontal overflow; drawer Escape/focus trap passed.
- Product review harness: zero unnamed controls left, phone dock controls 44 px, subtitle does not overlap dock, settings phone layout has no overflow and 44 px action buttons (checkbox itself is 18 px inside its label target).
- Sustained session (~110 s with offline/online cycle, gesture/theme churn, drawer, hidden-tab period, reload): JS heap 3 MB → 3 MB, DOM nodes 254 → 260, zero uncaught errors, zero hidden-tab poll requests, zero hidden inference/snapshot requests.

## Known limits (kept honest)

- Physical hand gestures on the real camera were not re-run by the agent; simulated gestures and rendered-frame pixel checks are not a physical camera test. Eric should re-check peace-sign wink and OK snapshot on the real device.
- Lens Core has one lens, so its wink is a happy closed arc rather than two eyes.
- `voiceMode`/`voicePitch` remain Settings-only preview capabilities; marked inactive instead of pretending to work.
- Face enrollment UI is disabled until a real local embedding capture path exists; consent/enrollment server API is preserved unchanged.
- Portable vision still needs ~22–29 s for a fresh image on CPU; same-image prompt cache cuts prompt work to ~1 s, but prediction time varies with CPU load. GPU offload was rejected to keep ~4 GB VRAM free for Comic Reader.
- Homepage update is prepared and fixture-tested only; it was not applied to `/opt/foxai-services/homepage/config/services.yaml`.
- Live `:7475` remains v1.4.1; cutover is the next approved step.
