# Changelog

All notable changes to Kayock Pocket Companion are documented here.

## [2.0.0] — 2026-12-22 — LOOI Ultra (released)

### Added
- **Reliable live conversation:** explicit Hands-free session (streaming interim STT over 16 kHz mono WAV, sentence TTS, barge-in, visible Stop), persistent conversation ids and reload-surviving voice/face selection, separate first-text and first-audio latency, long-conversation context with rolling summary + early/relevant turn retention.
- **Look at this:** camera Snapshot / Read label / user-started Live mode (samples only as needed), visible camera state, instant Stop, no frame retention, blur/uncertainty warnings, manual profile switch, wave / look-closer gestures, follow-up questions about the same object.
- **Look at my screen + PC assistance:** native `getDisplayMedia` picker, visible shared surface, fresh capture per question, instant Stop and auto-stop on track end, screen content treated as data (never instructions), read-only PC diagnostics, explicit Samwise Bridge status/task path (Bridge not configured on Station).
- **Memory & personality:** fact provenance, edit/forget, memory off switch, profile isolation, explicit conversation code for cross-device continuation, dismissible check-ins respecting quiet hours, expressive face reactions.
- **Tools & play:** weather (Open-Meteo) and web lookup (Wikipedia) with opt-in internet + visible Web/Local labels and sources; persistent reminders with confirmed save, retry poll and ack; trivia, riddles, 20 questions, camera wave game, standby clock.
- **Integration:** availability chips with honest degradation, text-first tablet layout, machine/feature map, roadmap/checkpoint, deploy/rollback scripts (rehearsed), acceptance probe.

### Preserved
- Live push-to-talk, PCM→16 kHz mono WAV capture, duplicate-hold guard, saved voices/faces (incl. J.A.R.V.I.S./Lens Core), active-model warmup, Kayock Voice/Craft pipeline, local Ollama, Memory Core SQLite, Samwise MCP allowlist.
- Live v1.4.1 service untouched until release approval.

### Verified production release (2026-12-22)
- Promoted to production HTTPS `:7475` with Portable Bryce ALS Q4_K_M (`als-bryce-q4km`) as default; `remote-lan-only` inference verified and Station inference remained blocked.
- Live browser/API smoke passed: typed chat, PTT, hands-free voice/STT/stop, settings persistence, camera/gestures, arcade, reminder create/delete, Lab Readiness, and Bridge pair/transcript/speak/stop/recovery.
- Windows Samwise Bridge Pocket adapter was migrated to production URL `:7475` and verified with its protected token/CA for status, transcript read/drain/replay, speak, duplicate suppression, and mid-playback stop.
- Existing settings, devices, messages, facts, conversations, certificates and database were preserved; synthetic smoke-test records were removed after verification.
- Both FOXAI homepage and Command Center now show Ultra as primary, keep a clearly labeled v1.4.1 rollback card, and retain the `:7476` development preview. No unrelated cards were removed.
- Full pytest and Node suites passed; physical cold-reboot, browser permission-after-reboot, and hands-on device/speaker checks were deferred (not claimed).
- v1.4.1 remains recoverable via `v1.4.1` tag and `scripts/rollback_looi_ultra.sh`.

## [1.4.1] — 2026-12-17 — Speech recognition repair

### Fixed
- **Local STT** defaults to the proven **PCM → 16 kHz mono WAV** capture on all platforms (not only iPhone). Physical Windows v1.4.0 sessions uploaded corrupt MediaRecorder webm that Craft STT rejected (`EBML header parsing failed` / audio convert 502).
- **Auto** recognition prefers Classic browser STT when available, with Kayock Local as fallback — avoids trapping Windows on a failing Local-only path.
- Push-to-talk / Local STT finals are **no longer dropped** during TTS echo-mute windows.
- STT convert failures surface explicit Craft/ffmpeg diagnostics instead of generic offline wording.
- MediaRecorder Local STT remains available for debug (`localStorage.kpc_force_mediarecorder=1`) and now stops without timeslice chunks.

### Preserved
- Six Face Gallery themes; 73+ Voice Gallery voices; HAL / Lens Core; personality profiles; Connected Intelligence.
- Classic continuous, PTT, wake listening; iPhone PCM/WAV; Windows can still use MediaRecorder when forced.
- Service worker still bypasses non-GET `/api/*` (no fake offline STT JSON).

### Verified
- Live Pocket → Voice SDK 3.2.0 → Portable Craft STT transcription of spoken WAV (not health-only).

## [1.4.0] — 2026-12-17 — Voice Personality Edition

### Added
- **Voice Gallery** in Settings: live discovery of Kokoro / Piper / RVC voices, previews, favorites, speed control, per-face and per-mode voice overrides, restore defaults.
- Suggested face→voice defaults (Classic→onyx, Little Robot→af_sky, Lens Core→`lens_core`, Federation→federation_computer, Holographic→fenrir, Pixel Bot→data).
- Optional **personality style profiles** (independent of face, voice, and intelligence).
- `GET /api/voices`, `GET /api/voices/defaults`, `POST /api/voices/preview`.
- Optional Piper **Lens Core** voice (`lens_core`) via Portable HAL-9000 ONNX (Apache-2.0 weights; film-data rights noted).

### Integrates
- Kayock Voice SDK **3.2.0** network voice discovery + portable routing for non-Station voices.

### Preserved
- Six Face Gallery themes; Connected Intelligence profiles; iPhone PCM/WAV + Windows Local STT; camera privacy; Hybrid/Premium/Native TTS modes.

