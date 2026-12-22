# Pocket Companion Ultra — Boot Persistence and Recovery (v2.0.0, RC4)

**Date:** 2026-12-22
**Candidate tag:** `ultra-rc4-2026-12-22`
**Scope:** Station preview and production-prep units, Portable inference and voice workers, Windows Samwise Bridge, and recovery behavior.

This pass did not reboot any physical machine. It did not interrupt active inference or vision workloads. It did not start Ultra inference on Station. Live Pocket stayed on v1.4.1 at `:7475`. Preview `:7476` serves v2.0.0.

## Boot dependency map

### Station (user `kayock`, systemd user instance with linger)

| Component | Persistent path / unit | Boot dependency and recovery |
|---|---|---|
| User manager and linger | `loginctl` shows `Linger=yes` | User units start at boot without a desktop login. Keep linger enabled. |
| Preview app | `kayock-pocket-companion-preview.service` (enabled) | `WorkingDirectory=/home/kayock/Kayock-Pocket-Companion-ultra`; `ExecStart=/home/kayock/.local/share/kayock-pocket-companion-preview/start-preview.sh`; `Restart=always`, `RestartSec=3`, `StartLimitIntervalSec=0`; `After=network-online.target`, `Wants=network-online.target`. |
| Preview secrets | `~/.local/share/kayock-pocket-companion-preview/secrets/preview.env` and `secrets/samwise_bridge_token` | `start-preview.sh` sources `preview.env` and exports `KPC_SAMWISE_BRIDGE_TOKEN` from the token file. Do not put these values in git or logs. |
| Preview data and TLS | `~/.local/share/kayock-pocket-companion-preview/data/config.yaml`, `data/companion.db`, `tls/preview.key`, `tls/preview-fullchain.crt`, `tls/father-fox-lan-ca.crt` | Files exist with restricted modes. `preview.key` was mode `0600` in the isolated test copy. Startup does not regenerate them. |
| Homepage links | FOXAI `/opt/foxai-services/homepage/config/services.yaml` and Command Center `~/Applications/Kayock-Command-Center-v1.1.0/config.json` | After the 2026-12-22 cutover, both show Ultra primary at `https://10.0.0.202:7475/`, a labeled v1.4.1 rollback card, and the retained preview card at `https://10.0.0.202:7476/`. |
| Production HTTP/TLS units | Repo `deploy/kayock-pocket-companion.service` and `deploy/kayock-pocket-companion-tls.service` | Both have `WorkingDirectory=%h/Kayock-Pocket-Companion`, `KPC_DATA_DIR`, `KPC_CERT_DIR`, `EnvironmentFile=-%h/Kayock-Pocket-Companion/data/kpc-ultra.env`, `Restart=always`, `RestartSec=3`, `StartLimitIntervalSec=0`, and `WantedBy=default.target`. The leading `-` makes the env file optional at parse time, so a missing file does not block boot; deploy warns when it is missing. |
| Deploy and rollback | `scripts/deploy_looi_ultra.sh`, `scripts/rollback_looi_ultra.sh` | Deploy backs up `~/.config/systemd/user` unit files and `*.d` drop-ins, installs both unit templates, runs `daemon-reload`, enables both units, warns if `data/kpc-ultra.env` or linger is missing, then restarts. Rollback restores unit files and drop-ins from backup before enabling and starting. |

Preview has no `EnvironmentFile` line because its wrapper loads `secrets/preview.env` and the Bridge token file before `exec`. Production uses `data/kpc-ultra.env` through the unit templates.

### Portable (`10.0.0.45`, user `kayock` systemd user instance plus system units)

