# Deploy & Rollback — LOOI Ultra v2.0.0

**Do not run the live deploy until Eric approves the release.**
The live service currently runs v1.4.1 from `~/Kayock-Pocket-Companion` (HTTPS :7475, HTTP :7474).
The new code is on branch `feature/looi-ultra` in `~/Kayock-Pocket-Companion-ultra`.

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
