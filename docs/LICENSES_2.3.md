# Licenses, Credits and Attribution — Pocket Companion 2.3.0-rc3

This document covers assets and data added or reviewed through 2.3.0-rc1 to
2.3.0-rc3. Everything existing from earlier releases keeps its original license
and credits (see `docs/THIRD_PARTY_NOTICES.md`, `docs/SOUND_LIBRARY.md` and
`web/assets/sounds/CREDITS.md`).

## Summary

| Asset / area | Source | License | Notes |
|---|---|---|---|
| 10 Life Modes sound effects (`web/assets/sounds/mode_*.mp3`) | Synthesized from scratch by `scripts/generate_mode_sounds.py` for this project | **CC0 1.0** dedication | No samples or third-party audio used |
| 8 example recipes (`server/life_modes.py`) | Project-authored originals | **CC0 1.0** dedication | No copyrighted recipe text, cards or photos |
| Recipe images/cards | Emoji/vector descriptors rendered in CSS/canvas | Project code (MIT) + system emoji | No downloaded images |
| Bright-star catalog (`web/assets/astronomy/bright_stars.json`) | Compiled from public-domain astronomical data and IAU-recognized star names | **CC0 1.0** dedication for this compiled data file | Factual observational data (J2000 positions, approximate magnitudes); not copied from copyrighted star-chart artwork |
| Planet position algorithm (`web/js/modes/stargazer.js`) | Original implementation using standard published low-precision orbital elements | Project code (MIT) | Predictions only, with uncertainty labels |
| Life Modes engine and mode modules (`web/js/mode-engine.js`, `web/js/modes/*`, `web/css/life-modes.css`, `web/css/modes/*`) | Project originals | MIT (project license) | Original code and UI |
| Existing 9 sounds and 6 Freesound sources | Freesound CC0 sources | **CC0 1.0** | See `web/assets/sounds/CREDITS.md` and `docs/SOUND_LIBRARY.md` |

The project itself is MIT licensed (`LICENSE`).

## Original Life Modes sounds

All ten files below were generated from mathematical synthesis (sine/noise
shaping, envelopes, filtering) by running `python3 scripts/generate_mode_sounds.py`
(Python 3 + ffmpeg). They contain no third-party recordings or samples.

| Bundled file | Character | License |
|---|---|---|
| `mode_eat_crunch.mp3` | Crunchy eating munch | CC0 1.0 (project original) |
| `mode_sip.mp3` | Soft sip / gulp | CC0 1.0 (project original) |
| `mode_cheers_clink.mp3` | Glass clink and sparkle | CC0 1.0 (project original) |
| `mode_sleepy_yawn.mp3` | Soft sleepy yawn | CC0 1.0 (project original) |
| `mode_focus_pulse.mp3` | Gentle focus pulse | CC0 1.0 (project original) |
| `mode_appreciate_hum.mp3` | Warm appreciative hum | CC0 1.0 (project original) |
| `mode_excited_pop.mp3` | Bright excited pop | CC0 1.0 (project original) |
| `mode_dice_roll.mp3` | Tabletop dice clatter | CC0 1.0 (project original) |
| `mode_bell_chime.mp3` | Soft bell chime | CC0 1.0 (project original) |
| `mode_timer_done.mp3` | Friendly timer-complete chime | CC0 1.0 (project original) |

Credits for these files are also recorded in `web/assets/sounds/CREDITS.md`,
`web/assets/sounds/CREDITS.json` and `docs/SOUND_LIBRARY.md`.

## Example recipes

The eight seeded examples in `server/life_modes.py` (`Moonlit Oat Porridge`,
and the other entries in `EXAMPLE_RECIPES`) were written for this project and
are dedicated to CC0 1.0. They are read-only examples; users can create and
import their own recipes. No HelloFresh or other third-party recipe text,
cards, photos or trademarks are bundled.

### Reference repositories investigated

- `https://github.com/devosland/hellofresh` — **no license file** was present
  at review time. Only high-level product ideas were considered; no code was
  copied.
- `https://github.com/alexcodito/HelloFreshCrawler` — **MIT** license, but it
  is a scraper for copyrighted HelloFresh recipe content. It was **not**
  reused; Pocket's import parser is original and only handles content the
  user supplies or a public URL they explicitly request (with SSRF checks and
  no photo downloads).

## Bright-star catalog

