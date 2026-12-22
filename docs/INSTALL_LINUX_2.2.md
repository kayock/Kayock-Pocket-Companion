# Pocket Companion 2.2.0 — Linux installation

## Requirements

- Linux with Python 3.10+ and `python3-venv`
- OpenSSL CLI (certificate generation and verification)
- Optional: systemd user session for automatic services
- Optional: Ollama or llama.cpp on this machine or the LAN

## Install

```bash
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
./deploy/install.sh
```

The installer:

1. Checks Python version, OpenSSL and venv support.
2. Creates `data/`, `certs/`, `backups/`.
3. Copies `config.portable.example.yaml` to `data/config.yaml` **only if no config exists**. Existing config is preserved.
4. Creates `.venv` and installs `requirements.txt`.
5. Generates a self-signed certificate with SAN entries for localhost, hostname, 127.0.0.1 and the LAN IP (unless a certificate already exists). Verifies certificate/key parse and match.
6. Installs and starts systemd user units with the actual project path, or prints standalone run commands when systemd is unavailable.
7. Runs `scripts/diagnose.py` and prints HTTP/HTTPS/Setup URLs.

## Installer options

| Option / env | Effect |
|---|---|
| `--no-systemd` / `KPC_INSTALL_SYSTEMD=0` | Do not touch systemd; print run commands |
| `--skip-pip` / `KPC_SKIP_PIP=1` | Reuse existing `.venv` without pip |
| `--with-homepage-card` | Optional lab homepage card only if that lab file exists |
| `KPC_PORT`, `KPC_TLS_PORT`, `KPC_HOST` | Override fresh config ports/host |
| `KPC_LAN_IP` | IP placed in certificate SAN |
| `KPC_CERT_SAN` | Extra SAN entries, e.g. `IP:192.168.1.20,DNS:pocket.home` |
| `KPC_PYTHON` | Python executable |
| `KPC_UNIT_DIR`, `KPC_SKIP_SYSTEMCTL=1` | Write user unit files to a chosen directory without calling systemctl (used by the disposable lifecycle rehearsal) |

## Standalone run (no systemd)

```bash
./run.py       # HTTP :7474
./run_tls.py   # HTTPS :7475 using certs/server.crt and certs/server.key
```

Use two terminals or a process supervisor. Both share one app state because the TLS proxy forwards to the HTTP app.

## After install

Open `https://<LAN-IP>:7475/setup` and follow [GETTING_STARTED_2.2.md](GETTING_STARTED_2.2.md). To use your own CA certificate, replace `certs/server.crt` and `certs/server.key` (mode 600) and restart the TLS service.

## Logs and diagnostics

```bash
journalctl --user -u kayock-pocket-companion -n 50
journalctl --user -u kayock-pocket-companion-tls -n 50
./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt
```

## Upgrade, uninstall and rollback

- Upgrade: `git fetch --tags && git checkout v2.2.0 && ./deploy/install.sh`. Existing config, data and certificates are preserved. Setup writes `data/config.yaml.setup-<timestamp>` backups.
- Uninstall services only: `./deploy/uninstall.sh`. It stops/disables the two user units and removes their unit/drop-in files. Project files, `data/`, `certs/`, `backups/` and secrets are kept.
- Rollback: see [ROLLBACK_2.2.md](ROLLBACK_2.2.md). The disposable lifecycle rehearsal verified v2.1.0→v2.2.0 upgrade and rollback with config, certs, env file and SQLite memory fact unchanged.
