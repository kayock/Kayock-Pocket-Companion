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
