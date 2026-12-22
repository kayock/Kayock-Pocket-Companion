# Pocket Companion 2.2 — Docker / Compose

## Quick start

```bash
git clone https://github.com/kayock/Kayock-Pocket-Companion.git
cd Kayock-Pocket-Companion
git checkout feature/v2.2
mkdir -p data certs backups
cp config.portable.example.yaml data/config.yaml
docker compose -f deploy/docker-compose.yml up --build
```

Open `http://localhost:7474/setup`.

## Single-computer inference inside Docker

Containers cannot reach the host's `127.0.0.1` directly. Start Ollama or llama.cpp on the host, then in Setup use **Single computer** and enter `http://host.docker.internal:<port>` (on Linux add `extra_hosts: ["host.docker.internal:host-gateway"]` to the Compose service). Pocket validates the endpoint as reachable and lists the model catalog.

Alternatively run the model service in another Compose service on the same Docker network and use its service name, for example `http://ollama:11434`.

## HTTPS

The default Compose service runs the HTTP app on 7474. For HTTPS:

1. Put `server.crt` and `server.key` in `./certs` (the browser/phone must trust the certificate), then run `python run_tls.py` as a second command/container or put Pocket behind your own TLS reverse proxy (Caddy, nginx, Traefik).
2. Set `lan_https` and `lan_http` in `data/config.yaml` to the URLs clients use.

## Data and secrets

- `./data` → `/app/data` (database, config, backups)
- `./certs` → `/app/certs`
- `./backups` → `/app/backups`

Set environment secrets in a local `.env` file or your orchestrator; never commit real tokens. Existing `data/config.yaml` is never overwritten by the app.

## Diagnostics inside the container

```bash
docker compose -f deploy/docker-compose.yml exec pocket python scripts/diagnose.py --root /app
```

## Limits

The Docker workflow is provided as a supported alternative and was not executed with a Docker daemon in this candidate's verification environment (no Docker socket test). The same Python app and config loader are covered by the automated tests and fresh-install rehearsal.
