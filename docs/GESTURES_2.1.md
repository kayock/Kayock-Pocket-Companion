# Hand-landmark gesture prototype and benchmark (Phase 2.1)

Status: **on-device, opt-in prototype shipped. The existing contour detector
remains the default.** No real camera/physical lighting benchmark was possible
in this environment; measurements below come from headless Chromium with
synthetic frames and synthetic landmark fixtures. No frame is stored or
uploaded, no identity recognition is done, and the camera is never opened by
this module.

## What was added

- `web/js/gesture-landmark.js`: optional MediaPipe Tasks Vision Hand Landmarker
  path. It loads only after an explicit `load()` call after user opt-in. Assets
  are bundled locally; there is no runtime `fetch`, download, CDN or external
  call.
- Local vendor bundle `web/vendor/mediapipe/` (see pins below) with
  `VERSION.json`, `LICENSE` (Apache-2.0) and `NOTICE`.
- Custom gesture calibration and mapping:
  - Calibration records 2–20 landmark samples, builds a translation/scale
    invariant 40-value feature vector, stores centroid + threshold (mean
    distance + 2.5 sigma, bounded 0.18–1.4) under
    `localStorage["kpc.gesture.calibration.v1"]`.
  - Two close calibrated gestures are rejected as `custom_ambiguous` so a
    near-match cannot fire by accident.
  - Gesture-to-action mapping persists under `kpc.gesture.mapping.v1` and only
    accepts allowlisted actions (`wave_back`, `celebrate`, `disappointed`,
    `wink`, `pause_speech`, `snapshot_focus`, `none`). Unknown actions throw.
  - Detector preference persists under `kpc.gesture.settings.v1`; default is
    `contour` and invalid values fall back to `contour`.
- `gesture-engine.js`: additive hard-to-fake geometry guard in
  `classifyLandmarks` so random/impossible 21-point blobs cannot trigger
  thumbs-up/down (all six built-in fixtures and existing tests unchanged).
- Tests: `tests/js_gesture_landmark.test.js` (Node, no camera/model run) and
  benchmark `scripts/benchmark_gestures_2_1.mjs`.

## Verified licensed assets (pinned)

| File | Source | SHA-256 |
|---|---|---|
| `vision_bundle.mjs` | `@mediapipe/tasks-vision@1.5.0` npm tarball `https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.5.0.tgz` (tarball sha256 `a7c5ae711487d0d68b30d8d725d8fd468f89b3573a80d37d22879cab57db1350`) | `841243fae6e875aabc14ee1578edb8ca3eb718aaa2914685dedb9ad198a5e43e` |
| `wasm/vision_wasm_internal.js` | same tarball | `67b4ad679449712b3711f2979a580f893980e05e6ccec74c89149094387ed8b4` |
| `wasm/vision_wasm_internal.wasm` | same tarball | `19a52123f13011bc106556d5c40f5deda922e01220ebb9acca9b2c7292bd0122` |
| `hand_landmarker.task` (float16, v1, 7,819,105 bytes) | `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task` | `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` |

License: Apache License 2.0 (`web/vendor/mediapipe/LICENSE`, `NOTICE` from the
npm package). Model card / upstream: MediaPipe Hand Landmarker (Google LLC,
Apache-2.0). Total bundled payload ~23 MB before gzip; it is not added to the
default service-worker precache and only loads on opt-in.

Attribution block for the root notices (not edited by this workstream):

```
MediaPipe Tasks Vision 1.5.0 and the MediaPipe Hand Landmarker model
(hand_landmarker.task, float16 v1), Copyright Google LLC.
Licensed under the Apache License, Version 2.0.
Bundled locally in web/vendor/mediapipe/.
Source: https://www.npmjs.com/package/@mediapipe/tasks-vision
Model: https://storage.googleapis.com/mediapipe-models/hand_landmarker/
```

## API and integration snippet (for app wiring)

Load `web/js/gesture-landmark.js` after `gesture-engine.js`. The main app keeps
`GestureController`; when the user opts in, feed readings from the landmark
path instead of `classifyFrame`:

