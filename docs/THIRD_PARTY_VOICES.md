# Third-party voice models — notices

## campwill / HAL-9000-Piper-TTS (Lens Core)

| Item | Detail |
|------|--------|
| Source | https://huggingface.co/campwill/HAL-9000-Piper-TTS |
| Files | `hal.onnx`, `hal.onnx.json` |
| Weights license | Apache-2.0 (per model card) |
| Base | rhasspy/piper-voices |
| Training data | Film audio clips (HAL 9000 / *2001*) — **character and recording rights are uncertain for redistribution** |

**Kayock policy:** install as an **optional local** model on Portable (`en_US-hal9000-medium.onnx`). Do **not** ship the ONNX in public release tarballs by default. Operators download from Hugging Face under the model’s terms.

Voice ids: `lens_core`, `hal9000` (alias).

## Existing Portable voices

Kokoro multilingual voices, Piper Trek voices (picard / data / federation_computer), and RVC specials remain under their prior Kayock Voice / Portable install notices. Personal RVC models (e.g. `eric`) must not be published.
