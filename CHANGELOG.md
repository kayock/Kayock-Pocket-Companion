# Changelog

All notable changes to Kayock Pocket Companion are documented here.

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
