# Kayock Pocket Companion v1.4.0 — Voice Personality Edition

**Date:** 2026-12-17  
**Prior backup:** `backups/Kayock-Pocket-Companion-v1.3.0-pre-voice-*.tar.gz`

## Versions

| App | Version |
|-----|---------|
| Pocket Companion | **1.4.0** |
| Voice SDK | **3.2.0** |
| Tests | **58 passed** |

## Voice inventory (live discovery)

73 voices via `GET /api/voices` / SDK `/api/v1/voices`: **61 Kokoro · 4 Piper · 8 RVC**

Piper includes: `picard`, `data`, `federation_computer`, **`lens_core`** (HAL-inspired optional).

## Face → voice defaults (overridable)

| Face | Voice |
|------|-------|
| Classic Samwise | onyx |
| Little Robot | af_sky |
| Lens Core | lens_core |
| Federation Computer | federation_computer |
| Holographic AI | fenrir |
| Pixel Bot | data |

## HAL / Lens Core

- Installed on Portable as optional Piper ONNX; registered as `lens_core`
- Cold/warm ~1.6–1.8 s on Portable for short phrases
- Apache-2.0 weights; film training-data rights uncertain — **not** in public tarball
- See `docs/THIRD_PARTY_VOICES.md`

## Performance (adapter samples)

| Engine | Example | Latency |
|--------|---------|---------|
| Kokoro | onyx / af_sky | ~0.6–0.7 s |
| Piper | picard / lens_core | ~1.5–1.8 s |
| RVC | batman | ~11 s |

## SDK routing

Non-Station voices → `portable-voice`. `father_fox` → Station. `onyx` aliased to `am_onyx`.

## Deployment

- LAN: `https://10.0.0.202:7475/` · product `/product/` · settings Voice Gallery
- SDK dashboard: `http://10.0.0.202:8776/`
- Pages: https://kayock.github.io/Kayock-Pocket-Companion/
- Release package + sha256 under `dist/`

## Rollback

Restore `backups/Kayock-Pocket-Companion-v1.3.0-pre-voice-*.tar.gz`, restart pocket units. Portable voice: restore `/opt/kayock-voice/backups/server.py.pre-lens-core-*` and voice-config backup; remove optional HAL onnx if desired.

## Known limitations

- Pitch control is Device Native–oriented; Premium engines use their own controls
- Personal RVC voices must not be published
- HAL ONNX optional / local only
- Physical iPhone/Windows Voice Gallery audition still recommended after hard-refresh to SW `kpc-shell-v1.4.0`
- Cardputer / Windows OS installs untouched
