# Feasibility: Pocket Companion ↔ ChatGPT via Samwise MCP Bridge

**Date:** 2026-12-16  
**Scope:** Research + architecture options only. No production endpoint replacement.  
**Constraint:** No unauthorized session tokens, browser scraping, or unsupported auth workarounds.

---

## Executive verdict

| Goal | Feasible today? | Notes |
|------|-----------------|-------|
| ChatGPT uses Samwise tools/memory via MCP | **Yes (official path)** | ChatGPT Plugins → custom MCP server / Secure MCP Tunnel; bridge already designed as ChatGPT connector |
| Pocket Companion embeds ChatGPT UI as animated companion powered by subscription | **Partially** | Official “Sign in with ChatGPT” + plan usage exists for *participating commercial apps*; Kayock is not listed as a partner; open-source path differs |
| Pocket ↔ ChatGPT intelligence with **no separate API bill**, using Plus/Go plan | **Not for a self-hosted Pocket calling OpenAI API** | ChatGPT ↔ API billing are separate. Plan usage in *other apps* requires OpenAI’s Sign-in-with-ChatGPT partner program. Custom MCP plugins run **inside ChatGPT** (subscription conversation), not as free API for Pocket’s Ollama slot |
| MCP **sampling** so bridge/Pocket can ask ChatGPT to generate without API keys | **Not verified in ChatGPT Apps** | Spec supports `sampling/createMessage`; open GitHub feature request says ChatGPT Apps MCP servers **cannot** request sampling yet |
| Bidirectional tool UI (animated companion **inside ChatGPT**) | **Yes (official Plugins / MCP Apps UI)** | Build UI resource on MCP server; ChatGPT hosts iframe. This inverts architecture: companion lives in ChatGPT, tools hit Samwise |

**Bottom line:** The supported way to use ChatGPT subscription intelligence with Samwise tools is **ChatGPT-as-host** (user chats in ChatGPT, plugin calls Samwise MCP). Making **Pocket-as-host** draw on the same subscription without API billing is **not** an officially documented self-serve path for a private LAN companion today.

---

## 1. Existing Kayock bridge (inspected)

### What it is

| Item | Verified fact |
|------|----------------|
| Tree | `/home/kayock/kayock-cline-station-lab/samwise-mcp-bridge-v0.2.6-staging/` (near-copy under `_fleet-auth-staging/samwise-bridge/`) |
| Version | **0.2.6**, MCP Python SDK `mcp==2.3.0` |
| Transports | stdio + Streamable HTTP (`/mcp`), bearer `smb_…` |
| Tools | **152** via `build_registry()` (`tools/list` + `tools/call` only) |
| Memory | 8 tools: `memory_status|lookup|get|save|correct|discard|propose|propose_update` → Companion `/api/memory/*` (not MCP resources) |
| Resources / prompts / sampling | **Not present** in bridge source (no `sampling/createMessage`, no `resources/list`) |
| Station status | **Not running** here; default `:8787` is Black Arena. Docs place live Windows listener at `127.0.0.1:8793/mcp` |

### Pocket Companion wiring today

```yaml
providers.samwise_mcp:    enabled: false, base_url: ""
providers.samwise_memory: enabled: false, base_url: ""
```

Pocket only HTTP-probes when enabled; chat intelligence remains **local Ollama**. Memory is **local SQLite**. No MCP client, no bearer handling.

### Existing ChatGPT connector docs (in-repo)

Bridge ships ChatGPT skill packs, e.g. `docs/skills/als-general/chatgpt.md`:

- ChatGPT reaches ALS through connector **`samwise-bridge`**
- Skills teach workflow; connector provides tools
- Explicit: **do not paste bridge token into chat**
- Refresh connector after tool-list changes; start a **new** chat

This matches OpenAI’s “custom MCP server / plugin” model: ChatGPT is the LLM host; Samwise is the tool server.

---

## 2. Verified official documentation

### MCP sampling (protocol)

