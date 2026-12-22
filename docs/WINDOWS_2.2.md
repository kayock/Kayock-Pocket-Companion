# Pocket Companion 2.2 — Windows installation

Pocket Companion runs on Windows as a normal Python app. No Windows service is installed; for always-on use, create a Task Scheduler task at logon.

## Requirements

- Windows 10/11
- Python 3.10+ from https://www.python.org (enable "Add Python to PATH")
- Optional: OpenSSL (Git for Windows includes `openssl`) for the HTTPS certificate
- Optional: Ollama for Windows (https://ollama.com) or a llama.cpp server

## Install and run

Open PowerShell in the project folder:

```powershell
git clone https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
git checkout feature/v2.2
powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1
```

The script:

- verifies Python 3.10+
- creates `data\`, `certs\`, `backups\` and a generic `data\config.yaml` if missing (existing config preserved)
- creates `.venv` and installs `requirements.txt`
- creates a self-signed certificate in `certs\` when OpenSSL is available
- runs `scripts\diagnose.py`

Then start Pocket:

```powershell
.\.venv\Scripts\python.exe .\run.py
# optional HTTPS proxy in another terminal:
.\.venv\Scripts\python.exe .\run_tls.py
```

Open `http://127.0.0.1:7474/setup` (or `https://127.0.0.1:7475/setup` with `run_tls.py`).

## Single computer with Ollama

1. Install Ollama for Windows and run `ollama pull llama3.2:3b`.
2. Use **Single computer** mode in Setup.
3. Scan for model servers; `http://127.0.0.1:11434` appears with the model catalog.
4. Select the model, test connection, save.

## Windows LAN server

For phones/tablets to reach Pocket, allow inbound TCP 7474/7475 (or your chosen ports) in Windows Defender Firewall on the **Private** profile, and set `lan_https` / `lan_http` in `data\config.yaml` to your PC's LAN IP. Include that IP in the certificate SAN (`KPC_CERT_SAN` works with the Linux installer; on Windows use your own CA/certificate or recreate the cert with the IP in SAN).

## Notes

- No TLS bypass exists in Pocket clients. Trust the certificate on each device.
- Existing lab/Station configuration is not the default; use `config.lab.example.yaml` only for that lab.
- For a container instead, see [DOCKER_2.2.md](DOCKER_2.2.md).
- Physical Windows testing was not performed in this candidate; this workflow is documented from the same Python app and installer checks. See [VERIFICATION_2.2.md](VERIFICATION_2.2.md).
