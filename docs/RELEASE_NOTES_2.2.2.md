# Pocket Companion 2.2.2 — Expressive Robot Palette Default (verified release)

Date: 2026-12-22 · Tag: `v2.2.2`

This release makes the expressive robot sound palette the default in Pocket
Ultra. All nine approved CC0 sounds stay available and play by emotion, context
and facial expression. The real human giggle stays after the signature
Advanced Companion greeting.

## Highlights

### Expressive robot palette is the default
- New saved setting `soundPalette`:
  - `expressive_robot` — default for Pocket Ultra; uses all nine approved
    sounds naturally.
  - `giggles_only` — only human giggles for greeting/wink.
  - `off` — automatic palette sounds stop; the signature greeting still plays
    the real human giggle unless sounds are muted, disabled or at zero volume.
- Existing settings without `soundPalette` get `expressive_robot`.
- User overrides are saved in the local `kpc.v1` settings object together with
  `soundEnabled`, `soundMuted` and `soundVolume`. Settings shows the new
  selector and saves it.
- The Settings audition gallery stays with all nine cards in every palette.
  Previews ignore the palette filter but still respect enable, mute and volume.

### All nine sounds used naturally
- Voice-matched human giggles (`giggle_soft`, `giggle_cute`,
  `giggle_chuckle`) play after the signature greeting, on wave/wink gestures
  and for greeting/playful emotions.
- `robot_curious` plays when listening starts (classic or local STT), when a
  person returns to view and for curiosity emotions; face emotion `curiosity`,
  reaction `listening`.
- `robot_think` plays when the user sends a message and for thinking/focus
  emotions; face emotion `thinking`, reaction `thinking`.
- `robot_happy` plays after a successful reply once speech ends, on thumbs-up/
  celebrate gestures and for happy emotions; face emotion `happiness`, reaction
  `celebrate`.
- `startup_chirp` plays once per classic session at startup.
- `startup_chirp_long` plays when returning to the tab after more than two
  minutes hidden, or on the OK gesture wake event; face emotion `greeting`,
  reaction `delighted_greeting`.
- `disappointment` plays on chat/server errors, thumbs-down gestures and sad
  emotions; face emotion `sadness`, reaction `disappointed`.

### Safety and preservation
- Speech-overlap protection is stronger: starting Pocket speech stops any
  active sound immediately, automatic sounds return `speech_active` while
  speaking, and the successful-reply happy sound is deferred until speech is
  idle.
- Per-sound cooldowns, the 180 ms global gap, single-voice playback and the
  no-microphone rule are unchanged.
- Signature greeting text "Greetings and salutations, fellow human!", selected
  voice TTS, once-per-session behavior, delighted eye reaction and the real
  giggle are preserved.
- The voice engine, personalities, faces, gestures, memory, setup, Android
  client and Cardputer firmware are unchanged.

## Verification (preview)

- Python targeted suites: 82 passed, including new
  `tests/test_sound_palette_222.py`, sound library contracts, Advanced
  personality/greeting, voice/personality, LOOI Ultra, speech repair, iOS WAV,
  gesture expressions, arcade and deploy/stabilization checks.
- Node: `tests/js_sound_library.test.js` (extended for defaults, palette
  overrides, all nine mappings, emotion lookup and giggle preservation) and
  `tests/js_companion_2_1.test.js` passed.
- Preview (`https://127.0.0.1:7476`, restarted, `/api/health` reports `2.2.2`)
  headless Chromium checks passed:
  - Old Advanced settings without `soundPalette`: palette resolved to
    `expressive_robot`; exact greeting spoken with `af_sky`; `giggle_cute`
    played with reaction `delighted_greeting`; greeting once.
  - All nine event mappings produced the nine approved sound IDs; emotion
    lookup mapped curiosity/happiness/thinking/sadness correctly.
  - Cooldown: first play true, immediate second play false with reason
    `cooldown`.
  - Speech overlap: active sound stopped when speech started (`playing` null);
    automatic sound during speech returned `speech_active`.
  - Chat reply: while speaking, automatic sound returned `speech_active`; after
    speech ended, `robot_happy` played with event `chat_success` and timestamp
    after speech end.
  - Palette `off`: automatic sound returned `palette_off`; real greeting giggle
    still played (`giggle_chuckle` for `onyx`); gallery preview still worked.
  - Classic old settings without palette: startup chirp played once with
    `expressive_robot` default.
  - Settings: selector showed `expressive_robot`, 9 gallery cards and 3 palette
    options; `giggles_only` + volume 0.45 saved and applied in a new app page
    (`robot_happy` blocked with `palette_filtered`, giggle allowed); switching
    to `off` saved; gallery preview of `robot_happy` still played.
  - Microphone calls: 0; mic indicator stayed off.
- Preview console showed only expected self-signed service-worker SSL messages
  and unrelated 404 favicon/shell requests; no sound-library errors.

## Deploy and publish

- Production deployed with `scripts/deploy_looi_ultra.sh` (manifest-based,
  backup and rollback recorded in `docs/ROLLBACK_2.2.2.md`).
- Release archive built with `scripts/make_release.sh 2.2.2`, with SHA-256
  checksums in `releases/`.

## Limits

- Audio assets were not physically heard through speakers in this headless
  environment; verification used source metadata, durations, level analysis
  and browser state/event checks.
- Physical iPhone/Android/Cardputer and microphone/camera/speaker hardware were
  not tested in this release.
- Android APK and Cardputer firmware are unchanged from 2.2.0.
