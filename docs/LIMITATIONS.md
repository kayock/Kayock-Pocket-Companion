# Known limitations (honest)

Updated for v1.1 (2026-12-16). Also see `docs/V1.1_NOTES.md`.

Discovered on Ubuntu Station during v1.0/v1.1 builds:

| Dependency | Status | Fallback |
|------------|--------|----------|
| Ollama `qwen2.5:3b`, `llama3.1:8b-instruct-q2_K` | Working | — |
| Ollama `als-bryce-q4km:latest` | **Broken** (tensor load error) | On skip list |
| Kayock Voice `POST /speak` | Working (WAV) | Browser `speechSynthesis` |
| Kayock Voice `GET /voices` | **404** on Station build | Configured voice ids |
| Speech adapter `:8768` | Partial / odd health | Direct `/speak` |
| ALS provider routing | Not listening / MCP error | Disabled in config |
| Samwise MCP Bridge | Not configured with verified companion contract | Disabled |
| Samwise Memory Core | No verified endpoint | Local SQLite |
| llama.cpp OpenAI server | Not running on Station | Optional URL |
| Faster-Whisper STT | Not on Station ports probed | Web Speech API |
| Physical iPhone test | Not run in this session | Automated desktop browser + HTTPS curl |

## Browser automation vs physical iPhone

Acceptance scripts and Cursor browser tools exercise the PWA on desktop Chromium.
That is **not** a substitute for a physical iPhone Safari install. Treat iPhone
steps in `IPHONE.md` as owner verification.
