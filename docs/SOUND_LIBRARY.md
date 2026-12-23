# Pocket Expressive Sound Library (v2.2.2)

Pocket's Advanced Companion greeting no longer uses a synthesized bubble-beep.
It now plays a short, recognizable human giggle from a local CC0 sound library.
The same library adds robot vocalizations, startup chirps and a disappointment
sound. All files are bundled in `web/assets/sounds/` for offline use.

## Source audition and license check

All six source sounds were opened on Freesound and their license metadata was
checked on 2026-12-22. Every source is **CC0 1.0 Universal** (public domain
dedication), so redistribution and modification are allowed without
attribution. Credits are kept anyway in `web/assets/sounds/CREDITS.md`,
`web/assets/sounds/CREDITS.json`, this document and `THIRD_PARTY_NOTICES.md`.

| Freesound ID | Title | Author | License | Used for |
|---|---|---|---|---|
| 252218 | cute giggle.wav | Reitanna | CC0 1.0 | `giggle_soft.mp3` |
| 19260 | cute giggles.wav | martian | CC0 1.0 | `giggle_cute.mp3` |
| 459455 | Voices - male laughter - mild chuckles.wav | jodybruchon | CC0 1.0 | `giggle_chuckle.mp3` |
| 401934 | robots_have_feelings.wav | HocusPocuz | CC0 1.0 | `robot_curious.mp3`, `robot_happy.mp3`, `robot_think.mp3` |
| 266166 | Wake Up the Robot | plasterbrain | CC0 1.0 | `startup_chirp.mp3`, `startup_chirp_long.mp3` |
| 538150 | Sad Synth | Fupicat | CC0 1.0 | `disappointment.mp3` |

Source links:

- https://freesound.org/people/Reitanna/sounds/252218/
- https://freesound.org/people/martian/sounds/19260/
- https://freesound.org/people/jodybruchon/sounds/459455/
- https://freesound.org/people/HocusPocuz/sounds/401934/
- https://freesound.org/people/plasterbrain/sounds/266166/
- https://freesound.org/people/Fupicat/sounds/538150/

License text: https://creativecommons.org/publicdomain/zero/1.0/

## Processing

Each source was downloaded as the Freesound HQ preview, then trimmed, faded
(12 ms in, 40 ms out), peak-normalized to about -1.5 dB with a limiter, and
encoded as mono 44.1 kHz MP3 at 96 kbps. Exact slice ranges are in
`web/assets/sounds/CREDITS.json`.

- `giggle_soft.mp3` — 0.50 s real giggle (252218)
- `giggle_cute.mp3` — 0.78 s cartoon giggle (19260)
- `giggle_chuckle.mp3` — 1.38 s mild male chuckle (459455)
- `robot_curious.mp3` — 1.22 s robot vocal idea (401934, 1.66–2.88 s)
- `robot_happy.mp3` — 1.54 s robot vocal idea (401934, 3.98–5.52 s)
- `robot_think.mp3` — 1.55 s robot vocal idea (401934, 6.86–8.41 s)
- `startup_chirp.mp3` — 0.74 s short chirp (266166, 0.17–0.91 s)
- `startup_chirp_long.mp3` — 2.22 s wake-up sequence (266166, 0.17–2.39 s)
- `disappointment.mp3` — 0.46 s disappointed synth voice (538150)

## Voice-style matching

Human giggles are selected from the user's selected voice ID, never from a new
TTS voice:

- Deep or mature voices (`am_`, `bm_`, `onyx`, `echo`, `fable`, `data`,
  `fenrir`, `lens_core`, `federation`, and similar): `giggle_chuckle`.
- Bright, cute, or character voices (`af_sky`, `little_robot`, `pixel_bot`,
  `cute`, `girl`, `robot`, `badge`, and similar): `giggle_cute`.
- Soft/neutral voices and the default fallback: `giggle_soft`.

The signature greeting still uses the selected TTS voice for the spoken line
"Greetings and salutations, fellow human!" and plays the matched human giggle
only after speech ends.

## Default palette (v2.2.2)

Pocket Ultra now selects the **Expressive robot** palette by default. The
setting is stored as `soundPalette` in the local `kpc.v1` settings object:

- `expressive_robot` (default): all nine approved sounds play by emotion,
  context and facial expression.
- `giggles_only`: only the three human giggles (greeting and wink) play.
- `off`: automatic palette sounds stop. The signature greeting still plays the
  real human giggle unless sounds are muted, disabled or at zero volume.

Old settings that have no `soundPalette` value get `expressive_robot`. User
choices for palette, enabled, mute and volume are saved from Settings and
override the defaults. The audition gallery stays available in every palette:
previews ignore the palette filter but still respect enable, mute and volume.

### Natural event and face mapping (all nine sounds)

| Sound | Events and context | Face / expression sync |
|---|---|---|
| `giggle_soft`, `giggle_cute`, `giggle_chuckle` | Signature Advanced greeting (after speech ends), wave gesture, wink gesture; chosen from selected voice style | `happiness` + `delighted_greeting` |
| `robot_curious` | Listening starts (classic or local STT), presence returns to view, curiosity emotion mapping | `curiosity` + `listening` |
| `robot_think` | User sends a message, thinking emotion mapping | `thinking` + `thinking` |
| `robot_happy` | Successful reply (played after speech ends, never on top of speech), thumbs-up/celebrate gesture, happiness emotion mapping | `happiness` + `celebrate` |
| `startup_chirp` | New classic session startup, once per session; Advanced sessions keep the signature greeting | `curiosity` |
| `startup_chirp_long` | Return to the tab after more than two minutes hidden; OK gesture wake | `greeting` + `delighted_greeting` |
| `disappointment` | Chat/server error, thumbs-down gesture, sadness emotion mapping | `sadness` + `disappointed` |

