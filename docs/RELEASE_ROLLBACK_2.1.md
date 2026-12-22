# Release, migration and rollback — Pocket Companion Ultra v2.1.0

Status: **v2.1.0 production release.** Release candidate `v2.1.0-rc1`
(`0c58fc381b4428ca57e830c58c3843a036adff1f`) was verified on preview `:7476`
and confirmed working by Eric before promotion. Production runs at
`https://10.0.0.202:7475/` (HTTP `http://10.0.0.202:7474/`). Preview `:7476`
remains available for testing. The live cutover record is appended at the end
of this document.

No hardware was flashed, no paid services were called, no Station inference was
used, and no secrets, tokens, keystores, captured images or real user data are
committed to Git. No machine was rebooted.

## 1. Release contents

- Feature branch: `feature/v2.1`; tags `v2.1.0-dev1`, `v2.1.0-rc1`, `v2.1.0`.
- Backend: `server/memory.py` (two-stage FTS5, optional remote embeddings,
  digests, continuity, correction/delete propagation), `server/companion.py`
  (co-op rooms, semantic endpoints, vision cancel, Vision Lab status),
  `server/vision.py` (`cancel_remote`), `server/main.py` (release version,
  embeddings reload), `server/config.py` (disabled-by-default embeddings).
- Frontend: `web/js/gesture-landmark.js`, `web/js/voice-enhance.js`,
  `web/js/life-tools.js` (Vision Lab, Co-op rooms, Access), `web/js/app.js`,
  `web/js/ultra.js`, `web/js/gesture-engine.js`, `web/js/voice.js`,
  `web/index.html`, `web/sw.js`, `web/vendor/mediapipe/` (opt-in Apache-2.0
  assets).
- Android: `android/` (WebView wrapper) and release APKs under
  `releases/android/`:
  - `pocket-companion-2.1.0-rc1-dev-signed.apk` — 27,921 B, SHA-256
    `8d4c153d38aab1e2c0b41988e248e8285839ac9392d3ceaf18fd3f96afdd5c08`
    (**development-signed**, built from RC commit).
  - `pocket-companion-2.1.0-rc1-debug.apk` — 30,853 B, SHA-256
    `815e75c9bc3b87ee6df4d54f498628e27d95f10987f7eb32d711b63d4dc832d3`.
- Cardputer ADV: `firmware/cardputer-adv/` with binary
  `artifacts/pocket-samwise-cardputer-adv.bin` — 1,221,824 B, SHA-256
  `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e`
  (**compile-only, not flashed**), 246 host mock tests passed.
- Docs: `docs/PHASE_2.1_RESULTS.md`, `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`,
  `docs/BENCHMARKS_2.1.md`, `docs/GESTURES_2.1.md`, `docs/VOICE_2.1.md`,
  `docs/ANDROID_INSTALL_2.1.md`, `docs/CARDPUTER_FIRST_BOOT_2.1.md`,
  `docs/RELEASE_NOTES_2.1.0.md`, `docs/ROADMAP_2.2.md`, `README.md`,
  `CHANGELOG.md`.
- Tests/scripts: `tests/test_phase_2_1_rc.py`, all 7 Node JS suites,
  `scripts/benchmark_2_1.py`, `scripts/benchmark_semantic_2_1.py`,
  `scripts/soak_2_1.py`, `scripts/rehearse_migration_2_1.py`,
  `scripts/benchmark_gestures_2_1.mjs`, `scripts/benchmark_voice_2_1.mjs`.

## 2. Preconditions and preservation rules

Before promotion confirm:

- Production health on `:7474` and `:7475`, preview health on `:7476`.
- Portable workers: Bryce `als-bryce-q4km` on `:11435`, vision worker
  (`qwen3-vl-8b` + tesseract), voice `:8766`, STT `:8780`, optional embedding
  model `nomic-embed-text:v1.5` on `:11434`. No duplicate model install.
- Live DB integrity and baseline counts (devices, messages, facts, settings,
  conversations, reminders, enrollments) recorded before cutover.
