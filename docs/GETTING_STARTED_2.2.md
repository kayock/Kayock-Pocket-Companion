# Getting Started with Pocket Companion 2.2 — Easy Install Edition

Pocket Companion is a local-first animated AI companion for phones, tablets, computers and browsers. Version 2.2 works with **your own** model, voice and vision services. It does not assume the Kayock lab, specific IP addresses, Bryce, particular voices, or a Bridge.

You can start with **text-only chat**. Voice, vision, OCR, Bridge, internet and weather are optional. Offline internet mode is intentional, not a failure.

![Pocket setup flow: install, open setup, scan for a model, choose optional voice/vision, test and save](assets/setup-flow-2.2.svg)

## 1. Install the server (one computer is enough)

### Linux

```bash
git clone https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
git checkout feature/v2.2   # 2.2 development candidate
./deploy/install.sh
```

The installer checks Python 3.10+ and OpenSSL, creates `.venv`, creates `data/` and `certs/`, writes a **generic** `data/config.yaml` only if none exists, creates and verifies an HTTPS certificate, and enables the user services when systemd is available. Existing config, data and certificates are never overwritten.

If you do not use systemd, run it in standalone mode:

```bash
KPC_INSTALL_SYSTEMD=0 ./deploy/install.sh
cd Kayock-Pocket-Companion
./run.py        # HTTP, default :7474
./run_tls.py    # HTTPS proxy, default :7475
```

### Windows

See [WINDOWS_2.2.md](WINDOWS_2.2.md) for PowerShell steps (Python + optional OpenSSL, no service required).

### Docker

See [DOCKER_2.2.md](DOCKER_2.2.md) for `deploy/docker-compose.yml`.

## 2. Open the Setup wizard

Open `https://<your-server>:7475/setup` (or `http://<your-server>:7474/setup` if you have not configured TLS yet).

The wizard detects your CPU, memory and GPU, recommends a practical model size, and scans known and configured endpoints for Ollama and OpenAI-compatible llama.cpp services. It shows only services that actually answer and lists their model catalogs. Nothing is downloaded without your choice.

Choose one:

- **Single computer** — Pocket and the model service run on the same machine. Local inference is allowed.
- **Distributed LAN** — Pocket runs on one machine and model/voice/vision services run on other machines. Localhost inference is blocked.

Select an existing model, then press **Test connection** and **Save setup**.

No model yet? Install Ollama from https://ollama.com and run `ollama pull llama3.2:3b`, or serve a GGUF with llama.cpp. Then scan again. You can also save in offline mode and use games, notes, timers, flashcards and memory while you decide.

## 3. Optional: add voice, vision and extras

In step 3 of the wizard:

- **Voice output (TTS)** — optional `/speak` service or a local Kokoro-compatible TTS server.
- **Speech input (STT)** — optional local or LAN OpenAI-compatible STT service.
- **Vision / OCR** — optional OCR (`tesseract-ocr`) and vision worker.
- **Internet / weather** — off by default. Leave it off for intentional offline mode.
- **Samwise Bridge** — optional; set `KPC_SAMWISE_BRIDGE_TOKEN` in the environment when needed.

Missing optional services are shown as **not configured**, not as broken dependencies.

## 4. Connect a phone, tablet or Android app

1. Enter your own server URL in the client, for example `https://192.168.1.20:7475`.
2. Trust your server certificate:
   - **Android:** install the server certificate file (`certs/server.crt`, or your private LAN CA) in Android Settings → Security → Encryption & credentials → Install a certificate → CA certificate. The app never ignores certificate errors.
   - **iPhone / iPad:** open the HTTPS URL in Safari, trust the certificate profile in Settings → General → About → Certificate Trust Settings, then Share → Add to Home Screen.
   - **Android app:** on first run it opens Settings automatically. Enter the HTTPS URL, test connection, and save.
3. Use a trusted certificate that includes your server's IP or host name. TLS bypass is not supported.

## 5. Check the dashboard any time

Open **Setup** in the companion or `/setup` in a browser. The status dashboard shows each capability as:

- **ready**
- **not configured**
- **unavailable**
- **intentionally disabled**

It offers guided next actions: connect a model, enable voice, connect vision, use text-only mode, optional Bridge, optional internet/weather.

## 6. Troubleshooting

Run diagnostics:

```bash
./.venv/bin/python scripts/diagnose.py --root .
./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt
```

See [TROUBLESHOOTING_2.2.md](TROUBLESHOOTING_2.2.md) for common fixes.

## More documentation

- [SETUP_2.2.md](SETUP_2.2.md) — full setup, providers, env overrides, portability
- [COMPATIBILITY_MATRIX_2.2.md](COMPATIBILITY_MATRIX_2.2.md) — clients, browsers, providers
- [INSTALL_LINUX_2.2.md](INSTALL_LINUX_2.2.md) · [WINDOWS_2.2.md](WINDOWS_2.2.md) · [DOCKER_2.2.md](DOCKER_2.2.md)
- [TIM_PROMPT_2.2.md](TIM_PROMPT_2.2.md) — ready-to-copy prompt for another AI to install Pocket for your machine
- [VERIFICATION_2.2.md](VERIFICATION_2.2.md) — what was verified versus simulated

Preserving an existing lab/Station install? Use [config.lab.example.yaml](../config.lab.example.yaml) and the rollout notes in [ROLLBACK_2.2.md](ROLLBACK_2.2.md). Existing lab configs keep remote-LAN-only policy and Bryce default when upgraded.
