# Pocket Companion 2.2 — Setup and configuration reference

## Deployment modes and policy

`deployment.mode` controls inference policy:

| Mode | Value | Localhost inference | Use case |
|---|---|---|---|
| Single computer | `standalone` | Allowed (`allow_local_inference: true`) | One PC runs Pocket and Ollama/llama.cpp |
| Distributed LAN | `lan` | Blocked (`allow_local_inference: false`) | Pocket on one host, models on another |

Missing `deployment` keys default to the safe remote-only policy, so an existing Station lab config keeps its explicit remote-LAN-only policy, Bryce default and configured endpoints after an upgrade. Fresh installs copy `config.portable.example.yaml` (or `config.example.yaml`), which selects `standalone`.

The Setup wizard is at `/setup`. It works for first run and for later edits. Every Save writes a timestamped `data/config.yaml.setup-<timestamp>` backup first. Unrelated sections and user data are preserved.

## First-run wizard steps

1. **This computer** — detects CPU, memory and GPU, shows a tier recommendation and suggested model sizes. Choose Single computer or Distributed LAN.
2. **Model** — scans configured and common local endpoints, plus any endpoint you add. It shows:
   - Ollama catalogs from `/api/tags` (model name, size, family, parameter size, quantization)
   - OpenAI-compatible catalogs from `/v1/models` (for example llama.cpp)
   - usability warnings when a local service is found in LAN mode
3. **Optional features** — voice output, speech input, vision/OCR, internet/weather and optional Bridge guidance. All are optional; text-only chat works without them.
4. **Test and save** — connection test checks reachability, provider kind and whether the model is listed. Then Save writes config and refreshes capability status.

### Discovery endpoints

Discovery checks:

- `providers.ollama.base_url` and `providers.llama_cpp.base_url` from config
- comma-separated targets in `KPC_DISCOVERY_ENDPOINTS`
- common local ports: `127.0.0.1:11434` / `localhost:11434` (Ollama), `127.0.0.1:8080, 8081, 8000, 11435` (llama.cpp)
- URLs entered on the Setup page

Nothing is downloaded or installed automatically. No cloud account is required.

## Models and practical recommendations

| Memory | Tier | Suggested models | Suggested optional stack |
|---|---|---|---|
| under 8 GB | lightweight | `llama3.2:1b`, `qwen2.5:1.5b`, `gemma3:1b` | text chat, whisper.cpp tiny/base STT, tesseract OCR |
| 8–16 GB | balanced | `llama3.2:3b`, `qwen2.5:3b`, `phi3:mini` | add local Kokoro-compatible TTS, tesseract OCR |
| 16 GB+ | capable | `llama3.1:8b`, `qwen2.5:7b`, `qwen3:8b` | Koko/whisper/tesseract; local vision only with enough VRAM |

A detected NVIDIA GPU (via `nvidia-smi`, read-only) adds a note and suggests speed-up. AMD/Intel cards are reported from sysfs when present.

## Chat providers

### Ollama

```bash
# https://ollama.com
ollama pull llama3.2:3b
# single computer
# endpoint http://127.0.0.1:11434
# LAN server: bind to 0.0.0.0 and use http://<LAN-IP>:11434
```

Config: `providers.ollama.base_url`, `providers.ollama.default_model`.

### llama.cpp OpenAI-compatible server

```bash
llama-server -m model.gguf --host 0.0.0.0 --port 8080 --alias my-model
```

Config: `providers.llama_cpp.base_url`, `providers.llama_cpp.default_model`, optional `display_name`. The model alias must match the `/v1/models` catalog.

The existing Station lab default (`als-bryce-q4km` on `llama.cpp`) is preserved when present. It is not assumed for new installs.

## Optional voice and vision providers

### Voice output (TTS)

Pocket calls `POST <base_url><speak_path>` (default `/speak`) with JSON `{text, voice, speed}` and expects audio bytes. It also supports a health path (`/v2/health` or `/health`) and optional `voices_url`.

Compatible options:

- a Kayock-compatible `/speak` service on your LAN
- a local OpenAI-compatible TTS server (for example a Kokoro-compatible server exposing `/v1/audio/speech`), placed behind the included adapter:
  ```bash
  python3 deploy/local_tts_speak_adapter.py --upstream http://127.0.0.1:8880/v1/audio/speech --port 8765 --model kokoro --format wav
  ```
  Then enter `http://127.0.0.1:8765` in Setup (single computer) or the adapter host LAN URL (Distributed LAN).

**Kayock Voice public repository status:** a public Kayock Voice repository and a compatible release could not be verified for this release. If you already have a Kayock-compatible `/speak` service it works with the first option. Otherwise use any compatible service or the included `local_tts_speak_adapter.py`. Kayock Voice is optional; text chat works without it.

### Speech input (STT)

