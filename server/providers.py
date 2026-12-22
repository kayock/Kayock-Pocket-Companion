"""Verified provider clients with honest status reporting."""

from __future__ import annotations

import asyncio
import logging
import os
import socket
import time
from typing import Any, AsyncIterator
from urllib.parse import urlparse

import httpx

from .config import local_inference_allowed

log = logging.getLogger("kpc.providers")


class LocalInferenceBlocked(RuntimeError):
    """Raised when an inference URL points at Station/localhost."""


def _host_of(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").lower().strip("[]")
    except Exception:
        return ""


def friendly_host(url: str) -> str:
    host = _host_of(url)
    if host in ("127.0.0.1", "localhost", "::1"):
        return "this computer"
    # Lab host labels are kept for the existing deployment only when the URL
    # actually points at those private hosts; other networks show the real host.
    return {
        "10.0.0.45": "Portable",
        "10.0.0.104": "Windows",
        "10.0.0.157": "Future Netbook",
        "10.0.0.202": "Station",
    }.get(host, host or "remote")


def _local_blocked(cfg: dict | None, provider_key: str) -> bool:
    """True when a localhost endpoint must be rejected for this provider."""
    # Remote-only/LAN policy (the default when deployment is missing) blocks all
    # localhost endpoints. Only an explicit single-computer deployment allows them.
    return not local_inference_allowed(cfg)


def ollama_base(cfg: dict) -> str:
    return str(((cfg.get("providers") or {}).get("ollama") or {}).get("base_url") or "").rstrip("/")


def llama_cpp_base(cfg: dict) -> str:
    return str(
        ((cfg.get("providers") or {}).get("llama_cpp") or {}).get("base_url") or ""
    ).rstrip("/")


def llama_cpp_model(cfg: dict) -> str:
    lc = (cfg.get("providers") or {}).get("llama_cpp") or {}
    return str(lc.get("default_model") or "").strip()


def _openai_base(base: str) -> str:
    base = (base or "").rstrip("/")
    if not base:
        return ""
    return base if base.endswith("/v1") else base + "/v1"


def _local_ips(cfg: dict | None = None) -> set[str]:
    ips = {"127.0.0.1", "::1", "0.0.0.0", "::"}
    # Outbound-route source address identifies this Station's LAN IP.
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("10.0.0.1", 80))
            ips.add(s.getsockname()[0])
        finally:
            s.close()
    except Exception:
        pass
    for key in ("lan_https", "lan_http"):
        h = _host_of(str((cfg or {}).get(key) or ""))
        if h:
            ips.add(h)
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            ips.add(info[4][0])
    except Exception:
        pass
    return ips


def is_local_inference_url(url: str, cfg: dict | None = None) -> bool:
    host = _host_of(url)
    if not host:
        return True
    names = {"localhost", "127.0.0.1", "::1", "0.0.0.0", "ip6-localhost"}
    try:
        names.add(socket.gethostname().lower())
        names.add(socket.getfqdn().lower())
    except Exception:
        pass
    if host in names or host.startswith("127."):
        return True
    local_ips = _local_ips(cfg)
    if host in local_ips:
        return True
    try:
        for info in socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP):
            ip = info[4][0]
            if ip in local_ips or ip.startswith("127.") or ip == "::1":
                return True
    except Exception:
        pass
    return False


def assert_remote_inference_url(url: str, cfg: dict | None = None, feature: str = "inference") -> str:
    if not url:
        raise RuntimeError(f"No model endpoint configured for {feature}. Open Setup to connect one.")
    if is_local_inference_url(url, cfg) and not local_inference_allowed(cfg):
        raise LocalInferenceBlocked(
            f"Local inference is not enabled for this deployment: {feature} URL {url} points at "
            "this computer. Choose single-computer mode in Setup or configure a remote LAN model server."
        )
    return url


class ProviderStatus:
    """Honest provider probe. `state` is the dashboard classification."""

    def __init__(self, name: str):
        self.name = name
        self.ok = False
        self.detail = "not probed"
        self.latency_ms: float | None = None
        # healthy | degraded | unavailable | optional | auth_required | disabled
        self.state = "unavailable"
        self.capabilities: list[str] = []
        self.action: str | None = None
        self.extra: dict[str, Any] = {}

    def as_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "ok": self.ok,
            "state": self.state,
            "detail": self.detail,
            "latency_ms": self.latency_ms,
            "capabilities": self.capabilities,
            "action": self.action,
            **self.extra,
        }


