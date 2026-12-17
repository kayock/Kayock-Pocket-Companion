# Local STT configuration

Kayock Local STT sends recorded audio from the browser to Pocket Companion
`POST /api/stt`, which proxies through Voice SDK 3.x to the Portable Craft /
Faster-Whisper worker.

## Client capture

| Client | Capture | MIME / file |
|--------|---------|-------------|
| iPhone / iPad / mobile Safari | PCM ScriptProcessor → WAV | `audio/wav` · 16 kHz mono PCM |
| Windows / desktop Chromium | MediaRecorder | Prefer `audio/webm;codecs=opus` |

Do not force MediaRecorder `audio/mp4` on iOS for short PTT clips.

## Server config

In `data/config.yaml` (from `config.example.yaml`):

```yaml
providers:
  kayock_voice:
    base_url: "http://127.0.0.1:8776"      # Voice SDK
    fallback_base_url: "http://127.0.0.1:8766"
  stt:
    base_url: ""   # optional direct OpenAI-compatible STT; empty = via Voice SDK
```

Ensure Voice SDK STT upstream points at the Portable Craft worker.

## Recognition modes (Settings)

- **Classic** — browser Web Speech (works offline from Pocket’s perspective; may use vendor cloud)
- **Kayock Local** — exclusive mic lock + Local STT upload
- **Auto** — prefers Local when available, else Classic

## Diagnostics

Use **Local STT test** in the Mic diag panel. Confirm:

- Version `1.1.9` / SW `kpc-shell-v1.1.9`
- Capture mode `pcm_wav` on iPhone, `mediarecorder` on Windows
- Non-empty transcript without Classic fallback
