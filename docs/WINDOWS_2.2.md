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
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
powershell -ExecutionPolicy Bypass -File .\deploy\install_windows.ps1
```

The script:

- verifies Python 3.10+
- creates `data\`, `certs\`, `backups\` and a generic `data\config.yaml` if missing (existing config preserved)
- creates `.venv` and installs `requirements.txt`
- creates a self-signed certificate in `certs\` when OpenSSL is available, including localhost, PC name, `127.0.0.1` and detected IPv4 LAN addresses in the SAN (`KPC_CERT_SAN` can add entries)
- runs `scripts\diagnose.py`

Then start Pocket:

```powershell
.\.venv\Scripts\python.exe .\run.py
# optional HTTPS proxy in another terminal:
.\.venv\Scripts\python.exe .\run_tls.py
```

Open `https://127.0.0.1:7475/setup` (or `http://127.0.0.1:7474/setup`).

## Single computer with Ollama

1. Install Ollama for Windows and run `ollama pull llama3.2:3b`.
2. Use **Single computer** mode in Setup.
3. Scan for model servers; `http://127.0.0.1:11434` appears with the model catalog.
4. Select a model, test connection, save.

## Windows LAN server

For phones/tablets to reach Pocket:

1. Allow inbound TCP 7475 (and 7474 if wanted) in **Windows Defender Firewall** on the **Private** profile.
2. Set `lan_https` / `lan_http` in `data\config.yaml` to your PC's LAN IP, for example `https://192.168.1.50:7475`, and restart.
3. The certificate created by the installer includes detected IPv4 addresses. If your IP changed, delete the generated pair or move it aside and re-run the installer, or supply your own CA-issued certificate with the right SAN in `certs\server.crt` and `certs\server.key`.

## Notes

- No TLS bypass exists in Pocket clients. Trust the certificate on each device.
- Existing lab/Station configuration is not the default; use `config.lab.example.yaml` only for that lab.
- For a container instead, see [DOCKER_2.2.md](DOCKER_2.2.md).
- **Verification status:** the PowerShell installer passed PowerShell 7 parser syntax validation on Linux in this release. It was **not executed on Windows** because no Windows host was available. Treat first-run Windows execution as unverified on a physical Windows machine; report any issue with the output of `scripts\diagnose.py`.
