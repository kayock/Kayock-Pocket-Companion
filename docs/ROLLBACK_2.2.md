# Pocket Companion 2.2.0 — Rollback and production cutover record

Date: 2026-12-22. Production Station was promoted from **2.1.0** to **2.2.0** after all release checks passed (194 Python tests, 7 JS suites, 31 Android static checks, 246 firmware mocks, 11/11 fresh-install rehearsal, 7/7 lifecycle rehearsal, real standalone/LAN/Docker model chats, visual setup checks, Android emulator checks, release archive checks).

## Production cutover record

- **Deploy command:** `cd /home/kayock/Kayock-Pocket-Companion-ultra && ./scripts/deploy_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion-ultra`
- **Pre-deploy backup (v2.1.0):** `/home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-103914`
  - Contains the replaced/added file manifest (`manifest.files`), copies of all pre-existing files (`server/`, `web/`, `deploy/`, `tests/`, `scripts/`, `docs/`, `run.py`, `run_tls.py`, `requirements.txt`, `config.example.yaml`), `git_head.txt`, pre-deploy user systemd units under `systemd-user/`, consistent SQLite snapshot `data/companion.db`, `data/config.yaml`, `data/*.env`, `certs/`, `manifest.sha256` and `config.sha256`.
- **Latest backup pointer:** `/home/kayock/Kayock-Pocket-Companion/.kpc-last-backup` points to the same backup path.
- **Previous retained backup:** `/home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-081254` (kept; not removed).
- **Interrupted-deploy marker:** `.deploy-inprogress` removed after verification.
- **Preview service:** `kayock-pocket-companion-preview.service` restarted on `:7476`, `/api/health` reports `2.2.0`, `inference_mode=remote-lan-only`.

### Preserved production baseline and post-promotion values

| Item | Before (v2.1.0) | After (v2.2.0) |
|---|---|---|
| `data/config.yaml` SHA-256 | `7f7039e1a229c403e5ffa306a16da110dafc5a9f368b564ec2f299a0ee67f45e` | unchanged (same hash) |
| `data/kpc-ultra.env` SHA-256 | `cfacc13872d58efbb82d7ce8d8cf288d7b660d2d4731906c036aaeaafd67a2e4` | unchanged (same hash) |
| `certs/server.crt` SHA-256 | `7aab3b0f64a0557ea1b36616200c8e2cc7dadaef2301c1a39f328164d0c2ad48` | unchanged (same hash) |
| `certs/server.key` SHA-256 | `1380f9d117e5abc3811f360ddf5526ea8cf2572992403e6b2cb555561a77f636` | unchanged (same hash) |
| `data/companion.db` | 35 tables; messages 175, facts 5, conversations 14, devices 17, enrollments 1 | same table count and row counts (additive schema; no user rows lost) |
| Provider URLs/policy | llama.cpp `http://10.0.0.45:11435` default `als-bryce-q4km`; Ollama `http://10.0.0.45:11434` default `qwen3.5:4b`; voice `https://10.0.0.45:8766`; STT `http://10.0.0.45:8780`; vision `portable_ssh` enabled; embeddings enabled `http://10.0.0.45:11434` `nomic-embed-text:v1.5`; Bridge `token_env=KPC_SAMWISE_BRIDGE_TOKEN`; no `deployment`/`setup` sections | unchanged in config; API reports effective `deployment.mode=lan`, `allow_local_inference=false`, `profile=legacy`, `inference_mode=remote-lan-only`, `setup_completed=true` |
| Health endpoints | HTTP 7474 / HTTPS 7475 `status=ok`, version `2.1.0` | both `status=ok`, version `2.2.0`, `remote-lan-only` |
| Services | `kayock-pocket-companion.service` and `-tls.service` active | both active after restart; preview active |

No model downloads, paid APIs, TLS bypasses, cert changes, config edits or production data edits were done during promotion.

## Rollback to v2.1.0 (code rollback, keeps post-deploy user data)

Use this if 2.2.0 shows a regression. Default rollback restores v2.1.0 code and removes files added by 2.2.0, while keeping current `data/`, `certs/`, env and user messages/settings. The additive 2.2 tables are ignored by v2.1.0.

```bash
cd /home/kayock/Kayock-Pocket-Companion-ultra
KPC_ROOT=/home/kayock/Kayock-Pocket-Companion \
  ./scripts/rollback_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-103914
```

The script restores pre-deploy unit files and restarts both production services, then prints HTTP/HTTPS health. Expected version after rollback: `2.1.0`, `inference_mode=remote-lan-only`.

## Full disaster restore (only if post-deploy data loss is accepted)

```bash
cd /home/kayock/Kayock-Pocket-Companion-ultra
KPC_ROOT=/home/kayock/Kayock-Pocket-Companion KPC_RESTORE_DATA=1 \
  ./scripts/rollback_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-103914
```

`KPC_RESTORE_DATA=1` restores the consistent SQLite snapshot, `data/config.yaml`, `data/*.env` and `certs/` from the backup. Messages/reminders/settings created after promotion would be lost; use only for disaster recovery.

## Rollback verified in rehearsal

The rollback path was rehearsed before promotion in a disposable tree (`scripts/rehearse_lifecycle_2_2.py`, 7/7 scenarios passed):

- v2.1.0 tree from tag `v2.1.0` with lab-like config, certs, env file and memory fact upgraded to 2.2.0 preserved remote-only policy, Bryce default, voice/STT/vision, Bridge `token_env`, and bit-identical config/certs/env/DB plus memory fact.
- Rollback to v2.1.0 restored the v2.1.0 code, removed files added by 2.2.0, and kept config/certs/env/DB/fact unchanged.
- The production rollback command itself was **not executed** after promotion because all checks passed; the backup above is retained for recovery.

## Config-only recovery

Setup saves create timestamped backups next to the live config: `data/config.yaml.setup-<YYYYMMDD-HHMMSS>`. To undo only a Setup wizard change without rolling back code:

```bash
cp -a data/config.yaml data/config.yaml.before-restore
cp -a data/config.yaml.setup-<stamp> data/config.yaml
systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
```

Production was not modified by Setup during this release; its config hash is unchanged from v2.1.0.

## Release and rollback artifacts

- Source archive and APKs plus checksums: `releases/SHA256SUMS-2.2.0.txt`, GitHub release/tag `v2.2.0`.
- Release notes: [RELEASE_NOTES_2.2.0.md](RELEASE_NOTES_2.2.0.md) · Verification: [VERIFICATION_2.2.md](VERIFICATION_2.2.md).
- Pre-2.2 rollback documentation retained for history: `docs/RELEASE_ROLLBACK_2.1.md`.
