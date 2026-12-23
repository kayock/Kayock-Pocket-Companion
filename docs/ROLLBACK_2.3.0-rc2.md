# Rollback — Pocket Companion 2.3.0-rc2 (preview candidate)

RC2 is deployed only to the isolated preview service on `:7476`. Production
`/home/kayock/Kayock-Pocket-Companion` on `:7475` remains on verified v2.2.3
and was not modified.

## Candidate coordinates
- Workspace: `/home/kayock/Kayock-Pocket-Companion-ultra`
- Branch: `feature/v2.2`; RC2 commit/tag: `v2.3.0-rc2` (built from published
  `v2.3.0-rc1` / `d27a5cc`).
- Preview service: `kayock-pocket-companion-preview` (`https://<station>:7476/`).

## Quick rollback to RC1 (preview only)
1. In the Ultra worktree:
   ```bash
   git fetch --tags
   git checkout v2.3.0-rc1
   ```
   (or `git checkout <rc2-commit> && git revert --no-edit <rc2-commit>` if you
   want to stay on the branch).
2. Restart preview:
   ```bash
   systemctl --user restart kayock-pocket-companion-preview
   ```
3. Confirm `https://127.0.0.1:7476/api/health` reports `2.3.0-rc1` and
   `inference_mode: remote-lan-only`.
4. Optional cleanup of RC2-only SQLite room records: back up data first, then
   delete only the `awareness_rooms` table/records (RC1 code never reads it).
   No camera frames were ever stored, so there is nothing else to purge.

## Return to branch tip
```bash
git checkout feature/v2.2
systemctl --user restart kayock-pocket-companion-preview
```
Verify `/api/health` reports `2.3.0-rc2`.

## Production
- No production rollback is needed for RC2 work. If production itself must be
  rolled back, follow the existing production rollback procedure in
  `docs/DEPLOY_ROLLBACK_2.0.0.md` / `docs/ROLLBACK_2.2.3.md`; do not touch the
  production worktree as part of RC2 preview work.

## Data and privacy notes
- RC2 adds SQLite table `awareness_rooms` in the preview data directory for
  numeric room signatures, names and tags only. No images, raw frames or audio
  are stored.
- Browser localStorage may contain `awarenessEnabled`, `awarenessDeep`,
  `awarenessSpeech` and normal Life Modes prefs/state; clearing site data
  resets them.
- Service worker shell cache changes from `kpc-shell-v2.3.0-rc2` back to
  `kpc-shell-v2.3.0-rc1` automatically after rollback; the SW migration path
  already tested in `tests/test_service_worker_migration_223.py`.
