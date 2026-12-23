# Pocket Companion 2.2 — Troubleshooting

Run the built-in diagnostics first. It is read-only and never prints secrets:

```bash
./.venv/bin/python scripts/diagnose.py --root .
./.venv/bin/python scripts/diagnose.py --root . --https-check --ca certs/server.crt
```

Inside Docker: `docker compose -f deploy/docker-compose.yml exec pocket python scripts/diagnose.py --root /app`.

## Firefox shows bare HTML or stays on "Starting…" after an upgrade

This can happen when Firefox still trusts an older certificate exception for the
server address and an older service worker is cached. The old worker masks the
TLS error with a stale cached page. The production certificate is valid; the
client trust store is stale.

- Import the LAN CA into **Firefox's own profile** (Firefox does not use
  `~/.pki/nssdb`). Close Firefox first, then run with the Firefox profile path
  from `about:profiles`:

  ```bash
  certutil -A -n "Father Fox LAN CA" -t "C,," \
    -i certs/father-fox-lan-ca.crt \
    -d sql:$HOME/snap/firefox/common/.mozilla/firefox/<profile>
  ```

  Restart Firefox and reload the page. No cache clearing is needed: the old
  worker is network-first, so it fetches the new page and activates the new
  worker once TLS succeeds.
- If no `certutil` is installed, remove the old exception in Firefox Settings →
  Privacy & Security → Certificates → View Certificates → Servers, then reload
  and accept the new certificate once. Install `certs/father-fox-lan-ca.crt` (the
  LAN CA) rather than bypassing TLS.
- Servers should serve `certs/server.crt` from the same CA that devices trust.
  Verify the served fingerprint with:

  ```bash
  openssl s_client -connect <server>:7475 -servername <server> </dev/null 2>/dev/null \
    | openssl x509 -noout -fingerprint -sha256 -subject
  ```
- v2.2.3 service workers only serve the cached offline shell when
  `navigator.onLine === false`; TLS/proxy errors are shown instead of a stale
  "Starting…" page.

## No chat model / "No chat model is connected"

- Open `/setup`. Press **Scan for model servers**.
- Make sure Ollama or llama.cpp is running and reachable from the Pocket host.
- Ollama: `curl http://127.0.0.1:11434/api/tags`
- llama.cpp: `curl http://127.0.0.1:8080/v1/models`
- For a remote server, choose **Distributed LAN** and use `http://<server-ip>:<port>`. In LAN mode localhost endpoints are blocked by design.
- Install a model yourself (Pocket never downloads models): `ollama pull llama3.2:3b`, or serve a GGUF with `llama-server -m model.gguf --alias my-model`.
- In Docker single-computer mode, use `http://host.docker.internal:11434` and make sure the host model server listens on an address Docker can reach (for Ollama on Linux: `OLLAMA_HOST=0.0.0.0`).

## A local model is found but marked "not usable in LAN mode"

You selected **Distributed LAN**. Either choose **Single computer** to allow localhost inference, or enter the LAN address of the model host. Docker `host.docker.internal` and localhost vision/TTS/STT URLs follow the same rule.

## Android app: first run or connection fails

The app opens Settings on first run if no server URL is saved.

| Message | What to check |
|---|---|
| "Use an https:// URL" | Enter the full base URL with `https://` and no path/query/credentials, for example `https://192.168.1.50:7475` |
| "TLS certificate is not trusted" | Install the server's `certs/server.crt` (or LAN CA) in Android Settings → Security → Encryption & credentials → Install a certificate → CA certificate. The certificate must include the server IP/host in its SAN. TLS bypass is never allowed. |
| "Server name not found" | Check spelling and that the phone is on the same Wi-Fi/LAN |
| "Connection timed out" / "Could not connect" | Check the server is running on port 7475, firewall allows it, and both devices are on the same network |
| Server error 5xx | Check the Pocket service log: `journalctl --user -u kayock-pocket-companion -n 50` |

## Android 7 / Chrome: trusted HTTPS, CA and service worker

- The server publishes the public LAN CA at `https://<server>:7476/pocket-ca.crt`
  (certificate only, no private key). Open it on the device, or copy
  `certs/father-fox-lan-ca.crt` to the device.