- Production `data/config.yaml`, `data/kpc-ultra.env`, `certs/`, systemd units,
  Bridge credentials and approvals backed up; `config.example.yaml` matches the
  supported options.
- Additive migration rehearsal passes on a read-only snapshot of the current
  production DB.

Preserve without modification: all existing settings and profiles,
conversations, memory/facts, scores, reminders, certificates/CA, Bridge tokens
and lab approvals, preview service and rollback entries. Do not copy preview
config blindly to production; update only documented fields on the existing
production config.

Optional semantic embeddings on production are a deliberate owner opt-in:
`providers.embeddings.enabled: true`, remote-only `base_url` on Portable
(`http://10.0.0.45:11434`), `model: nomic-embed-text:v1.5`. Never point at
localhost/loopback/Station. If disabled or the worker is unreachable, recall
falls back to FTS5 with no network call. Existing production settings stay as
they are except for this explicit opt-in.

## 3. Additive database migration

On startup `mem.init_db()` adds the 2.1 tables; no existing table is dropped or
renamed:

- `memory_embeddings` (kind, ref_id, profile_id, content_hash, dim,
  vector_json, updated_at) plus triggers that delete vectors when facts or
  messages change/delete.
- Co-op tables `coop_rooms`, `coop_members`, `coop_actions`.
- Conversation digests/continuity/teach/notes/flashcards/co-op and FTS5 shadow
  tables from the 2.1 line.

The earlier rehearsal on a read-only production snapshot (before cutover)
showed: before 9 tables; after **26 new tables**; all existing 9 table counts
unchanged; idempotent second startup; `memory_fts` populated; migrated fact
recalled; rollback with the pre-migration copy restored the original 9 tables
and identical counts. v2.0.1 code ignores the new tables, so a code-only rollback
does not require dropping them.

## 4. Deployment steps (manifest, verified)

Run from `~/Kayock-Pocket-Companion-ultra` with the production virtualenv:

```bash
cd ~/Kayock-Pocket-Companion-ultra
PY=~/Kayock-Pocket-Companion/.venv/bin/python

# 1. Record baseline and verify providers
curl -sk https://10.0.0.202:7475/api/health | jq .
curl -sk https://10.0.0.202:7475/api/model/status | jq .
curl -sk https://10.0.0.202:7475/api/vision/status | jq .
curl -sk https://10.0.0.202:7476/api/health | jq .

# 2. Explicit consistent pre-cutover safety backup
#    (the deploy script also creates its own backup with manifest + DB snapshot)
rsync -a --exclude '.venv' --exclude 'backups' \
  ~/Kayock-Pocket-Companion/ \
  ~/backups/looi-ultra-pre-2.1.0-$(date +%Y%m%d-%H%M%S)/

# 3. Rehearse migration on a read-only snapshot
$PY scripts/rehearse_migration_2_1.py

# 4. Deployment (creates backups/looi-ultra-<timestamp>/ with manifest.files,
#    manifest.existed, consistent data/companion.db, config/env, certs,
#    systemd-user copies, manifest.sha256; applies atomically; checks hashes;
#    installs units; restarts both services; checks HTTP/HTTPS health)
./scripts/deploy_looi_ultra.sh
```

The backup path is written to `~/Kayock-Pocket-Companion/.kpc-last-backup` and
`~/Kayock-Pocket-Companion/.deploy-inprogress` until completion. The script does
not overwrite `data/`, `certs/`, `.venv`, `.git`, `backups/` or `releases/`.

For an optional config field change (for example enabling embeddings), back up
`data/config.yaml` and `data/config.yaml.lkg` first and edit only that field; do
not use `prepare_ultra_production.py` on live unless changing providers/TLS/env
as designed. Keep `data/kpc-ultra.env` mode `600` and plain `KEY=value` lines.

## 5. Post-deploy verification

Run all of these and record results:

