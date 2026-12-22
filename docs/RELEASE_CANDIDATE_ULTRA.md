# Pocket Companion Ultra — Release Candidate

**Candidate tag:** `ultra-rc2-2026-12-22` (keeps earlier `ultra-rc-2026-12-22` unchanged)  
**Branch:** `feature/pocket-gesture-expressions`  
**Base before Ultra changes:** `5038feb`  
**Do not deploy until Eric approves.** Live Pocket stays on v1.4.1 at `:7475`.

The candidate commit is the commit pointed to by the annotated tag
`ultra-rc-2026-12-22`. Resolve it with:

```bash
git -C ~/Kayock-Pocket-Companion-ultra rev-parse ultra-rc-2026-12-22^{commit}
```

## What is in the candidate

- Cable test-note flow and Look-at-this-cable checks, with explicit user
  confirmation before saving a note; frames are not stored.
- Lab Readiness for Chat/Vision/Render with the Ultra Station inference policy
  and live Portable Comic Reader `/api/jobs/status` on port 8781. Read-only;
  no start, stop, model load, or job move.
- Separate interactive-readiness state for Comic Reader tracked activity and
  worker readiness. Stale or unavailable status stays unknown.
- Tests for cable notes, Lab Readiness, station guards, and the stale arcade
  asset-query assertion aligned with the current `2.0.0` query.

No test data, credentials, private config, databases, or certificates are
tracked by git. `data/config.yaml`, `data/*.db`, `certs/`, `.env`, logs, and
backups remain ignored.

## Rebuild from the recorded candidate

On a clean Station folder, using the existing Pocket virtual environment or a
new one:

```bash
CAND=~/Kayock-Pocket-Companion-ultra
TAG=ultra-rc-2026-12-22
REBUILD=/tmp/kpc-ultra-rebuild

rm -rf "$REBUILD"
mkdir -p "$REBUILD"
git -C "$CAND" archive "$TAG" | tar -x -C "$REBUILD"
python3 -m venv "$REBUILD/.venv"
"$REBUILD/.venv/bin/pip" install -r "$REBUILD/requirements.txt"
mkdir -p "$REBUILD/data" "$REBUILD/certs"
cp "$REBUILD/config.example.yaml" "$REBUILD/data/config.yaml"
# Edit the rebuild config for ports, provider URLs, and private tokens.
```

Run checks against a temporary data folder:

```bash
cd "$REBUILD"
KPC_DATA_DIR=/tmp/kpc-ultra-rebuild-test \
  .venv/bin/python -m pytest -q
node tests/js_voice_controls.test.js
node tests/js_arcade.test.js
node tests/js_face_eyes_only.test.js
```

Start a rebuild on spare ports:

```bash
KPC_DATA_DIR="$REBUILD/data" KPC_CERT_DIR="$REBUILD/certs" \
KPC_HOST=127.0.0.1 KPC_PORT=17574 KPC_TLS_PORT=17575 \
  .venv/bin/python run_tls.py
```

Do not reuse live data or certificates in git. Do not point the Samwise Bridge
at a temporary rebuild unless intentional.

## Deploy and rollback

Use `docs/DEPLOY_ROLLBACK_2.0.0.md` and the existing scripts:

```bash
cd ~/Kayock-Pocket-Companion-ultra
./scripts/deploy_looi_ultra.sh
# rollback with the backup directory printed by the deploy script:
./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-<timestamp>
```

The scripts replace code folders only: `server/`, `web/`, `deploy/`, `tests/`,
`scripts/`, `docs/`, `requirements.txt`, and `config.example.yaml`. They never
replace `data/`, `certs/`, `.venv`, or user databases. Rehearse in a temporary
copy with `KPC_REHEARSAL=1 KPC_ROOT=<tmp copy>` first.

## Preview to live cutover notes (no addresses changed yet)

- **Samwise Bridge URL:** the drop-in adapter defaults to
  `POCKET_SAMWISE_URL=https://10.0.0.202:7476` (preview). Deploying Pocket to
  live `:7475` does not change the Bridge automatically. During an approved
  Bridge window, set `POCKET_SAMWISE_URL=https://10.0.0.202:7475` (and keep
  its token/CA aligned) or explicitly keep using preview. Do not point the
  Bridge at a preview that is being retired.
- **Bridge token on live:** live Pocket units currently have no
  `KPC_SAMWISE_BRIDGE_TOKEN` configured. Add the approved Bridge token to the
  live unit environment or private live config before expecting live Samwise
  pairing/Speak/Stop; do not commit it.
