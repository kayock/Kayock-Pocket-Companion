# Rollback — Pocket Companion 2.2.3

Date: 2026-12-22

## Deploy summary

- **Source worktree:** `/home/kayock/Kayock-Pocket-Companion-ultra`
- **Production tree:** `/home/kayock/Kayock-Pocket-Companion`
- **Deploy command:** `cd /home/kayock/Kayock-Pocket-Companion-ultra && ./scripts/deploy_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion-ultra`
- **Pre-deploy backup (v2.2.2):** `/home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-125832`
  - Contains replaced/added file manifest, pre-existing file copies, `git_head.txt`, pre-deploy user systemd units, consistent SQLite snapshot `data/companion.db`, `data/config.yaml`, `data/*.env`, `certs/`, `manifest.sha256` and `config.sha256`.
- **Latest backup pointer:** `/home/kayock/Kayock-Pocket-Companion/.kpc-last-backup` points to the same backup path.
- **Interrupted-deploy marker:** `.deploy-inprogress` removed after verification.
- **Preview service:** `kayock-pocket-companion-preview.service` restarted on `:7476`, `/api/health` reports `2.2.3`.

### Preserved production baseline

| Item | Before (v2.2.2) | After (v2.2.3) |
|---|---|---|
| `data/config.yaml` SHA-256 | `7f7039e1a229c403e5ffa306a16da110dafc5a9f368b564ec2f299a0ee67f45e` | unchanged (same hash) |
| `data/kpc-ultra.env` SHA-256 | `cfacc13872d58efbb82d7ce8d8cf288d7b660d2d4731906c036aaeaafd67a2e4` | unchanged (same hash) |
| `certs/server.crt` SHA-256 | `7aab3b0f64a0557ea1b36616200c8e2cc7dadaef2301c1a39f328164d0c2ad48` | unchanged (same hash) |
| `certs/server.key` SHA-256 | `1380f9d117e5abc3811f360ddf5526ea8cf2572992403e6b2cb555561a77f636` | unchanged (same hash) |
| Health endpoints | HTTP 7474 / HTTPS 7475 `status=ok`, version `2.2.2` | both `status=ok`, version `2.2.3`, `inference_mode=remote-lan-only` |
| Services | `kayock-pocket-companion.service`, `kayock-pocket-companion-tls.service`, `kayock-pocket-companion-preview.service` active | all active after restart |

### Post-deploy verification

- Production `web/sw.js`, `web/index.html`, `web/js/app.js`, `web/js/sound-library.js`, `web/js/life-tools.js`, `web/js/ultra.js`, `web/settings.html`, `web/setup.html`, `web/product/index.html` and `server/__init__.py` match the source worktree (`cmp` passed).
- `/api/health` over HTTP 7474 and HTTPS 7475 reports 2.2.3; all three services active.
- Fresh Firefox profile with Father Fox LAN CA trusted: production HTTPS loads v2.2.3 styled face, chat controls, Settings v2.2.3 and nine-card sound gallery; default palette `expressive_robot`; active worker `sw.js?v=2.2.3`, cache `kpc-shell-v2.2.3`.
- Existing old v1.4.1 Firefox session copy with stale certificate override: after importing Father Fox LAN CA, old worker fetches the current page, new v2.2.3 worker activates, `kpc-shell-v1.4.1` is replaced and saved settings (`voice: fenrir`, expressive palette) are preserved without clearing cache.
- Production Chromium fresh context: route-mocked `/api/chat` SSE reply rendered with Portable source tag; `/api/speak` WAV requested; Settings palette selector and nine sound cards present; no page errors or bad responses.
- Production config, env and TLS certificate/key hashes are unchanged.
- Station Firefox default profile `cert9.db` was backed up as `cert9.db.bak-20261222-1305`, `key4.db.bak-20261222-1305`, `cert_override.txt.bak-20261222-1305`, and `Father Fox LAN CA` was imported into the live profile trust store.

## Rollback to v2.2.2

```bash
cd /home/kayock/Kayock-Pocket-Companion-ultra
./scripts/rollback_looi_ultra.sh /home/kayock/Kayock-Pocket-Companion/backups/looi-ultra-20261222-125832
```

Then verify:

```bash
curl -sf -m 5 http://127.0.0.1:7474/api/health
curl -skf -m 5 https://127.0.0.1:7475/api/health
systemctl --user status kayock-pocket-companion.service kayock-pocket-companion-tls.service --no-pager
```

Data/config/certs/env are preserved by the rollback script. User settings stay
in browser storage.
