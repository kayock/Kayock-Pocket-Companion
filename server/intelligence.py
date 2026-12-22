"""Intelligence profiles, routing, and optional Samwise/Qdrant helpers (v1.3)."""

from __future__ import annotations

import logging
from typing import Any

import httpx

log = logging.getLogger("kpc.intelligence")

# Verified remote LAN chat models on Portable (CPU-only, no GPU / no Station inference).
# Default conversation model is Portable Bryce ALS Q4_K_M via llama.cpp
# (OpenAI-compatible /v1/chat/completions). Ollama models remain explicit
# selectable overrides in Settings; no silent substitute is used for Bryce.
PROFILE_DEFAULTS: dict[str, dict[str, Any]] = {
    "quick": {
        "label": "Quick",
        "description": "Fast replies for greetings and simple commands.",
        "model": "als-bryce-q4km",
        "failover_models": [],
        "num_ctx": 1536,
        "max_history_messages": 4,
        "num_predict": 160,
        "temperature": 0.55,
    },
    "smart": {
        "label": "Smart",
        "description": "Balanced conversations on Portable Bryce ALS Q4_K_M.",
        "model": "als-bryce-q4km",
        "failover_models": [],
        "num_ctx": 2048,
        "max_history_messages": 6,
        "num_predict": 260,
        "temperature": 0.6,
    },
    "deep": {
        "label": "Deep",
        "description": "Longer answers for technical questions on Portable Bryce ALS Q4_K_M.",
        "model": "als-bryce-q4km",
        "failover_models": [],
        "num_ctx": 3072,
        "max_history_messages": 6,
        "num_predict": 420,
        "temperature": 0.5,
    },
}

# Read-only Samwise MCP tools allowed by default (no shell / admin)
MCP_ALLOWLIST_READ = {
    "memory_status",
    "memory_lookup",
    "memory_get",
}
MCP_ALLOWLIST_WRITE = {
    "memory_propose",
    "memory_propose_update",
    "memory_save",
}


def resolve_profile(cfg: dict[str, Any], profile: str | None = None) -> dict[str, Any]:
    intel = (cfg.get("intelligence") or {}) if isinstance(cfg, dict) else {}
    name = (profile or intel.get("profile") or "smart").lower().strip()
    if name not in PROFILE_DEFAULTS:
        name = "smart"
    overlays = (intel.get("profiles") or {}).get(name) or {}
    out = {**PROFILE_DEFAULTS[name], **overlays, "id": name}
    return out


def list_profiles(cfg: dict[str, Any]) -> list[dict[str, Any]]:
    active = ((cfg.get("intelligence") or {}).get("profile") or "smart").lower()
    return [{**resolve_profile(cfg, pid), "active": pid == active} for pid in PROFILE_DEFAULTS]


async def qdrant_status(cfg: dict[str, Any]) -> dict[str, Any]:
    q = (cfg.get("providers") or {}).get("qdrant") or {}
    base = (q.get("base_url") or "").rstrip("/")
    out: dict[str, Any] = {
        "configured": bool(base),
        "enabled": bool(q.get("enabled")),
        "collection": q.get("collection") or "pocket_companion_memory",
        "ok": False,
        "state": "optional",
    }
    if not base:
        out["detail"] = "not configured"
        return out
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get(f"{base}/collections")
            out["latency_ms"] = None
            if r.status_code != 200:
                out["state"] = "unavailable"
                out["detail"] = f"HTTP {r.status_code}"
                return out
            cols = ((r.json() or {}).get("result") or {}).get("collections") or []
            names = [c.get("name") for c in cols if isinstance(c, dict)]
            out["ok"] = True
            out["collections"] = names
            coll = out["collection"]
            if not q.get("enabled"):
                out["state"] = "optional"
                out["detail"] = (
                    f"reachable ({len(names)} collections); companion semantic sync disabled"
                )
            elif coll in names:
                out["state"] = "healthy"
                out["detail"] = f"collection {coll} present"
            else:
                out["state"] = "degraded"
                out["detail"] = (
                    f"enabled but collection '{coll}' missing — will create on first write"
                )
    except Exception as e:
        out["state"] = "unavailable"
        out["detail"] = f"unreachable: {type(e).__name__}: {e}"
    return out


