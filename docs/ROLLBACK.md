# Rollback — v1.1.9

## Prefer release tarball

```bash
cd ~
# Inspect checksum first
sha256sum -c Kayock-Pocket-Companion/releases/Kayock-Pocket-Companion-v1.1.9.sha256

# Extract beside current tree
tar -tzf Kayock-Pocket-Companion/releases/Kayock-Pocket-Companion-v1.1.9.tar.gz | head
# Full restore (preserves data/ by copying config+db aside first)
cp -a Kayock-Pocket-Companion/data /tmp/kpc-data-bak
systemctl --user stop kayock-pocket-companion.service kayock-pocket-companion-tls.service
tar -xzf Kayock-Pocket-Companion/releases/Kayock-Pocket-Companion-v1.1.9.tar.gz
cp -a /tmp/kpc-data-bak/. Kayock-Pocket-Companion/data/
cd Kayock-Pocket-Companion
./deploy/install.sh   # or restart units only if venv intact
systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
curl -s http://127.0.0.1:7474/api/health
curl -sk https://127.0.0.1:7475/api/health
```

## Station full-tree backup

On the Station that froze 1.1.9, full backups live under:

`~/Kayock-Pocket-Companion/backups/Kayock-Pocket-Companion-STABLE-v1.1.9-full-*.tar.gz`

Restore similarly: stop services → extract → restore `data/` → restart.

## Git tag

```bash
git fetch --tags
git checkout v1.1.9
```

## Do not

- Replace `data/companion.db` unless intentionally wiping memory
- Commit `certs/*.key` or production `data/config.yaml`
- Roll back only HTTPS or only HTTP — keep versions matched
