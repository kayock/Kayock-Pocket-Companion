# Pocket Companion 1.1.3 — Hybrid / device-native voice

## Modes (Settings)

- **Hybrid** (default): native acks (“Okay.”) + Kayock Premium Onyx for conversation; Onyx phrase cache
- **Kayock Premium**: network Onyx only (previous behavior)
- **Device Native**: browser `speechSynthesis` only

## Preserved

- Classic single-session mic, echo mute, interrupt, HTTPS Safari path
- Production Voice `:8766` fallback via Pocket providers
- Streaming phrase TTS for Premium replies

## Measured (Station Cursor browser)

See SDK `benchmarks/ttap_desktop_cursor_browser.json`:

| Path | TTAP |
|------|------|
| Premium (network) | **1140 ms** |
| Premium (cached phrase) | **3 ms** |
| Device native | **failed** in automation browser (0 voices) |

**iPhone / Android / Windows browser TTAP:** run Settings → Benchmark TTAP on the physical device. Not verified in this deploy.

## Shared SDK

`/js/kayock-voice-providers.js` (from Kayock Voice SDK `sdk/js/`).
Other apps can load `http://<STATION_LAN>:8776/sdk/kayock-voice-providers.js`.
