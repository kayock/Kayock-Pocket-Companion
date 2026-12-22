# Pocket Companion 2.2 candidate — preview rollout and rollback

## Scope

This 2.2.0-rc1 development candidate is deployed only to the isolated preview service on `https://<preview-host>:7476/` (`kayock-pocket-companion-preview.service`, working directory `/home/kayock/Kayock-Pocket-Companion-ultra`). Production `https://<station>:7475/` (`kayock-pocket-companion.service` + `kayock-pocket-companion-tls.service`) remains on **v2.1.0** (`c9e5379`) and is not modified.

## Preview rollout record

1. Commit 2.2.0-rc1 on branch `feature/v2.2`, push to `origin/feature/v2.2`.
2. Preview uses the worktree `/home/kayock/Kayock-Pocket-Companion-ultra` and its own `data/config.yaml`; no production data or certs are touched.
3. Restart preview only:
   ```bash
   systemctl --user restart kayock-pocket-companion-preview.service
   ```
4. Verify preview:
   ```bash
   curl -sk https://<preview-host>:7476/api/health
   curl -sk https://<preview-host>:7476/api/setup/status
   ```
   Expected: version `2.2.0-rc1`; existing lab configuration detected and preserved; remote-only policy kept for the lab config.
5. Verify production unchanged:
   ```bash
   curl -sk https://<station>:7475/api/health
   ```
   Expected version `2.1.0`.

## Config backups

- Setup wizard saves create `data/config.yaml.setup-<timestamp>` before replacing the config.
- Admin config saves create `data/config.yaml.save-<timestamp>`.
- Other manual `save_config` calls use the same atomic write and backup mechanism.

## Rollback preview to v2.1.0

The preview worktree currently holds the 2.2 candidate. If the candidate must be withdrawn:

```bash
cd /home/kayock/Kayock-Pocket-Companion-ultra
git checkout v2.1.0
systemctl --user restart kayock-pocket-companion-preview.service
curl -sk https://<preview-host>:7476/api/health   # expect 2.1.0
```

Config files are backward-compatible: v2.1.0 ignores the added `deployment`/`setup` sections. To also restore the pre-2.2 preview config backup (if Setup was used on preview):

```bash
# pick the newest backup and copy it back after accepting the config change
ls -t data/config.yaml.* | head
cp data/config.yaml.setup-<timestamp> data/config.yaml
```

Data (`data/companion.db`) is untouched by code rollback; 2.1 ignores additive 2.2 fields (there are no destructive DB migrations in 2.2).

## Roll back production (only if needed; production is still v2.1.0)

Production rollback to the pre-2.1 backup is already documented in [RELEASE_ROLLBACK_2.1.md](RELEASE_ROLLBACK_2.1.md). This candidate did not change production.

## Promotion gate before any v2.2 production promotion

- Owner acceptance of the preview candidate.
- All automated suites pass (`pytest`, JS, Android static, firmware mock).
- Fresh-install rehearsal passes and migration/rollback rehearsal is repeated on a fresh snapshot.
- Physical Android/Cardputer checks are completed or explicitly accepted as not done.
- Pre-promotion backup exists; rollback path verified.
- Only then replace production code, keeping existing config/data/certs and writing a cutover record.
