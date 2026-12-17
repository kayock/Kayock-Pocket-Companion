# Install, backup, upgrade, uninstall

## Install

```bash
cd ~/Kayock-Pocket-Companion
chmod +x deploy/install.sh deploy/uninstall.sh tests/acceptance.sh scripts/*.sh
./deploy/install.sh
```

Creates user systemd units:

- `kayock-pocket-companion.service` → HTTP `:7474`
- `kayock-pocket-companion-tls.service` → HTTPS `:7475`

Linger is already enabled for user `kayock` on Station, so services survive logout.

Homepage card is inserted into `/opt/foxai-services/homepage/config/services.yaml` when writable.

## Backup

```bash
# Config + memory DB (exclude TLS private key from offsite copies if desired)
tar -czf ~/backups/kpc-$(date +%Y%m%d).tar.gz \
  -C ~/Kayock-Pocket-Companion data config.example.yaml
```

## Upgrade

```bash
cd ~/Kayock-Pocket-Companion
git pull   # or extract a release tarball over the tree
.venv/bin/pip install -r requirements.txt
systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
./tests/acceptance.sh
```

`data/config.yaml` and `data/companion.db` are preserved across upgrades.

## Uninstall

```bash
./deploy/uninstall.sh
# optional: rm -rf ~/Kayock-Pocket-Companion
# optional: remove homepage YAML entry "Kayock Pocket Companion"
```

## Release package

```bash
./scripts/make_release.sh 1.0.0
# → releases/Kayock-Pocket-Companion-v1.0.0.tar.gz (+ .sha256)
```

TLS private keys and runtime databases are excluded from the tarball.