Pocket posts WAV audio to an OpenAI-compatible `POST <base_url>/v1/audio/transcriptions` and checks `GET <base_url>/health`. Optional token: `KPC_STT_WORKER_TOKEN`. Typing and browser Web Speech remain available without STT.

### Vision and OCR

- OCR: install `tesseract-ocr` locally (detected automatically as ready for OCR) or expose OCR through the vision worker.
- Vision: optional worker over SSH (`transport: portable_ssh`, `ssh_host: user@host`, `worker_path`) or an HTTP worker (`transport: http`, `base_url`) exposing `GET /health` and `POST /analyze`. The included `deploy/portable_vision_http_worker.py` wraps the same worker with those endpoints; the `/analyze` JSON contract is `{image_b64, question, mode, context, ocr}` and returns the worker JSON result. In Distributed LAN mode localhost vision URLs are blocked like chat/TTS/STT.
- The HTTP vision worker needs `pillow`, `numpy`, `tesseract-ocr`, and a local OpenAI-compatible vision model endpoint (`POCKET_VISION_URL`, `POCKET_VISION_HEALTH`, `POCKET_VISION_MODEL`). See [GETTING_STARTED_2.2.md](GETTING_STARTED_2.2.md#5-optional-ocr-and-vision-setup).
- Vision is disabled by default. Camera frames stay local unless you explicitly use Look or Snapshot.

### Samwise Bridge (optional)

Set `KPC_SAMWISE_BRIDGE_TOKEN` in the environment, then use **Enable Samwise** on the companion page. No Bridge token is stored by Setup and nothing is required for normal use.

### Internet and weather (optional, off by default)

`tools.internet_enabled: false` is intentional offline mode. Enable it in Setup if you want internet lookup and set an optional `tools.weather_location`. Offline mode is never shown as a failure.

## Capability labels

Docker Compose and the Linux installers are verified for this release. The Windows installer passed PowerShell syntax validation only. `GET /api/capabilities` reports each capability with one of:

- `ready` — configured and reachable (or local-only feature available)
- `not_configured` — optional feature not configured
- `unavailable` — configured but unreachable or failing
- `intentionally_disabled` — off by choice (for example internet in offline mode)

The dashboard also includes: chat model, voice output, speech input, vision, OCR, memory, offline tools/games, internet/weather and optional Bridge.

## Environment variable overrides

Applied at load time and never written to `config.yaml`:

| Variable | Config path |
|---|---|
| `KPC_DATA_DIR` | data directory |
| `KPC_CERT_DIR` | TLS certificate directory |
| `KPC_HOST` | `host` |
| `KPC_PORT` | `port` |
| `KPC_TLS_PORT` | `tls_port` |
| `KPC_ADMIN_TOKEN` | `auth.admin_token` |
| `KPC_OLLAMA_URL` | `providers.ollama.base_url` |
| `KPC_LLAMA_CPP_URL` | `providers.llama_cpp.base_url` |
| `KPC_LLAMA_CPP_MODEL` | `providers.llama_cpp.default_model` |
| `KPC_DEFAULT_MODEL` | `providers.ollama.default_model` |
| `KPC_MODE` | `deployment.mode` |
| `KPC_ALLOW_LOCAL_INFERENCE` | `deployment.allow_local_inference` |
| `KPC_VOICE_URL` | `providers.kayock_voice.base_url` |
| `KPC_STT_URL` | `providers.stt.base_url` |
| `KPC_VISION_URL` | `vision.base_url` |
| `KPC_SAMWISE_BRIDGE_TOKEN` | Bridge token |
| `KPC_STT_WORKER_TOKEN` | STT token |

Secrets belong in the environment or a mode-600 env file, never in Git.

## TLS and clients

`deploy/install.sh` creates a self-signed certificate with SAN entries for `localhost`, the hostname, `127.0.0.1` and the detected LAN IP (add more with `KPC_CERT_SAN`, for example `IP:192.168.1.20`). It verifies that the certificate and key parse and match. Put your own CA-issued `server.crt` and `server.key` in `certs/` to use a private LAN CA.

- Android app: first run opens Settings. Enter `https://<server>:7475`, test connection, save. Install the CA in Android Settings → Security → Encryption & credentials → Install a certificate → CA certificate. Errors distinguish TLS untrusted, host not found, timeout and connection refused. TLS bypasses are never used.
- iPhone/iPad: HTTPS is required for Safari mic/camera. Trust the certificate profile, then Add to Home Screen.
- Desktop/tablet browser: open the HTTPS URL. Same-origin API by default.

## Upgrades and preservation

- Existing `data/`, `certs/`, `.venv` and config are preserved by the installer.
- `load_config()` merges new defaults under existing values; `existing_configuration` appears when a legacy config is detected.
- Setup only changes fields you submit; other sections stay as they were. A config backup is made before each save.
- `scripts/diagnose.py` prints dependency, config, policy, certificate and provider diagnostics without secrets.
