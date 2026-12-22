# Phase 3 Roadmap and Open-Source Research (LOOI Ultra v2.0.0)

Date: 2026-12-22. This document records the open-source survey requested for the
gesture/expression pass and prioritizes the next phase. Only low-risk reliability
and usability fixes were implemented in v2.0.0; larger ideas stay here until
tested in a separate phase. Pocket's original art, face themes and identity are
preserved: no upstream artwork, models or code were copied.

## Open-source projects surveyed

| Project | Link | License status | Relevant idea | Feasibility / expected resources | Decision |
|---------|------|----------------|---------------|-----------------------------------|----------|
| MediaPipe Web samples (Google AI Edge) | https://github.com/google-ai-edge/mediapipe-samples-web | Apache-2.0 (confirmed by researcher) | In-browser hand/face landmark tracking using WASM/GPU, possible replacement for the current pixel-contour hand detector | Medium effort. Task asset ~5–10 MB network; runtime roughly 100–500 MB RAM and 10–40% of one CPU core while camera is on; camera-only, no uploads | Phase 3 optional "better gestures" experiment behind a flag; benchmark on Station CPU before enabling. Keep current contour detector as fallback. |
| Kaia face.js | https://github.com/kaiaai/kaia-face.js | License unverified (treat as reference only) | Procedural eye/lid drawing and blink/idle timing vocabulary | Low risk as a design reference only; pure canvas, negligible extra resources | Do not copy code/models until license is verified. Existing Face SDK already covers the needed wink/lid primitives. |
| CyberAgent Web-Eye-Animation | https://github.com/CyberAgentAILab/Web-Eye-Animation | License unverified (reference only) | Web eye rig with emotion and gaze blending | Reference only; no dependency added | Inspiration catalog only. |
| Agent Buddy | https://github.com/DanWahlin/agent-buddy | License unverified (reference only) | Explicit assistant state model (idle/listening/thinking/speaking/error) and UI state transitions | Low risk to mirror as our own state machine; no external dependency | Pocket already has host states; Phase 3 can align remaining UI transitions with a documented state table. |
| NucleoOS | https://github.com/indecenti/NucleoOs | License unverified (reference only) | ESP32/Cardputer handheld assistant architecture: compact state screens, BLE/Wi-Fi provisioning, battery-first UX | Medium-high effort; needs hardware bring-up and firmware toolchain | Reference for Cardputer ADV architecture, not a code dependency. |
| M5Stack Cardputer / Cardputer ADV | https://github.com/m5stack/M5Cardputer and https://docs.m5stack.com/en/core/Cardputer-Adv | Hardware docs, license unverified for code | Keyboard + display handheld form factor, mic/speaker, Wi-Fi | Needs physical device; firmware work separate from Station | Roadmap P1/P2; follow `docs/CARDPUTER_ADV.md` API contract. |
| ClawPuter | https://github.com/bryant24hao/ClawPuter | License unverified (reference only) | Cardputer companion states, connection/status screens | Reference only | UI/state reference for Cardputer ADV. |
| Claude Pocket | https://github.com/Nachtfux/claude-pocket | License unverified (reference only) | ADV button/PTT mapping; handheld companion UX | Reference only; its external API dependency conflicts with Pocket's local-LAN-only policy | Use button/PTT layout ideas only; do not adopt external API routing. |

License caveat: only MediaPipe's Apache-2.0 license was confirmed. All other
projects must have their LICENSE checked by a human before any code or asset
reuse. Pocket currently copies nothing from these projects.

## Implemented now (low-risk, already tested)

- All-theme one-eye wink with natural-blink suppression.
- Snapshot elapsed timer and detailed Portable timing breakdown.
- Phone dock reflow with 44 px targets and subtitle separation.
- Dialog/focus/Escape handling, labels, status live regions and honest disabled
  controls (enrollment, inactive speech mode/pitch).
- Voice pause/hands-free/classic PTT/reminder snooze and dedupe reliability fixes.
- Legacy conversation backfill and write-route auth wiring.
- Consistent deploy DB/config/cert backup with optional disaster restore.

## Phase 3 prioritized roadmap

### P0 — Before/at production cutover approval (operator steps, not new features)
1. Apply the prepared production config/env/TLS transition in an approved
   window (`scripts/prepare_ultra_production.py`), install the unit env file
   (`kpc-ultra.env`), restart live units, verify `/api/health` and Bridge auth.
2. Verify the Samwise Bridge URL/token/CA switch to live `:7475` and keep a
   rollback copy of the old Bridge env/CA.
3. Apply the prepared homepage update (`scripts/add_homepage_card.py --apply`)
   after cutover, keeping the v1.4.1 rollback card.
4. Physical check bundle for Eric: real wink on Classic and other themes, OK
   snapshot one-shot/continuous on real camera, raised-finger pause/resume,
   screen share picker, phone dock touch targets.

### P1 — Next phase, highest value / bounded risk
1. **Cardputer ADV first integration** (2–4 weeks): ESP32 firmware using the
   existing `/api/stt`, `/api/chat`, `/api/speak` contracts and Pixel Bot face
   snapshot; BLE/Wi-Fi provisioning; PTT key and screen states; no new cloud
   dependency. Resource cost is on the handheld; Station adds only normal API
   calls. Follow `docs/CARDPUTER_ADV.md`.
2. **On-device gesture upgrade experiment** (1–2 weeks, probe first): evaluate
   MediaPipe hand landmarks in a feature-flagged build, measure Station CPU/RAM
   with camera at 7 fps; keep contour detector as default until numbers pass.
3. **Wake-word/local STT polish** (1–2 weeks): reduce hands-free latency and
   echo edge cases; add measured barge-in/stop matrix; do not move inference to
   Station.
4. **Portable vision UX** (3–5 days): show mode-aware progress phases (queued /
   uploading / portable OCR / vision / delivery) and optionally prefetch/warm
   same-frame cache hints without repeated model loads.

### P2 — Later / needs hardware or data
1. Cardputer ADV camera/screen accessory support (if hardware verified).
2. Procedural animation pipeline inspired by Web-Eye-Animation/Kaia (write our
   own code after license verification) for richer idle micro-expressions.
3. Multi-hub companion sync UX (conversation codes, shared device settings).
4. Optional local semantic memory benchmark on Portable with strict privacy
   and no Station inference.

## Resource guardrails

- Station inference stays off: no Ollama/vision model load on Station; all
  model endpoints remain remote-LAN with `require_remote: true`.
- Portable vision keeps CPU-only `--n-gpu-layers 0` to leave ~4 GB VRAM for
  Comic Reader; only one vision job at a time; worker refuses when the GPU
  traffic light is RED for non-vision work.
- Pocket art/faces stay original; no upstream GIF/video/model assets added.
