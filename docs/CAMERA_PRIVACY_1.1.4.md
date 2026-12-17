# Camera privacy & resources (v1.1.4)

## Audit summary

Presence used `getUserMedia({video})` with a continuous `requestAnimationFrame` loop drawing to a
64×48 canvas and reading `ImageData`. **No** `toDataURL` / `toBlob` / IndexedDB / disk writes of
frames. **No** upload of camera images. The video element showed a live preview while enabled, which
appeared “always on.”

## v1.1.4 behavior

- Camera **off by default** (settings + migration preference); **Bedside forces off**
- Adaptive sampling (not every animation frame)
- Pause tracks when document hidden / suspended
- Portable power-save lowers sample rate
- Immediate **Cam** edge button + Mic diag “Camera off”
- Stats: sample Hz, ephemeral bytes processed, `persistentStorageWrites` (must stay 0)
- Mic capture uses a separate audio path; camera stop/start does not own the mic lock

## Benchmark note

Station desktop probe (sustained presence sampling, camera on): see
`docs/camera_bench_1.1.4.json` after deploy. Disk writes attributable to camera frames must remain
zero; network frame traffic must remain zero.
