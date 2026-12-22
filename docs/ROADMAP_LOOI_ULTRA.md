# LOOI Ultra Roadmap — Kayock Pocket Companion v2.0.0

Durable roadmap and checkpoint. Last updated: 2026-12-21.
Work is on branch `feature/looi-ultra` in the worktree `~/Kayock-Pocket-Companion-ultra`.
The live Station service (`~/Kayock-Pocket-Companion`, HTTPS :7475, v1.4.1) was **not** restarted or replaced.

## Checkpoint summary

| # | Milestone | State | Notes |
|---|-----------|-------|-------|
| 1 | Reliable live conversation | ✅ Implemented, server + real STT/LLM verified; browser PTT/hands-free hold needs physical check | PTT PCM→16 kHz mono WAV preserved; uncommitted production fixes kept (duplicate-hold guard, warmup, PTT echo-mute fix). Added explicit Hands-free session (streaming interim STT, sentence TTS, barge-in, visible Stop). Conversation id persists across reloads; long context keeps early detail. Latency reports first text and first audio separately. |
| 2 | “Look at this” camera mode | ✅ Implemented; real Portable vision + OCR verified with a legible label image; real phone camera UX needs physical check | Explicit Snapshot, Read label, user-started Live mode (samples only on ask/gesture), visible camera state, instant Stop, no frame retention. Blur/uncertainty warnings. Manual profile switch (no stranger ID, no silent enrollment). Wave / look-closer gestures. |
| 3 | “Look at my screen” + PC assistance | ⚠️ Implemented, browser picker path needs physical check; Bridge task path blocked | Native `getDisplayMedia` picker, visible shared surface label, fresh frame per question, instant Stop, auto-stop on track ended, no background capture. Screen/OCR content treated as data, never instructions. Read-only diagnostics work. **Blocked:** Samwise Bridge is not configured on Station (`providers.samwise_mcp` disabled/empty); Bridge tasks return an honest “not configured” error. No new approval path invented. |
| 4 | Long-term memory and personality | ✅ Implemented and tested | Durable facts separate from conversation context; provenance source, correct, forget, memory off; per-profile isolation; explicit conversation code for cross-device continuation. Raw mic/camera/screen never saved as memory. Characters/voices incl. J.A.R.V.I.S./Lens Core preserved. Dismissible check-ins respect quiet hours. |
| 5 | Everyday tools and play | ✅ Implemented and tested (offline + local games/reminders verified; online lookup requires opt-in) | Weather (Open-Meteo) and lookup (Wikipedia) are opt-in and labelled Web with sources; core chat works with internet off. Persistent reminders with confirmed save, retry poll and ack. Trivia, riddles, 20 questions, camera wave game, standby clock. |
| 6 | Integration and release | ⚠️ Implemented, deploy rehearsal done; live deploy awaits Eric’s approval; Windows/iPhone/Future Netbook checks outstanding | Text-first tablet CSS, availability chips, graceful vision failure. Machine/feature map and rollback procedure saved and rehearsed in `/tmp`. Live service not touched. |

## Known blocked / not yet done

- **Windows:** reachable on Tailscale (`desktop-g9ern9b`, 100.113.89.37) but SSH key auth is denied. Not modified (requires Eric’s explicit approval). Windows browser PTT remains to be tested by Eric.
- **Future Netbook:** not found in SSH config, `/etc/hosts`, LAN/Tailscale inventory. Capacity unknown.
- **iPhone:** no physical device access from this session; HTTPS PTT and camera/screen flows need Eric’s hands-on check.
- **Samwise Bridge on Station:** `providers.samwise_mcp.enabled=false`, `base_url` empty. Portable’s Bridge (:8787 loopback) uses a credential not present in Pocket config; we did not copy or change credentials. User-requested Bridge tasks are therefore unavailable and clearly reported.
- **Known-face recognition:** implemented as opt-in manual profile switch only (no biometric model shipped on LAN baseline). Existing consent-based enrollment API is preserved; no stranger identification.
- **Vision latency:** Portable Qwen3-VL-8B is CPU-bound (`--n-gpu-layers 0`), ~52 s per image cold/warm in lab. OCR alone is ~0.1 s. Capped at 1 concurrent job; worker skips when the GPU traffic light is RED for a non-vision job.
- **Physical browser tests:** Station browser mic hold, iPhone PTT, screen picker and hands-free session are implemented but not executed in a real browser/device in this session.

## Next milestone

1. Eric’s one short hands-on session (see `docs/LOOI_ULTRA_TEST_RESULTS.md`): Station browser PTT + hands-free, iPhone PTT, camera snapshot/label, screen picker share/stop, reminder toast, memory panel.
2. Wire Samwise Bridge credentials in `data/config.yaml` (if Eric wants Bridge tasks), verify read-only allowlist calls.
3. Decide whether to route heavy chat to Portable Ollama (available: `qwen3.5:4b`, `gemma4:12b`) while respecting the GPU traffic light; currently Station keeps `llama3.1:8b-instruct-q2_K` warm.
4. On approval: deploy with `scripts/deploy_looi_ultra.sh`, verify health, keep v1.4.1 backup for rollback.


## Phase 3 research and roadmap

See `docs/ROADMAP_PHASE3.md` for open-source survey (links, licenses, feasibility, resource use), implemented low-risk fixes, and the prioritized next-phase roadmap including Cardputer ADV.
