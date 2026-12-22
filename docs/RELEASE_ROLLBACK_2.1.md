# Release & rollback — Pocket Companion Ultra 2.1.0-rc1 release candidate

Status: **release candidate on `feature/v2.1` / preview `:7476` only.**
Production `:7475` / `:7474` stays on released v2.0.1. No production service
was restarted, no production data written, no hardware flashed, no paid calls.

## Candidate contents (continued from `v2.1.0-dev1` @ `3b7ecf89`)

- Feature branch: `feature/v2.1`, candidate tag `v2.1.0-rc1` (GitHub
  pre-release, not a production replacement).
- Backend: `server/companion.py` (co-op rooms, Vision Lab status, compare
  cancel endpoint, semantic endpoints), `server/memory.py` (two-stage FTS5
  re-ranking, optional remote embeddings), `server/vision.py`
  (`cancel_remote`), `server/main.py` (candidate version, embedding config on
  reload), `server/config.py` (embeddings defaults).
- Frontend: `web/js/gesture-landmark.js`, `web/js/voice-enhance.js`,
  `web/vendor/mediapipe/` (opt-in local MediaPipe assets), `web/js/life-tools.js`
  (Vision Lab, Co-op rooms, gesture/voice controls), `web/js/app.js`,
  `web/js/ultra.js`, `web/js/gesture-engine.js`, `web/js/voice.js`,
  `web/index.html`, `web/sw.js`.
- Android: `android/` + `docs/ANDROID_2.1.md` + `docs/ANDROID_BUILD_EVIDENCE.md`;
  RC1 APKs in `releases/android/`:
  - `pocket-companion-2.1.0-rc1-dev-signed.apk` (27,921 B, SHA-256
    `8d4c153d38aab1e2c0b41988e248e8285839ac9392d3ceaf18fd3f96afdd5c08`, v2
    signed with a development key generated outside the repo)
  - `pocket-companion-2.1.0-rc1-debug.apk` (30,853 B, SHA-256
    `815e75c9bc3b87ee6df4d54f498628e27d95f10987f7eb32d711b63d4dc832d3`)
  - Isolated toolchain outside repo: `/home/kayock/android-toolchain`.
- Cardputer firmware deliverable: `firmware/cardputer-adv/` mirror of
  `~/Projects/pocket-samwise-adv-fw` (source, headers, host simulator/tests,
  scripts, docs, binary, result records). Binary
  `artifacts/pocket-samwise-cardputer-adv.bin`, 1,221,824 bytes, SHA-256
  `4bda1b495bb887f8f2e57f48e37883fab4ef514a51fac08e96c30424a155537e`;
  host mock tests 246 passed; not flashed.
- Tests/scripts: `tests/test_phase_2_1_rc.py` (6 new tests; pytest total 183),
  `tests/js_gesture_landmark.test.js`, `tests/js_voice_enhance.test.js` (7 Node
  suites total), `scripts/benchmark_2_1.py`,
  `scripts/benchmark_semantic_2_1.py`, `scripts/soak_2_1.py`,
  `scripts/rehearse_migration_2_1.py`,
  `scripts/benchmark_gestures_2_1.mjs`, `scripts/benchmark_voice_2_1.mjs`.
- Docs: `docs/PHASE_2.1_RC_RESULTS.md`, `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`,
  `docs/GESTURES_2.1.md`, `docs/VOICE_2.1.md`, `docs/BENCHMARKS_2.1.md`,
  `docs/ATTRIBUTION.md`, `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md`,
  `docs/ANDROID_2.1.md`, `docs/ANDROID_BUILD_EVIDENCE.md`.

## Additive schema migration (RC additions)

On startup `mem.init_db()` adds (in addition to all dev1 tables):
- `memory_embeddings` (kind, ref_id, profile_id, content_hash, dim,
  vector_json, updated_at) and triggers that delete vectors when a fact or
  message is updated/deleted or a fact is deleted;
- co-op tables `coop_rooms`, `coop_members`, `coop_actions`.

All tables are additive; no existing table is dropped or renamed. The server
tolerates `memory_fts`/`memory_embeddings` absent and still offers the v2.0.1
fallback. Rolled-back v2.0.1 code ignores the new tables.

## Rehearsal evidence (2026-12-22, RC)

Command: `~/Kayock-Pocket-Companion/.venv/bin/python scripts/rehearse_migration_2_1.py`