- On Android 7, a user CA install needs a secure lock screen. Set a temporary
  PIN or pattern, then open Settings → Security → Credential storage → Install
  from SD card → CA certificate and pick the CA file.
- After the CA is installed, you can remove the temporary PIN and set the lock
  screen back to Swipe. On the Lenovo TB-8304F1 running Chrome 101, trust and
  the service worker stayed valid after a Chrome restart. Verify the lock
  screen state after you change it.
- Open the HTTPS preview URL. Confirm `isSecureContext` is true, the service
  worker is active and `/favicon.ico` returns HTTP 200. Never bypass TLS
  certificate validation.

**Upgrading from the 2.1.0-rc1 APK:** the 2.1 RC preview APK was signed with a different test key. If Android says the update signature does not match, uninstall the old preview APK and install `pocket-companion-2.2.0-dev-signed.apk`. Your conversations, memory and settings stay on the Pocket server.

## iPhone / iPad microphone does not work

- Open the **HTTPS** URL in Safari and trust the certificate profile (Settings → General → About → Certificate Trust Settings).
- Keep the tab in the foreground. iOS suspends the microphone in the background.
- Use **Hold mic** as the reliable fallback.
- Install your server cert from a LAN address that is in the certificate SAN.

## Voice output says "Voice output is not configured"

This is expected for text-only mode. Connect a TTS service in Setup → Optional voice, vision and extras, or ignore it: text chat works normally.

Local TTS via OpenAI-compatible server: start the server, run `python3 deploy/local_tts_speak_adapter.py --upstream http://127.0.0.1:8880/v1/audio/speech --port 8765`, then use voice URL `http://127.0.0.1:8765` in Setup. If `curl http://127.0.0.1:8765/v2/health` works but `/api/speak` fails, check the upstream TTS server is running and supports the voice name you entered.

## Vision says "not configured" or "unavailable"

- Vision is optional and off by default.
- Install `tesseract-ocr` for local OCR.
- For image understanding with the HTTP worker: run `deploy/portable_vision_http_worker.py` on the vision machine (needs `pillow`, `numpy`, `tesseract-ocr` and a reachable vision model via `POCKET_VISION_URL`/`POCKET_VISION_MODEL`). Check `curl http://<vision-host>:8790/health`; if 503, the worker reports the missing model or OCR component in its JSON.
- In Setup choose **Vision/OCR → HTTP worker** and enter the worker URL. For SSH, enter `user@host` and make sure `deploy/portable_vision_worker.py` exists at the configured worker path and the SSH key works non-interactively.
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

For Docker: `KPC_HTTP_PORT=17474 KPC_TLS_PORT=17475 docker compose -f deploy/docker-compose.yml up -d --build`.

Or edit `port` / `tls_port` in `data/config.yaml` and restart.

## Docker issues

- If the browser cannot reach the setup page, check `docker compose -f deploy/docker-compose.yml ps` shows both host ports mapping to 7474/7475 and check firewall.
- If HTTPS does not answer, make sure **both** `certs/server.crt` and `certs/server.key` are in `./certs` before container start; container logs say whether TLS is active.
- If `host.docker.internal` fails for single-computer inference, the host service is probably bound only to `127.0.0.1`. Bind it to `0.0.0.0` or your LAN IP, or use a model container on the same Compose network.
- On Linux, `host.docker.internal` is mapped by `extra_hosts: host-gateway` in the provided Compose file.

## Upgrading an existing lab/Station installation

- `config.lab.example.yaml` shows the explicit remote-only lab values. Existing configs keep their values and policy on upgrade.
- Setup shows "Existing configuration detected and preserved" and writes a backup before any change.
- Verify with `scripts/diagnose.py` that the policy still says remote LAN only.
- See [ROLLBACK_2.2.md](ROLLBACK_2.2.md).

## Setup returns 401/403

An admin token is configured. Enter it in the Setup page's "Admin token" field (top right) and try again. The token stays in this browser's local storage only.

## Reset lost admin token / login

Set `KPC_ADMIN_TOKEN` in the environment or edit `auth.admin_token` in `data/config.yaml` on the server. Do not use a TLS bypass.
