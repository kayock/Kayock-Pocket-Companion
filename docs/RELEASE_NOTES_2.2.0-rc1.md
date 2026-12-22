# Pocket Companion 2.2.0-rc1 — Easy Install Edition (development candidate)

Date: 2026-12-22 · Baseline: published v2.1.0 (`c9e537972f50bff9480698f70b77503f4b7274fe`)

This is a 2.2 **development candidate** for the isolated preview (`:7476`). Production `https://<station>:7475/` remains on v2.1.0 until the candidate is accepted.

## Highlights

### 1. First-run guided setup and portability
- New `/setup` wizard and status dashboard (responsive, accessible labels, 44 px controls).
- Choose **Single computer** (local inference allowed) or **Distributed LAN** (remote-only; localhost blocked).
- Hardware detection (CPU, RAM, NVIDIA/AMD/Intel GPU) with practical model-size recommendations.
- Discovers Ollama and OpenAI-compatible llama.cpp services from configured endpoints, env (`KPC_DISCOVERY_ENDPOINTS`) and common local ports; shows real model catalogs; select an existing model; connection test.
- Generic defaults and `config.portable.example.yaml` / `config.example.yaml` contain no lab IPs, Bryce, voices, Bridge secrets or lab paths. Lab policy is preserved in `config.lab.example.yaml` and existing configs.
- Explicit setup saves write a timestamped config backup and preserve unrelated sections/data.
- New `deployment.mode` / `allow_local_inference` policy; missing keys default to remote-only for upgrade safety.

### 2. Modular voice and vision
- Capabilities API (`/api/capabilities`) and dashboard label every capability as **ready**, **not_configured**, **unavailable**, or **intentionally_disabled**.
- Text-only chat works when TTS, STT, vision or internet are not configured; `/api/speak` returns a clear 503 message instead of a broken dependency.
- Optional provider guidance for local TTS (`/speak` or Kokoro-compatible), STT worker, `tesseract-ocr`, vision worker (SSH or HTTP) and optional Bridge.
- **Kayock Voice public repository could not be verified**; docs provide only generic compatible instructions, not an unverified clone/version.
- Chat capability now follows the selected/default chat provider; switching providers does not report a stale alternate provider as ready.
- Internet/weather remain off by default and are labeled intentional offline mode.

### 3. Installer and configuration portability
- Rewritten `deploy/install.sh`: dependency checks, non-destructive config creation from generic template, venv, cert generation with SAN and certificate/key verification, path-aware systemd units, standalone/no-systemd mode, diagnostics.
- `deploy/install_windows.ps1`, `deploy/Dockerfile`, `deploy/docker-compose.yml`.
- `scripts/diagnose.py`: read-only actionable diagnostics (config, policy, cert/key, providers, optional HTTPS check).
- Env overrides added for llama.cpp URL/model, default model, mode, local policy, vision URL.
- Android wrapper: generic `https://pocket.local:7475` placeholder default (no lab IP), first-run opens Settings, clearer TLS/host/timeout/connection error messages, no TLS bypass, version 2.2.0-rc1 (APK not rebuilt in this candidate).

### 4. Welcoming experience and docs
- Main shell adds a Setup button and guided banner when setup is incomplete or no model is ready; Settings adds a Setup link and capability status grid.
- New docs: Getting Started (illustrated SVG flow), setup reference, compatibility matrix, troubleshooting, Linux/Windows/Docker guides, Tim's ready-to-copy AI prompt, verification and rollback.
- All 2.1 faces, memory, Life tools, games, offline tools, gestures, voice-enhance and co-op remain.

## Verification summary

- Python suite: **193 passed** (including 10 new portable setup tests).
- Node JS suites: **7/7 passed**.
- Android static checks: **31/31 passed** (no APK compiled/re-signed in this candidate).
- Disposable fresh-install rehearsal: **11/11 scenarios passed** (installer, text-only, Ollama-only, llama.cpp-only, partial services, missing services, offline use, invalid TLS, lab config migration, restart recovery) using synthetic localhost fixtures.
- Cardputer firmware unchanged from 2.1; host mock tests rerun: **246 passed, 0 failed**.

## Not done / limits

- No physical Android/Cardputer/iPhone/Cardputer testing; Android APK not rebuilt; Cardputer not flashed.
- Windows/Docker/macOS scripts not executed on those platforms.
- Real camera/screen/lighting/echo/wake/latency hardware measurements not repeated.
- Kayock Voice public repo not verified.
- Production `:7475` unchanged on v2.1.0; preview `:7476` serves this candidate.

## Rollback

See [ROLLBACK_2.2.md](ROLLBACK_2.2.md). Preview-only change; production has no 2.2 files.
