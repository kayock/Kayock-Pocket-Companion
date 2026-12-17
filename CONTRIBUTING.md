# Contributing

Thanks for helping improve Kayock Pocket Companion.

## Ground rules

- Preserve the v1.1.9 stable paths unless a change is covered by tests + physical acceptance.
- Do not commit `data/config.yaml`, `data/*.db`, `certs/*.key`, tokens, or private LAN inventories.
- Prefer placeholders like `<STATION_LAN>` in docs.
- Keep iOS PCM/WAV and Windows MediaRecorder pathways distinct.

## Dev setup

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp -n config.example.yaml data/config.yaml
.venv/bin/python -m pytest -q
.venv/bin/python run.py
```

## Pull requests

- Describe the user-visible change and test plan (include iPhone HTTPS when touching capture/STT).
- Add or update automated tests under `tests/`.
- Update `CHANGELOG.md` for user-facing changes.

## Code of conduct

Be respectful. This project serves a family LAN lab — clarity and privacy matter.