| Component | Unit / path | Boot dependency and recovery |
|---|---|---|
| Model disk mount | `/etc/fstab` UUID `ff2cf95c-...` -> `/srv/coderaven-models` ext4; generated system unit `srv-coderaven\x2dmodels.mount` (enabled/generated, active/mounted) | Mount root is `/srv/coderaven-models`, mode `2500`, owner `kayock:ollama`. A stale `/etc/systemd/system/srv-coderaven-models.mount` file has an unescaped hyphen error; systemd ignores it and uses the fstab-generated unit. Do not edit vendor/root files without a separate change. |
| Bryce ALS Q4_K_M | User unit `coderaven-llamacpp.service` (enabled, active) | `RequiresMountsFor=/srv/coderaven-models`, `After=network.target`, `StartLimitIntervalSec=0`, `Restart=on-failure`, `RestartSec=3`. `ExecStartPre` checks the binary and model blob are executable/readable. Serves `0.0.0.0:11435`, alias `als-bryce-q4km`, blob `sha256-00db3f...9a59`, `--jinja --reasoning off -ngl 0`, `-c 32768`, `--sleep-idle-seconds 120`. This is the same single model server; no duplicate model or unit was added. |
| Vision backend | User unit `kayock-vision-llama.service` (enabled) | `WorkingDirectory=/srv/kayock-library/kayock-comic-reader`; `StartLimitIntervalSec=0`; `Restart=on-failure`, `RestartSec=5`. `ExecCondition` runs only when `:8011/health` is not healthy; if a backend is already healthy, the unit is skipped and does not create a duplicate. `ExecStartPre` checks binary, model, mmproj and `tesseract`. `ExecStart` matches the existing Qwen3-VL command: `127.0.0.1:8011`, CPU `-ngl 0`, `--image-min-tokens 256 --threads 6 --jinja --no-mmproj-offload`. |
| Vision backend runtime note | Transient `kayock-comic-reader-vision-restored.service` (PID 2307458) is active now | This transient unit does not survive reboot. The enabled persistent unit is currently inactive because its `ExecCondition` saw `:8011` healthy and skipped. On a fresh boot the transient unit is absent, so the persistent unit starts once. `kayock-comic-reader.service` (user unit, enabled, active) is the viewer; it does not start the vision backend. |
| Craft STT | User unit `kayock-craft-stt.service` (enabled, active) with drop-in `kayock-craft-stt.service.d/retry.conf` | `Restart=on-failure`, `RestartSec=2`; drop-in adds `StartLimitIntervalSec=0`; listens on `127.0.0.1:8769`. Health returns model `base.en`, CPU/int8, `loaded:true`. |
| Voice worker | User unit `kayock-voice-worker.service` (enabled, active) with drop-in `ordering.conf` | Drop-in adds `After=kayock-craft-stt.service`, `Wants=kayock-craft-stt.service`, `StartLimitIntervalSec=0`. Existing unit keeps `Restart=on-failure`, `RestartSec=3`, port `8780`, `KVS_STT_URL=http://127.0.0.1:8769`, `KVS_VOICE_HEALTH=https://127.0.0.1:8766/health`, and `worker.env`. |
| Kayock Voice | System unit `kayock-voice.service` (enabled, active), listens `0.0.0.0:8766` | Independent system unit; health 200. |
| Speech adapter | User unit `kayock-openai-speech-adapter.service` (enabled, active), listens `0.0.0.0:8768` | Health 200; reports `adapter:ok` and Kayock Voice profiles. |
| Ollama | System unit `ollama.service` (enabled, active) | Keeps selectable Ollama overrides. No Ultra default traffic is sent to Station inference. |
| Vision worker script | `deploy/portable_vision_worker.py` on Portable under `~/pocket-vision-worker.py` | Station calls it over SSH; it opens no port. It uses the `:8011` backend and OCR. |

### Windows (`kayoc@10.0.0.104`, Samwise Bridge)

