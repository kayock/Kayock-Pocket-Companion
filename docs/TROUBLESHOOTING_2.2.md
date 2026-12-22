# Pocket Companion 2.2 — Troubleshooting

Run the built-in diagnostics first. It is read-only and never prints secrets:

```bash
./.venv/bin/python scripts/diagnose.py --root .
./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt
```

## No chat model / "No chat model is connected"

- Open `/setup`. Press **Scan for model servers**.
- Make sure Ollama or llama.cpp is running and reachable from the Pocket host.
- Ollama: `curl http://127.0.0.1:11434/api/tags`
- llama.cpp: `curl http://127.0.0.1:8080/v1/models`
- For a remote server, choose **Distributed LAN** and use `http://<server-ip>:<port>`. In LAN mode localhost endpoints are blocked by design.
- Install a model yourself (Pocket never downloads models): `ollama pull llama3.2:3b`, or serve a GGUF with `llama-server -m model.gguf --alias my-model`.

## A local model is found but marked "not usable in LAN mode"

You selected **Distributed LAN**. Either choose **Single computer** to allow localhost inference, or enter the LAN address of the model host.

## Android app: first run or connection fails

The app opens Settings on first run if no server URL is saved.

| Message | What to check |
|---|---|
| "Use an https:// URL" | Enter the full base URL with `https://` and no path/query/credentials, for example `https://192.168.1.20:7475` |
| "TLS certificate is not trusted" | Install the server's `certs/server.crt` (or LAN CA) in Android Settings → Security → Encryption & credentials → Install a certificate → CA certificate. The certificate must include the server IP/host in its SAN. TLS bypass is never allowed. |
| "Server name not found" | Check spelling and that the phone is on the same Wi-Fi/LAN |
| "Connection timed out" / "Could not connect" | Check the server is running on port 7475, firewall allows it, and both devices are on the same network |
| Server error 5xx | Check the Pocket service log: `journalctl --user -u kayock-pocket-companion -n 50` |

## iPhone / iPad microphone does not work

- Open the **HTTPS** URL in Safari and trust the certificate profile (Settings → General → About → Certificate Trust Settings).
- Keep the tab in the foreground. iOS suspends the microphone in the background.
- Use **Hold mic** as the reliable fallback.

## Voice output says "Voice output is not configured"

This is expected for text-only mode. Connect a TTS service in Setup → Optional voice, vision and extras, or ignore it: text chat works normally.

## Vision says "not configured" or "unavailable"

- Vision is optional and off by default.
- Install `tesseract-ocr` for local OCR.
- For image understanding, configure the vision worker SSH host (`user@host`) or HTTP worker URL and press Refresh.
- Missing vision never blocks chat, voice or offline tools.

## Internet / weather is "intentionally disabled"

That is offline mode by design, not a failure. Enable internet lookup in Setup if you want web search and weather.

## Installer fails

- Python 3.10+ is required (`python3 --version`).
- `python3-venv` and `openssl` must be installed.
- If the certificate is invalid or does not match the key, the installer stops rather than overwriting it. Move `certs/server.crt` and `certs/server.key` aside (or replace them with a matching pair) and re-run.
- It never overwrites existing `data/config.yaml`, data, or certificates.

## Port already in use

Set different ports before installing or in config:

```bash
KPC_PORT=17474 KPC_TLS_PORT=17475 ./deploy/install.sh
```

Or edit `port` / `tls_port` in `data/config.yaml` and restart the services.

## Upgrading an existing lab/Station installation

- `config.lab.example.yaml` shows the explicit remote-only lab policy. Existing configs keep their values.
- Setup shows "Existing configuration detected and preserved" and writes a backup before any change.
- Verify with `scripts/diagnose.py` that the policy still says remote LAN only.
- See [ROLLBACK_2.2.md](ROLLBACK_2.2.md).

## Setup returns 401/403

An admin token is configured. Enter it in the Setup page's "Admin token" field (top right) and try again. The token stays in this browser's local storage only.

## Reset lost admin token / login

Set `KPC_ADMIN_TOKEN` in the environment or edit `auth.admin_token` in `data/config.yaml` on the server. Do not use a TLS bypass.