```bash
# Version/health: both listeners share one state via the TLS proxy
curl -sf -m 5 http://127.0.0.1:7474/api/health | jq '{version,status,inference_mode}'
curl -skf -m 5 https://127.0.0.1:7475/api/health | jq '{version,status,inference_mode}'

# Model must be Bryce Q4_K_M on Portable, ready
curl -sk https://10.0.0.202:7475/api/model/status | jq '{selected,host,state,selected_provider,selected_model,ok}'

# Remote providers and vision
curl -sk https://10.0.0.202:7475/api/vision/status | jq .
curl -sk https://10.0.0.202:7475/api/companion/status | jq '{version,features:(.features|length),semantic_recall}'

# Bridge must fail closed without token and pass with the protected token
curl -sk -o /dev/null -w '%{http_code}\n' https://10.0.0.202:7475/api/samwise/status
# (use the existing protected Bridge token for the 200 check; do not print it)

# No token leakage in public config
curl -sk https://10.0.0.202:7475/api/config | grep -iE 'token|secret|password' || true

# Migration preservation: compare baseline counts/hashes, integrity ok
$PY - <<'PY'
import sqlite3
db = sqlite3.connect('file:/home/kayock/Kayock-Pocket-Companion/data/companion.db?mode=ro', uri=True)
print(db.execute('pragma integrity_check').fetchone())
for t in ('devices','messages','facts','settings_kv','conversations','reminders','enrollments'):
    print(t, db.execute(f'select count(*) from {t}').fetchone()[0])
PY

# Service logs for errors
journalctl --user -u kayock-pocket-companion.service -u kayock-pocket-companion-tls.service -n 80 --no-pager
```

Browser/API smoke after deploy:

- Typed chat gets a real reply from `als-bryce-q4km` on Portable; model/host
  indicator shows selected and actual values.
- Voice PTT/STT/TTS and Stop work; Vision status/compare and Stop/cancel work;
  semantic recall works if enabled, otherwise FTS fallback.
- Life panel (11 tabs): Vision Lab, Access/voice calibration, co-op rooms,
  Badgey, ten arcade games, offline tools; mobile 390×844 and tablet 820×1180.
- Conversation handoff, single active-speaker lease, offline PWA shell, and
  Samwise Bridge auth/status remain healthy; existing lab approvals and data
  preserved.
- Preview `:7476` still works with its own config/data/certs; homepage and
  Command Center show Ultra v2.1.0 primary plus preview and rollback entries.
- Clean up any synthetic smoke-test records and confirm baseline counts/hashes
  match.

## 6. Rollback

**Trigger:** critical failure in production (health failure, wrong model or
Station inference, data loss/corruption, broken Bridge auth, or repeated errors).

### Code-only rollback (default; keeps post-deploy data)

```bash
cd ~/Kayock-Pocket-Companion-ultra
./scripts/rollback_looi_ultra.sh "$(cat ~/Kayock-Pocket-Companion/.kpc-last-backup)"
# or pass a specific backup:
./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-<timestamp>
```

This restores every replaced file from the pre-deploy backup, deletes files the
deploy added, restores pre-deploy systemd units/drop-ins, starts both services
and checks health. It leaves `data/`, `certs/`, `.venv` intact. v2.0.1 ignores
the additive 2.1 tables, so existing messages/reminders/settings created after
deploy are preserved. It auto-detects `.deploy-inprogress` for an interrupted
deploy.

### Full disaster restore (also restores DB/config/env/certs)

```bash
cd ~/Kayock-Pocket-Companion-ultra
KPC_RESTORE_DATA=1 ./scripts/rollback_looi_ultra.sh <backup-dir>
```

Use only when accepting loss of data written after deploy. The backup contains a
consistent snapshot of `data/companion.db`, `data/config.yaml`, `data/*.env` and
`certs/`. Verify health, version, model/host, Bridge auth, integrity `ok`, row
counts/hashes, and service logs afterward.

### Other rollback notes

- **Config:** restore `data/config.yaml` from the backup (or `config.yaml.bak-*`
  / `config.yaml.lkg` if present) and restart both units. This also disables any
  newly enabled embeddings.