| Component | Persistent item | Boot dependency and recovery |
|---|---|---|
| Supervisor login start | Startup shortcut `Samwise MCP Bridge Recovery.lnk` -> `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\Samwise-MCP-Bridge\installation\scripts\samwise-supervisor.ps1"` | Starts when user `kayoc` logs in. `AutoAdminLogon` is not set. A real reboot requires an interactive logon as `kayoc` (or an approved autologon change) before the shortcut and interactive scheduled task run. |
| Watchdog | Scheduled task `Samwise MCP Bridge Watchdog` (State `Ready`), action `wscript.exe //B //NoLogo "C:\Samwise-MCP-Bridge\installation\scripts\samwise-watchdog-windowless.vbs"` | Repeats every 2 minutes indefinitely under the `kayoc` interactive principal. The Startup shortcut covers initial logon. No Windows configuration was changed in this pass. |
| Tunnel and bridge processes | `tunnel-client` process and Python/Node bridge processes; `GET http://127.0.0.1:8080/readyz` returned 200 | Supervisor starts tunnel and bridge. Tunnel profile `C:\Samwise-MCP-Bridge\installation\tunnel-client\profiles\samwise-bridge.yaml` points at `http://127.0.0.1:8793/mcp`; health is local `127.0.0.1:8080`. |
| Pocket credentials | `%LOCALAPPDATA%\SamwiseBridgePocket\father-fox-lan-ca.crt` and `samwise_bridge_token` | Supervisor loads the CA and token from this folder. Earlier hash comparison matched preview's `tls/father-fox-lan-ca.crt` and `secrets/samwise_bridge_token`; keep them aligned at cutover. |
| Pocket adapter and URL | Installed adapter `C:\Samwise-MCP-Bridge\installation\src\samwise_bridge\adapters\pocket_samwise.py` (and tools copy); supervisor default now `POCKET_SAMWISE_URL=https://10.0.0.202:7475` | Existing adapter keeps `pocket_status` read-only; `pocket_speak` and `pocket_stop` require approval. Access rules and approval flow are unchanged. Production cutover on 2026-12-22 updated the URL; protected token/CA stayed aligned and permissions preserved. |
| Browser pairing | None persisted by design | Browser pairing uses explicit `Enable Samwise` and an ephemeral tab/TTL token. After a Pocket or browser restart, the UI shows `Samwise off`; clicking Enable again restores `Samwise: ready`. Do not persist or auto-approve pairing. |

## Fixes applied in this pass

### Committed repository changes

- `deploy/kayock-pocket-companion.service` and `deploy/kayock-pocket-companion-tls.service`: added `StartLimitIntervalSec=0`, optional `EnvironmentFile=-%h/Kayock-Pocket-Companion/data/kpc-ultra.env`, and `Restart=always`; `RestartSec=3` remains.
- `scripts/deploy_looi_ultra.sh`: backs up current user units and drop-ins into `<backup>/systemd-user`; on a real deploy installs both unit templates, runs `systemctl --user daemon-reload`, enables both units, and warns when `data/kpc-ultra.env` or linger is missing. Rehearsal mode still skips live unit changes.
- `scripts/rollback_looi_ultra.sh`: restores backup unit files and drop-ins when present, runs `daemon-reload`, and enables units before starting.
- `tests/test_boot_persistence_200.py`: static regression checks for unit templates, deploy backup/install/enable, and rollback restore/enable.
- Documents: this file, `docs/RELEASE_CANDIDATE_ULTRA.md` RC4 addendum, and `docs/DEPLOY_ROLLBACK_2.0.0.md` RC4 addendum.

### Live machine changes (Station preview and Portable only)

- Station preview unit `~/.config/systemd/user/kayock-pocket-companion-preview.service`: added `StartLimitIntervalSec=0`, `Restart=always` was revalidated, daemon-reloaded. Preview stayed enabled; linger stayed enabled.
- Portable `~/.config/systemd/user/coderaven-llamacpp.service`: added `RequiresMountsFor=/srv/coderaven-models`, `StartLimitIntervalSec=0`, and `ExecStartPre` binary/blob checks. Existing flags, blob path, port, alias and CPU-only settings are unchanged.
- Portable new `~/.config/systemd/user/kayock-vision-llama.service`: enabled persistent vision backend with preflight checks, health skip condition, and restart retry. The existing transient backend was not stopped.
- Portable drop-ins: `kayock-voice-worker.service.d/ordering.conf` and `kayock-craft-stt.service.d/retry.conf` added and daemon-reloaded.
- Windows: no changes. Access rules and approval flow were preserved.

## Verification evidence (no physical reboot)

### Live preview restart and recovery harness