`playForEmotion(emotion)` maps happy/joy/success to `robot_happy`,
sad/disappointed/error to `disappointment`, curious/surprise to
`robot_curious`, think/focus to `robot_think`, greeting to the voice-matched
giggle and playful/mischief to the voice-matched giggle. Calm/sleep maps to no
sound.

Speech-overlap protection, per-sound cooldowns, the global gap, single-voice
playback and the no-microphone rule are unchanged. Successful reply sounds are
deferred until speech is idle, so they never overlap TTS.

## Runtime behavior

`web/js/sound-library.js` uses Web Audio and local `/assets/sounds/` files.

- **Never triggers the microphone.** The module has no `getUserMedia`,
  `mediaDevices` or speech-recognition references.
- **Never overlaps speech.** Automatic sounds return `speech_active` while
  Pocket speech is playing or paused. The greeting giggle is started only from
  the speech `onDone` callback, after the spoken line finishes.
- **Cooldowns and overlap protection.** Each sound has its own cooldown
  (1.4–5 s) plus a 180 ms global gap. A second automatic sound returns
  `overlap` while one is active; gallery previews replace the active preview.
- **Volume and mute.** Settings store `soundEnabled`, `soundMuted` and
  `soundVolume` in the same local `kpc.v1` settings object. Playback reads these
  values live.
- **Face/emotion sync.** Each sound carries a `faceEmotion` (curiosity,
  happiness, thinking, sadness), applied when the sound plays. App events also
  trigger the matching expression reactions: greeting giggle with
  `delighted_greeting`, wave/celebrate/wink/disappointed gestures, thinking on
  send, success on reply, and disappointment on chat error.
- **Offline.** All files and the module are in the service worker shell cache.
- **Session behavior.** The startup chirp runs once per browser session for
  non-Advanced personalities; Advanced Companion keeps its once-per-session
  signature greeting.

## Settings audition gallery

Settings → **Sound Library** provides:

- Expressive sounds on/off.
- Mute all sounds.
- Sound volume slider.
- Stop sound button.
- Audition gallery grouped by Human giggles, Robot vocalizations, and Startup
  and feelings. Each card shows the label, length, description, author, CC0
  license and Freesound source ID, with a Play button. Previews respect mute,
  volume and the enable switch.

## Verification

- `tests/js_sound_library.test.js`: manifest, CC0 credits, local URLs,
  voice-variant mapping, cooldown, speech-overlap block, mute/volume/disabled
  blocks, blocked-audio handling, event mapping, preview replacement, and
  no-mic static checks.
- `tests/test_sound_library_221.py`: version, bundled files, MP3 durations and
  format, credit files, service-worker offline cache, greeting integration,
  event sync and Settings gallery contracts.

## Life Modes original sounds (v2.3.0-rc1)

The library now contains **19 local sounds**. Ten new original sounds were
synthesized from scratch for Life Modes by `scripts/generate_mode_sounds.py`
(Python 3 + ffmpeg); they contain no samples or third-party recordings and are
dedicated to CC0 1.0 as project originals. All files are mono 44.1 kHz MP3 in
`web/assets/sounds/`, with per-sound cooldowns and event mappings in
`web/js/sound-library.js`.

| File | Character | Event | License |
|---|---|---|---|
| `mode_eat_crunch.mp3` | Crunchy eating munch | `eat` / `crunch` | CC0 1.0 (project original) |
| `mode_sip.mp3` | Soft sip and gulp | `sip` / `drink` | CC0 1.0 (project original) |
| `mode_cheers_clink.mp3` | Glass clink | `cheers` / `clink` | CC0 1.0 (project original) |
| `mode_sleepy_yawn.mp3` | Soft sleepy yawn | `sleepy` / `yawn` | CC0 1.0 (project original) |
| `mode_focus_pulse.mp3` | Gentle focus pulse | `focus` / `concentrate` | CC0 1.0 (project original) |
| `mode_appreciate_hum.mp3` | Warm appreciative hum | `appreciate` / `mmm` | CC0 1.0 (project original) |
| `mode_excited_pop.mp3` | Bright excited pop | `excited` / `pop` | CC0 1.0 (project original) |
| `mode_dice_roll.mp3` | Tabletop dice clatter | `dice` / `roll` | CC0 1.0 (project original) |
| `mode_bell_chime.mp3` | Soft bell chime | `chime` / `bell` | CC0 1.0 (project original) |
| `mode_timer_done.mp3` | Friendly timer-complete chime | `timer_done` / `timer` | CC0 1.0 (project original) |

Cooldowns, the global gap, single-voice playback, speech-overlap blocking and
the user's enable/mute/volume/palette/quiet settings all still apply. The
signature greeting giggle and robot palette are unchanged. Credits are kept in
`web/assets/sounds/CREDITS.md`, `web/assets/sounds/CREDITS.json`,
`docs/LICENSES_2.3.md` and `THIRD_PARTY_NOTICES.md`.
