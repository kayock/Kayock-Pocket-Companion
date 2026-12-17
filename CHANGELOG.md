# Changelog

All notable changes to Kayock Pocket Companion are documented here.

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
