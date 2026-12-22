# Pocket Companion Ultra — Release Candidate

> **Historical candidate record:** superseded by the 2026-12-22 production release. Current status, cutover evidence and rollback guidance are in `README.md`, `CHANGELOG.md`, and `docs/DEPLOY_ROLLBACK_2.0.0.md`.

**Candidate tag:** `ultra-rc4-2026-12-22` (keeps earlier `ultra-rc-2026-12-22`, `ultra-rc2-2026-12-22` and `ultra-rc3-2026-12-22` unchanged)
**Branch:** `feature/pocket-gesture-expressions`  
**Base before Ultra changes:** `5038feb`  
**Do not deploy until Eric approves.** Live Pocket stays on v1.4.1 at `:7475`; preview `:7476` serves the candidate.

The candidate commit is the commit pointed to by the annotated tag
`ultra-rc4-2026-12-22`. Resolve it with:

```bash
git -C ~/Kayock-Pocket-Companion-ultra rev-parse ultra-rc4-2026-12-22^{commit}
```

## RC4 boot persistence pass (2026-12-22)

RC4 adds boot persistence verification and fixes for the full Pocket Companion
Ultra system. See `docs/BOOT_PERSISTENCE_2.0.0.md` for the full dependency map,
evidence and recovery procedure.

- Station preview unit now has `StartLimitIntervalSec=0`, `Restart=always` and
  a verified enabled state with linger. Preview config, DB, TLS certs, Bridge
  token and homepage preview link were verified persistent across a preview
  stop/start.
- Production unit templates now load optional
  `data/kpc-ultra.env` and keep `Restart=always` plus no start-limit cutoff.
  Deploy backs up, installs and enables units/drop-ins; rollback restores them.
- Portable Bryce now requires the model mount and retries before the blob
  check; a persistent vision backend unit was added so `:8011` recovers at
  boot without creating a duplicate when the existing transient backend is
  healthy. Voice worker ordering and STT retry drop-ins were added.
- Live preview recovery passed: DB/settings/certs/token unchanged, indicator
  auto offline -> ready, post-restart Bryce chat passed, Bridge re-paired
  normally. Isolated delayed-worker, deploy/rollback and systemd retry
  rehearsals passed. Windows Startup shortcut, watchdog task, tunnel/bridge
  readiness and Pocket adapter files persist; Windows still requires `kayoc`
  interactive logon because `AutoAdminLogon` is not set.
- Pytest: **151 passed**; four Node suites passed.
- No physical reboot was done; live `:7475` stayed v1.4.1. Go/no-go and
  reboot-only checks are in `docs/BOOT_PERSISTENCE_2.0.0.md`.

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
TAG=ultra-rc4-2026-12-22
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


## RC3 final pass (2026-12-22) — Portable Bryce ALS Q4_K_M default, verified model indicator, release evidence

**Candidate commit/tag:** `ultra-rc3-2026-12-22` on
`feature/pocket-gesture-expressions` (previous tags preserved). Live `:7475`
remains **v1.4.1**; preview `:7476` serves the candidate.

### Active default model and host

- **Active model:** `als-bryce-q4km` (`Bryce ALS Q4_K_M`), Q4_K_M,
  4,205,751,296 parameters, 32,768 context.
- **Host:** Portable `10.0.0.45:11435` (`providers.llama_cpp`), OpenAI-compatible
  `POST /v1/chat/completions`; `GET /v1/models` reports alias `als-bryce-q4km`,
  `ftype: Q4_K - Medium`, and the model blob
  `/usr/share/ollama/.ollama/models/blobs/sha256-00db3f46532a257c27a2671f2102182cc2ece17c0a9ee548a5af5d9dd4429a59`.
- This reuses the existing Portable `coderaven-llamacpp.service` and model file;
  no duplicate model install or service was added. The unit is active on
  Portable with CPU-only `-ngl 0`. Two existing lab issues were fixed so the
  unit could answer correctly:
  - `/srv/coderaven-models` mount root was mode `2000`, blocking exec; changed
    as owner `kayock` with `chmod u+rx` to mode `2500`.
  - Unit had `--no-jinja`, producing `<think>` text and slow misreplies; changed
    to `--jinja --reasoning off` (same flags as the Station Bryce unit). Backup
    of the original unit is on Portable at
    `/tmp/coderaven-llamacpp.service.pre-pocket-bryce`.
  - `--sleep-idle-seconds 120` is unchanged. A request after a long idle period
    may reload/warm the model first; measured timings below are warm.
- Default chat uses `providers.llama_cpp` with profile failover empty. Bryce
  failures never fall back silently to Ollama or Station; an Ollama model is
  used only when selected explicitly as an override. Station runs no Ultra
  inference. Voice, STT, vision, memory, and selectable Portable Ollama models
  remain available.

### Preview and prepared production configuration

- Preview config `~/.local/share/kayock-pocket-companion-preview/data/config.yaml`
  sets `providers.llama_cpp` to `http://10.0.0.45:11435`, default
  `als-bryce-q4km`, display `Bryce ALS Q4_K_M`, `require_remote: true`.
  Preview service `kayock-pocket-companion-preview.service` was restarted and
  is active on `https://10.0.0.202:7476/`.
