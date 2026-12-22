# Deploy & Rollback — LOOI Ultra v2.0.0

**Do not run the live deploy until Eric approves the release.**
The live service currently runs v1.4.1 from `~/Kayock-Pocket-Companion` (HTTPS :7475, HTTP :7474).
The new code is on branch `feature/pocket-gesture-expressions` in `~/Kayock-Pocket-Companion-ultra` (tag `ultra-rc2-2026-12-22`).

## Preconditions

- Worktree tests pass: `KPC_DATA_DIR=/tmp/kpc-pytest-data ~/Kayock-Pocket-Companion/.venv/bin/python -m pytest -q` (85 passed at checkpoint).
- Portable worker installed (already done for lab): `scp deploy/portable_vision_worker.py kayock@10.0.0.45:~/pocket-vision-worker.py`. It opens no port; Station calls it over SSH stdin/stdout.
- No credentials change. `data/config.yaml`, `data/companion.db`, `certs/*`, `.venv` are preserved by both scripts.
- Confirm no active comic render on Portable before vision tests (worker skips when GPU traffic light is RED for non-vision work).

## Deploy (after approval)

```bash
cd ~/Kayock-Pocket-Companion-ultra
./scripts/deploy_looi_ultra.sh
```
The script:
1. Creates `~/Kayock-Pocket-Companion/backups/looi-ultra-<timestamp>/` containing current `server/`, `web/`, `deploy/`, `tests/`, `scripts/`, `docs/` and the current git HEAD.
2. Copies the new versioned files into `~/Kayock-Pocket-Companion` (never touches `data/`, `certs/`, `.venv`, `.git`, `backups/`, `releases/`).
3. Restarts `kayock-pocket-companion.service` and `kayock-pocket-companion-tls.service` (user units).
4. Checks `/api/health` on :7474 and :7475 and prints versions. No new public port is opened.

Post-deploy smoke: open `https://10.0.0.202:7475/`, hard-refresh (service worker cache is `kpc-shell-v2.0.0`), then run `scripts/ultra_acceptance.py --base https://10.0.0.202:7475` (add `--insecure` for self-signed cert).

## Rollback (rehearsed)

```bash
cd ~/Kayock-Pocket-Companion-ultra
./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-<timestamp>
```
The script:
1. Verifies the backup has `server/main.py` and `web/index.html`.
2. Stops the two Pocket units.
3. Replaces only `server/`, `web/`, `deploy/`, `tests/`, `scripts/`, `docs/` from the backup (leaves `data/`, `certs/`, `.venv` intact).
4. Restarts both units and checks health. Expected version after rollback: `1.4.1`.
Alternative: restore the release tarball per `docs/ROLLBACK.md`.

## Rehearsal record (2026-12-21, isolated /tmp copy — live untouched)

Procedure run with `KPC_REHEARSAL=1` so no systemd unit was touched:
```bash
rm -rf /tmp/kpc-rehearsal-live /tmp/kpc-rehearsal-backup
mkdir -p /tmp/kpc-rehearsal-live
git -C ~/Kayock-Pocket-Companion archive 9fc8baf | tar -x -C /tmp/kpc-rehearsal-live   # v1.4.1
mkdir -p /tmp/kpc-rehearsal-live/data
cp /tmp/kpc-live-config-snapshot.yaml /tmp/kpc-rehearsal-live/data/config.yaml
KPC_REHEARSAL=1 KPC_ROOT=/tmp/kpc-rehearsal-live KPC_BACKUP_DIR=/tmp/kpc-rehearsal-backup \
  ./scripts/deploy_looi_ultra.sh
python3 -c "import re;print(re.search(r'__version__ = \"([^\"]+)', open('/tmp/kpc-rehearsal-live/server/__init__.py').read()).group(1))"
KPC_REHEARSAL=1 KPC_ROOT=/tmp/kpc-rehearsal-live ./scripts/rollback_looi_ultra.sh /tmp/kpc-rehearsal-backup
python3 -c "import re;print(re.search(r'__version__ = \"([^\"]+)', open('/tmp/kpc-rehearsal-live/server/__init__.py').read()).group(1))"
cmp /tmp/kpc-live-config-snapshot.yaml /tmp/kpc-rehearsal-live/data/config.yaml && echo DATA_PRESERVED
```
Observed rehearsal output (2026-12-21):
```text
== before ==            __version__ = "1.4.1"
== deploy rehearsal ==  backup: /tmp/kpc-rehearsal-backup
                        REHEARSAL=1: skipped systemctl restart and live health check
                        deployed version: 2.0.0
== after deploy ==      __version__ = "2.0.0"; ultra.js present
== rollback rehearsal == rolled back version: 1.4.1
== after rollback ==    __version__ = "1.4.1"; DATA_PRESERVED; ultra.js removed by rollback
```
The live service was not touched (still v1.4.1 on :7475 after rehearsal).

