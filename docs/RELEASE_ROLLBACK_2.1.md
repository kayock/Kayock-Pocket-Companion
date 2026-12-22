# Release & rollback — Pocket Companion Ultra 2.1.0-dev1 candidate

Status: **development candidate on `feature/v2.1` / preview `:7476` only.**
Production `:7475` / `:7474` stays on released v2.0.1. No production service
was restarted, no production data written, no hardware flashed, no paid calls.

## Candidate contents

- Feature branch: `feature/v2.1` (pushed with candidate tag `v2.1.0-dev1` as a
  clearly labelled GitHub pre-release, not a production replacement).
- New backend: `server/companion.py`; additive changes in `server/memory.py`,
  `server/main.py`, `server/vision.py`, `server/personality.py`.
- New frontend: `web/js/emotion-engine.js`, `web/js/life-tools.js`,
  `web/css/life-tools.css`; additions in existing JS/HTML/CSS/SW files.
- Android project: `android/` + `docs/ANDROID_2.1.md` (no APK; static checks
  30/30).
- Cardputer firmware deliverable: `firmware/cardputer-adv/` copied from the
  working project (source, headers, simulator/tests, scripts, docs, compiled
  binary, result records). Source of truth remains
  `~/Projects/pocket-samwise-adv-fw/`.
- Tests/scripts: `tests/test_companion_210.py`,
  `tests/js_companion_2_1.test.js`, `scripts/benchmark_2_1.py`,
  `scripts/soak_2_1.py`, `scripts/rehearse_migration_2_1.py`.
- Docs: `docs/PHASE_2.1_RESULTS.md`, `docs/BENCHMARKS_2.1.md`,
  `docs/MEDIA_AND_AUDIO_EVALUATION.md`, `docs/ATTRIBUTION.md`,
  `docs/ANDROID_2.1.md`, and this document.

## Additive schema migration

On startup `mem.init_db()` adds:
- `memory_fts` (FTS5) + sync triggers + backfill from existing facts/messages;
- `facts.expires_at` column when missing (via `ALTER TABLE` guarded by column
  introspection);
- `conversation_digests`, `memory_proposals`, `memory_conflicts`,
  `continuity_items`, `teachable_skills`, `teachable_skill_versions`,
  `routines`, `routine_runs`, `timers`, `task_progress`, `notes`,
  `flashcards`, `flashcard_log`, `handoff_codes`, `device_presence`,
  `bridge_receipts`.

All new tables are additive; no existing table is dropped or renamed. The
server tolerates `memory_fts` absent (bounded LIKE fallback). The rolled-back
v2.0.1 code ignores the new tables.

## Rehearsal evidence (2026-12-22)

Command:

```bash
cd ~/Kayock-Pocket-Companion-ultra
~/Kayock-Pocket-Companion/.venv/bin/python scripts/rehearse_migration_2_1.py
```

What it does: copies production DB read-only via SQLite backup API into a temp
directory, records all existing table counts, runs `mem.init_db()` +
`comp._conn()` twice (idempotency), checks FTS rows, digest and recall on the
migrated copy, then overwrites the migrated file with the pre-migration backup
and verifies the original schema/counts are restored. `--source <db>` can pick
another snapshot; a synthetic v2.0.1 DB is used if the source is absent.

Observed result (`exit 0`):

- Source: read-only snapshot of `/home/kayock/Kayock-Pocket-Companion/data/companion.db`
- Before: 9 tables; counts preserved 1:1 after both migration runs:
  `conversations 14`, `messages 172`, `facts 5`, `devices 17`,
  `settings_kv 5`, `enrollments 1`, `reminders 0`, `cable_notes 0`,
  `game_sessions 0`.
- After: 31 tables (22 new, including 5 FTS5 shadow tables); `memory_fts`
  populated with 177 rows; second run idempotent (`true`).
- Digest created on the newest existing conversation; migrated fact recalled.
- Rollback: restoring the backup returned 9 tables with identical counts
  (`rollback_counts_restored: true`); temp dir cleaned; production DB untouched.

## Preview service (already running candidate)

Preview user unit: `kayock-pocket-companion-preview.service` (HTTPS `:7476`),
working directory this worktree, start script uses
`~/.local/share/kayock-pocket-companion-preview/secrets/preview.env` and its
own TLS cert. It was restarted once during the overnight session (preview only)
and verified with `curl -sk https://127.0.0.1:7476/api/health`:
`status: ok`, `version: 2.0.1`, `candidate_version: 2.1.0-dev1`;
`/api/companion/status` shows version `2.1` and 15 features.
Production `:7475` still reports `version: 2.0.1` with no candidate fields.

Preview smoke commands:

```bash
curl -sk https://127.0.0.1:7476/api/health
curl -sk https://127.0.0.1:7476/api/companion/status
curl -sk https://127.0.0.1:7476/api/briefing
curl -sk "https://127.0.0.1:7476/api/memory/recall?q=test"
```

## Promotion checklist (requires owner review; NOT done overnight)

1. Review branch diff and `docs/PHASE_2.1_RESULTS.md` limitations; confirm
   physical checks needed before any production claim.
2. Re-run full verification:
   `pytest -q` (177), Node suites, firmware mock tests (176), Android static
   checks, preview Playwright check.
3. Make a fresh consistent backup of production code + DB + config/certs using
   the existing `deploy_looi_ultra.sh` backup mechanism (or `scripts/` backup
   standard); test migration on a disposable copy with
   `scripts/rehearse_migration_2_1.py --source <snapshot>`.
4. Deploy during a maintenance window, confirm health `candidate_version` and
   production smoke (voice/vision/Stop/Bridge/memory-off/profile isolation), and
   watch logs/CPU/RAM. Keep production v2.0.1 tag/backup ready.
5. Only after acceptance: update release metadata and production version
   intentionally; do not overwrite v2.0.1 release/tag assets.

## Rollback (production or preview)

**Code rollback (data preserved):** restore the pre-deploy code snapshot/backup
using the existing `scripts/rollback_looi_ultra.sh <backup-dir>` flow (or for
preview, `git checkout 0ed27536bda48e604b1c85221281dcb52a17924c` in the
worktree and restart only the preview unit). Production process must not be
touched by the 2.1 candidate session.

**Data rollback:** if a full data restore is needed, stop the service, restore
the pre-migration SQLite snapshot (the v2.0.1 code ignores additive 2.1 tables,
so code-only rollback also works without removing them). Verify health version
`2.0.1` and existing row counts. The rehearsal above proved the pre-migration
snapshot restores cleanly.

**Firmware rollback:** no hardware was flashed. If a device is ever flashed,
use `firmware/cardputer-adv/docs/STOCK-RESTORE.md`; keep the original stock
backup and do not format microSD.

**Preview rollback to v2.0.1:**

```bash
systemctl --user restart kayock-pocket-companion-preview.service
# or stop/inspect only the preview unit; never restart production during 2.1 work
```

## What was not changed

- Production service units/processes (`:7474`, `:7475`), production config,
  production database, certificates, Windows Samwise Bridge, Portable model
  services, Station inference policy, paid services, unrelated lab/Comic Reader
  files, hardware, system time/network settings.
- No secrets/tokens/private memory/captured images were added to Git; preview
  secrets stay in `~/.local/share/kayock-pocket-companion-preview/secrets/`
  outside the repository.
