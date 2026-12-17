# Speech Intelligence & Latency Repair — v1.1.5

**Date:** 2026-12-16  
**Backup:** `backups/Kayock-Pocket-Companion-pre-speech-intel-20261216-232208.tar.gz`  
**Voice SDK:** 3.1.2 (`backups/Kayock-Voice-SDK-3-pre-speech-intel-20261216-232208.tar.gz`)

## Active recognition engines

| Mode | Engine | Model / notes |
|------|--------|----------------|
| **Classic** (default) | Browser Web Speech API | Cloud/OS ASR; iPhone Safari preferred. Grammar hints best-effort; **post-corrections** via `KayockVocab` |
| **Kayock Local** | Craft faster-whisper via Voice SDK `:8776` → Portable worker `:8780` → Craft `:8769` | **`base.en`**, CPU int8. Whisper **`initial_prompt`** + shared vocab corrections |
| **Auto** | Classic on iOS; Local when Classic missing | Unchanged selection policy |

## Recognition accuracy (fixture)

Fixture: Station TTS WAV of *"Kayock voice recognition check."*

| Path | Transcript | Notes |
|------|------------|-------|
| Local before | `Kalk Voice Recognition Check` | base.en alone |
| Local after (prompt + vocab) | `Kayock Voice Recognition Check.` | Whisper prompt fixed name; corrections preserve `original_text` |
| Offline `small.en` + prompt | `Kayock voice recognition check.` | Correct; warm **~1.5 s** vs base.en **~0.5 s** |
| Classic | Device-dependent | Client vocab corrects Sam Wise→Samwise, Kalk→Kayock, etc. |

**Decision:** Keep production **`base.en`** with prompt + corrections. `small.en` is available on Portable cache for future opt-in; not switched (latency cost on CPU).

## Shared vocabulary

- SDK: `sdk/python/kayock_voice_sdk/vocabulary.json` + `vocab.py` + `sdk/js/kayock-vocab.js`
- Pocket: `server/vocab.py`, `server/vocab_data/`, `web/js/kayock-vocab.js`
- Terms: Samwise, Kayock, Aurora, Freebuff, Codex, Cursor, Ollama, Pocket, Phantom, ALS, LocalForge, Father Fox, Kokoro, Onyx, ChatGPT, …
- Diagnostics: every STT/final path can expose `original_text`, `text`, `corrected`, `corrections`

## 14,825 ms delay — root cause

Measured on Station (same stack as physical test):

| Condition | final → first LLM token | Notes |
|-----------|-------------------------|-------|
| Cold Ollama | ~26–32 s | Model unload |
| Warm + **24-msg history** | ~30 s | CPU prefill of full context |
| Warm + **trimmed history** + `keep_alive` | **~2.4–3.6 s** | After repair |
| TTS short phrase | ~0.7–1.0 s | Unchanged order of magnitude |

**Cause of ~14.8 s:** Ollama context/prefill (and/or cold load), not mic or face. Phrase buffering waited on sentence boundaries while the LLM was still slow.

### Repairs

1. `keep_alive: 60m` on every chat + server keepalive every ~4 min  
2. History capped to **6** messages; truncate long turns; `num_ctx: 2048`  
3. Faster phrase flush (short sentences, 3-word clauses, long-run fallback)  
4. Prewarm passes `keep_alive`

### After repair (Station probe)

| Metric | Before | After (warm) |
|--------|--------|--------------|
| Chat first token | ~15–32 s | **~2.4–3.6 s** |
| TTS | ~1.0 s | **~0.66 s** |
| Est. final → first audio | **14825 ms** (physical) | **~3.0 s** (bench) |

Physical iPhone still required for Classic accuracy and end-to-end feel.

## Preserved

- Animated face, Classic mic path, MicLock exclusivity, Premium TTS default  
- Production Voice `:8766` untouched  
- Windows unmodified  

## Deployed

- Pocket Companion **1.1.5** (`kayock-pocket-companion.service`)  
- Voice SDK **3.1.2** (`kayock-voice-sdk3.service`)  
- Portable Craft STT **1.1.0** (initial_prompt) + worker prompt forward  
