# MediaPipe / landmark and voice-audio evaluation (Phase 2.1)

This note records what was evaluated, what was deliberately **not shipped**,
and the blockers. No unverified external models or assets were added to the
release, and no claim of physical/audio improvement is made.

## Hands / face landmarks vs contour detector

Current shipped path: existing browser contour/landmark-free gesture detector
(`web/js/gesture-engine.js`) and six gestures preserved, with on-device camera
frames, no upload, camera-off cancellation and frozen-frame retry. Existing
tests remain green.

Candidate considered: local browser hand/face landmark models such as
MediaPipe Hands / Hand Landmarker (WASM/WebGL, Apache-2.0 upstream) for richer
gaze/pointing/joint attention and a visual calibration game.

**Blocker in this pass:**
- No verified, permissively licensed model/WASM asset bundle was downloaded,
  hash-pinned, licence-reviewed and bundled for offline PWA use. Shipping a
  runtime fetch or unverified binary would violate the offline/no-unverified-
  assets rule.
- No physical device/browser lighting benchmark was available overnight to
  measure speed, CPU/RAM, false positives across skin tones or battery use
  against the contour detector. Without those measurements, replacing or
  adding a second detector by default is not justified.
- Camera privacy: no identity recognition by default; any future landmark
  pipeline must remain local-only, explicit opt-in, release hardware on hidden
  tab and fall back to the current detector when assets fail to load.

**Decision:** keep the working contour detector; do not claim MediaPipe
support. The vision cache and Compare Observations work independently of this
blocker. A follow-up acceptance test should pin the upstream licence/hash,
measure FPS and CPU/RAM in Chromium/Safari on Station + phone, and compare
lighting/skin-tone fixtures before enabling selection.

## Voice / audio improvements

Existing v2.0.1 baseline preserved and tested: PTT PCM→16 kHz mono WAV, Hands-free
streaming interim STT with sentence TTS and visible Stop, wake listening
(existing explicit mode), quiet/text modes, barge-in and Stop cancellation,
echo-mute windows, and the existing voice/TTS endpoints. The candidate adds
only UI/personality accessibility controls (quiet toggle, captions, repeat last
reply, emotion previews) and preserves the actual-model/host indicator.

Evaluated but **not shipped** (no measured safe improvement and/or no verified
asset):
- **Wake-word detector:** no feasible local/network detector was verified with
  acceptable false-accept rate and privacy posture; the existing explicit wake
  listening mode was retained instead. Any new detector must be explicit opt-in,
  respect microphone state and release tracks on stop.
- **Streaming STT / TTS prefetch:** requires changing capture/upload/playback
  timing and measuring perceived latency and overlap/echo behavior on real
  iPhone/Windows/Android hardware; no hardware/audio session was available
  overnight. Changing this unmeasured would risk the verified PTT baseline.
- **Echo calibration / audio device recovery:** no physical speaker/mic loop was
  available to calibrate; dashboard/provider health remains honest.
- **Perceived latency benchmark:** server-side HTTP latency was measured (see
  `BENCHMARKS_2.1.md`), but end-to-end STT/TTS/audio-on-device latency was not
  measured and is not claimed.

**Decision:** retain existing audio behavior; document the above as remaining
physical/provider-dependent work rather than shipping speculative changes.
