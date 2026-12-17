# Face SDK — Personality Edition (v1.2)

## Architecture

Face rendering is **decoupled** from speech recognition, TTS, Voice SDK, memory, and device sync.

```
app.js ──(state events)──► FaceHost (face-sdk.js)
                              │
                              ▼
                     theme renderer (face-themes.js)
```

| File | Role |
|------|------|
| `web/js/face-sdk.js` | Shared emotion/state model, burn-in, blink, customization, Classic Samwise reference |
| `web/js/face-themes.js` | Little Robot, Lens Core, Federation, Holographic, Pixel Bot |
| `web/js/face.js` | Compatibility shim (`CompanionFace` alias) |

## Shared state / events

Every theme responds to the same snapshot:

`idle · blink · listening · thinking · speaking · happiness · curiosity · surprise · confusion · sleep · greeting · wake · quietMode`

Plus gaze, audio level, breath, and touch ripples.

## Themes

| Id | Name | Notes |
|----|------|-------|
| `classic` | Classic Samwise | Full expressive reference |
| `little_robot` | Little Robot | Minimal robot eyes |
| `lens_core` | Lens Core | Red lens computer (inspired; not branded) |
| `federation` | Federation Computer | LCARS-inspired panels |
| `holographic` | Holographic AI | Wireframe / scan |
| `pixel_bot` | Pixel Bot | 32×24 grid — Cardputer-ready |

## Customization (Settings)

- Accent color, glow, animation intensity, idle frequency, face scale
- Global face + optional per-mode overrides (Desktop / Bedside / Portable / Starship)
- `prefers-reduced-motion` lowers animation intensity automatically
- Bedside enables quiet mode (less idle motion)

## Cardputer reuse

Portable pieces:

- Emotion/state enum and `snapshot()` JSON
- Pixel Bot grid painter (integer cells, few colors)
- Event map: `listening` / `thinking` / `speaking` / `sleep` → simple glyph changes

Not portable as-is: WebGL-free canvas blur, high-DPR gradients, continuous RAF on MCU.

Suggested ADV path: send compact state packets (`state`, `emotion`, `audioLevel` 0–15) and render Pixel Bot (or a subset) on-device. See `docs/CARDPUTER_ADV.md`.
