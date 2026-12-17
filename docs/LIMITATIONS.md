Updated for **v1.4.0 Voice Personality** (2026-12-17).

# Known limitations (honest)

Updated for **v1.3.0 Connected Intelligence** (2026-12-17).

| Dependency | Status | Notes / fallback |
|------------|--------|------------------|
| Ollama chat models (7 usable) | **Working** | Profiles Quick/Smart/Deep + failover |
| Ollama `als-bryce-q4km:latest` | **Broken** | Skip list — missing SSM tensor |
| Kayock Voice SDK `:8776` + Onyx | **Working** | Fallback production `:8766` |
| Craft STT via SDK (Portable) | **Working** | iPhone PCM/WAV; Windows MediaRecorder |
| Speech adapter `:8768` | **Disabled** | Port is Kayock Writer, not TTS |
| llama.cpp forward `:11436` | **Unavailable** | socat up; upstream empty reply |
| Qdrant `:6333` | **Optional** | `nomad_knowledge_base` only; companion collection off |
| LocalForge companion `:7337` | **auth_required** | Health OK when paired; `/api/*` needs pairing |
| Samwise MCP Bridge | **Disabled** | Not live on Station; Windows ~`:8793/mcp` when running |
| Samwise Memory Core | **Optional** | Local SQLite is the working path |
| Portable ALS | **Disabled** | Enable only with verified URL + token |
| ChatGPT inference via MCP | **Not available** | See `FEASIBILITY_CHATGPT_SAMWISE_MCP.md` |
| Mandatory paid cloud APIs | **None** | Local-first; no required subscriptions |

## Physical acceptance carried forward

- iPhone Kayock Local STT (PCM→WAV) — verified in v1.1.9
- Windows Kayock Local STT over same HTTPS — verified in v1.1.9
- Face Gallery six themes — shipped in v1.2.0

v1.3 intelligence/provider changes do **not** alter those capture paths.


## Voice Personality (v1.4)

| Item | Note |
|------|------|
| HAL/Lens Core ONNX | Optional local; not in public tarball |
| Pitch | Device Native primarily |
| RVC latency | Character voices ~10s+ cold |
| Physical Voice Gallery | Spot-check iPhone/Windows after SW refresh |