- **Preview:** only preview config/data/service is touched for preview rollback;
  do not stop production.
- **Homepage/Command Center:** keep the existing backup files next to
  `services.yaml` and `config.json`; restore with the helper scripts or the
  timestamped backup copies.
- **Bridge:** Bridge token/CA were not changed in a code-only deploy; keep the
  existing protected credentials and target URL `https://10.0.0.202:7475`.
- **Android / Cardputer:** no server schema depends on the Android wrapper or
  firmware; uninstall the dev-signed app or leave hardware unflashed. Cardputer
  restore uses `firmware/cardputer-adv/docs/STOCK-RESTORE.md`.

## 7. Rehearsal evidence (2026-12-22, pre-cutover RC work)

- Command: `scripts/rehearse_migration_2_1.py` against read-only snapshot of
  production DB.
- Before: 9 tables; unchanged row counts after two migration runs; idempotent
  second run `true`; 26 new tables; `memory_fts` 177 rows; migrated fact
  recalled; rollback restored 9 tables/counts.
- Preview verification: `/api/health` showed candidate `2.1.0-rc1`, 20 features;
  live compare/cancel, semantic benchmark and soak passed; production stayed on
  v2.0.1 with unchanged data/certs/units.
- Checklist: `docs/PHYSICAL_TEST_CHECKLIST_2.1.md` (physical items remain open
  and are not claimed done).

## 8. Production cutover record (v2.1.0, 2026-12-22)

### Pre-cutover baseline and backup

- Production `:7475` / `:7474` verified on v2.0.1 (`health ok`); preview `:7476`
  on `2.1.0-rc1` (`candidate_version 2.1.0-rc1`).
- Portable verified before cutover: Bryce `als-bryce-q4km` ready on
  `http://10.0.0.45:11435`; Ollama healthy on `:11434` with
  `nomic-embed-text:v1.5`; vision worker healthy (`qwen3-vl-8b` + tesseract);
  voice `:8766` healthy; STT `:8780` healthy.
- Production DB baseline: integrity `ok`; devices 17, messages 172, facts 5,
  settings_kv 5, conversations 14, reminders 0, enrollments 1; 9 tables.
- Migration rehearsal `scripts/rehearse_migration_2_1.py` on a read-only live
  snapshot exited 0: 9 original tables preserved, 26 additive tables,
  `memory_fts` 177 rows, idempotent second run `true`, rollback restored 9
  tables and counts, temp files cleaned.
- Pre-deploy backup created by `scripts/deploy_looi_ultra.sh` (v2.0.1 code,
  manifest with 206 files, consistent SQLite snapshot, config, env, certs,
  systemd units):
  `~/Kayock-Pocket-Companion/backups/looi-ultra-20261222-081254/`.
  `.kpc-last-backup` points to it.
- Config backup before enabling embeddings:
  `~/Kayock-Pocket-Companion/data/config.yaml.bak-2.1.0-20261222-081356`.
- Homepage backups: `/opt/foxai-services/homepage/config/services.yaml.bak-20261222-081419`
  and `~/Applications/Kayock-Command-Center-v1.1.0/config.json.bak-20261222-081419`.

### Promotion and preservation

- Manifest deploy exited 0; HTTP and HTTPS health both report `version 2.1.0`,
  `candidate_version 2.1.0`, `status ok`, `inference_mode remote-lan-only`,
  `state_authority single-process`. TLS proxy forwards to the single HTTP app;
  HTTP and HTTPS health have the same uptime/state.
- Database migrated on startup: integrity `ok`; 35 tables (9 original + 26
  additive; includes `memory_embeddings` and co-op tables). All original rows
  preserved: devices 17, messages 172, facts 5, settings_kv 5, conversations 14,
  reminders 0, enrollments 1. Existing `facts` columns are row-identical; the
  migration added nullable `expires_at`.
- Production config was changed only by adding the documented
  `providers.embeddings` block (enabled, remote-only
  `http://10.0.0.45:11434`, `nomic-embed-text:v1.5`), matching preview. Reindex
  embedded 177 memories; `GET /api/memory/recall?semantic=true` returned hybrid
  results. Existing admin token, providers, voice, STT, Bridge token, certs and
  approvals were unchanged.