## What the scripts will NOT do

- No credentials, tokens or certificates are changed.
- No new public ports are opened.
- No Windows changes.
- No automatic restart of live services during rehearsal.


## RC2 addendum (2026-12-22) — hardened backup/rollback, config/TLS/Bridge prep, homepage

### Deploy backup (now includes consistent data snapshot)

`deploy_looi_ultra.sh` creates `backups/looi-ultra-<timestamp>/` with:
code dirs, `git_head.txt`, **consistent SQLite backup** `data/companion.db`
(using SQLite `.backup` read-only), `data/config.yaml`, `data/*.env`,
`certs/` (modes preserved), `config.sha256`, and `manifest.sha256`.
It still never overwrites `data/`, `certs/`, `.venv` or `.git`.

### Rollback (two modes)

```bash
# Default: restore code only, keep messages/reminders created after deploy
KPC_REHEARSAL=1 KPC_ROOT=<tmp> ./scripts/rollback_looi_ultra.sh <backup-dir>
# Disaster restore: also restore DB/config/env/certs from the deploy snapshot
KPC_RESTORE_DATA=1 ./scripts/rollback_looi_ultra.sh <backup-dir>
```

### Production config/env/TLS preparation (dry run by default)

```bash
python3 scripts/prepare_ultra_production.py --root <copy-or-approved-live-tree> \
  --from-env ~/.local/share/kayock-pocket-companion-preview/secrets/preview.env \
  --bridge-token-file ~/.local/share/kayock-pocket-companion-preview/secrets/samwise_bridge_token \
  --ca-cert ~/.local/share/kayock-pocket-companion-preview/tls/preview-fullchain.crt \
  --key ~/.local/share/kayock-pocket-companion-preview/tls/preview.key \
  --ca-bundle ~/.local/share/kayock-pocket-companion-preview/tls/father-fox-lan-ca.crt \
  --write
```

It preserves host/ports/public name, admin token and unrelated keys; sets
Ollama/voice/STT to Portable (`10.0.0.45`, `qwen3.5:4b`, `require_remote: true`),
vision SSH worker, `samwise_bridge.token_env=KPC_SAMWISE_BRIDGE_TOKEN`; writes
mode-600 `data/kpc-ultra.env` with `KPC_STT_WORKER_TOKEN`,
`KPC_SAMWISE_BRIDGE_TOKEN`, `KPC_BRIDGE_POCKET_URL=https://10.0.0.202:7475`;
stages cert/key/CA with timestamped backups. Load that env in the approved live
window (systemd user env/drop-in or start wrapper) before restarting units.
Cert staging is optional and only on approval; rollback keeps a cert backup.

### Homepage update (prepared, not applied)

```bash
# Preview exact diff (default dry run; writes nothing)
./scripts/add_homepage_card.py
# Approved cutover: backup services.yaml and make v2.0.0 Ultra primary while
# keeping "Pocket Companion v1.4.1 (rollback)" card
./scripts/add_homepage_card.py --apply
# Restore newest (or a named) backup
./scripts/add_homepage_card.py --rollback --apply
./scripts/add_homepage_card.py --list-backups
```

### Bridge URL/token/CA transition

In the approved Bridge window set `POCKET_SAMWISE_URL=https://10.0.0.202:7475`
and keep its token/CA aligned with the pocket env (`father-fox-lan-ca.crt`).
Do not point Bridge at the preview if the preview will be retired. Browser
pairing (`/api/samwise/pair`) and Bridge control routes
(`/api/samwise/status|speak|stop|transcript`) require the Bridge token; wrong
or missing token is 401/503 fail-closed.

### RC2 rehearsal results (isolated `/tmp` copies; live untouched)

- Live tree + live DB snapshot copied read-only; deploy rehearsal backup
  contained `data/companion.db`, `data/config.yaml`, `certs/server.crt|key`,
  `manifest.sha256` (141 entries). New version 2.0.0.
- Migration: `devices 17 / enrollments 1 / facts 5 / messages 168 /
  settings_kv 4` preserved; 13 legacy conversations created; 0 unassigned
  legacy messages; idempotent second run. Post-upgrade message/reminder kept
  on default rollback; `KPC_RESTORE_DATA=1` restored exact pre-deploy counts;
  config and cert byte-identical.
- Production fixture: CA-verified HTTPS 200, Bridge auth 401/401/200, remote
  providers all healthy on Portable, env file mode 600, no token in `/api/config`.
