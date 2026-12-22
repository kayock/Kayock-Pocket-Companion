# Third-party notices

Kayock Pocket Companion (MIT) depends on the following open-source components.
Versions are minimums from `requirements.txt` / browser APIs.

## Python

| Package | License (typical) | Use |
|---------|-------------------|-----|
| FastAPI | MIT | HTTP API |
| Uvicorn | BSD-3-Clause | ASGI server |
| HTTPX | BSD-3-Clause | Upstream HTTP |
| Pydantic | MIT | Validation |
| PyYAML | MIT | Config |
| python-multipart | Apache-2.0 | Uploads |
| aiofiles | Apache-2.0 | Async files |
| pytest / pytest-asyncio | MIT | Tests |

## Browser / platform

- Web Speech API, MediaRecorder, Web Audio — browser vendor implementations; Classic recognition may contact the browser vendor’s cloud speech service depending on the client OS.
- Service Workers / PWA — W3C / browser engines.

## Related Kayock services (not bundled)

- Kayock Voice / Voice SDK 3.x — separate repositories / services
- Ollama — separate MIT-licensed project
- Faster-Whisper / Craft STT worker — separate deployments

This file is informational. Consult each dependency’s LICENSE for authoritative terms.

## Bundled optional assets (Phase 2.1, opt-in only)

- **MediaPipe Tasks Vision 1.5.0** and **MediaPipe Hand Landmarker**
  (`hand_landmarker.task`, float16 v1), Copyright Google LLC, licensed under
  the Apache License, Version 2.0. Bundled locally under
  `web/vendor/mediapipe/` for the opt-in hand-landmark gesture prototype; not
  loaded by default. Sources:
  `https://www.npmjs.com/package/@mediapipe/tasks-vision` and
  `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`.
  Upstream `LICENSE` and `NOTICE` are included in that directory; pins are in
  `docs/GESTURES_2.1.md`.

## Build-time Android / Cardputer libraries (not runtime dependencies of the server)

- Android wrapper: Android framework only; no third-party runtime libraries.
- Cardputer ADV firmware (`firmware/cardputer-adv/`): M5Cardputer 1.1.1
  (MIT; includes Adafruit TCA8418 driver, BSD-3-Clause), M5Unified 0.3.1 (MIT),
  M5GFX (MIT), IRremote 4.7.1 (MIT, transitive, not used), Arduino-ESP32 core
  2.0.16 (LGPL-2.1 / BSD / GPL components as shipped by Espressif), PlatformIO
  (Apache-2.0) and Espressif toolchains (GPL/LGPL as shipped). See
  `firmware/cardputer-adv/docs/FIRMWARE-2.1.md` for details.
