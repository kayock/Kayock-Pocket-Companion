# Stable baseline — v1.1.9

**Status:** Known-good freeze after physical acceptance.  
**Date:** 2026-12-17

## Acceptance results (verified)

| Surface | Result |
|---------|--------|
| iPhone Safari / PWA · Kayock Local STT | **PASS** (PCM/WAV path, no Classic fallback required) |
| Windows browser · Kayock Local STT over HTTPS | **PASS** (MediaRecorder / webm-opus) |
| Same HTTPS origin for both devices | **PASS** |
| Classic recognition on iPhone | **PASS** (also remains available as fallback) |
| Onyx / Kayock Premium TTS | **PASS** (pre-existing) |
| HTTP `:7474` health version | **1.1.9** |
| HTTPS `:7475` health version | **1.1.9** |
| Service worker cache | **kpc-shell-v1.1.9** |
| Camera opt-in + hardware release | **PASS** (1.1.7 behavior preserved) |
| Custom vocabulary | **PASS** (1.1.5 behavior preserved) |

## Requires additional testing

- Multi-hour continuous listen on iOS
- Cardputer ADV firmware (protocol documented only)
- Hardening for exposure beyond trusted LAN
- Android Local STT matrix beyond generic Chromium path

## Preserve list (do not regress)

- iOS PCM/WAV Local STT capture
- Windows MediaRecorder Local STT capture
- Classic / Kayock Local / Auto recognition
- Onyx / Device Native / Hybrid voice
- Face-first UI, personality, Desktop / Bedside / Portable / Starship
- Camera privacy + vocabulary + device memory sync
- Voice SDK 3.1.x and Craft STT 1.1.0 contracts

## Rollback

See [ROLLBACK.md](ROLLBACK.md).
