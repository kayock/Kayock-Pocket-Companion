# Voice Personality Edition — v1.4.0

## Versions

| Component | Version |
|-----------|---------|
| Pocket Companion | **1.4.0** |
| Voice SDK | **3.2.0** |
| Portable Kayock Voice | live (lens_core registered) |

## Face → suggested voice defaults

| Face | Default voice | Engine |
|------|---------------|--------|
| Classic Samwise | `onyx` | Kokoro |
| Little Robot | `af_sky` | Kokoro |
| Lens Core | `lens_core` | Piper (HAL-inspired, optional) |
| Federation Computer | `federation_computer` | Piper |
| Holographic AI | `fenrir` | Kokoro |
| Pixel Bot | `data` | Piper |

All assignments are overridable. Face changes never alter intelligence, memory, or tools.

## HAL / Lens Core

- Model: [campwill/HAL-9000-Piper-TTS](https://huggingface.co/campwill/HAL-9000-Piper-TTS) (`hal.onnx` + json)
- Weights license: **Apache-2.0**
- Training data: film clips — **redistribution / character rights uncertain**; kept as **optional local install**, not bundled in public release packages by default
- Portable path: `/opt/kayock-voice/piper/models/en_US-hal9000-medium.onnx`
- Voice ids: `lens_core`, alias `hal9000`

### Measured synthesis (Portable, short phrase)

| Path | Cold | Warm |
|------|------|------|
| `https://10.0.0.45:8766/speak` lens_core | ~1.67 s | ~1.65 s |
| Adapter `/v1/audio/speech` | ~1.8 s | — |

## Engine latency (adapter, “Systems check.”)

| Engine | Voice | ms (approx) |
|--------|-------|-------------|
| Kokoro | onyx | ~0.7 s |
| Kokoro | af_sky | ~0.6 s |
| Piper | picard | ~1.5 s |
| Piper | lens_core | ~1.8 s |
| RVC | batman | ~11.6 s |

## Discovery

- SDK: `GET /api/v1/voices`
- Pocket: `GET /api/voices`, `POST /api/voices/preview`
- Portable adapter: `GET http://10.0.0.45:8768/v1/voices`

## Routing

Non-`father_fox` voices prefer **portable-voice** worker on the SDK. Station `:8766` remains failover.

## Personality styles

Optional style profiles (`classic`, `little_robot`, `lens_core`, `federation`, `holographic`, `pixel_bot`) adjust conversational tone only — never security, tools, or intelligence model selection.
