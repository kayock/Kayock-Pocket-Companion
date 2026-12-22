# Deploy & Rollback — LOOI Ultra v2.0.0

**Status: v2.0.0 released to production on 2026-12-22 at HTTPS `:7475` / HTTP `:7474`.**
The sections below preserve the pre-cutover plan and rehearsal evidence; the final production cutover record is at the end of this document. v1.4.1 remains recoverable from backups and tag `v1.4.1`.

## Preconditions

- Worktree tests pass: `KPC_DATA_DIR=/tmp/kpc-pytest-data ~/Kayock-Pocket-Companion/.venv/bin/python -m pytest -q` (151 passed at RC4 checkpoint).
- Portable Bryce service is active and ready before cutover: `systemctl --user is-active coderaven-llamacpp.service` on Portable; `GET http://10.0.0.45:11435/v1/models` must list `als-bryce-q4km` and `GET /health` must return `{"status":"ok"}`. Do not install a duplicate model or service, and do not route Ultra inference to Station.
- Portable worker installed (already done for lab): `scp deploy/portable_vision_worker.py kayock@10.0.0.45:~/pocket-vision-worker.py`. It opens no port; Station calls it over SSH stdin/stdout.
- No credentials change. `data/config.yaml`, `data/companion.db`, `certs/*`, `.venv` are preserved by both scripts.
- Confirm no active comic render on Portable before vision tests (worker skips when GPU traffic light is RED for non-vision work).

## Deploy (after approval)

```bash
cd ~/Kayock-Pocket-Companion-ultra
./scripts/deploy_looi_ultra.sh
```
The script:
1. Creates `~/Kayock-Pocket-Companion/backups/looi-ultra-<timestamp>/` containing current `server/`, `web/`, `deploy/`, `tests/`, `scripts/`, `docs/`, current git HEAD, a consistent SQLite DB snapshot, config/env, certs, and `systemd-user/` unit/drop-in backups.
2. Copies the new versioned files into `~/Kayock-Pocket-Companion` (never touches `data/`, `certs/`, `.venv`, `.git`, `backups/`, `releases/`).
3. Installs both `deploy/` user unit templates (with optional `data/kpc-ultra.env`, `Restart=always`, `StartLimitIntervalSec=0`), runs `daemon-reload`, and enables both units. Warns if `data/kpc-ultra.env` or user linger is missing.
4. Restarts `kayock-pocket-companion.service` and `kayock-pocket-companion-tls.service` (user units).
5. Checks `/api/health` on :7474 and :7475 and prints versions. No new public port is opened.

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
4. Restores pre-deploy unit files and `*.d` drop-ins from `backup/systemd-user/`, runs `daemon-reload`, and enables both units.
5. Starts both units and checks health. Expected version after rollback: `1.4.1`.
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

## RC4 addendum (2026-12-22) — boot persistence, restart recovery, unit preservation

See `docs/BOOT_PERSISTENCE_2.0.0.md` for the complete dependency map, evidence
and recovery procedure.

- Station preview `kayock-pocket-companion-preview.service` is enabled with
  linger `yes`, `Restart=always`, `StartLimitIntervalSec=0`; preview config, DB,
  TLS certs, Bridge token and homepage preview link stayed intact across a
  live preview stop/start. Live `:7475` stayed on v1.4.1 with unchanged PIDs.
- Production unit templates now include optional
  `EnvironmentFile=-%h/Kayock-Pocket-Companion/data/kpc-ultra.env`,
  `Restart=always` and `StartLimitIntervalSec=0`. Deploy backs up, installs,
  enables and restarts units; rollback restores units/drop-ins before enable
  and start. Both paths were rehearsed with isolated temp HOME/tree and shimmed
  systemctl/loginctl/curl.
- Portable: `coderaven-llamacpp.service` now has
  `RequiresMountsFor=/srv/coderaven-models`, preflight checks and
  `StartLimitIntervalSec=0`; new enabled `kayock-vision-llama.service` brings
  up `:8011` at boot, skips when healthy to avoid duplicates, and matches the
  existing Qwen3-VL command; voice worker ordering and Craft STT retry drop-ins
  were added. Existing active processes were not interrupted.
- Windows Samwise Bridge Startup shortcut, 2-minute interactive watchdog task,
  tunnel profile (`http://127.0.0.1:8793/mcp`), bridge readiness (`:8080/readyz`
  200), Pocket CA/token files and approval-gated `pocket_samwise.py` adapter
  persist. `AutoAdminLogon` is not set, so a reboot needs an interactive
  `kayoc` logon before Bridge startup. No Windows config or access rules were
  changed.