## [1.3.0] — 2026-12-17 — Connected Intelligence Edition

### Added
- Intelligence profiles: **Quick** (`deepseek-r1:1.5b`), **Smart** (`llama3.1:8b-instruct-q2_K`), **Deep** (`deepseek-r1:latest`) with failover chains.
- Settings Intelligence profile selector; chat requests send `profile` for routing.
- Provider dashboard states: `healthy` | `degraded` | `unavailable` | `optional` | `auth_required` | `disabled`, plus latency, capabilities, and actionable diagnostics.
- Restricted Samwise MCP client (memory_* allowlist only; admin-gated `tools/call`; no shell/admin).
- Optional Qdrant semantic memory helpers (`pocket_companion_memory`); local SQLite remains default.
- `GET /api/intelligence/profiles`, `POST /api/intelligence/mcp/call` (admin).
- Station model latency bench: `benchmarks/intelligence_v13.json`.

### Fixed / clarified
- `speech_adapter` retired as critical: Station `:8768` is Kayock Writer → disabled / optional.
- Ollama `als-bryce-q4km:latest` remains skipped (missing SSM tensor) with explicit skip reason.
- llama.cpp `:11436` reported honestly when forward is up but upstream returns empty.
- LocalForge companion shown as `auth_required` (pairing), not a hard failure.
- DeepSeek-R1 empty-content (thinking-only) responses fail over instead of blank bubbles.

### Preserved
- All six Face Gallery themes from v1.2.0.
- iPhone PCM/WAV Local STT and Windows MediaRecorder from v1.1.9.
- Onyx / Hybrid / Device Native TTS; camera privacy + hardware release.
- No mandatory paid APIs; no invented live endpoints; no ChatGPT inference via MCP claims.

### Notes
- Samwise MCP Bridge and ALS stay **disabled** until a live verified base_url + token are configured.
- Qdrant is reachable with `nomad_knowledge_base` only; companion collection stays off until enabled.

## [1.2.0] — 2026-12-17 — Personality Edition

### Added
- Face SDK with shared emotion/state model (`face-sdk.js`).
- Six selectable faces: Classic Samwise, Little Robot, Lens Core, Federation Computer, Holographic AI, Pixel Bot.
- Settings Face Gallery with live previews, accent/glow/animation/idle/scale controls.
- Optional per-mode face overrides (Desktop / Bedside / Portable / Starship).
- Product homepage Face Gallery section; Pixel Bot documented as Cardputer-ready.
- `docs/FACE_SDK.md` architecture + Cardputer mapping notes.

### Preserved
- iOS PCM/WAV Local STT and Windows MediaRecorder pathways from v1.1.9.
- Classic / Kayock Local / Auto recognition; Onyx / Device Native / Hybrid TTS.
- Camera privacy + hardware release; vocabulary; Voice SDK / Craft STT contracts.

### Notes
- Face themes are render-only — no coupling to mic, STT, TTS, or memory.
- Physical iPhone Face Gallery UX should be spot-checked after hard-refresh to SW `kpc-shell-v1.2.0`.

## [1.1.9] — 2026-12-17 — Stable

### Verified
- Physical **iPhone** Kayock Local STT works (PCM → 16 kHz mono WAV capture).
- Physical **Windows** Kayock Local STT works over the same HTTPS origin.
- Classic recognition, Auto mode, Onyx / Device Native / Hybrid TTS preserved.
- Camera opt-in + hardware release preserved.
- Custom Kayock vocabulary preserved.
- Voice SDK 3.1.x + Craft STT 1.1.0 compatibility preserved.

### Changed
- iOS / mobile Safari Local STT uses ScriptProcessor PCM→WAV (avoids incomplete Safari `audio/mp4` MediaRecorder containers).
- Windows / Chromium keeps MediaRecorder (webm/opus preferred).
- MediaRecorder stop waits for final `dataavailable` chunk.
- Product homepage at `/product/` (GitHub Pages mirror under `docs/`).
- Public docs use `<STATION_LAN>` placeholders instead of private addresses.

### Not claimed in this freeze
- Cardputer ADV hardware integration (documentation only).
- Long-session continuous listen stress on iOS.
- Public internet exposure hardening beyond LAN assumptions.

## [1.1.8] — 2026-12-16
- Local STT test button + corr_id traces for iPhone evidence gathering.

## [1.1.7] — 2026-12-16
- Camera lifecycle: release hardware tracks before mic/STT; no silent re-open.

## [1.1.6] — 2026-12-16
- Service worker no longer intercepts non-GET `/api/*` (fixes fake `offline` on Safari multipart STT).
- HTTPS Pocket restarted in lockstep with HTTP.

## [1.1.5] — 2026-12-16
- Speech intelligence: Kayock vocabulary corrections + Whisper initial_prompt.
- Latency helpers and history/context tuning.

## [1.1.4] — 2026-12-15
- Mic reliability edition; camera privacy defaults; hybrid recognition defaults repaired.

## [1.1.3] — 2026-12-15
- Hybrid device-native + Kayock Premium voice providers (introduced mic regressions later repaired).

## [1.1.2] — 2026-12-14
- Responsiveness / latency pass; known-good Classic recognizer baseline for later restores.

## [1.1.1] — 2026-12-14
- Microphone regression repair from 1.1.0 wake-word / dual-SR defaults.

## [1.1.0] — 2026-12-13
- Wake word + dual recognition experiments (later rolled back as defaults).

## [1.0.0] — 2026-12-12
- Initial local-first companion: face engine, modes, Ollama chat, Kayock Voice TTS, PWA shell.