- Source: read-only SQLite snapshot of `/home/kayock/Kayock-Pocket-Companion/data/companion.db`
- Before: 9 tables; all existing row counts unchanged after two migration runs
  (`all_existing_counts_unchanged: true`, `idempotent_second_run: true`).
- After: 26 new tables (including FTS5 shadow tables, `memory_embeddings`,
  `coop_rooms`, `coop_members`, `coop_actions`); `memory_fts` 177 rows; digest
  created; migrated fact recalled.
- Rollback: restoring the pre-migration copy returned the original 9 tables and
  identical counts (`rollback_tables: 9`, `rollback_counts_restored: true`);
  temp directory cleaned. Production was untouched.

## Preview service

Preview user unit: `kayock-pocket-companion-preview.service` (HTTPS `:7476`),
working directory this worktree, own data/config/TLS under
`~/.local/share/kayock-pocket-companion-preview/`.

- Preview config explicitly enables optional semantic embeddings against the
  remote Portable worker (`providers.embeddings.enabled: true`,
  `base_url: http://10.0.0.45:11434`, `model: nomic-embed-text:v1.5`). Backup of
  the prior preview config: `…/preview/data/config.yaml.bak-rc1`. Production
  config is untouched.
- Preview verification: `/api/health` shows `version 2.0.1`,
  `candidate_version 2.1.0-rc1`; `/api/companion/status` shows version `2.1`,
  20 features, `semantic_recall.enabled: true`; `/api/briefing`, recall, hybrid
  recall and compare work. Production `:7475` still reports `version 2.0.1`
  and no candidate fields.
- Preview smoke:

```bash
curl -sk https://127.0.0.1:7476/api/health
curl -sk https://127.0.0.1:7476/api/companion/status
curl -sk https://127.0.0.1:7476/api/briefing
curl -sk "https://127.0.0.1:7476/api/memory/recall?q=test&semantic=true"
```

## Promotion checklist (requires owner review; NOT done)

1. Review the branch diff, `docs/PHASE_2.1_RC_RESULTS.md` limitations and the
   combined `docs/PHYSICAL_TEST_CHECKLIST_2.1.md`; decide which physical items
   are blocking.
2. Re-run verification on the exact candidate commit: `pytest -q` (183), all 7
   Node suites, firmware mock tests (246), Android static/build checks, preview
   Playwright/UI check, benchmarks/soak, migration rehearsal.
3. Make a fresh consistent backup of production code + DB + config/certs; test
   migration on a disposable copy with
   `scripts/rehearse_migration_2_1.py --source <snapshot>`.
4. For production, leave embeddings disabled unless the owner opts in;
   if enabled, keep the remote-only LAN URL and never point at localhost/Station.
5. Deploy during a maintenance window, confirm health, model (`als-bryce-q4km`
   on Portable), voice/vision/Stop, Bridge, memory-off/profile isolation, and
   watch logs/CPU/RAM. Keep the v2.0.1 tag/backup and the pre-migration DB.
6. Only after acceptance: update production release metadata intentionally;
   do not overwrite v2.0.1 release/tag assets.

## Rollback (production or preview)

**Code rollback (data preserved):** restore the pre-deploy code snapshot/backup
using `scripts/rollback_looi_ultra.sh <backup-dir>`, or for preview check out a
previous commit in the worktree and restart only the preview unit. Production
must not be touched by candidate work.

**Data rollback:** restore the pre-migration SQLite snapshot (v2.0.1 code
ignores additive 2.1 tables, so code-only rollback also works). The rehearsal
proved the pre-migration snapshot restores the original 9 tables/counts.

**Config rollback (preview):** restore
`~/.local/share/kayock-pocket-companion-preview/data/config.yaml.bak-rc1` and
restart only the preview unit. For production, restoring the pre-deploy config
is enough to disable embeddings.

**Firmware rollback:** no hardware was flashed. If a device is ever flashed,
use `firmware/cardputer-adv/docs/STOCK-RESTORE.md`; keep the stock backup and
do not format microSD.

**Android rollback:** uninstall the dev-signed app or install the previous
v2.0.x build; no server data schema depends on the wrapper.

## What was not changed

- Production service units/processes (`:7474`, `:7475`), production config,
  production database, certificates, Windows Samwise Bridge, Portable model
  services, Station inference policy, paid services, unrelated projects,
  hardware, system time/network settings.
- No secrets/tokens/keystores/private memory/captured images were added to Git;
  preview secrets and dev keystores remain outside the repository.