- Recovery rehearsals passed: live preview stop/start (DB, 23 saved
  voice/face rows, reminder, certs, token unchanged; model indicator auto
  offline -> ready; post-restart Bryce reply `BOOT-RECOVERY-OK`; Bridge
  re-paired via normal Enable click); isolated delayed-worker test (offline ->
  ready -> chat -> restart -> offline -> ready); systemd retry probe passed;
  browser fake-media check showed no permission request at load, camera opt-in
  and clean track end, mic request only on PTT gesture. No Station inference.
- Regression: pytest **151 passed**, four Node suites passed, `bash -n` and
  `py_compile` passed.
- Reboot-only items: cold-boot systemd/mount ordering, persistent vision unit
  starting when no transient exists, Windows interactive logon startup, real
  browser permission persistence, and live cutover. Coordinated reboot: GO;
  production cutover: HOLD until Eric approves and post-reboot checks pass.

## RC3 addendum (2026-12-22) — Bryce ALS Q4_K_M default, preview-only validation

### Default provider and production prep changes

- Default conversation model is now Portable Bryce ALS Q4_K_M:
  `providers.llama_cpp.base_url=http://10.0.0.45:11435`, `default_model=als-bryce-q4km`,
  `display_name=Bryce ALS Q4_K_M`, `require_remote: true`. Profiles use
  `als-bryce-q4km` with empty failover, so a Bryce failure never silently falls
  back to Ollama or Station. Ollama overrides stay selectable in Settings.
- `scripts/prepare_ultra_production.py` writes this `providers.llama_cpp` block
  along with remote Portable Ollama/voice/STT settings. Prepared config has not
  been applied to live `:7475`.
- `:7476` preview config (`~/.local/share/kayock-pocket-companion-preview/data/config.yaml`)
  already carries the Bryce default and preview service was restarted. Do not
  copy preview config blindly to live; use the preparation script in the
  approved cutover.
- Main screen shows `Model: als-bryce-q4km · Portable` on desktop and phone,
  with loading/offline/busy states and selected-vs-actual details; Settings
  shows the same facts. Retain this as a cutover smoke check.

### Portable lab service changes (required for Bryce default)

These changes were made only on Portable's existing `coderaven-llamacpp.service`:

1. `/srv/coderaven-models` mount root was mode `2000` and caused
   `status=203/EXEC`; owner `kayock` ran `chmod u+rx /srv/coderaven-models`
   (effective mode `2500`). Do not restore the broken permission if rollback
   must keep Bryce usable.
2. Unit had `--no-jinja` (clean output broken with `<think>` text); the only
   flag change is `--jinja --reasoning off`, matching the Station Bryce flags.
   CPU-only `-ngl 0`, `-c 32768`, `--sleep-idle-seconds 120`, `--timeout 600`,
   blob path, and alias `als-bryce-q4km` are unchanged.
3. Original unit backup is on Portable at
   `/tmp/coderaven-llamacpp.service.pre-pocket-bryce`. Restore it only if the
   lab unit itself must be reverted; note that original flags reintroduce the
   `<think>`/clean-answer problem for Pocket Ultra. Backend code rollback on
   Station does not require changing Portable's service.

### Preview-only verification and rollback status

- Preview `:7476` uses the new default; live `:7475` stayed v1.4.1 with
  unchanged service PIDs. No Station inference, paid API calls, or duplicate
  Portable service/model install occurred.
- Final checks: pytest **149 passed**, four Node suites passed, `py_compile` and
  `node --check` passed; real preview browser checks passed for streamed Bryce
  chat, PTT, hands-free, Stop/spoken interruption, selected-vs-actual model
  switch, offline/failed-request recovery, and desktop/phone indicator layout.
- Warm browser latency measured on preview: first text **750 ms** (784 ms
  DOM wall), first audio **2569 ms**; direct preview `/api/chat` first text
  713–915 ms and total 1.65–2.16 s; `/api/speak` first byte/total 1044 ms.
  First request after idle may warm slower because of the 120 s sleep-idle
  setting.
- Rollback of a future Station deploy remains the code-only or
  `KPC_RESTORE_DATA=1` backup procedure above. It does not restart or alter
  Portable's Bryce unit. Live cutover still requires Eric's approval and the
  prepared config/env/TLS steps; after cutover, verify `/api/model/status`, one
  warm Bryce chat, and no Station inference before declaring GO.


