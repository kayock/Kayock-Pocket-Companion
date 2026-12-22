# Ready-to-copy prompt for Tim's AI assistant

Copy the text below into your own FB/AI assistant on your computer. It tells the assistant how to install Pocket Companion 2.2.0 tailored to your machine, without needing the Kayock lab.

---

You are helping me install Pocket Companion 2.2.0 (Easy Install Edition) from the public GitHub repository `https://github.com/kayock/Kayock-Pocket-Companion` on my computer.

Goals:
1. Inspect my machine first: operating system, CPU, RAM, GPU if any, Python version, whether Ollama or a llama.cpp server is already installed/running, and which ports are free. Do not reboot my computer and do not install anything without telling me what it is and getting my confirmation.
2. Download the verified v2.2.0 release: `git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git`. Check the release archive or APK checksum against `releases/SHA256SUMS-2.2.0.txt` if you download release files.
3. Install Pocket:
   - Linux: `./deploy/install.sh` (use `KPC_INSTALL_SYSTEMD=0 ./deploy/install.sh` if I have no systemd user session; existing config/data/certs are preserved).
   - Windows: `powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1` (the Windows script passed syntax validation but is not executed in CI; report any issue). Start `run.py` and `run_tls.py` as instructed.
   - Docker: follow `docs/DOCKER_2.2.md` with `deploy/docker-compose.yml`.
   If ports 7474 or 7475 are in use, choose free ports with `KPC_PORT`/`KPC_TLS_PORT` (or `KPC_HTTP_PORT`/`KPC_TLS_PORT` for Compose) and tell me.
4. Choose the right mode:
   - If everything runs on this computer, use **Single computer** (local inference allowed).
   - If a model server runs on another machine on my LAN, use **Distributed LAN** and enter that machine's LAN URL.
   Do not assume the Kayock lab, specific IP addresses, the name Bryce, particular voices, Kayock Voice or a Samwise Bridge exists for me.
5. Help me pick and install a model that fits my hardware:
   - under 8 GB RAM: a 1–2B model (for example `llama3.2:1b` or `qwen2.5:1.5b`)
   - 8–16 GB: a 3–4B model (for example `llama3.2:3b` or `qwen2.5:3b`)
   - 16 GB+: a 7–8B model if GPU/memory allows
   Install Ollama only if I agree, then pull the chosen model. Or use my existing llama.cpp server. Pocket must never download a model without my choice and must not use a paid cloud API.
6. Open the setup page at `https://<my-server-ip>:7475/setup` (or `http://<my-server-ip>:7474/setup` if TLS is not set up yet). Run the hardware/resource check and scan for model servers. Select the model I chose, run the connection test, and save. Leave voice, STT and vision off unless I ask for them — text-only chat must work.
7. Optional extras only if I ask:
   - Voice output: compatible `/speak` service or `deploy/local_tts_speak_adapter.py` in front of a local OpenAI-compatible TTS server (OpenAI-compatible `/v1/audio/speech`).
   - Speech input: local or LAN OpenAI-compatible STT server exposing `/health` and `/v1/audio/transcriptions`.
   - OCR/vision: `tesseract-ocr` plus `deploy/portable_vision_http_worker.py` with a local vision-language model endpoint (`POCKET_VISION_URL`, `POCKET_VISION_MODEL`); choose HTTP worker in Setup.
   - Samwise Bridge: set `KPC_SAMWISE_BRIDGE_TOKEN` in the environment only.
   - Internet/weather: off by default; offline internet mode is intentional, not an error.
8. Help me connect my phone/tablet/Android app:
   - Install my server certificate `certs/server.crt` (or my own private CA) as a trusted CA on Android or iPhone. Never bypass TLS errors.
   - Android app APK: `releases/android/pocket-companion-2.2.0-dev-signed.apk`; verify its SHA-256 against `releases/SHA256SUMS-2.2.0.txt`.
   - On first run the Android app opens Settings. Enter my exact `https://<server-ip>:7475` URL, test connection, and save.
   - Make sure the computer firewall allows TCP 7475 on the private/LAN network only.
9. Verify for me:
   - `./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt`
   - `KPC_DATA_DIR=/tmp/kpc-test-data ./.venv/bin/python -m pytest -q`
   - Confirm the Setup dashboard shows Chat = ready (or text-only/offline mode if I chose no model) and that offline tools work.
10. Report exactly what you did, the URLs, which model and mode I am using, what is verified on my machine, and what still needs a physical device check. Do not claim physical Android/iPhone/Cardputer testing unless we actually did it. Tell me how to restart the service, where the config backup is, and how to roll back before making changes.

Important safety rules: never put credentials/tokens in Git; do not overwrite my existing config or data; do not reboot my computer; do not change unrelated services; do not use a TLS bypass; do not make paid API calls.

---