- **Live provider config:** the live `data/config.yaml` copy still points
  Ollama, voice, and STT at Station-local addresses and model `qwen2.5:3b`.
  Ultra refuses Station-local inference. Before live inference can work,
  review and apply approved production provider settings for Portable
  (`10.0.0.45` Ollama/TTS/STT and `qwen3.5:4b`) or equivalent remote LAN
  endpoints; do not copy the preview config blindly (different ports,
  `public_name`, admin token, and secrets).
- **Preview-only TTS limitation found during the walk-through:** Portable
  `:8766/speak` rejects the Holographic profile name `fenrir` with 404
  `Unknown voice: fenrir`, while live `:8776/speak` accepts `fenrir` (200).
  The preview walk-through used Federation / `federation_computer`. This is a
  preview runtime configuration difference, not a candidate code regression.
- **Homepage cards:** the preview link is in Command Center (`:3002`); the
  FOXAI Family Hub (`:3003`) services file has only the live `:7475` cards.
  Update cards only in the approved live window; deploy scripts do not edit
  homepage config.
- The deploy scripts keep `data/`, `certs/`, `.venv`, and `.git` intact. Stop
  the preview service only as part of the approved cutover; leave Windows and
  Comic Reader unchanged.

## Rehearsal record (2026-12-22, isolated `/tmp` copy of live tree)

- Copied the actual live tree (including its live `data/config.yaml`,
  `data/companion.db`, certs, uncommitted v1.4.1 production files, and `.git`)
  to `/tmp/kpc-rc-rehearsal` without touching live.
- `KPC_REHEARSAL=1 KPC_ROOT=/tmp/kpc-rc-rehearsal KPC_BACKUP_DIR=/tmp/kpc-rc-rehearsal-backup ./scripts/deploy_looi_ultra.sh`
  produced v2.0.0 and preserved config/cert hashes. Starting v2.0.0 on temp
  ports `17674/17675` against that copy served health 2.0.0 and returned all 4
  saved client voice/face settings unchanged through `/api/client-settings/`.
  The candidate created its new empty tables (`cable_notes`, `conversations`,
  `reminders`, `game_sessions`) on startup; existing device/message/fact rows
  and all 4 `settings_kv` rows stayed identical.
- Rollback rehearsal restored v1.4.1, removed candidate-only files, restored
  the exact pre-deploy code tree (including live uncommitted files), and left
  data/config/certs unchanged. Starting v1.4.1 again on temp ports served
  health 1.4.1 and the same 4 saved voice/face settings.
- Live Pocket stayed on `:7475` v1.4.1 with unchanged PIDs; Comic Reader
  stayed `active_jobs: []`; Windows was not touched.


## RC2 final pass (2026-12-22) — gestures, expressions, Portable vision tuning, product review, production prep

**Candidate commit/tag:** `ultra-rc2-2026-12-22` on
`feature/pocket-gesture-expressions` (previous tag `ultra-rc-2026-12-22`
preserved). Live `:7475` remains **v1.4.1**; preview `:7476` serves the candidate.

### Real-device findings vs simulations

- **Eric's physical device (reported):** camera/gesture features worked and
  were pleasing; first vision request took a long time to warm up but
  succeeded; peace sign still looked like a two-eye blink.
- **Root cause confirmed from served assets/frames (not just fixtures):**
  only the Eyes Only theme rendered a one-eye wink. Classic and the other
  themes drew a symmetric blink; Classic victory also set happiness emotion
  simultaneously. The served preview now matches local `gestures4` assets and
  all themes render asymmetric wink frames in pixel probes (Classic, Little
  Robot, Federation, Holographic, Pixel Bot: wink side changes while the other
  eye stays open; Eyes Only: one side drops to ~700 px vs ~4100 px; Lens Core
  is a single-lens theme and shows a clear happy closed arc).
