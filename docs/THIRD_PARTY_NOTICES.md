# Third-party notices

## Orbit (MIT)

Pocket's gesture vocabulary and procedural Eyes Only expression engine were
inspired by, and adapt design ideas from, Orbit's `Gestures.kt` and
`Expressions.kt`:

- https://github.com/dinosaurmike/Orbit
- https://github.com/dinosaurmike/Orbit/blob/main/app/src/main/java/com/example/companion2/Gestures.kt
- https://github.com/dinosaurmike/Orbit/blob/main/app/src/main/java/com/example/companion2/Expressions.kt

The gesture and expression implementation in Pocket is original JavaScript for
this project. No Orbit artwork or LOOI proprietary assets are included; Pocket
keeps its own character and Eyes Only design.

Original Orbit license:

```
MIT License

Copyright (c) 2026 Mike Warren (dinosaurmike) and Orbit contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```


## Research references only (Phase 3 survey, no code or assets copied)

The following projects were reviewed for ideas only; no code, models or art
were copied into Pocket. Licenses other than MediaPipe's were not confirmed at
survey time and must be checked before any reuse. See `docs/ROADMAP_PHASE3.md`.

- MediaPipe Web samples (Apache-2.0 confirmed): https://github.com/google-ai-edge/mediapipe-samples-web
- Kaia face.js (license unverified): https://github.com/kaiaai/kaia-face.js
- CyberAgent Web-Eye-Animation (license unverified): https://github.com/CyberAgentAILab/Web-Eye-Animation
- Agent Buddy (license unverified): https://github.com/DanWahlin/agent-buddy
- NucleoOs (license unverified): https://github.com/indecenti/NucleoOs
- M5Stack Cardputer / Cardputer-Adv docs (license unverified for code): https://github.com/m5stack/M5Cardputer , https://docs.m5stack.com/en/core/Cardputer-Adv
- ClawPuter (license unverified): https://github.com/bryant24hao/ClawPuter
- Claude Pocket (license unverified): https://github.com/Nachtfux/claude-pocket

## Expressive sound library (CC0 1.0, v2.2.1)

Pocket's bundled expressive sounds in `web/assets/sounds/` come from six
Freesound sources. Each source page was checked on 2026-12-22 and declared
**CC0 1.0 Universal** (public domain dedication):

- Freesound #252218 — "cute giggle.wav" by Reitanna — https://freesound.org/people/Reitanna/sounds/252218/
- Freesound #19260 — "cute giggles.wav" by martian — https://freesound.org/people/martian/sounds/19260/
- Freesound #459455 — "Voices - male laughter - mild chuckles.wav" by jodybruchon — https://freesound.org/people/jodybruchon/sounds/459455/
- Freesound #401934 — "robots_have_feelings.wav" by HocusPocuz — https://freesound.org/people/HocusPocuz/sounds/401934/
- Freesound #266166 — "Wake Up the Robot" by plasterbrain — https://freesound.org/people/plasterbrain/sounds/266166/
- Freesound #538150 — "Sad Synth" by Fupicat — https://freesound.org/people/Fupicat/sounds/538150/

License: https://creativecommons.org/publicdomain/zero/1.0/

The files were trimmed, faded, peak-normalized and re-encoded locally as mono
44.1 kHz MP3. Exact edits, bundled file names and source attribution are in
`web/assets/sounds/CREDITS.md`, `web/assets/sounds/CREDITS.json` and
`docs/SOUND_LIBRARY.md`. No microphone access, remote streaming or TTS voice
change is used for sound effects.

## Life Modes original assets and data (CC0 1.0, v2.3.0-rc1)

- **Mode sounds:** `web/assets/sounds/mode_*.mp3` (10 files) were synthesized
  from scratch by `scripts/generate_mode_sounds.py` for this project and are
  dedicated to CC0 1.0. No third-party recordings or samples are used.
- **Example recipes:** the eight seeded recipes in `server/life_modes.py` are
  project-authored originals dedicated to CC0 1.0. No HelloFresh or other
  third-party recipe text, photos or cards are bundled, and no HelloFresh
  crawler code was reused (`devosland/hellofresh` had no license;
  `alexcodito/HelloFreshCrawler` scrapes copyrighted content).
- **Bright-star catalog:** `web/assets/astronomy/bright_stars.json` is a CC0
  1.0 compilation of public-domain factual star positions/magnitudes and
  IAU-recognized names, with explicit uncertainty notes. It is not copied
  from copyrighted star-chart artwork.
- **Planet math and photo helper:** original implementations using standard
  low-precision orbital elements; predictions are labeled and photo analysis
  makes no identification/plate-solving claim.

Full details: `docs/LICENSES_2.3.md`.

## 2.3.0-rc2 original additions (CC0 1.0 / MIT)

- **Full-face props** in `web/js/face-props.js` are original procedural canvas
  artwork created for this project (CC0 1.0). No third-party images, sprites,
  fonts or sound files were added; props reuse the existing project-original
  sound palette listed above.
- **Smart Awareness** (`web/js/awareness-core.js`, `web/js/awareness.js`,
  `server/awareness.py`) is original project code under the repository MIT
  license. It adds no third-party models, SDKs or cloud services; deep scene
  analysis uses only the operator's existing LAN vision worker.
- **Research references** in `docs/BEHAVIOR_RESEARCH_2.3.md` are cited for
  design rationale only; no copyrighted text, figures or code were copied.

## 2.3.0-rc3 research reference (not bundled)

VoiceStudio (`https://github.com/debpalash/VoiceStudio`) was reviewed for
`docs/VOICE_BENCHMARK_2.3.md` only. Its app is AGPL-3.0, the vendored
`omnivoice/` package is Apache-2.0, and default `k2-fsa/OmniVoice` weights are
CC-BY-NC with separate tokenizer terms. Pocket does not bundle, link to,
download or call VoiceStudio, its engines, weights or generated audio. No
third-party assets were added in RC3; existing notices above remain in force.