- `scripts/prepare_ultra_production.py` and `config.example.yaml` now write the
  same Bryce default for approved production preparation. Production config
  has not been applied to live units.
- `:7475` live Pocket stayed on v1.4.1 throughout (PIDs 3888006 / 3888007
  unchanged at verification). No submission to Station, no paid API calls, no
  unrelated lab changes.

### Indicator and Settings behavior

- Main screen pill: `Model: als-bryce-q4km · Portable`. It is visible on
  desktop (1280×900), phone (390×844), and in calm mode (opacity 0.9), with no
  overlap or horizontal overflow.
- Pill states: loading shows `loading…`; offline shows `· offline`; busy/ready
  update from route and `/api/model/status`; route changes update the label.
- Selected vs actual: after choosing override `qwen3.5:4b` in Settings, before
  the next reply the pill showed
  `Model: als-bryce-q4km · Portable · selected qwen3.5:4b`; after the real
  reply it showed `Model: qwen3.5:4b · Portable`. Switching back restored the
  Bryce label.
- Settings shows the same facts: Selected, Actual (last reply), Host/provider,
  and State, plus a default Bryce option and selectable Ollama overrides.
  Long default option labels stay inside phone width after the `.field select`
  width fix.

### Real preview browser verification (`https://10.0.0.202:7476/`)

All checks used headless Chromium with a fresh profile and real preview HTTPS;
voice checks used fake microphone audio played through the real preview STT/TTS
path (not Eric's physical microphone).

- **Real streamed Bryce chat:** typed default turn returned `BRYCE-BROWSER-OK`
  with SSE `done` model `als-bryce-q4km`, provider `llama_cpp`, host `Portable`,
  base URL `http://10.0.0.45:11435`.
- **Measured latency (warm, browser default turn):**
  - First text: **750 ms** (`llm_first_token`), **784 ms** DOM first-delta wall.
  - First audio: **2569 ms** (`first_audible`); TTS synthesize 849 ms;
    `tts_audio_ready` 2445 ms.
  - Direct preview `/api/chat` stream: first text **713–915 ms**, total
    **1.65–2.16 s** over three turns; all `llama_cpp` / `als-bryce-q4km` /
    `Portable`.
  - Direct preview `/api/speak`: first byte / total **1044 ms**, WAV 145,452
    bytes, `audio/wav`.
- **PTT:** fake mic phrase `Pocket, tell me a short fun fact.` → real STT → real
  Bryce octopus fact → speech requests issued. Request used no model override
  and default route.
- **Hands-free:** normal hands-free turn returned the real Bryce octopus fact,
  SSE `done` model `als-bryce-q4km` / `llama_cpp` / `Portable`, with speaking
  seen. Spoken Stop check passed standalone: states included
  `Stopped — listening…`, speaking became false, and no chat request followed.
- **Interruption:** during a real long Bryce reply, clicking Stop after the
  first token produced `Interrupted`, stopped the stream (text stable after
  wait), returned the pill to `ready`, and the next real Bryce turn returned
  `AFTER-STOP-OK`.
- **Model-switch display:** default Bryce → override `qwen3.5:4b` (actual reply
  `qwen3.5:4b` / `ollama` / Portable and label updated) → default Bryce
  (`BRYCE-RESTORED-OK`, `llama_cpp` / `als-bryce-q4km`).
- **Network failure and recovery:** browser offline emulation showed
  `Model: als-bryce-q4km · Portable · offline`; online + status refresh returned
  `ready`. A simulated `/api/chat` network rejection also switched the pill to
  `offline`; restoring fetch + status refresh + next real chat returned
  `RECOVERED-OK` from Bryce. This was a client-side failure simulation, not a
  Portable service outage test.
- **Layout:** desktop 1280×900 and phone 390×844 showed the pill fully inside
  the viewport with no horizontal overflow; Settings facts and model override
  select stayed within 390 px on phone.
- **Preserved RC2 behavior:** existing release camera/typed/PTT/hands-free
  checks passed; camera open/close still released tracks with no vision
  request, and prior gesture/snapshot/arcade/Bridge checks remained green.

### Automated regression

- Full pytest: **149 passed** (previous 146 + Bryce default/indicator/status
  tests).
- Node suites: `js_voice_controls`, `js_arcade`, `js_face_eyes_only`,
  `js_gesture_expressions` — all exit 0.
- `py_compile` for changed server/prepare scripts and `node --check web/js/app.js`
  passed; inline Settings script syntax passed.
- Prepared production config test confirms `providers.llama_cpp` Bryce fields;
  tests also verify default stream/route metadata, explicit Ollama override,
  and no Ollama fallback when Bryce fails.

### Final status

- **Preview (`:7476`): GO** for Eric's review with Bryce as default.
- **Live (`:7475`) cutover: HOLD until Eric approves.** Apply prepared
  production config/env/TLS per `docs/DEPLOY_ROLLBACK_2.0.0.md`, restart live
  units in the approved window, then verify health, Bridge, and a warm Bryce
  request. Preview and Portable lab changes do not alter live `:7475`.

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