Preview was stopped and started once by the harness; live `:7475` was not touched.

- Persistent files unchanged across the preview restart: `config.yaml`, TLS certificate/key, Bridge token file (hash checked without printing the token), and SQLite rows.
- SQLite before and after had identical counts and hashes: conversations `53`, messages `401`, reminders `2` (one probe reminder created for the test and deleted afterward; the usual reminder remains), `settings_kv` `37` (including `23` saved client voice/face rows), facts `2`, devices `124`, enrollments `0`.
- Browser indicator transitioned `ready` -> `offline` at `18.47 s` (poll interval), preview health returned in `1.06 s`, and automatic `ready` returned at `20.22 s` without a manual repair.
- Post-restart `/api/chat` returned `BOOT-RECOVERY-OK` from `als-bryce-q4km`, provider `llama_cpp`, host `Portable`.
- Bridge auth checks returned `[401, 401, 200]` for missing/wrong/valid token.
- After preview restart, Samwise UI was `Samwise off` (`paired=false`) until the normal Enable action; re-pairing returned `Samwise: ready` and status showed the new tab.
- Probe reminder delete returned 200; homepage preview entry remained in Command Center config; Command Center service stayed enabled; preview unit stayed enabled with `Restart=always`; linger `yes`.
- Live Pocket HTTP health remained version `1.4.1` with unchanged service PIDs.

### Isolated delayed-worker rehearsal (`/tmp` copy, no live data changes)

Copied a read-only snapshot of preview `companion.db`, config and certs to `/tmp/kpc-boot-isolated`; ran v2.0.0 on `127.0.0.1:17574` with TLS and a temporary HTTP worker stub on Portable `10.0.0.45:17999`. The stub returned model metadata and a fixed streamed text reply. It did not load a model or run Ultra inference on Station.

- Start with worker absent: selected model `als-bryce-q4km`; state `offline`; `selected_available=false`; chat attempt produced no model reply.
- Start worker later: state `ready`, host `Portable`, detail showed `http://10.0.0.45:17999`; chat returned `ISOLATED-OK` with `als-bryce-q4km` and `llama_cpp` metadata.
- App restart while worker was up: state `ready`; isolated reminder was still present; cert key mode was `0600`.
- Worker stopped later: state `offline`; worker restored: state `ready`.
- Temp tree and stub were removed after the test.

### Isolated deploy/rollback rehearsal (fake commands, temp HOME/tree)

Ran deploy and rollback scripts against a temp tree with shimmed `systemctl`, `loginctl` and `curl`; no live unit or config was touched.

- Deploy backed up old HTTP/TLS units and existing drop-in into `backup/systemd-user`; installed unit templates with `StartLimitIntervalSec=0`, `WorkingDirectory`, `EnvironmentFile=-.../data/kpc-ultra.env`, `Restart=always`; called `daemon-reload`, `enable` and `restart`; preserved `companion.db`, `config.yaml` and `kpc-ultra.env`.
- Rollback called `stop`, restored old unit files and drop-in, ran `daemon-reload`, `enable` and `start`; preserved the DB.
- Result: `DEPLOY_ROLLBACK_PERSISTENCE_REHEARSAL_OK`.

### Retry behavior probe (systemd transient unit)

Transient user unit with `Restart=on-failure`, `RestartSec=1`, `StartLimitIntervalSec=0`, and a failing precondition. It made 7 attempts in 7.2 s and stayed `activating` (past the default start-limit burst), then became `active` within 2.5 s after the precondition file was created. Unit was stopped and removed. This verifies the retry pattern used by the hardened units.

### Browser camera and microphone permission check (preview, headless Chromium with fake media flags)

- Fresh page load made no `getUserMedia` request: `videoGUM=0`, `audioGUM=0`, `cameraEnabled=false`.
- Camera toggle requested video on user click, became live with `camInd=1`, and turning it off ended the video track (`readyState=ended`) with no vision request.
- PTT pointer-down requested audio only on the user gesture (`audioGUM=1`) and made no new video request. Existing post-PTT microphone stream behavior was unchanged; no web permission code was modified.
- This test used Chromium fake-media flags. Real browser permission prompts and persisted site permissions across a physical reboot still need a real-device check.

