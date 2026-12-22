# Ready-to-copy prompt for Tim's AI assistant

Copy the text below into your own FB/AI assistant on your computer. It tells the assistant how to install Pocket tailored to your machine, without needing the Kayock lab.

---

You are helping me install Pocket Companion 2.2 (Easy Install Edition) from the public GitHub repository `https://github.com/kayock/Kayock-Pocket-Companion` on my computer.

Goals:
1. Inspect my machine first: operating system, CPU, RAM, GPU if any, Python version, whether Ollama or a llama.cpp server is already installed/running, and which ports are free. Do not reboot my machine and do not install anything without telling me what it is and getting my confirmation.
2. Clone the repository and check out the `feature/v2.2` branch (2.2 development candidate). If that branch is not available, use the latest 2.2 release/commit and say which one you used.
3. Run the installer:
   - Linux: `./deploy/install.sh` (use `KPC_INSTALL_SYSTEMD=0` if I have no systemd user session; keep existing config/data/certs if they exist).
   - Windows: `powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1`.
   - Docker if I prefer containers: follow `docs/DOCKER_2.2.md` and `deploy/docker-compose.yml`.
   If port 7474 or 7475 is already in use, choose free ports and tell me.
4. Choose the right mode for my setup:
   - If everything runs on this computer, use **Single computer** (local inference allowed).
   - If a model server runs on another machine on my LAN, use **Distributed LAN** and use that machine's LAN URL.
   Do not assume the Kayock lab, IP addresses like 10.0.0.x, Bryce, Kayock Voice or a Samwise Bridge exists for me.
5. Help me pick a model that fits my hardware:
   - under 8 GB RAM: a 1–2B model (for example `llama3.2:1b` or `qwen2.5:1.5b`)
   - 8–16 GB: a 3–4B model (for example `llama3.2:3b` or `qwen2.5:3b`)
   - 16 GB+: a 7–8B model if GPU/memory allows
   Install Ollama only if I agree, then pull the chosen model. Or use my existing llama.cpp server. Pocket must never download a model without my choice and must not use a paid cloud API.
6. Open the setup page at `https://<my-server>:<port>/setup` (or HTTP if TLS is not set up yet). Run the hardware/resource check and scan for model servers. Select the model I chose, run the connection test, and save. Leave voice, STT and vision off unless I ask for them — text-only chat must work.
7. Optional extras only if I ask: local TTS (`/speak` or Kokoro-compatible server), local STT worker, `tesseract-ocr`, vision worker, Samwise Bridge, internet/weather. Offline internet mode is intentional, not an error.
8. Help me connect my phone/tablet/Android app:
   - Give me the exact HTTPS URL on my LAN.
   - Help me trust the server certificate (`certs/server.crt` or my private CA) on Android or iPhone. Never bypass TLS errors.
   - On the Android app, first run opens Settings; enter the URL, test, save.
9. Run verification for me:
   - `./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt`
   - `KPC_DATA_DIR=/tmp/kpc-test-data ./.venv/bin/python -m pytest -q`
   - Confirm the setup dashboard shows Chat = ready and that offline tools work.
10. Report exactly what you did, the URLs, which model and mode I am using, what is verified on my machine, and what still needs a physical device check. Do not claim physical Android/iPhone/Cardputer testing unless we actually did it. Tell me how to restart the service and where the config backup is before making any change.

Important safety rules: never put credentials/tokens in Git; do not overwrite my existing config or data; do not reboot my computer; do not change unrelated services; do not use a TLS bypass; do not make paid API calls.

---
