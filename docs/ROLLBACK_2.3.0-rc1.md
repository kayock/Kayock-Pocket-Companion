# Rollback — Pocket Companion 2.3.0-rc1 (preview candidate)

Date: 2026-12-23

## Production is unchanged

This release candidate was deployed **only to the preview service** on
`:7476`. Production `/home/kayock/Kayock-Pocket-Companion` on `:7475` / `:7474`
continues to run verified `v2.2.3`. Production config, env and cert hashes
were re-checked and are unchanged:

| Item | SHA-256 |
|---|---|
| `data/config.yaml` | `7f7039e1a229c403e5ffa306a16da110dafc5a9f368b564ec2f299a0ee67f45e` |
| `data/kpc-ultra.env` | `cfacc13872d58efbb82d7ce8d8cf288d7b660d2d4731906c036aaeaafd67a2e4` |
| `certs/server.crt` | `7aab3b0f64a0557ea1b36616200c8e2cc7dadaef2301c1a39f328164d0c2ad48` |
| `certs/server.key` | `1380f9d117e5abc3811f360ddf5526ea8cf2572992403e6b2cb555561a77f636` |

## Candidate workspace

- **Candidate worktree:** `/home/kayock/Kayock-Pocket-Companion-ultra`
- **Branch:** `feature/v2.2` (candidate commit/tag `v2.3.0-rc1`)
- **Preview service:** `kayock-pocket-companion-preview.service`
  (user systemd, uvicorn from the ultra worktree on `:7476`)
- **Preview data:** the candidate adds tables `life_prefs`, `life_state`,
  `recipes`, `recipe_favorites` to the candidate's `data/companion.db`. These
  are additive and do not alter existing memory tables.

## Stop or revert the preview

Stop the preview (production stays up):

```bash
systemctl --user stop kayock-pocket-companion-preview.service
```

Restart it on the candidate:

```bash
systemctl --user restart kayock-pocket-companion-preview.service
curl -sk https://127.0.0.1:7476/api/health
```

To revert the candidate worktree to verified `v2.2.3` (does not touch
production):

```bash
cd /home/kayock/Kayock-Pocket-Companion-ultra
git fetch --tags
git switch -C preview-rollback-v2.2.3 v2.2.3   # or: git checkout v2.2.3
systemctl --user restart kayock-pocket-companion-preview.service
curl -sk https://127.0.0.1:7476/api/health   # expect version 2.2.3
```

If you only want to remove the new Life Modes tables from the candidate
database, stop the preview first and remove those four tables with the SQLite
CLI; existing memory tables are untouched. Keep a backup of
`data/companion.db` before any manual SQL.

## Promote later / roll back production after promotion

Production promotion is a separate, explicit step and was **not** done for
this RC. If a later promotion is performed and must be rolled back, use the
v2.2.3 rollback procedure ([ROLLBACK_2.2.3.md](ROLLBACK_2.2.3.md)) with the
pre-promotion backup made at that time. Never overwrite production config,
env or certificates during rollback.

## Verify production stays intact

```bash
cd /home/kayock/Kayock-Pocket-Companion
sha256sum data/config.yaml data/kpc-ultra.env certs/server.crt certs/server.key
curl -sf -m 5 http://127.0.0.1:7474/api/health
curl -skf -m 5 https://127.0.0.1:7475/api/health
systemctl --user status kayock-pocket-companion.service kayock-pocket-companion-tls.service --no-pager
```

Expected: hashes match the table above; production health version is
`2.2.3`.