`web/assets/astronomy/bright_stars.json` contains 114 bright stars and 43
constellations. Positions are J2000 right ascension (decimal hours) and
declination (decimal degrees), rounded to about 0.001 h / 0.01°, and visual
magnitudes are approximate (some stars are variable). Attribution and
uncertainty notes are also embedded in the file's `meta` block:

> Compiled from public-domain astronomical data and IAU-recognized star names.
> Star positions and magnitudes are factual observational data and are not
> copied from copyrighted star-chart artwork. CC0 1.0 dedication for this
> compiled data file. Positions are rounded to about 0.001 hour / 0.01 degree.
> Magnitudes are approximate. Use this catalog for sky-map guidance, not for
> telescope pointing.

Planet predictions use standard low-precision orbital elements and are
explicitly labeled as predictions, not photo matches. Optional photo analysis
(`detectBrightPoints`) is an original pixel heuristic and makes no
identification or plate-solving claim.

## 2.3.0-rc2 original artwork and behavior notes

- **Full-face props (`web/js/face-props.js`):** all 16 props (burger, sip,
  cheers, popcorn, yawn, sleep, cake, notes, pet, curious, surprise, laugh,
  celebrate, read, clap, focus) are original procedural canvas drawings written
  for this project, with deterministic particle math. They use no third-party
  images, fonts, sprites or code and are dedicated to CC0 1.0. Sound effects
  reuse the existing project-original Life Modes/robot palette; no new audio
  files were added in RC2.
- **Smart Awareness (`web/js/awareness-core.js`, `web/js/awareness.js`,
  `server/awareness.py`):** original code written for this project (MIT, like
  the repository). No third-party vision model, SDK or cloud API is added.
  Deep scene labels come only from the operator's existing LAN vision worker.
- **Room records:** project-created numeric signatures, names and tags only;
  no third-party data and no stored images/footage.
- **Research references** in `docs/BEHAVIOR_RESEARCH_2.3.md` are cited for
  design rationale only; no article text, figures or code were copied.

## 2.3.0-rc3 original code, artwork and research notes

- **Echo Show/Silk UI, Quiet Desk/Meeting mode, recipe scanning and Mid-World
  helpers** (`web/js/silk.js`, `web/js/quiet-mode.js`, `web/css/silk.css`,
  changes in `web/js/modes/desk.js`, `dining.js`, `kitchen.js`, `app.js`,
  `server/life_modes.py`, `server/tools.py`): original project code under the
  repository MIT license. No third-party card images, photos, trademarks or
  recipe text are bundled.
- **Glow Orb face** (`web/js/face-themes.js` orb theme): original procedural
  canvas drawing written for this project (MIT); no external images, fonts or
  sprites. It reuses the existing project-original Life Modes/robot sound
  palette.
- **No new audio files** were added in RC3; existing CC0 sounds and Freesound
  credits are unchanged.
- **VoiceStudio research** (`docs/VOICE_BENCHMARK_2.3.md`) is a licensing and
  compatibility review only. VoiceStudio is not bundled, linked, downloaded or
  called by Pocket. Sources reviewed: `https://github.com/debpalash/VoiceStudio`
  (app AGPL-3.0; bundled `omnivoice/` Python package Apache-2.0; default
  `k2-fsa/OmniVoice` model weights CC-BY-NC with separate audio-tokenizer
  terms; see `LICENSE-NOTICE.md`, `docs/engines/omnivoice.md`,
  `docs/licensing/model-inventory.md`) and `https://voicestudio.sh/license`.
  No VoiceStudio code, models, weights or generated audio are included.
- **Mid-World personalities:** original optional text/style helpers in
  `server/personality.py`. They are inspired by Stephen King's Mid-World
  characters but contain no copied book text; they stay opt-in and preserve
  the existing greeting/giggle/robot sound behavior.

## Existing third-party assets preserved

- Expressive sound library Freesound sources (CC0 1.0) — see
  `web/assets/sounds/CREDITS.md` and `docs/SOUND_LIBRARY.md`.
- MediaPipe Tasks Vision 1.5.0 (Apache-2.0) and other existing notices — see
  `docs/THIRD_PARTY_NOTICES.md`.
- Icons, fonts and libraries already listed in `THIRD_PARTY_NOTICES.md` and
  `package`/vendor folders are unchanged by this release.
