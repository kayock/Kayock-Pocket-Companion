# Pocket Companion 2.2.1 — Expressive Sound Library (verified release)

Date: 2026-12-22 · Tag: `v2.2.1`

This release replaces the synthesized Advanced Companion bubble giggle with a
short, recognizable human giggle and adds a local, original expressive sound
library built only from verified CC0 Freesound assets.

## Highlights

### Human giggle greeting
- Advanced Companion still says the exact session greeting
  "Greetings and salutations, fellow human!" with the user's selected TTS voice,
  once per browser session, never on replies.
- After the spoken line ends, Pocket plays a short human giggle from the local
  sound library. The old synthesized triangle-note bubble effect is removed.
- Giggle variants match the selected voice style:
  - `giggle_soft` (Freesound #252218, real giggle) for soft/neutral voices.
  - `giggle_cute` (Freesound #19260, cartoon giggle) for bright/cute voices
    such as `af_sky`, little robot, pixel, or badge styles.
  - `giggle_chuckle` (Freesound #459455, mild male chuckle) for deep/mature
    voices such as `onyx`, `am_*`, `bm_*`, `data`, `fenrir`, `lens_core` or
    `federation`.
- The delighted eye animation (`delighted_greeting`) is preserved.

### Original CC0 expressive sound library
Bundled locally in `web/assets/sounds/` as mono 44.1 kHz MP3 at 96 kbps, trimmed,
faded, peak-normalized to about -1.5 dB, and cached by the service worker for
offline use:

| Sound | Source | Author | License |
|---|---|---|---|
| `giggle_soft.mp3` | Freesound #252218 "cute giggle.wav" | Reitanna | CC0 1.0 |
| `giggle_cute.mp3` | Freesound #19260 "cute giggles.wav" | martian | CC0 1.0 |
| `giggle_chuckle.mp3` | Freesound #459455 "Voices - male laughter - mild chuckles.wav" | jodybruchon | CC0 1.0 |
| `robot_curious.mp3`, `robot_happy.mp3`, `robot_think.mp3` | Freesound #401934 "robots_have_feelings.wav" | HocusPocuz | CC0 1.0 |
| `startup_chirp.mp3`, `startup_chirp_long.mp3` | Freesound #266166 "Wake Up the Robot" | plasterbrain | CC0 1.0 |
| `disappointment.mp3` | Freesound #538150 "Sad Synth" | Fupicat | CC0 1.0 |

Every source page was checked on 2026-12-22 and declared CC0 1.0 Universal.
Credits are kept in `web/assets/sounds/CREDITS.md`,
`web/assets/sounds/CREDITS.json`, `docs/SOUND_LIBRARY.md` and
`docs/THIRD_PARTY_NOTICES.md`.

### Sync, safety and controls
- `web/js/sound-library.js` uses Web Audio and local assets only.
- Sounds sync with faces and emotional events: greeting giggle, wave gesture,
  celebrate (robot happy), wink (cute giggle), disappointed gesture/chat error
  (disappointment), thinking on send (robot thinking), and a startup chirp once
  per session for non-Advanced personalities.
- Per-sound cooldowns (1.4–5 s), a 180 ms global gap and single-voice playback
  prevent spam and overlap.
- All automatic sounds are blocked while Pocket speech is playing or paused.
  The greeting giggle starts only in the speech `onDone` callback.
- The module never uses `getUserMedia`, `mediaDevices`, speech recognition or
  another TTS voice. It cannot trigger the microphone.
- Settings adds `soundEnabled`, `soundMuted` and `soundVolume` with defaults
  enabled, unmuted and 70%. Playback reads the live values.
- Settings → **Sound Library** adds an audition gallery grouped into Human
  giggles, Robot vocalizations, and Startup and feelings. Each card shows the
  label, length, description, author, CC0 license and Freesound source ID, with
  Play, Stop sound, mute, enable and volume controls. Previews respect mute,
  enable and volume.

### Preserved
- Signature Advanced Companion greeting text, once-per-session behavior,
  selected-voice TTS speech, no-fallback behavior and delighted eye reaction.
- All other personality profiles, voice settings, faces, gestures, memory,
  setup, Android client and Cardputer firmware behavior.
- Voice engine and `/api/speak` flow are unchanged.

## Verification (preview)

- Python targeted suites: 77 passed, including new
  `tests/test_sound_library_221.py`, Advanced personality/greeting contracts,
  voice/personality, LOOI Ultra, speech repair, iOS WAV, gesture expressions,
  arcade and deploy/stabilization checks.
- Node: `tests/js_sound_library.test.js` and `tests/js_companion_2_1.test.js`
  passed.
- Preview (`https://127.0.0.1:7476`, service restarted, `/api/health` reports
  `2.2.1`) headless Chromium checks passed:
  - Advanced + `af_sky`: exact greeting spoken with `af_sky`; `giggle_cute.mp3`
    fetched locally and played after speech ended; delighted greeting reaction;
    order verified (`KPC_LAST_GIGGLE_AT >= KPC_LAST_GREETING_AT`).
  - Reload in the same tab: no new speech request and no repeated greeting.
  - Speech-overlap guard: automatic sound while speaking returned
    `speech_active` and did not play.
  - Cooldowns: second play returned `cooldown`.
  - Advanced + `onyx`: `giggle_chuckle.mp3` played.
  - Muted session: no sound files fetched; play returned `muted`.
  - Classic session: `startup_chirp.mp3` played once; configured volume state
    was 0.25.
  - Settings gallery: 9 cards/9 Play buttons, credits shown, preview played
    locally, mute hint appeared, volume slider reached 35% and saved to
    `kpc.v1`.
  - Microphone calls: 0; mic indicator stayed off.
- Preview console showed only expected self-signed service-worker SSL messages
  and one unrelated 404 (favicon/other shell request); no sound-library errors.

## Deploy and publish

- Production deployed with `scripts/deploy_looi_ultra.sh` (manifest-based,
  backup and rollback recorded in `docs/ROLLBACK_2.2.1.md`).
- Release archive built with `scripts/make_release.sh 2.2.1`, with SHA-256
  checksums in `releases/`.

## Limits

- Audio assets were auditioned by source metadata, descriptions, durations,
  silence segmentation, waveform level and spectral/format analysis in this
  headless environment. They were not physically heard through speakers.
- Physical iPhone/Android/Cardputer and microphone/camera hardware were not
  tested in this release.
- Android APK and Cardputer firmware are unchanged from 2.2.0; only the
  server/web sound feature and version are updated here.
