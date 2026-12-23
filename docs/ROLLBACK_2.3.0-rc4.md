# Rollback — Pocket Companion 2.3.0-rc4 (preview candidate)

RC4 is deployed only to the isolated preview service on `:7476`. Production
`/home/kayock/Kayock-Pocket-Companion` on `:7475` remains on verified v2.2.3
and was not modified.

## Candidate coordinates
- Workspace: `/home/kayock/Kayock-Pocket-Companion-ultra`
- Branch: `feature/v2.2`
- RC4 tag: `v2.3.0-rc4`; built from `v2.3.0-rc3` (`495d12c`).
- Preview service: `kayock-pocket-companion-preview` (`https://<station>:7476/`).

## Quick rollback to RC3 (preview only)
1. In the Ultra worktree:
   ```bash
   git fetch --tags
   git checkout v2.3.0-rc3
   ```
   Or stay on the branch and revert the RC4 commit:
   ```bash
   git checkout feature/v2.2
   git revert --no-edit v2.3.0-rc4
   ```
2. Restart preview:
   ```bash
   systemctl --user restart kayock-pocket-companion-preview
   ```
3. Confirm `https://127.0.0.1:7476/api/health` reports `2.3.0-rc3` and
   `inference_mode: remote-lan-only`.

## Return to branch tip
```bash
git checkout feature/v2.2
systemctl --user restart kayock-pocket-companion-preview
```
Verify `/api/health` reports `2.3.0-rc4`.

## Data and compatibility
- No data purge is needed. RC4 adds no SQLite tables or required columns.
- Recipe scans still save through the existing recipes table. Multi-page
  drafts and saved recipes remain readable by RC3.
- RC4 adds per-device check-in state in server KV key `checkin:<device>` and
  client keys `kpc.checkin.v2.<device>`. RC3 ignores these keys. Check-in
  settings `spontaneousMinutes`, `spontaneousEnabled`, `quietHoursStart` and
  `quietHoursEnd` are existing settings keys and stay valid.
- `/pocket-ca.crt` and `/favicon.ico` are additive routes. A rollback removes
  them from the server but does not change the installed public LAN CA on the
  Lenovo tablet. The certificate stays trusted; no TLS bypass was used.
- Service worker cache changes from `kpc-shell-v2.3.0-rc4` back to
  `kpc-shell-v2.3.0-rc3` on rollback. Existing service-worker migration tests
  cover old-worker recovery; reload once if the controller is still the
  newer worker.

## Production
- No production rollback is needed for RC4 work. Production stays on v2.2.3.
  If production itself must be rolled back, follow
  `docs/DEPLOY_ROLLBACK_2.0.0.md` / `docs/ROLLBACK_2.2.3.md`. Do not touch the
  production worktree as part of RC4 preview work.

## Privacy and policy notes
- No cloud upload, no frame/audio storage, and no inference model load on
  Station. Recipe scan uploads are processed on request by the LAN Portable
  worker and are not retained.
- The Lenovo tablet was returned to its calm Pocket screen with the temporary
  lock PIN removed and screen lock restored to Swipe. No root, wipe or flash
  was done.