async def probe_ollama(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("ollama")
    oc = (cfg.get("providers") or {}).get("ollama", {}) or {}
    base = (oc.get("base_url") or "").rstrip("/")
    if not base:
        st.state = "optional"
        st.detail = "not configured (optional) — connect Ollama in Setup"
        st.action = "Open Setup to discover a local or LAN Ollama server"
        return st
    if is_local_inference_url(base, cfg) and _local_blocked(cfg, "ollama"):
        st.ok = False
        st.state = "disabled"
        st.detail = (
            "Local inference is disabled in LAN/remote-only mode — providers.ollama.base_url "
            "points at this computer."
        )
        st.action = "Choose single-computer mode in Setup, or point providers.ollama.base_url at a remote LAN model server"
        st.extra = {"base_url": base, "remote": False, "blocked_local": True}
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            r = await client.get(f"{base}/api/tags")
            st.latency_ms = (time.perf_counter() - t0) * 1000
            if r.status_code != 200:
                st.detail = f"HTTP {r.status_code} from {base}"
                return st
            models = [m.get("name") for m in (r.json().get("models") or [])]
            skip = set(oc.get("skip_models", []))
            usable = [m for m in models if m not in skip]
            # Embedding-only models are listed but not chat-routable
            chat = [
                m
                for m in usable
                if "embed" not in (m or "").lower() and "nomic-embed" not in (m or "")
            ]
            loaded: list[str] = []
            try:
                pr = await client.get(f"{base}/api/ps")
                if pr.status_code == 200:
                    loaded = [m.get("name") for m in (pr.json().get("models") or [])]
            except Exception:
                pass
            st.ok = True
            st.state = "healthy" if chat else "degraded"
            st.capabilities = ["chat", "embeddings"] if any("embed" in (m or "") for m in models) else ["chat"]
            st.detail = (
                f"{len(chat)} chat / {len(usable)} usable / {len(models)} listed via {base}"
                + (f"; loaded {loaded}" if loaded else "; none loaded")
            )
            st.extra = {
                "base_url": base,
                "remote": True,
                "remote_host": friendly_host(base),
                "models": models,
                "usable_models": usable,
                "chat_models": chat,
                "loaded_models": loaded,
                "default_model": oc.get("default_model"),
                "skip_models": list(skip),
                "skip_reasons": {
                    "als-bryce-q4km:latest": (
                        "Known broken/incompatible weights; kept on skip list on every host."
                    )
                },
                "limits": {
                    "num_ctx": oc.get("num_ctx"),
                    "max_concurrent": oc.get("max_concurrent"),
                    "max_queue": oc.get("max_queue"),
                    "queue_timeout_sec": oc.get("queue_timeout_sec"),
                    "connect_timeout_sec": oc.get("connect_timeout_sec"),
                    "first_token_timeout_sec": oc.get("first_token_timeout_sec"),
                    "stream_inactivity_timeout_sec": oc.get("stream_inactivity_timeout_sec"),
                    "total_timeout_sec": oc.get("total_timeout_sec"),
                },
            }
            if skip:
                st.action = "Skipped models remain listed for honesty; do not select them."
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable via {base}: {type(e).__name__}: {e}"
    return st


async def probe_llama_cpp(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("llama_cpp")
    st.capabilities = ["chat", "openai_compat"]
    base = llama_cpp_base(cfg)
    lc = (cfg.get("providers") or {}).get("llama_cpp") or {}
    default_model = llama_cpp_model(cfg)
    display_name = str(lc.get("display_name") or default_model or "llama.cpp")
    if not base:
        st.state = "optional"
        st.detail = "not configured (optional) — connect Ollama or llama.cpp in Setup"
        st.action = "Open Setup to discover and select a local model server"
        return st
    if is_local_inference_url(base, cfg) and _local_blocked(cfg, "llama_cpp"):
        st.state = "disabled"
        st.detail = "Local inference is disabled in LAN/remote-only mode — providers.llama_cpp.base_url points at this computer"
        st.action = "Choose single-computer mode in Setup, or set a remote LAN OpenAI-compatible URL"
        st.extra = {"base_url": base, "remote": False, "blocked_local": True}
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            api_base = _openai_base(base)
            r = await client.get(f"{api_base}/models")
            st.latency_ms = (time.perf_counter() - t0) * 1000
            ctype = (r.headers.get("content-type") or "").lower()
            text = r.text or ""
            if r.status_code == 200 and "application/json" in ctype:
                data = r.json()
                raw_models = data.get("data") if isinstance(data.get("data"), list) else data.get("models") or []
                ids = [
                    (m.get("id") or m.get("name") or m.get("model"))
                    for m in raw_models
                    if isinstance(m, dict)
                ]
                ids = [str(x) for x in ids if x]
                # Exact health evidence: the configured default model must be
                # explicitly listed; an empty or different model list is not healthy.
                present = bool(default_model and default_model in ids)
                st.ok = bool(present)
                st.state = "healthy" if present else "degraded"
                if present:
                    st.detail = f"{display_name} ({default_model or 'model'}) ready via {base}"
                else:
                    st.detail = f"model {default_model} not listed via {base}; models: {ids}"
                    st.action = "Verify providers.llama_cpp.default_model matches the served llama.cpp alias"
                st.extra = {
                    "base_url": base,
                    "remote": True,
                    "remote_host": friendly_host(base),
                    "models": ids,
                    "default_model": default_model or None,
                    "display_name": display_name,
                    "model_present": bool(present),
                }
                try:
                    hr = await client.get(f"{base}/health")
                    if hr.status_code == 503 and "load" in (hr.text or "").lower():
                        st.ok = False
                        st.state = "loading"
                        st.detail = f"{display_name} is loading on {friendly_host(base)}"
                    elif hr.status_code >= 400:
                        st.ok = False
                        st.state = "degraded"
                        st.detail = f"{display_name} model list found but /health returned HTTP {hr.status_code}"
                except Exception as e:
                    st.ok = False
                    st.state = "degraded"
                    st.detail = f"{display_name} model list found but /health failed: {type(e).__name__}"
            elif r.status_code in (500, 503) and "load" in text.lower():
                st.ok = False
                st.state = "loading"
                st.detail = f"{display_name} is loading via {base}"
                st.action = "Wait for the Portable Bryce service to finish loading"
                st.extra = {"base_url": base, "remote": True, "remote_host": friendly_host(base), "default_model": default_model or None, "display_name": display_name}
            elif "text/html" in ctype or "<html" in text[:200].lower():
                st.state = "unavailable"
                st.detail = f"{base} reachable but not llama.cpp (got HTML)"
                st.action = "Verify the remote LAN llama.cpp server URL"
            else:
                st.state = "degraded"
                st.detail = f"HTTP {r.status_code}: {text[:160]}"
                st.extra = {"base_url": base, "remote": True, "remote_host": friendly_host(base), "default_model": default_model or None, "display_name": display_name}
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable: {type(e).__name__}: {e}"
        st.action = "Check the remote LAN llama.cpp server"
        st.extra = {"base_url": base, "remote": True, "remote_host": friendly_host(base), "default_model": default_model or None, "display_name": display_name}
    return st


async def probe_kayock_voice(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("kayock_voice")
    vc = (cfg.get("providers") or {}).get("kayock_voice", {})
    primary = (vc.get("base_url") or "").rstrip("/")
    fallback = (vc.get("fallback_base_url") or "").rstrip("/")
    if not primary and not fallback:
        st.state = "optional"
        st.detail = "not configured (optional) — text-only chat works without voice"
        st.action = "Optional: connect a local or LAN TTS service in Setup"
        return st
    candidates: list[tuple[str, str]] = []
    for base, path in (
        (primary, vc.get("health_path") or "/v2/health"),
        (fallback, vc.get("fallback_health_path") or "/health"),
    ):
        if not base:
            continue
        if is_local_inference_url(base, cfg) and not local_inference_allowed(cfg):
            log.warning("Ignoring Station-local voice endpoint for Ultra: %s", base)
            continue
        candidates.append((base, path))
    if not candidates:
        st.ok = False
        st.state = "disabled"
        st.detail = "Local inference is disabled in LAN/remote-only mode — voice endpoint points at this computer"
        st.action = "Choose single-computer mode in Setup, or set providers.kayock_voice.base_url to a remote LAN TTS server"
        st.extra = {"remote": False, "blocked_local": True}
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=4.0, verify=bool(vc.get("verify_tls", False))) as client:
            for base, path in candidates:
                r = await client.get(f"{base}{path}")
                st.latency_ms = (time.perf_counter() - t0) * 1000
                if r.status_code == 200:
                    st.ok = True
                    try:
                        body = r.json()
                    except Exception:
                        body = {}
                    st.state = "healthy"
                    st.capabilities = ["tts"]
                    st.detail = f"healthy via {base} ({friendly_host(base)})"
                    st.extra = {
                        "health": body,
                        "default_voice": vc.get("default_voice"),
                        "speak": f"{base}{vc.get('speak_path', '/speak')}",
                        "fallback": fallback if fallback and not is_local_inference_url(fallback, cfg) else None,
                        "base_url": base,
                        "remote": True,
                        "remote_host": friendly_host(base),
                        "sdk3": False,
                        "voices_url": vc.get("voices_url"),
                    }
                    return st
            st.state = "unavailable"
            st.detail = f"no healthy remote voice endpoint via {[b for b, _ in candidates]}"
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable: {type(e).__name__}: {e}"
    return st


async def probe_speech_adapter(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("speech_adapter")
    st.capabilities = ["tts_adapter"]
    sa = (cfg.get("providers") or {}).get("speech_adapter", {})
    if not sa.get("enabled"):
        st.state = "disabled"
        st.detail = "disabled by config — remote Portable Voice covers TTS"
        st.action = "Leave disabled; no Station speech process is used for Ultra"
        return st
    base = (sa.get("base_url") or "").rstrip("/")
    if not base:
        st.state = "optional"
        st.detail = "not configured"
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            # Probe several paths; detect wrong services honestly
            paths = ["/v1/models", "/health", "/api/health", "/"]
            last = None
            for path in paths:
                r = await client.get(f"{base}{path}")
                last = r
                st.latency_ms = (time.perf_counter() - t0) * 1000
                text = (r.text or "")[:240]
                lower = text.lower()
                if path == "/v1/models" and r.status_code == 200:
                    st.ok = True
                    st.state = "healthy"
                    st.detail = "v1/models ok"
                    st.extra = {"body_preview": text}
                    return st
                if "kayock writer" in lower or "<title>kayock writer" in lower:
                    st.state = "optional"
                    st.ok = False
                    st.detail = (
                        f"{base} is Kayock Writer (HTTP {r.status_code}) — not a speech adapter"
                    )
                    st.action = "Disable speech_adapter or point base_url at a real OpenAI-compat TTS adapter"
                    st.extra = {"detected": "kayock_writer", "path": path}
                    return st
            st.state = "unavailable"
            st.detail = (
                f"no speech API at {base} "
                f"(last HTTP {getattr(last, 'status_code', '?')})"
            )
            st.action = "Disable providers.speech_adapter.enabled — Voice SDK :8776 is the TTS path"
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable: {type(e).__name__}: {e}"
    return st


async def probe_optional(name: str, url: str, path: str = "/") -> ProviderStatus:
    st = ProviderStatus(name)
    if not url:
        st.detail = "not configured (graceful fallback)"
        return st
    base = url.rstrip("/")
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            r = await client.get(f"{base}{path}")
            st.latency_ms = (time.perf_counter() - t0) * 1000
            st.ok = r.status_code < 500
            st.detail = f"HTTP {r.status_code}"
    except Exception as e:
        st.detail = f"unreachable: {type(e).__name__}: {e}"
    return st


def _stt_token(cfg: dict) -> str:
    stt = (cfg.get("providers") or {}).get("stt", {}) or {}
    token = str(stt.get("token") or "").strip()
    if not token:
        env_name = str(stt.get("token_env") or "KPC_STT_WORKER_TOKEN")
        token = os.environ.get(env_name, "").strip()
    return token


def _stt_headers(cfg: dict, corr_id: str | None = None) -> dict[str, str]:
    headers: dict[str, str] = {}
    token = _stt_token(cfg)
    if token:
        headers["Authorization"] = f"Bearer {token}"
        headers["X-KVS-Token"] = token
    if corr_id:
        headers["X-KPC-Stt-Id"] = corr_id
        headers["X-KVS-Stt-Id"] = corr_id
    return headers


async def probe_stt(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("stt")
    st.capabilities = ["speech_to_text"]
    stt = (cfg.get("providers") or {}).get("stt", {}) or {}
    base = (stt.get("base_url") or "").rstrip("/")
    if not base:
        st.state = "optional"
        st.detail = "not configured — text-only chat works; browser speech remains available where supported"
        st.action = "Optional: connect a local STT service in Setup"
        return st
    if is_local_inference_url(base, cfg) and _local_blocked(cfg, "stt"):
        st.ok = False
        st.state = "disabled"
        st.detail = "Local inference is disabled in LAN/remote-only mode — providers.stt.base_url points at this computer"
        st.action = "Choose single-computer mode in Setup, or set a remote LAN STT worker"
        st.extra = {"base_url": base, "remote": False, "blocked_local": True}
        return st
    health_path = stt.get("health_path") or "/health"
    token = _stt_token(cfg)
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            r = await client.get(f"{base}{health_path}", headers=_stt_headers(cfg) or None)
            if r.status_code == 200:
                body = r.json()
                nested = (body.get("stt") or {}) if isinstance(body, dict) else {}
                ok = bool(nested.get("ok") if isinstance(nested, dict) and "ok" in nested else True)
                st.ok = ok
                st.state = "healthy" if ok else "degraded"
                st.detail = (nested.get("detail") if isinstance(nested, dict) else None) or (
                    f"remote STT worker healthy via {base} ({friendly_host(base)})"
                )
                st.extra = {
                    "sdk_stt": nested,
                    "base_url": base,
                    "remote": True,
                    "remote_host": friendly_host(base),
                    "token_configured": bool(token),
                    "transcribe_url": f"{base}{stt.get('transcribe_path') or '/v1/audio/transcriptions'}",
                }
            elif r.status_code in (401, 403):
                st.state = "auth_required"
                st.detail = f"HTTP {r.status_code} — remote STT worker token required"
                st.action = "Set KPC_STT_WORKER_TOKEN from the existing Portable worker config"
            else:
                st.state = "unavailable"
                st.detail = f"HTTP {r.status_code} from {base}{health_path}"
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable via {base}: {type(e).__name__}: {e}"
    return st


_status_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_GATHER_CACHE_TTL = 3.0


async def _probe_als(cfg: dict) -> ProviderStatus:
    als_cfg = (cfg.get("providers") or {}).get("als", {})
    als = ProviderStatus("als")
    als.capabilities = ["agents", "missions"]
    if not als_cfg.get("enabled"):
        als.state = "disabled"
        als.detail = (
            "disabled — Portable ALS (:8796) requires auth token; "
            "enable only with verified API contract + token"
        )
        als.action = "Set providers.als.enabled + base_url + token after pairing"
    else:
        base = (als_cfg.get("base_url") or "").rstrip("/")
        token = als_cfg.get("token") or als_cfg.get("api_token") or ""
        if not base:
            als.state = "optional"
            als.detail = "enabled but base_url empty"
        else:
            try:
                headers = {}
                if token:
                    headers["Authorization"] = f"Bearer {token}"
                async with httpx.AsyncClient(timeout=3.0) as client:
                    r = await client.get(f"{base}/api/health", headers=headers)
                    als.latency_ms = None
                    if r.status_code in (401, 403):
                        als.state = "auth_required"
                        als.detail = f"HTTP {r.status_code} — ALS token required"
                        als.action = "Provide providers.als.token from Portable ALS"
                    elif r.status_code == 200:
                        als.ok = True
                        als.state = "healthy"
                        als.detail = f"healthy via {base}"
                    else:
                        als.state = "unavailable"
                        als.detail = f"HTTP {r.status_code}"
            except Exception as e:
                als.state = "unavailable"
                als.detail = f"unreachable: {type(e).__name__}: {e}"
    return als


async def _probe_samwise_memory(cfg: dict) -> ProviderStatus:
    mem_cfg = (cfg.get("providers") or {}).get("samwise_memory", {})
    smem = ProviderStatus("samwise_memory")
    smem.capabilities = ["memory"]
    if not mem_cfg.get("enabled"):
        smem.state = "optional"
        smem.ok = True  # local SQLite is the working path
        smem.detail = "using local SQLite memory (Samwise Memory Core not wired)"
        smem.action = "Optional: enable after Memory Core HTTP contract is verified"
        smem.extra = {"fallback": "sqlite"}
    else:
        smem = await probe_optional("samwise_memory", mem_cfg.get("base_url") or "", "/health")
        smem.state = "healthy" if smem.ok else "unavailable"
    return smem


async def _probe_localforge() -> ProviderStatus:
    lf = ProviderStatus("localforge_companion")
    lf.capabilities = ["ide_companion"]
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get("http://127.0.0.1:7337/health")
            if r.status_code == 200:
                body = r.json()
                lf.ok = True
                lf.state = "auth_required"
                lf.detail = (
                    f"healthy {body.get('name')} {body.get('version')} "
                    f"(paired={body.get('paired')}) — API routes require browser pairing code"
                )
                lf.action = "Pair browser in LocalForge companion console before calling /api/*"
                lf.extra = {
                    "health": {
                        k: body.get(k)
                        for k in ("ok", "name", "version", "paired", "platform")
                    }
                }
            else:
                lf.state = "unavailable"
                lf.detail = f"HTTP {r.status_code}"
    except Exception as e:
        lf.state = "unavailable"
        lf.detail = f"unreachable: {type(e).__name__}: {e}"
    return lf


def _status_cache_key(cfg: dict) -> str:
    import json as _json

    p = (cfg.get("providers") or {})
    keys = {
        k: {kk: (p.get(k) or {}).get(kk) for kk in ("base_url", "fallback_base_url", "default_model", "enabled", "verify_tls")}
        for k in ("ollama", "llama_cpp", "kayock_voice", "stt", "als", "samwise_mcp", "samwise_memory", "qdrant", "speech_adapter")
    }
    return _json.dumps(keys, sort_keys=True, default=str)


async def gather_status(cfg: dict) -> dict[str, Any]:
    from . import intelligence as intel

    key = _status_cache_key(cfg)
    now = time.monotonic()
    cached = _status_cache.get(key)
    if cached and now - cached[0] < _GATHER_CACHE_TTL:
        return {**cached[1], "_cached": True}

    async def _safe_probe(fn, default_name, *args):
        try:
            return await asyncio.wait_for(fn(*args), timeout=6.0)
        except Exception as e:
            st = ProviderStatus(default_name)
            st.state = "unavailable"
            st.detail = f"probe failed: {type(e).__name__}: {e}"
            return st

    ollama, voice, adapter, llama, als, mcp_info, smem, qinfo, stt, lf = await asyncio.gather(
        _safe_probe(probe_ollama, "ollama", cfg),
        _safe_probe(probe_kayock_voice, "kayock_voice", cfg),
        _safe_probe(probe_speech_adapter, "speech_adapter", cfg),
        _safe_probe(probe_llama_cpp, "llama_cpp", cfg),
        _safe_probe(_probe_als, "als", cfg),
        _safe_probe(intel.samwise_mcp_status, "samwise_mcp", cfg),
        _safe_probe(_probe_samwise_memory, "samwise_memory", cfg),
        _safe_probe(intel.qdrant_status, "qdrant", cfg),
        _safe_probe(probe_stt, "stt", cfg),
        _safe_probe(_probe_localforge, "localforge_companion"),
    )
    if isinstance(mcp_info, ProviderStatus):
        mcp_info = {"ok": mcp_info.ok, "state": mcp_info.state, "detail": mcp_info.detail}
    elif not isinstance(mcp_info, dict):
        mcp_info = {}
    mcp = ProviderStatus("samwise_mcp")
    mcp.ok = bool(mcp_info.get("ok"))
    mcp.state = mcp_info.get("state") or "disabled"
    mcp.detail = mcp_info.get("detail") or ""
    mcp.capabilities = ["mcp_tools_restricted"]
    mcp.extra = {k: v for k, v in (mcp_info or {}).items() if k not in ("ok", "state", "detail")}
    if mcp.state == "disabled":
        mcp.action = "Bridge runs on Windows (:8793/mcp typically); not inventing a live endpoint"

    if isinstance(qinfo, ProviderStatus):
        qinfo = {"ok": qinfo.ok, "state": qinfo.state, "detail": qinfo.detail}
    elif not isinstance(qinfo, dict):
        qinfo = {}
    qdrant = ProviderStatus("qdrant")
    qdrant.ok = bool(qinfo.get("ok"))
    qdrant.state = qinfo.get("state") or "optional"
    qdrant.detail = qinfo.get("detail") or ""
    qdrant.capabilities = ["semantic_memory"]
    qdrant.extra = {k: v for k, v in qinfo.items() if k not in ("ok", "state", "detail")}
    if qdrant.state == "optional":
        qdrant.action = "Enable providers.qdrant.enabled to use pocket_companion_memory (separate from nomad_knowledge_base)"

    out = {
        "ollama": ollama.as_dict(),
        "llama_cpp": llama.as_dict(),
        "kayock_voice": voice.as_dict(),
        "speech_adapter": adapter.as_dict(),
        "als": als.as_dict(),
        "samwise_mcp": mcp.as_dict(),
        "samwise_memory": smem.as_dict(),
        "qdrant": qdrant.as_dict(),
        "stt": stt.as_dict(),
        "localforge_companion": lf.as_dict(),
        "intelligence": {
            "profiles": intel.list_profiles(cfg),
            "active": ((cfg.get("intelligence") or {}).get("profile") or "smart"),
        },
    }
    _status_cache[key] = (now, out)
    return {**out, "_cached": False}


def format_stt_error(exc: BaseException) -> str:
    """Human-readable STT failure (never a bare 'offline')."""
    msg = str(exc) or type(exc).__name__
    # Prefer FastAPI/httpx response bodies when present
    lower = msg.lower()
    if "audio convert failed" in lower or "ebml" in lower:
        return (
            "Audio convert failed on Portable Craft STT (ffmpeg) — the uploaded recording was not a valid "
            "container. Pocket Companion STT should send 16 kHz mono WAV (hard-refresh "
            "to pick up voice.js). Classic browser recognition remains available. "
            f"Detail: {msg[:400]}"
        )
    if "worker token" in lower or "401" in lower or "auth" in lower:
        return "STT worker authentication failed (check KPC_STT_WORKER_TOKEN for the Portable worker)."
    if "connect" in lower or "unreachable" in lower or "timed out" in lower:
        return (
            "STT upstream unreachable (remote Portable worker :8780). "
            f"Detail: {msg[:400]}"
        )
    return f"STT failed: {msg[:600]}"


async def stt_path_health(cfg: dict) -> dict[str, Any]:
    """Probe Pocket → remote Portable worker → Craft STT (no Station proxy)."""
    stt = (cfg.get("providers") or {}).get("stt") or {}
    base = (stt.get("base_url") or "").rstrip("/")
    out: dict[str, Any] = {
        "ok": False,
        "path": "pocket → portable-worker → craft-stt",
        "base": base,
        "sdk_base": None,
        "steps": {},
    }
    if not base:
        out["detail"] = "No STT endpoint configured. Text-only chat works normally."
        return out
    if is_local_inference_url(base, cfg) and not local_inference_allowed(cfg):
        out["detail"] = "Local inference is disabled in LAN/remote-only mode — STT base points at this computer."
        return out
    health_path = stt.get("health_path") or "/health"
    headers = _stt_headers(cfg)
    import io
    import struct
    import wave

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(f"{base}{health_path}", headers=headers or None)
            out["steps"]["worker_health"] = {"status": r.status_code, "ms": None}
            if r.status_code in (401, 403):
                out["detail"] = f"Remote STT worker HTTP {r.status_code} — token required (set KPC_STT_WORKER_TOKEN)"
                return out
            body = {}
            if r.status_code == 200:
                try:
                    body = r.json()
                except Exception:
                    body = {}
                nested = body.get("stt") if isinstance(body, dict) else {}
                if isinstance(nested, dict):
                    out["steps"]["worker_stt"] = nested
                out["model"] = nested if isinstance(nested, dict) else body
            else:
                out["detail"] = f"Remote STT health HTTP {r.status_code}"
                return out
            # Lightweight round-trip: tiny silence WAV (0.2s) — proves multipart path
            buf = io.BytesIO()
            with wave.open(buf, "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(16000)
                w.writeframes(struct.pack("<" + "h" * 3200, *([0] * 3200)))
            wav = buf.getvalue()
            t0 = time.perf_counter()
            path = stt.get("transcribe_path") or "/v1/audio/transcriptions"
            tr = await client.post(
                f"{base}{path}",
                params={"language": "en"},
                files={"file": ("health.wav", wav, "audio/wav")},
                headers=headers or None,
            )
            ms = round((time.perf_counter() - t0) * 1000)
            out["steps"]["roundtrip"] = {
                "status": tr.status_code,
                "ms": ms,
                "body_preview": (tr.text or "")[:240],
            }
            if tr.status_code >= 400:
                out["ok"] = False
                out["detail"] = f"STT round-trip HTTP {tr.status_code}: {(tr.text or '')[:300]}"
            else:
                out["ok"] = True
                out["detail"] = f"Remote STT path healthy via {friendly_host(base)} (round-trip {ms}ms)"
    except Exception as e:
        out["ok"] = False
        out["detail"] = format_stt_error(e)
    return out


async def transcribe_wav(
    cfg: dict,
    audio: bytes,
    *,
    filename: str = "audio.webm",
    language: str = "en",
    content_type: str = "application/octet-stream",
    corr_id: str | None = None,
) -> dict:
    """POST audio to the remote LAN STT worker (Portable :8780); never Station."""
    from . import vocab as vocab_mod

    stt = (cfg.get("providers") or {}).get("stt") or {}
    voice = (cfg.get("providers") or {}).get("kayock_voice") or {}
    bases: list[str] = []
    for candidate in (
        (stt.get("base_url") or "").rstrip("/"),
        (voice.get("base_url") or "").rstrip("/"),
    ):
        if not candidate or candidate in bases:
            continue
        if is_local_inference_url(candidate, cfg) and not local_inference_allowed(cfg):
            log.warning("Ignoring Station-local STT endpoint for Ultra: %s", candidate)
            continue
        bases.append(candidate)
    if not bases:
        raise RuntimeError(
            "No remote LAN STT endpoint configured (Station inference disabled)."
        )
    path = stt.get("transcribe_path") or "/v1/audio/transcriptions"
    errors: list[str] = []
    hops: list[dict[str, Any]] = []
    prompt = vocab_mod.initial_prompt()
    headers = _stt_headers(cfg, corr_id)
    _verify = stt.get("verify_tls")
    if _verify is None:
        _verify = voice.get("verify_tls")
    if _verify is None:
        _verify = (cfg.get("tls") or {}).get("verify", False)
    async with httpx.AsyncClient(timeout=float(stt.get("timeout_sec") or 120), verify=bool(_verify)) as client:
        for base in bases:
            url = base if base.endswith(path) else f"{base}{path}"
            t0 = time.perf_counter()
            try:
                data = {"prompt": prompt} if prompt else None
                r = await client.post(
                    url,
                    params={"language": language},
                    files={"file": (filename, audio, content_type)},
                    data=data,
                    headers=headers or None,
                )
                ms = round((time.perf_counter() - t0) * 1000, 1)
                body_preview = (r.text or "")[:500]
                hop = {
                    "hop": "pocket→portable-worker",
                    "url": url,
                    "status": r.status_code,
                    "ms": ms,
                    "corr_id": corr_id,
                    "body_preview": body_preview,
                }
                hops.append(hop)
                if r.status_code >= 400:
                    detail = ""
                    try:
                        detail = str((r.json() or {}).get("detail") or r.text)
                    except Exception:
                        detail = r.text
                    errors.append(f"{url} HTTP {r.status_code}: {detail[:400]}")
                    continue
                body = r.json()
                body["_proxy"] = "pocket-companion"
                body["_upstream"] = url
                body["corr_id"] = corr_id or body.get("corr_id")
                body["hops"] = hops + list(body.get("hops") or [])
                return vocab_mod.enrich_stt_result(body)
            except Exception as e:
                ms = round((time.perf_counter() - t0) * 1000, 1)
                hops.append(
                    {
                        "hop": "pocket→portable-worker",
                        "url": url,
                        "status": None,
                        "ms": ms,
                        "corr_id": corr_id,
                        "error": str(e)[:400],
                    }
                )
                errors.append(f"{url}: {e}")
    err = RuntimeError("; ".join(errors) if errors else "no STT endpoints configured")
    err.hops = hops  # type: ignore[attr-defined]
    raise err


async def _resolve_speak_voice_alias(client: httpx.AsyncClient, url: str, voice: str) -> str | None:
    """Resolve a Portable profile name (e.g. fenrir) to its engine voice (am_fenrir).

    Some Portable /speak builds accept only raw Kokoro voice ids while /voices
    exposes profile aliases. Only called after a remote 404 "Unknown voice" so
    live routes that already accept the profile name are untouched.
    """
    if not voice or "/" in voice:
        return None
    base = url.rsplit("/speak", 1)[0] if url.endswith("/speak") else url.rsplit("/", 1)[0]
    for path in ("/voices", "/api/v1/voices"):
        try:
            r = await client.get(f"{base}{path}")
            if r.status_code >= 400:
                continue
            data = r.json() or {}
            profiles = data.get("profiles") if isinstance(data, dict) else None
            if isinstance(profiles, dict):
                entry = profiles.get(voice)
                if isinstance(entry, dict):
                    alias = str(entry.get("voice") or "").strip()
                    if alias and alias != voice:
                        return alias
            rows = data.get("voices") if isinstance(data, dict) else None
            if isinstance(rows, list):
                for row in rows:
                    if isinstance(row, dict) and row.get("id") == voice:
                        alias = str(row.get("voice") or row.get("engine_voice") or "").strip()
                        if alias and alias != voice:
                            return alias
        except Exception as e:
            log.info("Voice alias lookup failed at %s%s: %s", base, path, e)
    return None


async def speak_wav(cfg: dict, text: str, voice: str | None = None, speed: float | None = None) -> bytes:
    vc = (cfg.get("providers") or {}).get("kayock_voice", {})
    path = vc.get("speak_path") or "/speak"
    candidates: list[str] = []
    for base in (
        (vc.get("base_url") or "").rstrip("/"),
        (vc.get("fallback_base_url") or "").rstrip("/"),
    ):
        if not base or base in candidates:
            continue
        if is_local_inference_url(base, cfg) and not local_inference_allowed(cfg):
            log.warning("Ignoring Station-local TTS endpoint for Ultra: %s", base)
            continue
        candidates.append(f"{base}{path}")
    portable = (vc.get("portable_speak_url") or "").strip()
    if portable:
        pbase = _host_of(portable)
        if pbase and not (is_local_inference_url(portable, cfg) and not local_inference_allowed(cfg)):
            full = portable if portable.rstrip("/").endswith("/speak") else portable.rstrip("/") + "/speak"
            if full not in candidates:
                candidates.append(full)
        else:
            log.warning("Ignoring Station-local portable_speak_url for Ultra: %s", portable)
    if not candidates:
        raise RuntimeError(
            "No remote LAN TTS endpoint configured (Station inference disabled)."
        )
    payload = {
        "text": text,
        "voice": voice or vc.get("default_voice") or "am_onyx",
        "speed": speed if speed is not None else vc.get("default_speed", 1.0),
        "priority": "interactive",
        "app": vc.get("app_id") or "pocket-companion",
    }
    errors: list[str] = []
    _verify = vc.get("verify_tls")
    if _verify is None:
        _verify = (cfg.get("tls") or {}).get("verify", False)
    async with httpx.AsyncClient(timeout=90.0, verify=bool(_verify)) as client:
        for url in candidates:
            try:
                r = await client.post(url, json=payload)
                # Compatible profile-name fallback for Portable TTS builds whose
                # /speak only accepts raw engine voices. No config or live route change.
                if r.status_code == 404 and "unknown voice" in (r.text or "").lower():
                    alias = await _resolve_speak_voice_alias(client, url, str(payload.get("voice") or ""))
                    if alias:
                        log.info("Portable TTS voice alias fallback: %s -> %s", payload.get("voice"), alias)
                        retry_payload = {**payload, "voice": alias}
                        r = await client.post(url, json=retry_payload)
                r.raise_for_status()
                return r.content
            except Exception as e:
                errors.append(f"{url}: {e}")
    raise RuntimeError("Remote TTS failed: " + "; ".join(errors))


async def discover_voices(cfg: dict) -> dict:
    """Use remote Portable voice list (Portable adapter :8768); never Station SDK."""
    vc = (cfg.get("providers") or {}).get("kayock_voice", {})
    primary = (vc.get("base_url") or "").rstrip("/")
    adapter = (vc.get("voices_url") or "").rstrip("/")
    from . import personality as persona

    _verify = vc.get("verify_tls")
    if _verify is None:
        _verify = (cfg.get("tls") or {}).get("verify", False)
    async with httpx.AsyncClient(timeout=8.0, verify=bool(_verify)) as client:
        if primary and not (is_local_inference_url(primary, cfg) and not local_inference_allowed(cfg)):
            try:
                r = await client.get(f"{primary}/api/v1/voices")
                if r.status_code == 200:
                    data = r.json()
                    data["face_voice_defaults"] = persona.FACE_VOICE_DEFAULTS
                    data["personalities"] = persona.list_personalities()
                    return data
            except Exception as e:
                log.info("Remote primary voices unavailable: %s", e)
        if not adapter or (is_local_inference_url(adapter, cfg) and not local_inference_allowed(cfg)):
            return {
                "ok": False,
                "count": 0,
                "voices": [],
                "detail": "No TTS voices endpoint configured. Text-only chat works normally.",
                "face_voice_defaults": persona.FACE_VOICE_DEFAULTS,
                "personalities": persona.list_personalities(),
            }
        try:
            r = await client.get(adapter)
            r.raise_for_status()
            raw = r.json()
            rows = raw.get("data") or []
            engines: dict[str, int] = {}
            voices = []
            for row in rows:
                eng = (row.get("engine") or "unknown").lower()
                engines[eng] = engines.get(eng, 0) + 1
                voices.append(
                    {
                        "id": row.get("voice"),
                        "name": row.get("name") or row.get("voice"),
                        "engine": eng,
                        "lang": row.get("lang") or "en",
                        "langs": row.get("langs") or [row.get("lang") or "en"],
                        "source": "portable-adapter",
                    }
                )
            return {
                "ok": True,
                "count": len(voices),
                "engines": engines,
                "voices": voices,
                "source": adapter,
                "face_voice_defaults": persona.FACE_VOICE_DEFAULTS,
                "personalities": persona.list_personalities(),
            }
        except Exception as e:
            return {
                "ok": False,
                "count": 0,
                "voices": [],
                "detail": str(e),
                "face_voice_defaults": persona.FACE_VOICE_DEFAULTS,
                "personalities": persona.list_personalities(),
            }


def _ollama_options(cfg: dict) -> dict:
    oc = (cfg.get("providers") or {}).get("ollama", {}) or {}
    raw_ctx = int(oc.get("num_ctx") or 2048)
    opts = {
        # Always bound context and keep inference on CPU on the LAN model host.
        "num_ctx": max(512, min(raw_ctx, 3072)),
        "temperature": float(oc.get("temperature") or 0.6),
        "num_gpu": int(oc.get("num_gpu") if oc.get("num_gpu") is not None else 0),
        "num_thread": int(oc.get("num_thread") or 6),
    }
    if oc.get("num_predict") is not None:
        opts["num_predict"] = max(32, min(1024, int(oc["num_predict"])))
    return opts


def estimate_tokens(text: str) -> int:
    """Conservative token estimate (~4 chars/token plus word overhead)."""
    n = len(text or "")
    return max(1, (n + 3) // 4)


def trim_messages_for_latency(
    messages: list[dict[str, str]],
    *,
    max_history: int = 8,
    max_chars: int = 480,
) -> list[dict[str, str]]:
    """Keep system + last N turns. Never truncate system or the newest turn."""
    if not messages:
        return messages
    system = [m for m in messages if m.get("role") == "system"][:1]
    rest = [m for m in messages if m.get("role") != "system"]
    # Keep trailing turns only
    rest = rest[-max_history:]
    out = list(system)
    last_idx = len(rest) - 1
    for idx, m in enumerate(rest):
        content = m.get("content") or ""
        if idx != last_idx and len(content) > max_chars:
            content = content[: max_chars - 1].rstrip() + "…"
        out.append({"role": m["role"], "content": content})
    return out


def _bound_messages(
    messages: list[dict[str, str]],
    *,
    max_total_chars: int = 6000,
    max_context_tokens: int | None = None,
    max_turn_chars: int = 480,
    reserve_output_tokens: int = 260,
) -> list[dict[str, str]]:
    """Model-aware context budget: keep full system + newest user turn.

    Oldest history is dropped first. Essential system instructions and the
    newest user question are never character-sliced.
    """
    if not messages:
        return messages
    if max_context_tokens is not None:
        budget_tokens = max(256, int(max_context_tokens) - int(reserve_output_tokens))
    else:
        budget_tokens = max(256, int(max_total_chars) // 4 - int(reserve_output_tokens))
    system = [m for m in messages if m.get("role") == "system"][:1]
    rest = [m for m in messages if m.get("role") != "system"]
    if not rest:
        return list(system)
    sys_tokens = sum(estimate_tokens(m.get("content") or "") for m in system)
    last_tokens = estimate_tokens(rest[-1].get("content") or "")
    remaining = max(0, budget_tokens - sys_tokens - last_tokens)
    kept_rev: list[dict[str, str]] = []
    for m in reversed(rest[:-1]):
        content = m.get("content") or ""
        if len(content) > max_turn_chars:
            content = content[: max_turn_chars - 1].rstrip() + "…"
        tok = estimate_tokens(content)
        if tok > remaining:
            if kept_rev:
                break
            # Oldest-most turn does not fit even after dropping others.
            continue
        kept_rev.append({"role": m.get("role") or "user", "content": content})
        remaining -= tok
    kept_rev.reverse()
    newest = {"role": rest[-1].get("role") or "user", "content": rest[-1].get("content") or ""}
    # Newest message is never truncated, even if the configured window is tiny.
    return list(system) + kept_rev + [newest]


async def chat_stream_ollama(
    cfg: dict,
    messages: list[dict[str, str]],
    model: str | None = None,
    *,
    profile: dict | None = None,
) -> AsyncIterator[str]:
    oc = (cfg.get("providers") or {}).get("ollama", {}) or {}
    base = (oc.get("base_url") or "").rstrip("/")
    assert_remote_inference_url(base, cfg, "chat")
    model = model or (profile or {}).get("model") or oc.get("default_model") or "qwen3.5:4b"
    skip = set(oc.get("skip_models") or [])
    if model in skip:
        raise RuntimeError(
            f"Model {model} is on the skip list (known incompatible weights)."
        )
    max_hist = int(
        (profile or {}).get("max_history_messages")
        or oc.get("max_history_messages")
        or 6
    )
    messages = trim_messages_for_latency(messages, max_history=min(max_hist, 8))
    messages = _bound_messages(
        messages,
        max_total_chars=int(oc.get("max_context_chars") or 6000),
        max_context_tokens=max(512, min(int(oc.get("num_ctx") or 2048), 3072)),
    )
    keep_alive = oc.get("keep_alive") or "5m"
    opts = _ollama_options(cfg)
    if profile:
        if profile.get("num_ctx") is not None:
            opts["num_ctx"] = max(512, min(int(profile["num_ctx"]), 3072))
        if profile.get("temperature") is not None:
            opts["temperature"] = float(profile["temperature"])
        if profile.get("num_predict") is not None:
            opts["num_predict"] = max(32, min(1024, int(profile["num_predict"])))
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": True,
        "keep_alive": keep_alive,
        "options": opts,
    }
    # Disable qwen3.x thinking so tokens go to user-visible content.
    payload["think"] = bool(oc.get("think", False))
    connect = float(oc.get("connect_timeout_sec") or 5)
    first_token = float(oc.get("first_token_timeout_sec") or 45)
    read_timeout = max(first_token, float(oc.get("stream_inactivity_timeout_sec") or 45))
    total_timeout = float(oc.get("total_timeout_sec") or 120)
    deadline = time.perf_counter() + total_timeout
    timeout = httpx.Timeout(connect=connect, read=read_timeout, write=10.0, pool=connect)
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream(
            "POST", f"{base}/api/chat", json=payload
        ) as resp:
            if resp.status_code >= 400:
                body = await resp.aread()
                raise RuntimeError(
                    f"LAN model {friendly_host(base)} HTTP {resp.status_code}: {body[:300]!r}"
                )
            yielded = False
            thinking_tail = ""
            async for line in resp.aiter_lines():
                if time.perf_counter() > deadline:
                    raise TimeoutError(
                        f"LAN model {model} exceeded {int(total_timeout)}s total timeout"
                    )
                if not line:
                    continue
                import json

                try:
                    data = json.loads(line)
                except Exception:
                    continue
                if data.get("error"):
                    raise RuntimeError(str(data["error"]))
                msg = data.get("message") or {}
                piece = msg.get("content") or ""
                if piece:
                    yielded = True
                    yield piece
                # Keep a short thinking tail for honest empty-content errors.
                think = msg.get("thinking") or ""
                if think:
                    thinking_tail = (thinking_tail + think)[-800:]
                if data.get("done"):
                    if not yielded:
                        hint = (
                            " (had thinking tokens)" if thinking_tail.strip() else ""
                        )
                        raise RuntimeError(
                            f"Ollama model {model} returned empty content{hint}"
                        )
                    break


async def chat_stream_llama_cpp(
    cfg: dict,
    messages: list[dict[str, str]],
    model: str | None = None,
    *,
    profile: dict | None = None,
) -> AsyncIterator[str]:
    """Stream real OpenAI-compatible /v1/chat/completions tokens from remote llama.cpp."""
    import json

    lc = (cfg.get("providers") or {}).get("llama_cpp") or {}
    base = _openai_base(llama_cpp_base(cfg))
    assert_remote_inference_url(base, cfg, "chat")
    model = (model or llama_cpp_model(cfg) or "").strip()
    if not model:
        raise RuntimeError("No remote Bryce/llama.cpp conversation model configured.")
    max_hist = int(
        (profile or {}).get("max_history_messages")
        or lc.get("max_history_messages")
        or 6
    )
    max_tokens = int(
        (profile or {}).get("num_predict")
        or lc.get("max_tokens")
        or 260
    )
    max_tokens = max(32, min(1024, max_tokens))
    messages = trim_messages_for_latency(messages, max_history=min(max_hist, 8))
    messages = _bound_messages(
        messages,
        max_total_chars=int(lc.get("max_context_chars") or 6000),
        max_context_tokens=max(256, int(lc.get("max_context_chars") or 6000) // 4),
        reserve_output_tokens=max_tokens,
    )
    temperature = float(
        (profile or {}).get("temperature")
        if (profile or {}).get("temperature") is not None
        else lc.get("temperature", 0.6)
    )
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": True,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    connect = float(lc.get("connect_timeout_sec") or 5)
    first_token = float(lc.get("first_token_timeout_sec") or 45)
    read_timeout = max(first_token, float(lc.get("stream_inactivity_timeout_sec") or 45))
    total_timeout = float(lc.get("total_timeout_sec") or 120)
    deadline = time.perf_counter() + total_timeout
    timeout = httpx.Timeout(connect=connect, read=read_timeout, write=10.0, pool=connect)
    yielded = False
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream(
            "POST", f"{base}/chat/completions", json=payload
        ) as resp:
            if resp.status_code >= 400:
                body = await resp.aread()
                raise RuntimeError(
                    f"LAN model {friendly_host(base)} HTTP {resp.status_code}: {body[:300]!r}"
                )
            async for line in resp.aiter_lines():
                if time.perf_counter() > deadline:
                    raise TimeoutError(
                        f"LAN model {model} exceeded {int(total_timeout)}s total timeout"
                    )
                line = (line or "").strip()
                if not line or not line.startswith("data:"):
                    continue
                chunk = line[5:].strip()
                if chunk == "[DONE]":
                    break
                try:
                    data = json.loads(chunk)
                except Exception:
                    continue
                if isinstance(data, dict) and data.get("error"):
                    err = data["error"]
                    raise RuntimeError(str(err.get("message") if isinstance(err, dict) else err))
                choices = data.get("choices") if isinstance(data, dict) else None
                if not choices:
                    continue
                ch = choices[0] or {}
                delta = ch.get("delta") or {}
                piece = delta.get("content") or ""
                if piece:
                    yielded = True
                    yield piece
                if ch.get("finish_reason"):
                    break
    if not yielded:
        raise RuntimeError(f"llama.cpp model {model} returned empty content")


async def chat_complete_openai_compat(
    base_url: str, messages: list[dict[str, str]], model: str, cfg: dict | None = None
) -> str:
    base = _openai_base(base_url)
    if is_local_inference_url(base, cfg) and not local_inference_allowed(cfg):
        raise LocalInferenceBlocked(
            "Local inference is disabled in LAN/remote-only mode: OpenAI-compatible chat URL points at this computer."
        )
    async with httpx.AsyncClient(timeout=90.0) as client:
        r = await client.post(
            f"{base}/chat/completions",
            json={"model": model, "messages": messages, "stream": False},
        )
        r.raise_for_status()
        data = r.json()
        return data["choices"][0]["message"]["content"]


def system_prompt(
    cfg: dict,
    memory_block: str,
    mode: str,
    *,
    personality_profile: dict | None = None,
) -> str:
    companion = cfg.get("companion") or {}
    name = companion.get("name") or "Pocket"
    personality = companion.get("personality") or "warm and curious"
    mode_hints = {
        "desktop": "You are a desktop desk companion. Be engaging and present.",
        "bedside": "Bedside mode: keep replies soft, short, and calm. Prefer restful tone.",
        "portable": "Portable/battery mode: keep replies brief to save power.",
        "starship": "Starship Computer mode: Federation LCARS-inspired tone — precise, helpful, lightly formal.",
    }
    parts = [
        f"You are {name}, a local-first animated AI pocket companion.",
        f"Base personality: {personality}",
        mode_hints.get(mode, mode_hints["desktop"]),
        "You run fully on the user's LAN. Prefer honesty about local capabilities.",
        "Keep spoken replies reasonably short unless asked for detail.",
        "Never invent that remote paid APIs are required.",
        "Face theme and TTS voice are cosmetic — they do not change your tools, memory, or intelligence.",
    ]
    if personality_profile and personality_profile.get("style"):
        from .personality import style_block

        parts.append(style_block(personality_profile))
    if memory_block:
        parts.append(memory_block)
    try:
        import datetime as _dt

        tz_name = str(companion.get("timezone") or "").strip()
        if tz_name:
            from zoneinfo import ZoneInfo

            tz = ZoneInfo(tz_name)
            now = _dt.datetime.now(tz)
            tz_label = tz_name
        else:
            now = _dt.datetime.now().astimezone()
            tz_label = now.tzname() or "local"
        parts.append(
            f"Current date/time: {now.strftime('%Y-%m-%d %H:%M %A')} ({tz_label}). "
            "Use this when the user asks about the date, time, or relative days."
        )
    except Exception:
        pass
    return "\n".join(parts)
