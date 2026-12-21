# Machine & Feature Map — LOOI Ultra (2026-12-21)

Inventory was measured live before assigning workloads. A catalog entry is not proof a model works.

## Machines

| Machine | Reached? | Measured capacity | Loaded / verified models & services | Workload assigned |
|---------|----------|-------------------|-------------------------------------|-------------------|
| **Station** (`eric-UbuntuStation`, 10.0.0.202) | Yes (local) | 4 CPU cores, 22 GB RAM (≈5.6 GB available at inventory), 8 GB swap, no NVIDIA GPU. Live Pocket v1.4.1 on :7474/:7475. | Ollama :11434. Loaded: `llama3.1:8b-instruct-q2_K` (3.56 GB, warm). Usable chat: `qwen2.5:3b` (verified live), `deepseek-r1:1.5b`, `llama3.1:8b-instruct-q2_K`, `deepseek-r1:latest`, `saturday-gm-*`. `als-bryce-q4km` skipped (broken tensor). `nomic-embed-text:v1.5` for embeddings. Kayock Voice SDK :8776 (3.4.0) → Portable worker; production voice :8766. | Pocket HTTP/HTTPS server, chat orchestration, memory SQLite, reminders, games, voice TTS/STT proxy. Chat stays on Station to avoid competing with Portable renders. |
| **Portable** (`kayock-Ubuntu-Portable`, 10.0.0.45) | Yes (SSH key) | 12 CPU cores, 45 GB RAM (≈25 GB available), NVIDIA Quadro P2000 4 GB (211 MB used at inventory). | Existing loopback vision: `llama-server` Qwen3-VL-8B + mmproj at 127.0.0.1:8011 (verified live, ~52 s/image). `tesseract 5.5.0` (verified OCR), PIL, numpy, OpenCV. Ollama :11434 has many models (not loaded at inventory): `qwen3.5:4b`/`kayock-local:latest` (3.39 GB), `gemma4:12b` (7.56 GB), `granite4.2:8b`, `llama3.2:3b`, `qwen3-coder-next` (48.5 GB, too large for P2000/45 GB RAM), etc. Craft STT base.en CPU (verified), Kokoro/Piper/RVC voices, Samwise Bridge :8787 loopback (auth credential not in Pocket config), GPU traffic light :8791 (dry_run; reports vision as external unmanaged). | Vision (Qwen3-VL-8B) + OCR (tesseract), STT (Craft `base.en`), Piper/Kokoro/RVC voices. **Lab baseline.** Vision concurrency capped at 1; worker skips if GPU light is RED for a non-vision job. |
| **Future Netbook** | No | Unknown — not in SSH config, `/etc/hosts`, LAN or Tailscale status. | None measured. | Not assigned. Candidate for browser-only text-first client once found. |
| **Windows** (`desktop-g9ern9b`, 100.113.89.37) | Tailscale visible; SSH denied (publickey) | Not measured. **Not modified** (requires Eric’s approval). | Existing Windows browser uses HTTPS Pocket origin; no new installs. | Browser client only (Pocket + tools/games). Windows Local STT/PTT needs Eric’s physical check. |

## Feature → machine dependencies

| Feature | Depends on | Degrades gracefully? |
|---------|------------|----------------------|
| PTT (Classic/Web Speech) | Browser (iPhone/Windows/Station), HTTPS | Falls back to Local STT or text |
| PTT (Kayock Local STT, PCM→16 kHz WAV) | Station Pocket `/api/stt` → Voice SDK :8776 → Portable Craft STT | Error shown with trace; Classic/text still work |
| Hands-free session | Browser mic + same local STT/LAN + Station chat + TTS | Stop control; text still works |
| Replies (chat) | Station Ollama (warm `llama3.1`/`qwen2.5:3b`), optional llama.cpp forward | Local HTTP error message; no paid fallback |
| Voice output | Station Voice SDK :8776 → Station/Portable voices + fallback :8766; browser fallback for TTS | Browser speech fallback |
| Faces / expressions / voices (J.A.R.V.I.S./Lens Core etc.) | Browser face SDK + Voice Gallery | Face remains; voice falls back |
| Look at this (camera snapshot/label/follow-up) | Browser camera + Station `/api/vision/*` + Portable vision/OCR | 503 `vision_unavailable`; voice/text still work |
| Look at my screen | Browser `getDisplayMedia` + same vision path | Picker unavailable/denied message; text still works |
| PC diagnostics | Station `/api/pc/diagnostics`, providers | Read-only; no shell |
| Samwise Bridge tasks | `providers.samwise_mcp` on Station (currently disabled) | Honest “not configured”; no action taken |
| Memory (durable) | Station SQLite `data/companion.db` | Off switch; facts panel |
| Reminders | Station SQLite + browser poll/Notification/toast | Retries until Done; in-app toast always |
| Weather / Web lookup | Opt-in internet from Station to Open-Meteo / Wikipedia | Reports “Internet lookup off (local)”; chat unaffected |
| Local games | Station API + local banks; Wave game uses browser camera | Trivia/riddle/20q need no camera or internet |
| Cross-device continue | Conversation code stored in Station SQLite | Same-profile only; other profile rejected 409 |

## Model selection rationale

- Chat: `llama3.1:8b-instruct-q2_K` fits Station’s 22 GB RAM/CPU and is already warm; `qwen2.5:3b` is the fast verified fallback (used in lab to speed tests). `deepseek-r1:1.5b`/`latest` are failovers but can return thinking-only; failover handles that.
- Vision: Qwen3-VL-8B on Portable is the strongest vision model actually present and verified; it fits the P2000/CPU path already used by Comic Reader. We reuse the existing service instead of loading a second model.
- STT: Portable Craft `base.en` verified live through SDK (≈0.7 s for a 4.5 s clip).
- Portable’s larger text models (`gemma4:12b`, `qwen3.5:4b`) are available but not auto-routed; this avoids GPU contention with comic renders and keeps Station chat latency predictable.
