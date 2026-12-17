# Responsiveness — v1.1.2

## Backup

- `backups/Kayock-Pocket-Companion-v1.1.1.tar.gz`
- `backups/v1.1.1-runtime-web-server.tar.gz`
- `backups/Kayock-Pocket-Companion-v1.1.1-pre-1.1.2-tree.tar.gz`

## Baseline (Station, before 1.1.2 opts)

| Step | ms |
|------|-----|
| TTS short phrase (coldish) | ~1080–1100 |
| Chat stream first byte | ~40 |
| Chat short reply total | ~1100 |

**Bottleneck:** Kayock Voice `/speak` synthesis (~1.1s/phrase), not LLM first token.

## What we changed (without touching classic mic)

1. Full-screen mic + latency overlay with live waveform (meter stream **only** while overlay open).
2. Immediate eye/listening reaction on mic activate + interim transcript energy proxy (no second recognition session; no getUserMedia during PTT).
3. Pipeline marks: mic → energy → interim → final → LLM first token → TTS request → audio ready → first audible.
4. Phrase-level TTS flush (sentences + natural comma clauses ≥5 words).
5. `/api/prewarm` for Ollama + Voice; client auto-prewarm ~2.5s after load.
6. Echo mute still time-bounded; interrupt preserved.

## After prewarm (Station server probe, 2026-12-16)

| Step | Before | After prewarm |
|------|--------|---------------|
| TTS short phrase | ~1080–1100 ms | **~670–720 ms** |
| `/api/prewarm` voice | — | ~578 ms |
| `/api/prewarm` ollama | — | ~2250 ms (loads model) |
| Chat first byte | ~40 ms (idle) | variable (~0.04–1.1 s if model busy) |

Client phrase-level TTS starts at first sentence/clause while the model continues streaming — wall-clock to first audible is TTS latency after that phrase is ready, not full reply time.

Device-side full pipeline (mic→final→LLM→TTS→audible): open **Mic** overlay after a turn; also `GET /api/latency/recent`.

## STT investigation

| Option | Status |
|--------|--------|
| Classic Web Speech (current) | **Working on iPhone — keep** |
| Craft STT `:8769` | Not running |
| LocalForge `/api/stt` | Requires pairing — not auto-wired |

Selectable local STT fallback is **not** enabled until a verified running endpoint is tested beside classic.

## Physical iPhone still required

- Overlay readability / Close button
- Hold mic still works after upgrade (classic path)
- First audible feel vs 1–3s target with Onyx
- Prewarm effect after PWA cold start
