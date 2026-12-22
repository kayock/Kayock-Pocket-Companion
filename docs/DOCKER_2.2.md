# Pocket Companion 2.2 — Docker / Compose

Docker Compose was tested for this release on Docker 29.10.2 with a disposable project copy, generated TLS certificate, and real local Ollama model through `host.docker.internal`.

## Quick start

```bash
git clone --branch v2.2.0 --depth 1 https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
mkdir -p data certs backups
cp config.portable.example.yaml data/config.yaml
docker compose -f deploy/docker-compose.yml up --build -d
```

Open `http://localhost:7474/setup`. If port 7474 or 7475 is already in use, set free host ports:

```bash
KPC_HTTP_PORT=17474 KPC_TLS_PORT=17475 docker compose -f deploy/docker-compose.yml up --build -d
```

## HTTPS in the same container

Put a certificate and key in `./certs` before starting:

```bash
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout certs/server.key -out certs/server.crt -days 825 \
  -subj "/CN=Pocket-Companion" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:<your-lan-ip>"
chmod 600 certs/server.key
docker compose -f deploy/docker-compose.yml up -d --build
```

When `certs/server.crt` and `certs/server.key` are present, the container entrypoint runs both the HTTP app on 7474 and the single-state HTTPS proxy on 7475. Without the files it serves HTTP only and logs that no certificate is mounted.

Check with the generated certificate:

```bash
curl --cacert certs/server.crt https://localhost:7475/api/health
```

Clients must trust the certificate; TLS bypasses are not supported.

## Single-computer inference inside Docker

Containers cannot reach the host's `127.0.0.1` directly. Compose adds `host.docker.internal:host-gateway` automatically.

1. Run Ollama or llama.cpp on the host.
2. Make sure the model server listens on an address the Docker bridge can reach. For Ollama on Linux, run it with `OLLAMA_HOST=0.0.0.0` (or bind it to your LAN address) and allow the Docker bridge/private network.
3. In Setup choose **Single computer**. Add or enter `http://host.docker.internal:11434` (Ollama) or `http://host.docker.internal:8080` (llama.cpp). Pocket lists the real model catalog. Pick a model, test, and save.

For a model container on the same Compose network, use its service name, for example `http://ollama:11434`.

## Distributed LAN inference

Choose **Distributed LAN** in Setup and enter `http://<model-host-lan-ip>:<port>`. Localhost and `host.docker.internal` are treated as local and blocked in that mode.

## Data and secrets

- `./data` → `/app/data` (database, config, config backups)
- `./certs` → `/app/certs`
- `./backups` → `/app/backups`

The image intentionally contains **no** `data/config.yaml`, database, certificates or `.env` files (`.dockerignore` excludes them). Safeguard your host folders. Set environment secrets in your shell, a local `.env` file, or an orchestrator; never commit real tokens. Existing `data/config.yaml` is never overwritten by the app.

## Restart, update and remove

```bash
# restart keeps data/config/certs (verified in rehearsal)
docker compose -f deploy/docker-compose.yml restart pocket

# update later
git fetch --tags && git checkout v2.2.0
docker compose -f deploy/docker-compose.yml up -d --build

# stop and remove container/network; host ./data, ./certs and ./backups remain
docker compose -f deploy/docker-compose.yml down
```

Diagnostics inside the container:

```bash
docker compose -f deploy/docker-compose.yml exec pocket python scripts/diagnose.py --root /app
```

## Verified for this release

- Image build with context excluding data/certs.
- Image without mounts has empty `/app/data` and `/app/certs` (no baked secrets).
- Compose up with generated certificate: HTTP on mapped port and HTTPS on mapped TLS port both returned `version 2.2.0`; `/setup` returned 200.
- Setup discovery found real host Ollama via `http://host.docker.internal:11434` (8 models).
- Real chat through HTTPS returned `POCKET DOCKER OK` from `qwen2.5:3b` (38.55 s on CPU).
- `docker compose restart` preserved setup state, config backup and a memory fact.

## Limits

Docker was tested on Linux x86_64. Windows/macOS Docker Desktop and Docker Swarm/Kubernetes were not tested. Pulling models still happens on your model server, not inside Pocket; no automatic model download exists.