async def ensure_qdrant_collection(cfg: dict[str, Any], vector_size: int = 768) -> dict[str, Any]:
    """Create pocket collection if enabled and missing. Does not touch other collections."""
    q = (cfg.get("providers") or {}).get("qdrant") or {}
    if not q.get("enabled"):
        return {"ok": False, "detail": "qdrant disabled"}
    base = (q.get("base_url") or "").rstrip("/")
    coll = q.get("collection") or "pocket_companion_memory"
    async with httpx.AsyncClient(timeout=8.0) as client:
        r = await client.get(f"{base}/collections/{coll}")
        if r.status_code == 200:
            return {"ok": True, "detail": "exists", "collection": coll}
        # create
        body = {
            "vectors": {"size": int(q.get("vector_size") or vector_size), "distance": "Cosine"}
        }
        cr = await client.put(f"{base}/collections/{coll}", json=body)
        return {
            "ok": cr.status_code in (200, 201),
            "status": cr.status_code,
            "collection": coll,
            "detail": (cr.text or "")[:240],
        }


async def embed_ollama(cfg: dict[str, Any], text: str, model: str | None = None) -> list[float]:
    """Optional embeddings: remote LAN only. Never falls back to Station/localhost."""
    from . import providers as prov

    oc = (cfg.get("providers") or {}).get("ollama") or {}
    base = (oc.get("base_url") or "").rstrip("/")
    if not base:
        raise RuntimeError("No remote LAN Ollama endpoint configured for embeddings (Station inference disabled).")
    prov.assert_remote_inference_url(base, cfg, "embeddings")
    model = model or oc.get("embed_model") or "nomic-embed-text:v1.5"
    verify = oc.get("verify_tls")
    if verify is None:
        verify = (cfg.get("tls") or {}).get("verify", False)
    async with httpx.AsyncClient(timeout=60.0, verify=bool(verify)) as client:
        r = await client.post(
            f"{base}/api/embeddings",
            json={"model": model, "prompt": text},
        )
        r.raise_for_status()
        data = r.json()
        emb = data.get("embedding")
        if not isinstance(emb, list):
            raise RuntimeError("no embedding in response")
        return emb


