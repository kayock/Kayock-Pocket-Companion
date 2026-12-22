# Pocket Companion Ultra — Release Candidate

**Candidate tag:** `ultra-rc-2026-12-22`  
**Branch:** `feature/looi-ultra`  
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
