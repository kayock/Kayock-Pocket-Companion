# Rollback — Pocket Companion 2.3.0-rc3 (preview candidate)

RC3 is deployed only to the isolated preview service on `:7476`. Production
`/home/kayock/Kayock-Pocket-Companion` on `:7475` remains on verified v2.2.3
and was not modified.

## Candidate coordinates
- Workspace: `/home/kayock/Kayock-Pocket-Companion-ultra`
- Branch: `feature/v2.2`; RC3 commit/tag: `v2.3.0-rc3` (built from published
  `v2.3.0-rc2` / `ddd8631`).
- Preview service: `kayock-pocket-companion-preview` (`https://<station>:7476/`).

## Quick rollback to RC2 (preview only)
1. In the Ultra worktree:
   ```bash
   git fetch --tags
   git checkout v2.3.0-rc2
   ```
   (or `git checkout feature/v2.2 && git revert --no-edit <rc3-commit>` if you
   want to stay on the branch).
2. Restart preview:
   ```bash
   systemctl --user restart kayock-pocket-companion-preview
   ```
3. Confirm `https://127.0.0.1:7476/api/health` reports `2.3.0-rc2` and
   `inference_mode: remote-lan-only`.
4. No data purge is needed. RC3 adds no SQLite tables or required columns.
   Recipe scans saved by a user use the existing `recipes` table; recipes
   created in RC3 remain readable by RC2. RC3 browser localStorage may contain
   `autoHideControls`, `autoHideSeconds`, `quietMode`, `meetingMode`,
   `callHint`, Mid-World personality and orb face preferences; RC2 ignores
   the new keys and keeps existing data.

## Return to branch tip
```bash
git checkout feature/v2.2
systemctl --user restart kayock-pocket-companion-preview
```
Verify `/api/health` reports `2.3.0-rc3`.

## Production
- No production rollback is needed for RC3 work. Production stays on v2.2.3.
  If production itself must be rolled back, follow the existing procedure in
  `docs/DEPLOY_ROLLBACK_2.0.0.md` / `docs/ROLLBACK_2.2.3.md`. Do not touch the
  production worktree as part of RC3 preview work.

## Data and privacy notes
- RC3 adds no new database tables, no cloud upload and no frame/audio storage.
  Recipe-card photos and PDFs are processed on request only; the scan endpoint
  returns a draft and retains no uploaded image or PDF.
- The optional local call hint uses microphone loudness only in the browser;
  it stores no audio, words or call content.
- Service worker shell cache changes from `kpc-shell-v2.3.0-rc3` back to
  `kpc-shell-v2.3.0-rc2` automatically after rollback; the existing SW
  migration test covers old-worker recovery.