async def qdrant_upsert_text(
    cfg: dict[str, Any],
    *,
    point_id: str | int,
    text: str,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    q = (cfg.get("providers") or {}).get("qdrant") or {}
    if not q.get("enabled"):
        return {"ok": False, "detail": "disabled"}
    base = (q.get("base_url") or "").rstrip("/")
    coll = q.get("collection") or "pocket_companion_memory"
    await ensure_qdrant_collection(cfg)
    vec = await embed_ollama(cfg, text)
    body = {
        "points": [
            {
                "id": point_id,
                "vector": vec,
                "payload": {"text": text, **(payload or {})},
            }
        ]
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.put(f"{base}/collections/{coll}/points?wait=true", json=body)
        return {"ok": r.status_code < 300, "status": r.status_code, "detail": (r.text or "")[:200]}


async def qdrant_search(
    cfg: dict[str, Any], query: str, *, limit: int = 5
) -> dict[str, Any]:
    q = (cfg.get("providers") or {}).get("qdrant") or {}
    if not q.get("enabled"):
        return {"ok": False, "detail": "disabled", "hits": []}
    base = (q.get("base_url") or "").rstrip("/")
    coll = q.get("collection") or "pocket_companion_memory"
    try:
        vec = await embed_ollama(cfg, query)
        async with httpx.AsyncClient(timeout=30.0) as client:
            # ensure collection exists (no-op if missing → empty)
            exists = await client.get(f"{base}/collections/{coll}")
            if exists.status_code != 200:
                return {"ok": True, "detail": "collection missing", "hits": []}
            r = await client.post(
                f"{base}/collections/{coll}/points/search",
                json={"vector": vec, "limit": limit, "with_payload": True},
            )
            if r.status_code >= 400:
                return {"ok": False, "detail": r.text[:240], "hits": []}
            hits = (r.json() or {}).get("result") or []
            return {"ok": True, "hits": hits, "detail": f"{len(hits)} hits"}
    except Exception as e:
        return {"ok": False, "detail": str(e)[:300], "hits": []}


async def samwise_mcp_status(cfg: dict[str, Any]) -> dict[str, Any]:
    mcp = (cfg.get("providers") or {}).get("samwise_mcp") or {}
    out: dict[str, Any] = {
        "enabled": bool(mcp.get("enabled")),
        "configured": bool(mcp.get("base_url")),
        "ok": False,
        "state": "disabled",
        "allowlist": sorted(MCP_ALLOWLIST_READ),
    }
    if not mcp.get("enabled"):
        out["detail"] = "disabled — enable after verifying Samwise MCP bridge contract"
        return out
    base = (mcp.get("base_url") or "").rstrip("/")
    if not base:
        out["state"] = "optional"
        out["detail"] = "enabled flag set but base_url empty"
        return out
    # Probe tools/list via JSON-RPC streamable HTTP or simple GET health
    token = mcp.get("bearer_token") or mcp.get("token") or ""
    headers = {"Accept": "application/json, text/event-stream"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            # Prefer MCP initialize/tools via POST when available
            rpc = {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/list",
                "params": {},
            }
            r = await client.post(
                base if base.endswith("/mcp") else f"{base}/mcp",
                json=rpc,
                headers={**headers, "Content-Type": "application/json"},
            )
            if r.status_code in (401, 403):
                out["state"] = "auth_required"
                out["detail"] = f"HTTP {r.status_code} — bearer token required or invalid"
                return out
            if r.status_code >= 400:
                # try GET
                g = await client.get(base, headers=headers)
                if g.status_code in (401, 403):
                    out["state"] = "auth_required"
                    out["detail"] = f"HTTP {g.status_code}"
                    return out
                out["state"] = "unavailable"
                out["detail"] = f"tools/list HTTP {r.status_code}; GET {g.status_code}"
                return out
            out["ok"] = True
            out["state"] = "healthy"
            out["detail"] = "MCP tools/list reachable"
            out["body_preview"] = (r.text or "")[:300]
    except Exception as e:
        out["state"] = "unavailable"
        out["detail"] = f"unreachable: {type(e).__name__}: {e}"
    return out


async def samwise_mcp_call(
    cfg: dict[str, Any],
    tool: str,
    arguments: dict[str, Any] | None = None,
    *,
    allow_writes: bool = False,
) -> dict[str, Any]:
    """Restricted MCP tools/call — never exposes shell/admin tools."""
    allowed = set(MCP_ALLOWLIST_READ)
    mcp = (cfg.get("providers") or {}).get("samwise_mcp") or {}
    if allow_writes or mcp.get("allow_memory_writes"):
        allowed |= MCP_ALLOWLIST_WRITE
    if tool not in allowed:
        return {
            "ok": False,
            "error": f"tool '{tool}' not in Pocket allowlist",
            "allowlist": sorted(allowed),
        }
    if not mcp.get("enabled") or not mcp.get("base_url"):
        return {"ok": False, "error": "samwise_mcp not enabled/configured"}
    base = mcp["base_url"].rstrip("/")
    token = mcp.get("bearer_token") or mcp.get("token") or ""
    headers = {
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    rpc = {
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {"name": tool, "arguments": arguments or {}},
    }
    url = base if base.endswith("/mcp") else f"{base}/mcp"
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(url, json=rpc, headers=headers)
        if r.status_code >= 400:
            return {"ok": False, "status": r.status_code, "detail": (r.text or "")[:400]}
        try:
            data = r.json()
        except Exception:
            return {"ok": False, "detail": "non-json MCP response", "raw": (r.text or "")[:300]}
        return {"ok": True, "result": data}


def memory_block_from_hits(hits: list[dict[str, Any]], limit: int = 4) -> str:
    lines = []
    for h in hits[:limit]:
        payload = h.get("payload") or {}
        text = payload.get("text") or payload.get("content") or ""
        if text:
            score = h.get("score")
            prefix = f"(sem {score:.2f}) " if isinstance(score, (int, float)) else ""
            lines.append(f"- {prefix}{text[:220]}")
    if not lines:
        return ""
    return "Semantic memory (Qdrant):\n" + "\n".join(lines)