- Settings/profiles/conversations/memory/scores/reminders/certificates/Bridge
  credentials preserved. Preview `:7476` remains active on 2.1.0 with its own
  config/data/certs.
- Homepage updated: FOXAI Homepage and Command Center both show Ultra v2.1.0 as
  primary, keep the v2.0.1 rollback card and the `:7476` preview card, and keep
  all unrelated cards (59 cards in Command Center). Product page updated to
  v2.1.0.

### Issue found and fixed during production verification

Initial production smoke found `/vendor/mediapipe/*` returned 404 because
`server/main.py` did not mount `web/vendor`. The fix adds
`app.mount("/vendor", StaticFiles(directory=str(WEB_DIR / "vendor")), name="vendor")`
and a regression assertion in `tests/test_phase_2_1_rc.py`. Production
`server/main.py` and `web/product/index.html` were updated and both production
units plus preview were restarted. All five MediaPipe assets now return HTTP 200
(size matches: VERSION 870 B, `vision_bundle.mjs` 168,229 B,
`hand_landmarker.task` 7,819,105 B, runtime JS 345,233 B, WASM 13,793,936 B) on
both `:7475` and `:7476`. This fix is part of the tagged v2.1.0 release commit.

### Post-deploy verification

- Health HTTP/HTTPS v2.1.0; `/api/model/status` selected `als-bryce-q4km`, host
  `Portable`, provider `llama_cpp`, state `ready`; providers ollama, llama_cpp,
  kayock_voice and stt all healthy on `10.0.0.45`; vision healthy.
- Live chat via production returned `PROD-OK` from Bryce on Portable.
- Live TTS returned a 90,156-byte RIFF/WAV; STT roundtrip transcribed
  "Hello Samwise, this is a release check."; live Compare Observations against
  the real Portable worker detected the added blue square in 32.97 s with
  `uncertain true`, `images_saved false`, `frame_retained false` and no image
  files in production data.
- `/api/companion/status`: version 2.1, 20 features, semantic recall enabled.
- Life endpoints (`notes`, `routines`, `flashcards`, `teach`, `continuity`,
  `timers`, `tasks`, `memory/proposals`, `memory/conflicts`, `briefing/v2`) all
  returned 200; handoff state available; all 10 arcade games served; offline PWA
  cache `kpc-shell-v2.1.0` with all 24 shell assets 200; MediaPipe vendor assets
  200.
- Samwise Bridge auth fail-closed: no token 401, wrong token 401, correct
  token 200.
- Synthetic smoke rows were removed; final production counts restored to
  devices 17, messages 172, facts 5, settings_kv 5, conversations 14, reminders
  0, enrollments 1, memory_embeddings 177, coop_rooms 0, notes 0; integrity
  `ok`.
- Automation after final edits: pytest **183 passed**; Node JS suites **7/7
  passed**; Android static checks **30/30**; Cardputer host mock tests **246
  passed** (compile-only, not flashed).
- No machine reboot, no hardware flash, no Station inference, no paid API calls.

### Final release commit and rollback

- Release commit/tag: recorded in the GitHub release `v2.1.0` and `git log`;
  branch `feature/v2.1` pushed with tag `v2.1.0`.
- Immediate rollback: `./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-20261222-081254`
  (restores v2.0.1 code, units and manifest; keeps post-deploy data). Restore
  original config from `data/config.yaml.bak-2.1.0-20261222-081356` or the
  backup copy to disable embeddings. Full disaster restore:
  `KPC_RESTORE_DATA=1 ./scripts/rollback_looi_ultra.sh ~/Kayock-Pocket-Companion/backups/looi-ultra-20261222-081254`.
- Remaining physical checks are listed in `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`
  (Android tablet/phone, Cardputer ADV flash/boot/audio/IMU/storage, real
  camera/screen/lighting/echo/wake tests).
