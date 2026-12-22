# Pocket Companion 2.2.1 — Rollback and production cutover record

Date: 2026-12-22. Production Station was promoted from **2.2.0** to **2.2.1**
after all targeted release checks passed (77 Python targeted tests including
`test_sound_library_221.py`; `js_sound_library.test.js` and
`js_companion_2_1.test.js`; preview Playwright checks for greeting giggle,
voice variants, reload behavior, speech-overlap guard, cooldown, mute, startup
chirp, volume save, Settings audition gallery and zero microphone calls).

## Production cutover record

- **Deploy command:** `cd /home/kayock/Kayock-Pocket-Companion-ultra && ./scripts/deploy_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion-ultra`
- **Pre-deploy backup (v2.2.0):** `/home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-122001`
  - Contains the replaced/added file manifest (`manifest.files`), copies of all pre-existing files (`server/`, `web/`, `deploy/`, `tests/`, `scripts/`, `docs/`, `run.py`, `run_tls.py`, `requirements.txt`, `config.example.yaml`), `git_head.txt`, pre-deploy user systemd units under `systemd-user/`, consistent SQLite snapshot `data/companion.db`, `data/config.yaml`, `data/*.env`, `certs/`, `manifest.sha256` and `config.sha256`.
- **Latest backup pointer:** `/home/kayock/Kayock-Pocket-Companion/.kpc-last-backup` points to the same backup path.
- **Previous retained backups:** earlier `looi-ultra-*` backups are kept unchanged.
- **Interrupted-deploy marker:** `.deploy-inprogress` removed after verification.
- **Preview service:** `kayock-pocket-companion-preview.service` restarted on `:7476`, `/api/health` reports `2.2.1`, `inference_mode=remote-lan-only`.

### Preserved production baseline and post-promotion values

| Item | Before (v2.2.0) | After (v2.2.1) |
|---|---|---|
| `data/config.yaml` SHA-256 | `7f7039e1a229c403e5ffa306a16da110dafc5a9f368b564ec2f299a0ee67f45e` | unchanged (same hash) |
| `data/kpc-ultra.env` SHA-256 | `cfacc13872d58efbb82d7ce8d8cf288d7b660d2d4731906c036aaeaafd67a2e4` | unchanged (same hash) |
| `certs/server.crt` SHA-256 | `7aab3b0f64a0557ea1b36616200c8e2cc7dadaef2301c1a39f328164d0c2ad48` | unchanged (same hash) |
| `certs/server.key` SHA-256 | `1380f9d117e5abc3811f360ddf5526ea8cf2572992403e6b2cb555561a77f636` | unchanged (same hash) |
| Health endpoints | HTTP 7474 / HTTPS 7475 `status=ok`, version `2.2.0` | both `status=ok`, version `2.2.1`, `inference_mode=remote-lan-only` |
| Services | `kayock-pocket-companion.service`, `kayock-pocket-companion-tls.service`, `kayock-pocket-companion-preview.service` active | all active after restart |

### Post-deploy verification

- Production `web/js/sound-library.js`, `web/js/app.js`, `web/js/voice.js`, `web/settings.html`, `web/index.html`, `web/sw.js`, `web/css/app.css`, `server/__init__.py`, bundled sound assets and credits match the source worktree (`cmp` passed).
- `http://127.0.0.1:7474/js/sound-library.js` and `/assets/sounds/giggle_cute.mp3` return HTTP 200 with the bundled size.
- `https://127.0.0.1:7475/settings` returns HTTP 200 and `/api/health` reports 2.2.1.
- Production config, env and TLS certificate/key hashes are unchanged.

## Rollback to v2.2.0

```bash
cd /home/kayock/Kayock-Pocket-Companion-ultra
./scripts/rollback_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-122001
```

Then verify:

```bash
curl -sf -m 5 http://127.0.0.1:7474/api/health
curl -skf -m 5 https://127.0.0.1:7475/api/health
systemctl --user status kayock-pocket-companion.service kayock-pocket-companion-tls.service --no-pager
```

Data/config/certs/env are preserved by the rollback script. The v2.2.1 sound
files added by this deploy are removed if they did not exist in v2.2.0; the
production data directory is not modified.