### Portable live state checks

- `coderaven-llamacpp.service`: enabled, active; `:11435/health` returned `{"status":"ok"}`; `/v1/models` listed `als-bryce-q4km`; one `llama-server` listener on `11435`.
- `kayock-vision-llama.service`: enabled, inactive (skipped because transient `kayock-comic-reader-vision-restored.service` is healthy); one `llama-server` listener on `127.0.0.1:8011`; `/health` returned `{"status":"ok"}`. Preflight checked binary, model, mmproj and `tesseract`.
- `kayock-voice-worker.service`: enabled, active; drop-in ordering verified; health endpoint requires worker token (service active, port 8780 listening).
- `kayock-craft-stt.service`: enabled, active; `/health` returned model `base.en`, CPU/int8, loaded.
- `kayock-voice.service`: enabled, active; `/health` returned 200; port 8766 listening.
- `kayock-openai-speech-adapter.service`: enabled, active; `/health` returned 200 (`adapter:ok`); port 8768 listening.
- `ollama.service`: enabled, active.
- `srv-coderaven\x2dmodels.mount`: generated from fstab, active/mounted; `/srv/coderaven-models` mode `2500`, owner `kayock:ollama`.
- `systemd-analyze --user verify` on the four Portable user units reported only an unrelated `spice-vdagent.service` key warning; no unit errors.
- No duplicate process was created on `8011` or `11435`; active PIDs stayed unchanged.

### Windows persistence checks

- Startup shortcut exists and points to the supervisor script; watchdog task `Ready` with `wscript.exe` action; `AutoAdminLogon` is null.
- `tunnel-client`, Python and Node bridge processes are running; `http://127.0.0.1:8080/readyz` returned 200.
- `%LOCALAPPDATA%\SamwiseBridgePocket` contains the CA and token files; tunnel profile points at `http://127.0.0.1:8793/mcp`; Pocket adapter is installed.
- No Windows config, access rule or approval flow was changed.

### Regression suite

- Pytest: **151 passed** (5 existing deprecation/mark warnings).
- Node suites passed: `js_voice_controls`, `js_arcade`, `js_face_eyes_only`, `js_gesture_expressions`.
- `bash -n` passed for both deploy scripts; `py_compile` passed for `scripts/prepare_ultra_production.py` and `server/main.py`.
- Preview health: v2.0.0, `inference_mode=remote-lan-only`; live HTTP health: v1.4.1.

## What only a real reboot can prove

1. Station user manager starts preview automatically at boot because linger is enabled and the unit is enabled.
2. Station homepage Command Center starts and the preview card remains after reboot.
3. Production unit files, after a future approved deploy, load `data/kpc-ultra.env` at boot and start both HTTP/TLS services without manual steps.
4. Portable fstab mount is present before `coderaven-llamacpp.service` starts; the model blob is readable and Bryce answers after mount timing.
5. Portable persistent `kayock-vision-llama.service` starts once on a fresh boot when no transient backend exists, with no duplicate listener and no `ExecCondition` skip.
6. Portable Craft STT, voice worker ordering, speech adapter and Kayock Voice recover together from a cold boot.
7. Windows Startup shortcut and interactive watchdog task start only after `kayoc` logs in; without `AutoAdminLogon`, no Samwise processes start before that logon.
8. Real browser permission prompts and persisted media permissions across reboot (the harness used fake media flags and a fresh headless profile).
9. Live `:7475` production cutover behavior, real Bridge URL/token/CA alignment, and homepage cutover card. Live remained v1.4.1 in this pass.

## Recovery procedure after reboot

### 1. Station

```bash
loginctl show-user "$USER" -p Linger --value          # expect yes
systemctl --user is-enabled kayock-pocket-companion-preview.service  # preview
systemctl --user is-active kayock-pocket-companion-preview.service
curl -skf -m 5 https://127.0.0.1:7476/api/health     # v2.0.0 in preview
systemctl --user is-active kayock-pocket-companion.service kayock-pocket-companion-tls.service  # live units, after approved deploy
curl -sf -m 5 http://127.0.0.1:7474/api/health
curl -skf -m 5 https://127.0.0.1:7475/api/health
systemctl is-active kayock-command-center.service
```

