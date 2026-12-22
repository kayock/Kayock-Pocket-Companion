# Getting Started with Pocket Companion 2.2 — Easy Install Edition

Pocket Companion is a local-first animated AI companion for phones, tablets, computers and browsers. Release **2.2.0** works with **your own** model, voice and vision services. It does not assume the Kayock lab, specific IP addresses, the name Bryce, particular voices, or a Bridge.

You can start with **text-only chat**. Voice, vision, OCR, Bridge, internet and weather are optional. Offline internet mode is intentional, not a failure. Pocket never downloads a model, creates a cloud account, or calls a paid API without your choice.

![Pocket setup flow: install, open setup, scan for a model, choose optional voice/vision, test and save](assets/setup-flow-2.2.svg)

## 0. What you need

- One computer to run Pocket (Linux, Windows, or Docker; macOS may work with the same Python app but is not scripted here).
- Python 3.10+ and OpenSSL on that computer for the native installers.
- A chat model, either:
  - **Ollama** on the same computer or another LAN computer, or
  - a **llama.cpp** / OpenAI-compatible chat server you run on the same computer or LAN.
- About 10 minutes. A phone or tablet is optional.

Supported release: `v2.2.0`. Downloads and checksums are in the [GitHub release](https://github.com/kayock/Kayock-Pocket-Companion/releases/tag/v2.2.0) and in this repo's `releases/` folder.

## 1. Install Pocket on the server computer

### Option A — Linux (recommended)

```bash
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
./deploy/install.sh
```

The installer checks Python and OpenSSL, creates `.venv`, creates `data/` and `certs/`, writes a **generic** `data/config.yaml` only when none exists, creates and verifies an HTTPS certificate with your host name and LAN IP, and installs/starts systemd user services. Existing config, data and certificates are never overwritten.

No systemd? Use:

```bash
KPC_INSTALL_SYSTEMD=0 ./deploy/install.sh
cd Kayock-Pocket-Companion
./run.py        # HTTP, port 7474
./run_tls.py    # HTTPS, port 7475 (in a second terminal)
```

If port 7474 or 7475 is busy, choose free ports before installing:

```bash
KPC_PORT=17474 KPC_TLS_PORT=17475 ./deploy/install.sh
```

### Option B — Windows 10/11

PowerShell in the project folder:

```powershell
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1
.\.venv\Scripts\python.exe .\run.py
# second terminal for HTTPS:
.\.venv\Scripts\python.exe .\run_tls.py
```

See [WINDOWS_2.2.md](WINDOWS_2.2.md). The PowerShell script passed syntax validation in this release, but was not executed on Windows.

### Option C — Docker Compose

```bash
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
mkdir -p data certs backups
cp config.portable.example.yaml data/config.yaml
docker compose -f deploy/docker-compose.yml up --build -d
```

Open `http://<server>:7474/setup`. To use HTTPS in the same container, put `server.crt` and `server.key` in `./certs` before starting. See [DOCKER_2.2.md](DOCKER_2.2.md).

### After install: find your URL

- On the server computer: `https://127.0.0.1:7475/setup` or `http://127.0.0.1:7474/setup`.
- On your LAN: `https://<your-server-ip>:7475/setup` (for example `https://192.168.1.50:7475/setup`). Find the IP with `hostname -I` (Linux) or `ipconfig` (Windows).
- Keep the certificate: `certs/server.crt` is what phones/tablets must trust. If your LAN IP changes, regenerate the certificate or use `KPC_CERT_SAN=IP:192.168.1.50` when creating a fresh cert directory.
- Make sure your firewall allows TCP 7475 (and 7474 if you want HTTP) on your private/LAN network only.

## 2. Choose a chat model and run it

Pocket does not download models. Pick one that fits your machine:

| Computer memory | Good starting model | Notes |
|---|---|---|
| under 8 GB | `llama3.2:1b` or `qwen2.5:1.5b` | lightweight, text-only is fine |
| 8–16 GB | `llama3.2:3b` or `qwen2.5:3b` | balanced for most laptops |
| 16 GB+ | `llama3.1:8b` or `qwen2.5:7b` | better answers; a GPU helps |

### Ollama (easiest)

Install Ollama from https://ollama.com, then pull one model:

```bash
ollama pull llama3.2:3b
# check it answers:
curl http://127.0.0.1:11434/api/tags
```

For **single-computer** mode, Pocket talks to `http://127.0.0.1:11434`.

For **Distributed LAN** mode, run Ollama on the model host and make it reachable on the LAN. For example, set `OLLAMA_HOST=0.0.0.0` for the Ollama service, allow port 11434 on that host's private firewall, and use `http://<model-host-ip>:11434` in Pocket.

### llama.cpp (OpenAI-compatible)

Run a GGUF model with `llama-server`:

```bash
llama-server -m /path/to/model.gguf --host 0.0.0.0 --port 8080 --alias my-model
curl http://127.0.0.1:8080/v1/models
```

Use `http://127.0.0.1:8080` (single computer) or `http://<model-host-ip>:8080` (LAN) and pick `my-model` in Setup.

## 3. Run the Setup wizard

Open `http://<server>:7474/setup` (or `https://<server>:7475/setup`). The screenshots below show the real layout at phone, tablet and desktop widths.

![Phone layout](screenshots/setup-2.2-phone.png)
![Tablet layout](screenshots/setup-2.2-tablet.png)

1. **1. This computer** — review detected CPU/memory/GPU and the suggested model size. Choose:
   - **Single computer** when Pockets and the model server run on the same machine. Localhost inference is allowed.
   - **Distributed LAN** when Pocket runs on one machine and model services run on another. Localhost is blocked by design.
2. **2. Connect a chat model** — press **Scan for model servers**. Pocket checks configured endpoints, common local ports (`11434`, `8080`, `8081`, `8000`), and any URL you add. It lists each reachable server and the models that server reports.
   - Pick a server, then pick a model. Ollama and llama.cpp catalogs show names and details.
   - No local service found? Start Ollama or `llama-server` first, then scan again. For a LAN host, type its URL and press **Test & add**.
   - You can also choose **No model yet (offline tools only)**. Games, notes, timers, flashcards and memory still work; text chat shows a clear setup message.
3. **3. Optional voice, vision and extras** — leave every checkbox off for text-only operation. All items are optional.
4. **4. Test and save** — press **Test connection**, then **Save setup**. Pocket writes a timestamped `data/config.yaml.setup-<time>` backup before saving. Unrelated settings and all user data are kept.

After save, the dashboard shows each capability as **ready**, **not configured**, **unavailable**, or **intentionally disabled**. Open **Setup** in the companion at any time to change providers.

![Desktop layout](screenshots/setup-2.2-desktop.png)

Test a real chat in the companion. Offline tools work without a model, internet or voice.

## 4. Optional: local voice setup

### Voice output (TTS)

Pocket calls `POST <voice-url>/speak` with JSON `{"text": "...", "voice": "...", "speed": 1.0}` and expects audio bytes back. It checks `<voice-url>/v2/health` (or `/health`).

Two easy options:

1. **Any compatible `/speak` service** on your computer or LAN (for example a Kayock-compatible TTS service). Enter its URL in Setup → Voice output.
2. **Local OpenAI-compatible TTS server** (for example a Kokoro-compatible server exposing `/v1/audio/speech`). Pocket includes a small adapter with no extra packages:
   ```bash
   # start your TTS server on 127.0.0.1:8880 first
   python3 deploy/local_tts_speak_adapter.py \
     --upstream http://127.0.0.1:8880/v1/audio/speech \
     --port 8765 --model kokoro --format wav
   ```
   In Setup → Voice output, enable it and enter:
   - Voice service URL: `http://127.0.0.1:8765` (single-computer; for LAN run the adapter on the TTS machine with `--host 0.0.0.0` and enter that LAN URL)
   - Speak path: `/speak`, Health path: `/v2/health`
   - Default voice: a voice your TTS server supports (for example `af_heart` for Kokoro)

   Test with: `curl -X POST http://127.0.0.1:7474/api/speak -H 'Content-Type: application/json' -d '{"text":"Hello"}' --output hello.wav`

**Kayock Voice project status:** a public Kayock Voice repository and compatible release could not be verified for this release. If you have a Kayock-compatible `/speak` service, it works with the first option. Otherwise use any compatible service or the adapter above. Voice output is never required; text chat works without it.

### Speech input (STT)

Pocket posts WAV audio to `POST <stt-url>/v1/audio/transcriptions` and checks `<stt-url>/health`. Use any local or LAN OpenAI-compatible STT server that exposes those endpoints. Use `127.0.0.1` for single-computer mode or a LAN URL for Distributed LAN mode. Set `KPC_STT_WORKER_TOKEN` in the server environment only if your STT server needs a bearer token. You can always type; browser speech recognition may also work on supported browsers without a local STT service.

## 5. Optional: OCR and vision setup

### OCR only

Install Tesseract on the Pocket or vision machine:

```bash
# Ubuntu/Debian
sudo apt install tesseract-ocr
# Windows: install the Tesseract build and add it to PATH
```

Pocket detects the local `tesseract` binary and marks OCR as ready. OCR works as an optional helper; chat and offline tools do not need it.

### Image understanding (vision worker)

Vision is optional and off by default. It uses a worker that combines Tesseract OCR with an OpenAI-compatible vision-language model.

On the vision machine:

1. Start a vision model server. With llama.cpp, load a vision-capable GGUF plus its `mmproj` file, for example:
   ```bash
   llama-server -m /path/to/vision-model.gguf --mmproj /path/to/mmproj.gguf \
     --host 127.0.0.1 --port 8011 --alias my-vision-model
   ```
2. Install the worker's Python helpers and Tesseract:
   ```bash
   python3 -m pip install pillow numpy
   sudo apt install tesseract-ocr
   ```
3. Run the included HTTP worker wrapper:
   ```bash
   POCKET_VISION_URL=http://127.0.0.1:8011/v1/chat/completions \
   POCKET_VISION_HEALTH=http://127.0.0.1:8011/health \
   POCKET_VISION_MODEL=my-vision-model \
   python3 deploy/portable_vision_http_worker.py --host 0.0.0.0 --port 8790
   ```
   Check `curl http://127.0.0.1:8790/health`.
4. In Setup → Vision/OCR: enable vision, choose **HTTP worker**, and enter `http://127.0.0.1:8790` (single computer) or `http://<vision-host>:8790` (Distributed LAN). LAN mode blocks localhost addresses.

Advanced users can use the SSH transport instead: put `deploy/portable_vision_worker.py` on a machine reachable by SSH, make sure `tesseract` and a vision model endpoint are configured there, and enter `user@host` in Setup. The HTTP worker uses the same script and is easier on a home network.

If vision is unavailable, Pocket labels it **not configured** or **unavailable** and keeps text chat, voice and offline tools working.

## 6. Optional Bridge, internet and weather

- **Samwise Bridge** is optional. It is only needed if you connect a Windows Samwise Bridge. Set `KPC_SAMWISE_BRIDGE_TOKEN` in the server environment (never in Git) and enable it on the companion page. Pocket works fully without it.
- **Internet/weather** is off by default. Offline internet mode is intentional. If you want web lookup or weather, enable it in Setup and optionally set a weather location. Offline tools, games and memory continue to work without internet.

## 7. Connect a phone, tablet or Android app

1. Find your server URL, for example `https://192.168.1.50:7475`.
2. Open that URL on the device. To trust a self-signed certificate:
   - **iPhone/iPad:** open the HTTPS URL in Safari. If prompted, download the certificate profile, then go to **Settings → General → About → Certificate Trust Settings** and enable full trust for it. Use **Share → Add to Home Screen** for an app-like icon. HTTPS is required for microphone/camera in Safari.
   - **Android Chrome/tablet:** install `certs/server.crt` (or your own private CA) in **Settings → Security → Encryption & credentials → Install a certificate → CA certificate**, then open the HTTPS URL in Chrome. Use **Add to Home screen** for the PWA.
3. **Android app APK** (release asset):
   - Download `releases/android/pocket-companion-2.2.0-dev-signed.apk` from the [v2.2.0 release](https://github.com/kayock/Kayock-Pocket-Companion/releases/tag/v2.2.0) or this repo. Verify its SHA-256 with `releases/SHA256SUMS-2.2.0.txt`.
   - Allow install from your browser/file manager, then open **Pocket Companion**.
   - On first run the app opens **Pocket settings**. Enter your HTTPS base URL, for example `https://192.168.1.50:7475`. Do not add a path or `http://`.
   - Press **Test connection**. Common messages:
     - `Use an https:// URL` — change `http://` to `https://`.
     - `Server name not found` — check spelling and that the phone is on the same Wi-Fi/LAN.
     - `Could not connect` / timed out — check the server is running and the firewall allows 7475.
     - `TLS certificate is not trusted` — install `certs/server.crt` (or your LAN CA) as a CA certificate, then test again. TLS errors are never bypassed.
   - Press **Save**. Microphone and camera permissions are requested only when you use those controls. Camera stays opt-in.
   - Note: the 2.2 APK uses the generic Pocket development signing key. The 2.1.0-rc1 development APK used a different test key, so uninstall that old preview APK before installing 2.2.0. Server data, memory and settings stay on the server and are not lost.
   - The APK was built, signed and tested on an Android 14 emulator (first-run Settings, URL validation, host-not-found and TLS-untrusted errors). Physical phone/tablet testing, microphone/camera permissions and real LAN PWA loading still need a physical device check.

## 8. Verify, restart, update and roll back

Check status and logs:

```bash
curl -sk https://127.0.0.1:7475/api/health
./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt
journalctl --user -u kayock-pocket-companion -n 50      # Linux systemd
journalctl --user -u kayock-pocket-companion-tls -n 50
```

Restart after a config or code change:

```bash
systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
```

Update to a newer release without losing data:

```bash
git fetch --tags
git checkout v2.2.0
./deploy/install.sh          # preserves existing data/config.yaml, certs and data
```

Docker: `docker compose -f deploy/docker-compose.yml up -d --build` keeps `./data`, `./certs` and `./backups`.

Uninstall services but keep your data:

```bash
./deploy/uninstall.sh        # removes user service units only; keeps data/, certs/, backups/
```

Rollback to v2.1.0 (or restore a config backup):

- Config backup: Setup writes `data/config.yaml.setup-<timestamp>`; copy it back to `data/config.yaml` and restart.
- Full release rollback: see [ROLLBACK_2.2.md](ROLLBACK_2.2.md) for preview/production steps and the manifest rollback command. For a normal install, check out the previous tag (`git checkout v2.1.0`) and restart; `data/` is untouched. v2.1.0 ignores the new 2.2 `deployment`/`setup` config keys.

## 9. Offline and text-only behavior

- **Offline internet mode** means internet lookup and weather are off. It is intentional, not an error.
- **Text-only mode** means you have a chat model but no TTS/STT/vision. Chat and all local tools work; voice endpoints return a clear "not configured" message instead of failing as a broken dependency.
- **No model yet** means chat is unavailable, but memory, Life tools, notes, timers, flashcards, clock, calculator and games still work.

## 10. Troubleshooting and more docs

- [Troubleshooting 2.2](TROUBLESHOOTING_2.2.md)
- [Setup reference 2.2](SETUP_2.2.md)
- [Compatibility matrix 2.2](COMPATIBILITY_MATRIX_2.2.md)
- [Linux install](INSTALL_LINUX_2.2.md) · [Windows](WINDOWS_2.2.md) · [Docker](DOCKER_2.2.md)
- [Ready-to-copy AI install prompt](TIM_PROMPT_2.2.md)
- [Verification report](VERIFICATION_2.2.md) · [Release notes](RELEASE_NOTES_2.2.0.md) · [Rollback](ROLLBACK_2.2.md)

If you already run a Station-style lab install, keep `config.lab.example.yaml` as reference only. Do not copy lab addresses into a new home installation.