## Production cutover record (2026-12-22)

### Pre-cutover safety

- Verified baseline: DB integrity `ok`; devices 17, messages 168, facts 5, settings_kv 4; existing rows hashed before cutover.
- Explicit pre-cutover backup created before config/cert/env changes:
  `~/Kayock-Pocket-Companion/backups/looi-ultra-pre-cutover-20261221-232703/` (code dirs, git HEAD, consistent `data/companion.db`, config, certs, unit copies, `manifest.sha256` with 150 entries).
- Prepared production config/env/TLS using `scripts/prepare_ultra_production.py --write`; automatic backups of `data/config.yaml` and `certs/server.crt|key` were written with timestamp `20261221-232720`. Certificate verified with Father Fox LAN CA, SAN includes `10.0.0.202`, key/env files mode `600`.
- `deploy_looi_ultra.sh` created `~/Kayock-Pocket-Companion/backups/looi-ultra-20261221-232725/`.

### Environment file defect fixed

`prepare_ultra_production.py` originally wrote `export KPC_*=` lines, which systemd `EnvironmentFile` ignores. The script now writes plain `KEY=value` lines; `deploy_looi_ultra.sh` warns if `export ` appears; the live `data/kpc-ultra.env` was converted to plain lines (mode 600), units restarted, and process environment confirmed to contain `KPC_STT_WORKER_TOKEN`, `KPC_SAMWISE_BRIDGE_TOKEN`, and `KPC_BRIDGE_POCKET_URL`. Regression coverage is in `tests/test_rc_production_200.py`.

### Deployed services and configuration

- `kayock-pocket-companion.service` (HTTP `:7474`) and `kayock-pocket-companion-tls.service` (HTTPS `:7475`) are enabled and active, v2.0.0, `inference_mode=remote-lan-only`, with `Restart=always`, `StartLimitIntervalSec=0`, and `EnvironmentFile=-.../data/kpc-ultra.env`.
- `/api/model/status`: selected `als-bryce-q4km`, provider `llama_cpp`, host `Portable`, state `ready`, via `http://10.0.0.45:11435`.
- Remote providers ollama/llama_cpp/voice/STT healthy; vision Qwen3-VL + tesseract healthy; `/api/config` has no token leakage.
- Bridge auth verified fail-closed: no token `401`, wrong token `401`, right token `200`.
- DB migration preserved existing data: integrity `ok`; devices 17, messages 168, facts 5, settings_kv 4, conversations 13 created for legacy messages, 0 unassigned legacy messages; original row hashes unchanged.

### Homepage updates

- FOXAI homepage `/opt/foxai-services/homepage/config/services.yaml`: Ultra primary, `Pocket Companion v1.4.1 (rollback)` entry, `Pocket Companion Ultra (Preview)` at `:7476`, 55 cards total; unrelated cards preserved; backup `services.yaml.bak-20261221-233047`; live `/api/services` reflects changes.
- Command Center `~/Applications/Kayock-Command-Center-v1.1.0/config.json`: `pocket-companion` updated to Ultra, rollback and preview entries retained, 59 cards total; backup `.bak-20261221-233047`; live `/config.json` reflects changes.

### Windows Samwise Bridge migration

- Supervisor default Pocket URL changed from `:7476` preview to `:7475` production; backups created under `C:\Samwise-MCP-Bridge\backups\pocket-prod-cutover-20261221-232917` and `C:\Users\kayoc\AppData\Local\SamwiseBridgePocket\backup-prod-cutover-20261221-232917`.
- Token and Father Fox LAN CA were unchanged (hashes already matched preview, now applied to live); permissions and approval grants preserved. Supervisor restarted through normal `stop.request`; `tunnel-client` and Bridge ready (`:8080/readyz` 200, ports 8080/8793 open); watchdog task Ready.
- Verified from Windows with installed Bridge venv using protected CA/token against `https://10.0.0.202:7475`: health/status 200; missing/wrong token 401; supervisor live URL true and preview URL false.
- Actual installed Windows Pocket adapter verified end-to-end with a paired live browser: health/status, transcript read/drain/replay, speak and duplicate suppression, completion, mid-playback stop, and no chat/microphone calls.

### Production smoke and regression results

