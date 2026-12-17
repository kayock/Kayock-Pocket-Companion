# Connected Intelligence — v1.3.0

## Profiles (Station Ollama, measured 2026-12-17)

| Profile | Primary model | Failover | Bench (short prompt) |
|---------|---------------|----------|----------------------|
| Quick | `deepseek-r1:1.5b` | `qwen2.5:3b` | ~4.3 s |
| Smart (default) | `llama3.1:8b-instruct-q2_K` | `qwen2.5:3b`, `deepseek-r1:1.5b` | ~12 s |
| Deep | `deepseek-r1:latest` | `llama3.1:8b…`, `qwen2.5:3b` | ~20 s+; needs `num_predict` headroom for thinking |

Source: `benchmarks/intelligence_v13.json`.

Skipped (not chat-routable): `als-bryce-q4km:latest` — missing `blk.0.ssm_beta.weight`.

## Provider honesty

Settings → Providers reports:

| State | Meaning |
|-------|---------|
| healthy | Verified reachable and usable |
| degraded | Partial / collection missing / secondary path weak |
| unavailable | Probe failed |
| optional | Present but not required for companion core |
| auth_required | Reachable; needs pairing/token (LocalForge, ALS) |
| disabled | Explicitly off in config |

Optional integrations are **not** shown as critical failures.

## Samwise / ALS / Qdrant

| Integration | v1.3 status |
|-------------|-------------|
| Local SQLite memory | **Working** (default) |
| Samwise MCP Bridge | Client ready; **disabled** until live `:8793/mcp` (or verified URL) + bearer |
| Samwise Memory Core | Optional; falls back to SQLite |
| Qdrant | Reachable (`nomad_knowledge_base`); companion collection **off** until `providers.qdrant.enabled` |
| ALS | **Disabled**; enable only with verified Portable contract + token |
| ChatGPT via MCP | **Not claimed** — see `FEASIBILITY_CHATGPT_SAMWISE_MCP.md` |

Restricted MCP allowlist: `memory_status`, `memory_lookup`, `memory_get` (+ optional write proposes). No shell/admin tools.

## Preserved

Face Gallery (6 themes), iPhone PCM/WAV STT, Windows Local STT, Onyx/Hybrid/Native TTS, camera privacy.