```js
const store = KPCGestureLandmark.createStore();
const res = await KPCGestureLandmark.load(); // explicit opt-in only
store.setSettings({ detector: "landmark", enabled: true });
// In the existing camera frame loop (only while camera is active/visible):
const out = KPCGestureLandmark.detect(video);
const reading = KPCGestureLandmark.toReading(out);
controller.gate.observe(reading, performance.now()); // existing gate/actions
const action = store.resolveAction(reading.gesture, KPCGestures.GESTURE_ACTIONS);
// Calibration UI:
const cal = KPCGestureLandmark.createCalibrationSession(store);
cal.start("my_gesture", { samples: 5 });
cal.addSample(out.landmarks); // repeat until complete
const record = cal.finish();
// Mapping UI:
store.setMapping(record.gesture, "pause_speech", { label: "Pause" });
// Fallback to contour: store.setSettings({ detector: "contour" });
```

Call `KPCGestureLandmark.close()` when the camera stops or the setting is turned
off. If `load()` fails, keep the contour detector active and show the error
from `KPCGestureLandmark.status().last_error`.

## Benchmark results (2026-12-22, headless Chromium, synthetic)

Command: `node scripts/benchmark_gestures_2_1.mjs --json result.json`

Environment: Chromium headless (Playwright), 640×480 canvas frames, CPU
delegate, Node 22.22.1, Station x86_64. No physical camera, phone or GPU/WebGL
measurement.

### Real MediaPipe model (local assets, offline)

| Metric | Result |
|---|---|
| Model load (wasm + task, CPU delegate) | 333–569 ms (two runs) |
| Load heap delta (`performance.memory`) | +4.8 MB |
| Total JS heap after load | 13.64 MB |
| Inference, blank/noise/skin-blob 640×480 synthetic frame | p50 50–60 ms, max 73–80 ms (~17–20 fps ceiling on Station CPU) |
| Hand false detections on blank/noise/skin-blob synthetic frames | 0/3 frame kinds (all `no_hand`) |
| Runtime network requests | 0 (local vendor URLs only) |

Note: hand-drawn synthetic blobs are not photographs of real hands; the model
returns no hand on them. Real hand detection accuracy needs a real camera.

### Classifier accuracy and false positives (synthetic landmarks)

| Metric | Result |
|---|---|
| 6 built-in gestures × 5 scales × 3 offsets = 90 transformed fixtures | 90/90 correct, accuracy 1.00, mean confidence 0.918 |
| 30 uniform-random 21-point sets (not hand-like) | 2/30 fired a gesture before this change was considered; 6/30 before the geometry guard, 2/30 after |
| Custom calibration test (5 jittered samples) | matched jittered pose as `custom_*`; close second custom gesture rejected as `custom_ambiguous` |
| Mapping allowlist enforcement | invalid actions/ids rejected; persistence and default resolution verified |

### Contour detector (existing, default) on synthetic pixel frames

| Metric | Result |
|---|---|
| Open-palm silhouette | `open_palm`, confidence 0.84, p50 0.2 ms, p95 2.4 ms |
| Victory silhouette | `victory`, confidence 0.83, p50 0.1 ms |
| Compact fist silhouette | rejected as `ambiguous` (no gesture) |
| 20 random noise frames | 0/20 false hand, 0/20 false gesture, p50 0.1 ms |
| 64×48 frame JS compute | ~0.1–0.2 ms median (vs ~50–60 ms MediaPipe inference) |

## Decision and limits

- Keep contour as default because it is ~250–500× cheaper per frame in CPU
  time, needs no model, and already handles the six built-in gestures. The
  landmark path is available for opt-in richer hand geometry, custom gestures
  and future pointing/gaze work.
- Not measured here: real camera accuracy per gesture, skin tones, lighting,
  gloves, motion blur, CPU/RAM/battery on Eric's tablet or Tim's Android,
  Safari/iOS, WebGL delegate speed, or sustained FPS with the camera stream.
  Those belong in the physical-test checklist.
- The bundled WASM is `vision_wasm_internal` (non-SIMD baseline) selected by
  `FilesetResolver`; Threads/SIMD variants were not added. No runtime CDN
  fallback exists.
- Calibration is per-browser (localStorage) and not synced across devices or
  profiles; it stores feature centroids only, never images.