- **Vision measurements (real Portable Qwen3-VL via preview `/api/vision/analyze`):**
  - Before tuning baseline: ~48.5 s total, ~47.9 s vision, CPU-only `--image-min-tokens 1024`.
  - After tuning (`--n-gpu-layers 0 --image-min-tokens 256 --threads 6 --no-mmproj-offload`, worker `max_tokens 64`):
    - Fresh image 1: 22.3 s wall (`ms_queue 0`, `ms_transport 333`, `ms_worker 21961`, `ms_prompt 14097`, `ms_predict 7659`, total 22294 ms).
    - Fresh image 2: 28.8 s wall (`ms_transport 370`, `ms_worker 28454`, `ms_prompt 18971`, `ms_predict 9147`, total 28824 ms).
    - Same image repeated (prompt cache): 22.7 s wall (`ms_prompt 928`, `ms_predict 21035`, 1 cached prompt token).
  - Station-side breakdown is now returned (`ms_queue`, `ms_transport`, `ms_worker`, `ms_prompt`, `ms_predict`, `ms_ocr`, `ms_vision`, `total_ms`) and shown in the Look drawer; elapsed seconds tick while waiting.
  - GPU offload was rejected: ~3.7 GB of 4 GB VRAM would be consumed, risking Comic Reader. Portable VRAM stayed ~217 MiB used / 4096 MiB; ~17.6 GiB RAM available; Comic Reader `active_jobs: []`.
  - No inference runs on Station. Preview server RSS ~99 MB; 2.0.0 health reports `inference_mode: remote-lan-only`.
- **Simulated/fixture checks (not physical):** all-face wink pixel probes, snapshot
  one-shot/continuous frozen frame/shutter/retry/release, gesture suite,
  settings gallery, voice/hands-free/Stop, Samwise Bridge, layout, sustained
  110 s session (heap 3 MB → 3 MB, 254 → 260 DOM nodes, 0 errors, 0 hidden-tab
  polls, 0 hidden inference requests), migration and rollback rehearsals,
  production config/TLS/Bridge fixture.

### Automated and browser verification (preview only)

- Full pytest: **146 passed** (137 previous + 9 new RC tests).
- Node tests: `js_gesture_expressions`, `js_voice_controls`,
  `js_face_eyes_only`, `js_arcade` — all exit 0.
- Preview browser harnesses: snapshot verify `ok: true`; gesture verify `ok: true`;
  RC extra `ok: true`; release verify exit 0; UI/mobile probe confirmed 44 px
  dock controls, subtitle gap and no overflow at 390×844; drawer Escape/focus
  trap and status regions verified.
- Homepage: dry-run diff on a copy of the live `services.yaml` swaps both
  `:7475` cards to v2.0.0 Ultra, adds `Pocket Companion v1.4.1 (rollback)` and
  updates Family Home. Not applied to `/opt/...`.

### Production transition preparation and rehearsals (isolated only)

- Deploy now snapshots `companion.db` via SQLite backup, copies `config.yaml`,
  env files and certs with modes preserved, and writes `manifest.sha256`.
- Rehearsal on an isolated copy of the live tree + live DB snapshot:
  `devices 17, enrollments 1, facts 5, messages 168, settings_kv 4` preserved;
  `init_db` created 13 `legacy-<device>` conversations and assigned all 168
  legacy messages (0 unassigned); settings and device/fact rows unchanged.
  Post-upgrade message/reminder survived default rollback; `KPC_RESTORE_DATA=1`
  restored the exact pre-deploy snapshot; config and cert hashes stayed identical.
- Production config/TLS/Bridge fixture (isolated `/tmp` root): prepared config
  points Ollama/voice/STT at Portable `10.0.0.45` (`qwen3.5:4b`,
  `require_remote: true`), preserves live admin token and ports, writes
  mode-600 env with STT/Bridge tokens and `KPC_BRIDGE_POCKET_URL`, stages
  CA-signed cert/key/CA bundle with backups. Temp HTTPS server verified with
  the CA bundle: `/api/health` 200; `/api/samwise/status` 401 without/wrong
  token and 200 with token; `/api/providers/status` shows Ollama/voice/STT all
  healthy on Portable; `/api/config` leaks no tokens.
- No live config, cert, env, DB, homepage YAML, service, or `:7475` was changed.

### Remaining cutover steps (next approved action)

1. Apply prepared production config/env/TLS using the exact commands in
   `docs/DEPLOY_ROLLBACK_2.0.0.md`, restart live units, verify health/Bridge.
2. Apply homepage update with `scripts/add_homepage_card.py --apply`.
3. Point Samwise Bridge at `https://10.0.0.202:7475` with aligned token/CA.
4. Eric's physical check bundle: real wink on Classic/Little Robot/Federation/
   Holographic/Pixel Bot, OK one-shot and continuous snapshot on real camera,
   raised-finger pause/resume, screen-share picker, phone dock touch targets.