Open the Command Center preview card. Confirm the preview dialog loads without a certificate warning. Check Samwise status: a missing or wrong Bridge token must return 401; the configured token must return 200. Click Enable Samwise in the browser to pair again if the page shows `Samwise off`. Do not edit unit files unless a check fails; use `journalctl --user -u <unit> -n 100 --no-pager`.

### 2. Portable

Run on `kayock@10.0.0.45`:

```bash
findmnt /srv/coderaven-models
stat -c '%a %U:%G %n' /srv/coderaven-models
systemctl --user is-active coderaven-llamacpp.service kayock-vision-llama.service kayock-voice-worker.service kayock-craft-stt.service kayock-comic-reader.service
systemctl is-active kayock-voice.service ollama.service
systemctl is-active 'srv-coderaven\x2dmodels.mount'
curl -fsS -m 5 http://127.0.0.1:11435/health
curl -fsS -m 5 http://127.0.0.1:11435/v1/models
curl -fsS -m 5 http://127.0.0.1:8011/health
curl -fsS -m 5 http://127.0.0.1:8769/health
curl -fsS -m 5 http://127.0.0.1:8766/health
curl -fsS -m 5 http://127.0.0.1:8768/health
ss -ltnp | grep -E ':(8011|11435|8766|8768|8769|8780)\b'
```

Expect one listener per port. If `kayock-vision-llama.service` is inactive after a fresh boot, inspect `journalctl --user -u kayock-vision-llama.service -n 100 --no-pager`; do not start a second manual backend while `:8011/health` is healthy. If Bryce is not ready yet, wait for its 3-second retries or check that the mount is active and the blob is readable.

### 3. Windows

1. Log in as `kayoc` if the console is at the sign-in screen. The Startup shortcut and interactive watchdog task do not run before this logon.
2. Confirm the supervisor is running and `http://127.0.0.1:8080/readyz` returns 200. If not, run the Startup shortcut or `samwise-watchdog-windowless.vbs`, then check the Samwise bridge log.
3. Confirm `tunnel-client` is running and the tunnel profile still points to `http://127.0.0.1:8793/mcp`.
4. Open Pocket and click Enable Samwise. Verify `Samwise: ready`. Do not auto-approve or persist browser pairing.

### 4. Browser and data recovery

- If the model pill shows `offline`, wait at least 25 seconds for the status poll or hard-refresh once. If the worker is back, the pill should return to `ready` without repair.
- Open saved voices/faces in Settings, confirm the latest conversation is present, and confirm the reminder remains listed.
- Check camera toggle (permission prompt, live preview, clean stop) and microphone PTT (prompt on user action only). Normal browser prompts must remain in control.

### 5. Rollback

- Station code/units: use the backup directory printed by deploy and run `scripts/rollback_looi_ultra.sh <backup-dir>`. This restores code, unit files and drop-ins; it keeps current data unless `KPC_RESTORE_DATA=1` is set.
- Portable: stop the unit you are reverting; do not restore old `--no-jinja` Bryce flags if Pocket Bryce must stay usable. Original RC3 flag backup is `/tmp/coderaven-llamacpp.service.pre-pocket-bryce`.

## GO / NO-GO

- **Coordinated real reboot: GO** — all fixes and rehearsable checks passed. Schedule a window with no active inference/vision loads. Run the post-boot checks above in order. Windows needs a `kayoc` console logon because `AutoAdminLogon` is not set.
- **Production cutover to live `:7475`: HOLD / NO-GO until Eric approves** and the post-reboot checks pass. After approval, apply the prepared production config/env/TLS, deploy code/unit templates, update the homepage card, align Bridge URL/token/CA, then verify health, one warm Bryce reply, and Bridge auth before declaring cutover GO.
- **Anything still unproven:** the nine reboot-only items listed above, plus real physical browser permission persistence and live production cutover behavior.