- API smoke: health v2.0.0 `remote-lan-only`; model Bryce on Portable ready; Lab Readiness `chat`/`vision`/`render` read-only, `station_inference_used=false`, `station_inference_blocked=true`; vision healthy; synthetic reminder create/list/delete passed.
- Browser smoke (fresh synthetic profile): typed chat reply from Bryce on Portable; PTT voice path (STT + Portable TTS); hands-free session with spoken stop; settings persistence; camera/gesture behavior including armed OK → transient vision; arcade games Eye Jump / Glow Pong / Echo Lights with zero network/inference calls.
- Bridge browser smoke: pair/ready, reviewed transcript send → Bridge read → drain → replay, speak/duplicate/completion, long-line mid-playback stop, local disconnect, re-pair, closed-tab removal and expiry; all fail-closed checks passed. Playback evidence is headless Chromium audio events, not proof a human heard a physical speaker.
- Windows adapter smoke: installed adapter from `C:\Samwise-MCP-Bridge\installation\src` using Windows-protected token/CA passed the checks above.
- Cleanup: synthetic smoke devices/messages/conversations/settings/vision keys were removed. Post-cleanup hashes for original devices/messages/facts/settings match the pre-cutover baseline; integrity `ok`; counts restored to devices 17, messages 168, facts 5, settings_kv 4, conversations 13, reminders 0.
- Regression: pytest suite and four Node JavaScript suites passed after final edits (see release report/run log).
- **Not performed / deferred:** physical cold reboot, systemd boot ordering after reboot, persistent vision unit starting without a transient instance, Windows interactive logon startup after reboot, browser permission persistence after reboot, physical-device camera/mic/speaker checks, and hands-on physical speaker audibility. No machine was rebooted.

### Rollback after cutover

```bash
# Code-only rollback (keeps messages/settings created after cutover)
./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-20261221-232725
# Full disaster restore including DB/config/env/certs (requires accepting loss of post-cutover data)
KPC_RESTORE_DATA=1 ./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-pre-cutover-20261221-232703
```

The pre-cutover backup's code is v1.4.1 and includes `git_head.txt`; the release tag `v1.4.1` identifies the same code in git history. Rollback restores the pre-deploy systemd unit files/drop-ins when present.

## v2.0.1 candidate addendum — manifest deploy, single-state TLS proxy, CORS

- **Single authoritative state:** `run_tls.py` no longer starts a second uvicorn app. It terminates TLS on `tls_port` (7475) and forwards raw TCP to the single HTTP app on `127.0.0.1:port` (7474). Existing `http://...:7474` / `https://...:7475` URLs and Samwise Bridge HTTP API are unchanged, and both listeners now share sessions, chat queue limits, reminders and Bridge state. The TLS systemd unit has `Requires=kayock-pocket-companion.service`. Preview `:7476` remains one TLS uvicorn process (already single state).
- **Manifest deploy/rollback:** `deploy_looi_ultra.sh` writes `backup/manifest.files` (sha256 + relative path for every replaced/added file, including `run.py`, `run_tls.py`, `requirements.txt`, `config.example.yaml`), backs up existing target files, records `manifest.existed`, applies atomically, verifies with `sha256sum -c`, and leaves `.deploy-inprogress` until completion. `rollback_looi_ultra.sh` restores replaced files, deletes files added by the deploy, and auto-detects `.deploy-inprogress` (or `.kpc-last-backup`) if the backup argument is omitted. Data/certs/config/env and systemd units are backed up/restored as before; `KPC_RESTORE_DATA=1` remains opt-in for disaster restore.
- **Rehearsal knobs:** `KPC_REHEARSAL=1 KPC_ROOT=<tmp>` skips systemd; `KPC_ABORT_AFTER=N` simulates interrupted migration (exit 75). A read-only target directory simulates copy failure. Both were exercised in `tests/test_stabilization_201.py`: normal deploy -> rollback removes added files, interrupted abort -> rollback restores old version, failure -> marker + rollback restores old version.
- **CORS compatibility change:** default `cors.allow_origins` is `[]` (same-origin). The browser PWA is same-origin; Windows Bridge and Cardputer use server-side HTTP and are unaffected. Any separate cross-origin browser client must be added explicitly to `cors.allow_origins`. No external access was opened or closed in this pass.
- **Config:** validated atomic writes and last-known-good recovery are implemented; corrupt config recovers `config.yaml.lkg` or the example with a visible `config_status` notice instead of silent defaults. Environment-only secrets/overrides (`KPC_ADMIN_TOKEN`, `KPC_STT_URL`, etc.) are never persisted. `config.example.yaml` is valid YAML with `vision`, `cors`, `companion.timezone` and provider limits in the correct sections.