- Spec: [MCP Sampling](https://modelcontextprotocol.io/specification/2025-11-25/client/sampling)  
- Servers may call `sampling/createMessage`; **client** owns model access, approval, rate limits.  
- Enables agentic servers **without server-side API keys** when the host supports sampling.

### ChatGPT Apps / Plugins UI

- OpenAI: [Add UI to MCP server](https://developers.openai.com/plugins/build/chatgpt-ui)  
- Uses MCP Apps bridge (`tools/call`, UI resources, `postMessage`).  
- Suitable for an **animated companion surface inside ChatGPT**, not for driving Pocket’s face from ChatGPT without a separate channel.

### Custom MCP in ChatGPT

- OpenAI: [Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server)  
- Transports: SSE + streamable HTTP; auth: OAuth / none / mixed.  
- Private servers: [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) (outbound tunnel-client; not a substitute for public plugin submission).

### Sampling in ChatGPT Apps — gap

- Open feature request: [MCP Sampling Support for ChatGPT Apps](https://github.com/openai/openai-apps-sdk-examples/issues/172) (open) — servers **cannot** currently request `sampling/createMessage` from ChatGPT Apps.  
- Treat sampling-based “subscription inference for free” as **unavailable** until OpenAI ships it.

### Subscription vs API billing

| Mechanism | Official? | Uses ChatGPT sub for inference? | Fits Pocket? |
|-----------|-----------|----------------------------------|--------------|
| ChatGPT conversation + MCP plugin | Yes | **Yes** — model is ChatGPT itself | Companion UX lives in ChatGPT (or mirrored) |
| Sign in with ChatGPT + “use my plan” in **participating** apps | Yes ([Help Center](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)) | **Yes**, for partner apps | Requires commercial partnership / interest form — **not self-serve for arbitrary LAN apps** |
| OpenAI API with ChatGPT Pro promotional API credits | Yes | **No** — API org billing; credits ≠ ChatGPT chat allowance | Possible for Pocket backend, but **separately metered API**, not “just Plus” |
| Scraping chatgpt.com / session cookies | **No** | N/A | **Out of scope / disallowed** |

Help Center is explicit: ChatGPT and API have **separate billing**; using plan in other apps does **not** share ChatGPT memories/conversations or an API key by itself.

---

## 3. Architecture options

### Option A — ChatGPT-hosted companion (recommended for subscription intelligence)

```
User ↔ ChatGPT (subscription model)
         │  MCP tools/call
         ▼
  Samwise MCP Bridge (tools + memory_*)
         │
         ├─ ALS / Phantom / Fleet / Voice …
         └─ Companion memory API
```

- **Pros:** Official; uses ChatGPT plan; bridge already documented for this.  
- **Cons:** Primary UI is ChatGPT; Pocket face/mic become a **client of results** (optional sync), not the LLM host.  
- **Animated UI:** MCP Apps UI iframe inside ChatGPT (Apps SDK / Plugins UI).

### Option B — Pocket-hosted companion + local Ollama (status quo)

```
User ↔ Pocket (mic/face) ↔ Ollama (Station)
                         └─ optional Samwise tools via future MCP client
```

- **Pros:** Local-first, already shipping.  
- **Cons:** Not ChatGPT intelligence.

### Option C — Pocket-hosted + OpenAI API

```
User ↔ Pocket ↔ OpenAI API (API key / Pro API credits)
              └─ optional Samwise MCP client for tools
```

- **Pros:** Pocket remains UX host; strong models.  
- **Cons:** **API-billed** (or promotional API credits)—not the same as ChatGPT Plus chat allowance.

### Option D — Pocket as MCP App host requesting sampling from ChatGPT

Would need ChatGPT (or another client) to expose sampling to a Pocket-connected session. **Not available** via documented ChatGPT Apps sampling today.

### Option E — Sign in with ChatGPT inside Pocket

```
Pocket → OAuth “Sign in with ChatGPT” → plan token sharing for AI requests
```

- Official for **participating** commercial apps.  
- Developers: OpenAI states commercial partners should use an **interest form**; open-source path is separate and limited.  
- **Not implementable as a drop-in** without OpenAI partnership / SDK eligibility.

---

## 4. Accessing Samwise tools & shared memory

| Need | Mechanism |
|------|-----------|
| Tools from ChatGPT | Connect bridge as custom MCP plugin; `@samwise-bridge` / skill packs |
| Tools from Pocket | Add MCP **client** in Pocket → `tools/list` + `tools/call` with bearer (new work; keep deny-by-default) |
| Shared memory | Bridge `memory_*` tools → Companion memory API; Pocket today uses SQLite—would need sync policy |
| Voice | Bridge voice tools / Portable Voice; Pocket already has Voice SDK 3 |

Do **not** paste bridge tokens into ChatGPT chat text; use connector auth configuration.

---

## 5. Minimal proof of concept (safe)

Delivered alongside this report:

1. **Static contract check** — `examples/chatgpt_mcp_feasibility_probe.py`  
   - Reads bridge source / Pocket config  
   - Confirms: no sampling handlers; Pocket stubs disabled; documents official paths  
   - Does **not** start services, open tunnels, or use credentials  

2. **Manual PoC (operator, Windows bridge when running)** — not automated here:  
   - Ensure bridge on Secure MCP Tunnel or HTTPS endpoint with bearer  
   - ChatGPT → Plugins → Add custom MCP server  
   - New chat: “Call `bridge_health` then `memory_status`”  
   - Expected: tool confirmations; no API key in Pocket  

Pocket Companion, Voice `:8766`, SDK `:8776`, Ollama remain untouched.

---

## 6. Recommendation

1. **Near-term (subscription ChatGPT + Samwise):** Treat ChatGPT as the intelligence host; keep Samwise MCP as the tool/memory plane (Option A). Optionally mirror replies into Pocket for voice/face without making Pocket the LLM billable client.  
2. **Pocket-first UX with GPT models:** Option C with explicit API (or claimed Pro API credits)—honest about separate billing.  
3. **Do not pursue** session scraping or unofficial ChatGPT web automation.  
4. **Watch** OpenAI sampling support + Sign-in-with-ChatGPT partner expansion before promising “Plus powers Pocket for free.”

---

## 7. Sources (verified URLs)

- https://modelcontextprotocol.io/specification/2025-11-25/client/sampling  
- https://developers.openai.com/api/docs/guides/custom-mcp-server  
- https://developers.openai.com/api/docs/guides/secure-mcp-tunnels  
- https://developers.openai.com/plugins/build/chatgpt-ui  
- https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites  
- https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform  
- https://github.com/openai/openai-apps-sdk-examples/issues/172  
- Local: `samwise-mcp-bridge-v0.2.6-staging/docs/skills/*/chatgpt.md`, Pocket `server/config.py`
