"""Portable first-run setup, discovery, resources and capability detection.

No paid API, no model download without the operator's choice, and no
machine-specific lab host is assumed. Synthetic/local endpoints can be used for
discovery and tests.
"""
from __future__ import annotations

import asyncio
import copy
import os
import platform
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from . import __version__
from . import providers as prov
from . import vision as vis
from .config import local_inference_allowed, save_config

STATE_READY = "ready"
STATE_NOT_CONFIGURED = "not_configured"
STATE_UNAVAILABLE = "unavailable"
STATE_DISABLED = "intentionally_disabled"

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "0.0.0.0", "ip6-localhost"}

# Common local service endpoints. These are only candidates; a service is
# reported only when it actually answers.
LOCAL_OLLAMA_CANDIDATES = (
    "http://127.0.0.1:11434",
    "http://localhost:11434",
)
LOCAL_LLAMA_CANDIDATES = (
    "http://127.0.0.1:8080",
    "http://127.0.0.1:8081",
    "http://127.0.0.1:8000",
    "http://127.0.0.1:11435",
)
LOCAL_TTS_CANDIDATES = (
    "http://127.0.0.1:8880",
    "http://127.0.0.1:8766",
)
LOCAL_STT_CANDIDATES = ("http://127.0.0.1:8780",)


# ---------- system resources ----------


def _cpu_model() -> str:
    try:
        text = Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="ignore")
        for line in text.splitlines():
            if line.lower().startswith("model name"):
                return line.split(":", 1)[1].strip()
    except Exception:
        pass
    return platform.processor() or platform.machine() or "unknown CPU"


def _ram_gb() -> tuple[float, float]:
    """Return (total_gb, available_gb)."""
    try:
        info = Path("/proc/meminfo").read_text(encoding="utf-8", errors="ignore")
        vals: dict[str, int] = {}
        for line in info.splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                parts = v.strip().split()
                if parts and parts[0].isdigit():
                    vals[k] = int(parts[0]) * 1024
        total = vals.get("MemTotal", 0)
        avail = vals.get("MemAvailable", vals.get("MemFree", 0))
        if total:
            return round(total / 1e9, 1), round(avail / 1e9, 1)
    except Exception:
        pass
    try:
        pages = os.sysconf("SC_PHYS_PAGES")
        psize = os.sysconf("SC_PAGE_SIZE")
        total = pages * psize
        return round(total / 1e9, 1), round(total / 1e9, 1)
    except Exception:
        return 0.0, 0.0


def _detect_gpus() -> list[dict[str, Any]]:
    gpus: list[dict[str, Any]] = []
    exe = shutil.which("nvidia-smi")
    if exe:
        try:
            out = subprocess.run(
                [exe, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                capture_output=True,
                text=True,
                timeout=3,
                check=False,
            )
            for line in (out.stdout or "").splitlines():
                parts = [p.strip() for p in line.split(",")]
                if len(parts) >= 2 and parts[0]:
                    try:
                        mem_mb = float(parts[1])
                    except ValueError:
                        mem_mb = 0.0
                    gpus.append(
                        {
                            "name": parts[0],
                            "memory_gb": round(mem_mb / 1024, 1),
                            "source": "nvidia-smi",
                        }
                    )
        except Exception:
            pass
    if not gpus:
        # Lightweight fallback: report an AMD/Intel DRM card if present.
        try:
            for card in sorted(Path("/sys/class/drm").glob("card[0-9]*")):
                vendor = (card / "device" / "vendor").read_text().strip()
                if vendor == "0x10de":
                    gpus.append({"name": "NVIDIA GPU", "memory_gb": 0.0, "source": "sysfs"})
                elif vendor == "0x1002":
                    gpus.append({"name": "AMD GPU", "memory_gb": 0.0, "source": "sysfs"})
                elif vendor == "0x8086":
                    gpus.append({"name": "Intel GPU", "memory_gb": 0.0, "source": "sysfs"})
        except Exception:
            pass
    return gpus


def system_resources() -> dict[str, Any]:
    total, avail = _ram_gb()
    cpus = os.cpu_count() or 1
    gpus = _detect_gpus()
    vram = max([float(g.get("memory_gb") or 0) for g in gpus] or [0.0])
    if total and total < 8:
        tier = "lightweight"
        models = ["llama3.2:1b", "qwen2.5:1.5b", "gemma3:1b"]
        stack = [
            "Text-only chat with a 1-2B model (4-bit quantization)",
            "Local STT: whisper.cpp tiny/base (optional)",
            "Local OCR: tesseract (optional)",
            "Skip local vision models; use a remote/LAN vision worker if needed",
        ]
        summary = "Modest machine: start with a small 1-2B model and text-only chat."
    elif total < 16:
        tier = "balanced"
        models = ["llama3.2:3b", "qwen2.5:3b", "phi3:mini", "qwen2.5-coder:3b"]
        stack = [
            "Chat with a 3-4B model (4-bit quantization)",
            "Local STT: whisper.cpp small/base (optional)",
            "Local TTS: lightweight Kokoro-compatible service (optional)",
            "Local OCR: tesseract (optional)",
        ]
        summary = "Balanced machine: a 3-4B model gives good replies; add voice/OCR as needed."
    else:
        tier = "capable"
        models = ["llama3.1:8b", "qwen2.5:7b", "qwen3:8b", "llama3.2:3b"]
        stack = [
            "Chat with a 7-8B model (4-bit quantization)",
            "Local TTS: Kokoro-compatible service (optional)",
            "Local STT: whisper.cpp medium/small (optional)",
            "Local OCR: tesseract (optional)",
            "Optional local vision model only when a GPU with enough VRAM is available",
        ]
        summary = "Capable machine: 7-8B models are practical; voice and vision can be added."
    if vram >= 8:
        models = ["llama3.1:8b", "qwen2.5:7b", "llama3.2:3b"] + models
        summary += f" GPU detected ({int(vram)} GB VRAM) can speed up inference."
    elif gpus:
        summary += " GPU detected, but VRAM was not reported; verify before using larger models."
    return {
        "platform": platform.platform(),
        "cpu": {"count": cpus, "model": _cpu_model()},
        "ram": {"total_gb": total, "available_gb": avail},
        "gpus": gpus,
        "vram_gb": vram,
        "tier": tier,
        "recommendation": {
            "summary": summary,
            "suggested_models": models,
            "suggested_stack": stack,
            "note": "Pocket never downloads models automatically. Pull or serve a model, then select it below.",
        },
    }


# ---------- endpoint helpers ----------


def _norm_url(url: str) -> str:
    return (url or "").strip().rstrip("/")


def _is_local_url(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower().strip("[]")
    except Exception:
        return True
    if not host:
        return True
    if host in LOCAL_HOSTS or host.startswith("127."):
        return True
    try:
        local_ips = prov._local_ips(None)
        if host in local_ips:
            return True
    except Exception:
        pass
    return False


def validate_endpoint_url(url: str, *, allow_local: bool) -> tuple[str | None, str | None]:
    """Return (normalized_url, error). Empty url returns (None, None)."""
    raw = (url or "").strip()
    if not raw:
        return None, None
    try:
        p = urlparse(raw)
    except Exception:
        return None, "Endpoint URL is not valid."
    if p.scheme not in ("http", "https"):
        return None, "Endpoint URL must start with http:// or https://."
    if not p.hostname:
        return None, "Endpoint URL must include a host name or IP address."
    if p.username or p.password:
        return None, "Endpoint URL must not contain credentials."
    if p.query or p.fragment:
        return None, "Endpoint URL must not include a query string or fragment."
    if not allow_local and _is_local_url(raw):
        return None, (
            "This endpoint is on this computer. Choose single-computer mode in Setup "
            "to allow local inference, or enter a LAN server address."
        )
    return raw.rstrip("/"), None


def discovery_urls(cfg: dict[str, Any] | None, *, mode: str = "standalone",
                   extra: list[str] | None = None) -> list[dict[str, str]]:
    """Build candidate endpoints from config, env and common local ports."""
    out: list[dict[str, str]] = []
    seen: set[str] = set()

    def add(url: str, source: str, hint: str = "") -> None:
        u = _norm_url(url)
        if not u or u in seen:
            return
        seen.add(u)
        out.append({"url": u, "source": source, "hint": hint})

    providers = (cfg or {}).get("providers") or {}
    for key in ("ollama", "llama_cpp"):
        base = _norm_url((providers.get(key) or {}).get("base_url") or "")
        if base:
            add(base, f"configured:{key}", "from config")
    for item in str(os.environ.get("KPC_DISCOVERY_ENDPOINTS") or "").split(","):
        if item.strip():
            add(item.strip(), "env", "KPC_DISCOVERY_ENDPOINTS")
    for u in extra or []:
        if u.strip():
            add(u.strip(), "manual", "entered by operator")
    for u in LOCAL_OLLAMA_CANDIDATES:
        add(u, "local-scan", "common Ollama port")
    for u in LOCAL_LLAMA_CANDIDATES:
        add(u, "local-scan", "common llama.cpp port")
    return out


async def probe_catalog(base_url: str, *, timeout: float = 2.5) -> dict[str, Any]:
    """Probe one endpoint for Ollama or OpenAI-compatible (llama.cpp) models."""
    base = _norm_url(base_url)
    t0 = time.perf_counter()
    result: dict[str, Any] = {
        "url": base,
        "ok": False,
        "kind": "unknown",
        "models": [],
        "detail": "",
        "latency_ms": None,
        "local": _is_local_url(base),
    }
    if not base:
        result["detail"] = "empty endpoint"
        return result
    v1 = base if base.endswith("/v1") else f"{base}/v1"
    root = base[:-3] if base.endswith("/v1") else base
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            # 1. Ollama native API.
            try:
                r = await client.get(f"{root}/api/tags")
                if r.status_code == 200:
                    data = r.json()
                    rows = data.get("models") if isinstance(data, dict) else None
                    if isinstance(rows, list):
                        models = []
                        for m in rows:
                            if not isinstance(m, dict):
                                continue
                            name = m.get("name") or m.get("model") or ""
                            if not name:
                                continue
                            det = m.get("details") if isinstance(m.get("details"), dict) else {}
                            is_embed = "embed" in name.lower() or "nomic-embed" in name.lower()
                            models.append(
                                {
                                    "id": name,
                                    "name": name,
                                    "provider": "ollama",
                                    "size_bytes": m.get("size"),
                                    "modified_at": m.get("modified_at"),
                                    "family": det.get("family"),
                                    "parameter_size": det.get("parameter_size"),
                                    "quantization": det.get("quantization_level"),
                                    "embedding_only": is_embed,
                                }
                            )
                        version = None
                        try:
                            vr = await client.get(f"{root}/api/version")
                            if vr.status_code == 200:
                                version = vr.json().get("version")
                        except Exception:
                            pass
                        result.update(
                            {
                                "ok": True,
                                "kind": "ollama",
                                "provider": "ollama",
                                "version": version,
                                "models": models,
                                "detail": f"Ollama reachable — {len(models)} model(s) listed",
                                "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                            }
                        )
                        return result
            except Exception:
                pass
            # 2. OpenAI-compatible /v1/models (llama.cpp server, others).
            try:
                r = await client.get(f"{v1}/models")
                ctype = (r.headers.get("content-type") or "").lower()
                if r.status_code == 200 and "json" in ctype:
                    data = r.json()
                    rows = data.get("data") if isinstance(data, dict) and isinstance(data.get("data"), list) else (
                        data.get("models") if isinstance(data, dict) and isinstance(data.get("models"), list) else []
                    )
                    models = []
                    for m in rows:
                        if isinstance(m, dict):
                            mid = m.get("id") or m.get("name") or m.get("model")
                        else:
                            mid = str(m)
                        if mid:
                            models.append(
                                {
                                    "id": str(mid),
                                    "name": str(mid),
                                    "provider": "llama_cpp",
                                    "embedding_only": "embed" in str(mid).lower(),
                                }
                            )
                    health = None
                    try:
                        hr = await client.get(f"{root}/health")
                        health = hr.status_code
                    except Exception:
                        pass
                    result.update(
                        {
                            "ok": True,
                            "kind": "llama_cpp",
                            "provider": "llama_cpp",
                            "models": models,
                            "health_status": health,
                            "detail": f"OpenAI-compatible server reachable — {len(models)} model(s) listed",
                            "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                        }
                    )
                    return result
                if r.status_code in (500, 503) and "load" in (r.text or "").lower():
                    result.update(
                        {
                            "ok": False,
                            "kind": "llama_cpp",
                            "provider": "llama_cpp",
                            "state": "unavailable",
                            "detail": "Model server is reachable but still loading.",
                            "latency_ms": round((time.perf_counter() - t0) * 1000, 1),
                        }
                    )
                    return result
                if r.status_code == 200 and "html" in ctype:
                    result["detail"] = "Reachable but returned a web page, not a model API."
                    return result
                result["detail"] = f"HTTP {r.status_code} — not a recognized Ollama or OpenAI-compatible API"
            except Exception as exc:
                result["detail"] = f"unreachable: {type(exc).__name__}"
            result["latency_ms"] = round((time.perf_counter() - t0) * 1000, 1)
    except Exception as exc:
        result["detail"] = f"probe error: {type(exc).__name__}: {exc}"
    return result


async def discover(cfg: dict[str, Any], *, mode: str | None = None,
                   extra: list[str] | None = None) -> dict[str, Any]:
    m = mode or ((cfg.get("deployment") or {}).get("mode") or "lan")
    allow_local = m == "standalone"
    candidates = discovery_urls(cfg, mode=m, extra=extra)
    sem = asyncio.Semaphore(8)

    async def one(item: dict[str, str]) -> dict[str, Any]:
        async with sem:
            res = await probe_catalog(item["url"])
            res["source"] = item["source"]
            res["hint"] = item["hint"]
            res["usable"] = bool(res.get("ok")) and (allow_local or not res.get("local"))
            if res.get("ok") and not res["usable"]:
                res["detail"] += " · local endpoint not allowed in LAN/remote-only mode"
            return res

    endpoints = await asyncio.gather(*(one(c) for c in candidates))
    return {
        "ok": True,
        "mode": m,
        "allow_local_inference": allow_local,
        "endpoints": list(endpoints),
        "found": [e for e in endpoints if e.get("ok")],
        "usable": [e for e in endpoints if e.get("usable")],
        "detail": (
            f"{len([e for e in endpoints if e.get('usable')])} usable model service(s) found"
        ),
    }


# ---------- capability detection ----------


def _map_state(raw: str, *, configured: bool, optional: bool = True) -> str:
    if raw in ("healthy", "ready"):
        return STATE_READY
    if raw in ("disabled",):
        return STATE_DISABLED
    if raw in ("optional", "not_configured", "not configured"):
        return STATE_NOT_CONFIGURED
    if raw in ("auth_required", "degraded", "unavailable", "loading"):
        if not configured:
            return STATE_NOT_CONFIGURED
        return STATE_UNAVAILABLE
    return STATE_READY if configured else STATE_NOT_CONFIGURED


def _cap(state: str, label: str, detail: str, action: str = "", **extra: Any) -> dict[str, Any]:
    return {
        "state": state,
        "label": label,
        "detail": detail,
        "action": action,
        **extra,
    }


async def capabilities(cfg: dict[str, Any], *, status: dict[str, Any] | None = None) -> dict[str, Any]:
    """Classify every capability as ready / not_configured / unavailable / intentionally_disabled."""
    st = status if status is not None else await prov.gather_status(cfg)
    providers = cfg.get("providers") or {}
    oc = providers.get("ollama") or {}
    lc = providers.get("llama_cpp") or {}
    vc = providers.get("kayock_voice") or {}
    stt_cfg = providers.get("stt") or {}
    vision_cfg = cfg.get("vision") or {}

    # Chat: either chat provider ready.
    ol = st.get("ollama") or {}
    lcst = st.get("llama_cpp") or {}
    chat_provider = (cfg.get("setup") or {}).get("chat_provider") or ""
    chat_configured = bool(oc.get("base_url") or (lc.get("base_url") and lc.get("default_model")))
    if chat_provider == "ollama":
        primary = ol
        primary_name = "ollama"
        configured = bool(oc.get("base_url"))
    elif chat_provider == "llama_cpp":
        primary = lcst
        primary_name = "llama_cpp"
        configured = bool(lc.get("base_url") and lc.get("default_model"))
    elif lc.get("base_url") and lc.get("default_model"):
        primary = lcst
        primary_name = "llama_cpp"
        configured = True
    else:
        primary = ol
        primary_name = "ollama"
        configured = bool(oc.get("base_url"))
    # Readiness follows the selected/default chat provider, not any other
    # provider that may still be configured from an earlier setup choice.
    chat_ready = bool(primary.get("ok"))
    if chat_ready:
        chat_cap = _cap(
            STATE_READY,
            "Text chat ready",
            primary.get("detail") or "Model server reachable",
            provider=primary_name,
        )
    elif not chat_configured:
        chat_cap = _cap(
            STATE_NOT_CONFIGURED,
            "No chat model connected",
            "Pocket needs an Ollama or OpenAI-compatible llama.cpp server for chat. Offline tools, games, memory and Life tools still work.",
            "Open Setup to connect a model, or install Ollama / llama.cpp and point Setup at it.",
            provider=None,
        )
    elif primary.get("state") == "disabled" and primary.get("blocked_local"):
        chat_cap = _cap(
            STATE_DISABLED,
            "Local inference disabled",
            primary.get("detail") or "Local inference is disabled in LAN/remote-only mode.",
            "Choose single-computer mode in Setup, or use a LAN model server.",
            provider=primary_name,
        )
    else:
        chat_cap = _cap(
            STATE_UNAVAILABLE,
            "Chat model unavailable",
            primary.get("detail") or "Configured model server is not reachable.",
            primary.get("action") or "Check that the model server is running and reachable.",
            provider=primary_name,
        )

    # Voice output (TTS).
    voice = st.get("kayock_voice") or {}
    adapter = st.get("speech_adapter") or {}
    voice_configured = bool(vc.get("base_url") or vc.get("fallback_base_url") or adapter.get("ok"))
    if voice.get("ok"):
        voice_cap = _cap(STATE_READY, "Voice output ready", voice.get("detail") or "TTS reachable", provider="kayock_voice")
    elif not voice_configured and not adapter.get("ok") and adapter.get("state") in ("disabled", "optional", None):
        voice_cap = _cap(
            STATE_NOT_CONFIGURED,
            "Voice output not configured",
            "Text-only chat is fully supported. Speech output is optional.",
            "Optional: connect a local TTS service in Setup.",
            provider=None,
        )
    elif voice.get("state") == "disabled" and voice.get("blocked_local"):
        voice_cap = _cap(STATE_DISABLED, "Local voice disabled", voice.get("detail") or "Local voice endpoint blocked by policy.", "Use single-computer mode or a LAN TTS server.", provider="kayock_voice")
    else:
        voice_cap = _cap(
            STATE_UNAVAILABLE,
            "Voice output unavailable",
            voice.get("detail") or "Configured TTS endpoint is not reachable.",
            voice.get("action") or "Check the TTS service or disable voice in Setup.",
            provider="kayock_voice",
        )

    # Speech input (STT).
    s_st = st.get("stt") or {}
    stt_configured = bool(stt_cfg.get("base_url"))
    if s_st.get("ok"):
        stt_cap = _cap(STATE_READY, "Speech input ready", s_st.get("detail") or "STT reachable", provider="stt")
    elif not stt_configured:
        stt_cap = _cap(
            STATE_NOT_CONFIGURED,
            "Speech input not configured",
            "Text chat, buttons and offline tools work without speech input. Browser speech recognition may still work where the browser supports it.",
            "Optional: connect a local OpenAI-compatible STT service in Setup.",
            provider=None,
        )
    elif s_st.get("state") == "disabled" and s_st.get("blocked_local"):
        stt_cap = _cap(STATE_DISABLED, "Local speech input disabled", s_st.get("detail") or "Local STT endpoint blocked by policy.", "Use single-computer mode or a LAN STT server.", provider="stt")
    else:
        stt_cap = _cap(
            STATE_UNAVAILABLE,
            "Speech input unavailable",
            s_st.get("detail") or "Configured STT endpoint is not reachable.",
            s_st.get("action") or "Check the STT service or disable speech input in Setup.",
            provider="stt",
        )

    # Vision and OCR.
    vision_enabled = bool(vision_cfg.get("enabled"))
    vstatus: dict[str, Any] = {}
    if vision_enabled:
        try:
            vstatus = await vis.status(cfg, max_age=15.0)
        except Exception as exc:
            vstatus = {"ok": False, "state": "unavailable", "detail": f"{type(exc).__name__}: {exc}"}
    local_tesseract = bool(shutil.which("tesseract"))
    if not vision_enabled:
        vision_cap = _cap(
            STATE_NOT_CONFIGURED if not (vision_cfg.get("ssh_host") or vision_cfg.get("base_url")) else STATE_DISABLED,
            "Vision not enabled",
            "Vision and OCR are optional. Camera stays local and text-only chat works normally.",
            "Optional: configure a vision/OCR worker in Setup.",
            provider=None,
        )
    elif not (vision_cfg.get("ssh_host") or vision_cfg.get("base_url")):
        vision_cap = _cap(
            STATE_NOT_CONFIGURED,
            "Vision worker not configured",
            "Vision is enabled but no worker endpoint is set.",
            "Set a vision worker host/URL in Setup or leave vision off.",
        )
    elif vstatus.get("ok"):
        vision_cap = _cap(STATE_READY, "Vision ready", vstatus.get("detail") or "Vision worker ready", provider=vision_cfg.get("transport"))
    else:
        vision_cap = _cap(
            STATE_UNAVAILABLE,
            "Vision unavailable",
            vstatus.get("detail") or "Vision worker not reachable.",
            "Start the vision worker or disable vision in Setup.",
            provider=vision_cfg.get("transport"),
        )
    ocr_ready = bool(vstatus.get("ocr_ok") or ("ocr" in str(vstatus.get("detail", "")).lower() and vstatus.get("ok"))) or local_tesseract
    if ocr_ready:
        ocr_cap = _cap(
            STATE_READY,
            "OCR ready",
            "Local tesseract OCR is available." if local_tesseract else (vstatus.get("detail") or "OCR ready on vision worker"),
            provider="tesseract" if local_tesseract else (vision_cfg.get("transport") or "vision"),
        )
    elif vision_enabled and not (vision_cfg.get("ssh_host") or vision_cfg.get("base_url")):
        ocr_cap = _cap(
            STATE_NOT_CONFIGURED,
            "OCR not configured",
            "Install tesseract locally or configure a vision worker. OCR is optional.",
            "Optional: install tesseract-ocr, or configure the vision worker.",
        )
    else:
        ocr_cap = _cap(
            STATE_NOT_CONFIGURED,
            "OCR not configured",
            "Install tesseract locally or configure a vision worker. OCR is optional.",
            "Optional: install tesseract-ocr, or configure the vision worker.",
        )

    # Memory / internet / bridge.
    memory_cap = _cap(STATE_READY, "Local memory ready", "Conversations, facts and reminders are stored locally in SQLite.", provider="sqlite")
    tools_cfg = cfg.get("tools") or {}
    if tools_cfg.get("internet_enabled"):
        internet_cap = _cap(STATE_READY, "Internet lookup enabled", "Internet lookup and weather are enabled by the operator.", "Optional: disable anytime in Setup.")
    else:
        internet_cap = _cap(
            STATE_DISABLED,
            "Offline mode (intentional)",
            "Internet and weather lookup are intentionally off. This is not a failure; the companion works offline.",
            "Optional: enable internet/weather in Setup if you want it.",
        )
    sb = cfg.get("samwise_bridge") or {}
    token_env = sb.get("token_env") or "KPC_SAMWISE_BRIDGE_TOKEN"
    bridge_configured = bool(sb.get("token") or os.environ.get(token_env) or (providers.get("samwise_mcp") or {}).get("enabled"))
    if bridge_configured:
        bridge_cap = _cap(STATE_NOT_CONFIGURED, "Bridge optional", "Samwise Bridge token is present; pair a tab when you want to use it.", "Optional: use Enable Samwise in the companion.", provider="samwise_bridge")
    else:
        bridge_cap = _cap(
            STATE_NOT_CONFIGURED,
            "Bridge not configured (optional)",
            "Samwise Bridge is optional. Pocket works fully without it.",
            "Optional: set KPC_SAMWISE_BRIDGE_TOKEN and pair a tab.",
        )
    capabilities_map = {
        "chat": chat_cap,
        "voice_output": voice_cap,
        "speech_input": stt_cap,
        "vision": vision_cap,
        "ocr": ocr_cap,
        "memory": memory_cap,
        "offline_tools": _cap(STATE_READY, "Offline tools ready", "Life tools, notes, timers, flashcards, clock and games work with no internet or model."),
        "internet": internet_cap,
        "bridge": bridge_cap,
    }
    return capabilities_map


def current_summary(cfg: dict[str, Any]) -> dict[str, Any]:
    """Non-secret current settings for the Setup form (never tokens)."""
    p = cfg.get("providers") or {}
    tools = cfg.get("tools") or {}
    v = cfg.get("vision") or {}
    sb = cfg.get("samwise_bridge") or {}
    token_env = sb.get("token_env") or "KPC_SAMWISE_BRIDGE_TOKEN"
    return {
        "providers": {
            "ollama": {
                "base_url": (p.get("ollama") or {}).get("base_url") or "",
                "default_model": (p.get("ollama") or {}).get("default_model") or "",
            },
            "llama_cpp": {
                "base_url": (p.get("llama_cpp") or {}).get("base_url") or "",
                "default_model": (p.get("llama_cpp") or {}).get("default_model") or "",
                "display_name": (p.get("llama_cpp") or {}).get("display_name") or "",
            },
            "kayock_voice": {
                "base_url": (p.get("kayock_voice") or {}).get("base_url") or "",
                "default_voice": (p.get("kayock_voice") or {}).get("default_voice") or "",
            },
            "stt": {"base_url": (p.get("stt") or {}).get("base_url") or ""},
        },
        "vision": {
            "enabled": bool(v.get("enabled")),
            "transport": v.get("transport") or "portable_ssh",
            "ssh_host": v.get("ssh_host") or "",
            "base_url": v.get("base_url") or "",
        },
        "tools": {
            "internet_enabled": bool(tools.get("internet_enabled")),
            "weather_location": tools.get("weather_location") or "",
        },
        "bridge_configured": bool(sb.get("token") or os.environ.get(token_env)),
    }


def setup_status(cfg: dict[str, Any]) -> dict[str, Any]:
    setup = cfg.get("setup") or {}
    providers = cfg.get("providers") or {}
    vision = cfg.get("vision") or {}
    any_provider = any(
        bool((providers.get(k) or {}).get("base_url"))
        for k in ("ollama", "llama_cpp", "kayock_voice", "stt", "embeddings")
    ) or bool(vision.get("ssh_host"))
    completed = bool(setup.get("completed"))
    existing = bool(any_provider and not completed)
    if existing:
        completed = True
    return {
        "completed": completed,
        "existing_configuration": existing,
        "migrated_legacy": existing,
        "mode": (cfg.get("deployment") or {}).get("mode") or setup.get("mode") or "lan",
        "allow_local_inference": local_inference_allowed(cfg),
        "chat_provider": setup.get("chat_provider") or "",
        "wizard_version": setup.get("wizard_version") or "2.2",
        "version": __version__,
        "notice": (
            "Existing configuration detected and preserved. Setup changes are explicit and a config backup is written first."
            if existing
            else ""
        ),
    }


# ---------- connection test and apply ----------


def _clean_mode(mode: str | None) -> str:
    return "standalone" if str(mode or "").strip().lower() in ("standalone", "single", "local") else "lan"


async def test_connection(cfg: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    mode = _clean_mode(payload.get("mode"))
    allow_local = mode == "standalone"
    provider = str(payload.get("provider") or "").strip().lower()
    raw_url = str(payload.get("base_url") or "").strip()
    model = str(payload.get("model") or "").strip()
    steps: dict[str, Any] = {}
    url, err = validate_endpoint_url(raw_url, allow_local=allow_local)
    if err:
        return {"ok": False, "steps": steps, "detail": err}
    if not url:
        return {"ok": False, "steps": steps, "detail": "Enter a model server URL first."}
    cat = await probe_catalog(url, timeout=4.0)
    steps["reachability"] = {
        "ok": bool(cat.get("ok")),
        "url": url,
        "detail": cat.get("detail"),
        "latency_ms": cat.get("latency_ms"),
        "kind": cat.get("kind"),
    }
    if not cat.get("ok"):
        return {"ok": False, "steps": steps, "detail": cat.get("detail") or "Model server is not reachable."}
    ids = [m["id"] for m in cat.get("models") or []]
    if provider and cat.get("kind") and provider != cat.get("kind"):
        steps["provider_mismatch"] = f"Selected {provider}, detected {cat.get('kind')} at this URL."
    model_ok = bool(model and model in ids)
    if not model and ids:
        model_ok = True
        model = ids[0]
    steps["model"] = {
        "ok": model_ok,
        "selected": model or None,
        "available": ids,
        "detail": (
            f"Model {model} is listed."
            if model_ok
            else ("No chat model is listed on this server." if not ids else f"Model {model} is not in the catalog: {ids}")
        ),
    }
    ok = bool(cat.get("ok") and model_ok and (not provider or not cat.get("kind") or provider == cat.get("kind")))
    return {
        "ok": ok,
        "mode": mode,
        "allow_local_inference": allow_local,
        "provider": provider or cat.get("kind"),
        "detected_kind": cat.get("kind"),
        "base_url": url,
        "model": model or None,
        "models": cat.get("models") or [],
        "steps": steps,
        "detail": "Connection test passed." if ok else "Connection test found a problem. Check the steps.",
    }


def apply_setup(cfg: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Apply explicit setup choices to a copy of the config and save atomically.

    Untouched config sections and user data are preserved. A timestamped backup
    is written before the config file is replaced.
    """
    mode = _clean_mode(payload.get("mode"))
    allow_local = mode == "standalone"
    provider = str(payload.get("provider") or "").strip().lower()
    if provider not in ("ollama", "llama_cpp", "none", ""):
        raise ValueError("provider must be ollama, llama_cpp or none")
    new_cfg = copy.deepcopy(cfg)
    existing_allow = local_inference_allowed(cfg)
    dep = new_cfg.setdefault("deployment", {})
    dep["mode"] = mode
    dep["allow_local_inference"] = allow_local
    dep["profile"] = "standalone" if mode == "standalone" else "lan"

    # Chat provider selection.
    raw_url = str(payload.get("base_url") or "").strip()
    model = str(payload.get("model") or "").strip()
    providers = new_cfg.setdefault("providers", {})
    setup_section = new_cfg.setdefault("setup", {})
    if provider in ("ollama", "llama_cpp"):
        url, err = validate_endpoint_url(raw_url, allow_local=allow_local)
        if err:
            raise ValueError(err)
        if not url:
            raise ValueError("A model server URL is required for the selected provider.")
        if not model:
            raise ValueError("Select a model from the discovered catalog.")
        if provider == "ollama":
            oc = providers.setdefault("ollama", {})
            oc["base_url"] = url
            oc["default_model"] = model
            oc["require_remote"] = not allow_local
        else:
            lc = providers.setdefault("llama_cpp", {})
            lc["base_url"] = url
            lc["default_model"] = model
            display = str(payload.get("display_name") or "").strip()
            if display:
                lc["display_name"] = display
            elif not lc.get("display_name") or lc.get("display_name") == "Bryce ALS Q4_K_M":
                lc["display_name"] = model
            lc["require_remote"] = not allow_local
        setup_section["chat_provider"] = provider
    elif provider == "none":
        # Only record "none" when nothing was configured before; keep existing
        # working configuration unless the operator explicitly changes it.
        if not (providers.get("ollama") or {}).get("base_url") and not (
            providers.get("llama_cpp") or {}
        ).get("base_url"):
            setup_section["chat_provider"] = "none"
    else:
        setup_section["chat_provider"] = setup_section.get("chat_provider") or ""

    # Voice output.
    voice = payload.get("voice")
    if isinstance(voice, dict):
        vc = providers.setdefault("kayock_voice", {})
        if voice.get("enabled"):
            vurl, verr = validate_endpoint_url(str(voice.get("base_url") or ""), allow_local=allow_local)
            if verr:
                raise ValueError("Voice: " + verr)
            if vurl:
                vc["base_url"] = vurl
                vc["require_remote"] = not allow_local
                if voice.get("default_voice"):
                    vc["default_voice"] = str(voice["default_voice"]).strip()
                if voice.get("voices_url") is not None:
                    rows, verr2 = validate_endpoint_url(str(voice.get("voices_url") or ""), allow_local=allow_local)
                    if verr2:
                        raise ValueError("Voice voices URL: " + verr2)
                    vc["voices_url"] = rows or ""
            elif not vc.get("base_url"):
                raise ValueError("Voice is enabled but no TTS URL was provided.")
        else:
            vc["base_url"] = ""
            vc["fallback_base_url"] = ""
            vc["portable_speak_url"] = ""
            vc["voices_url"] = ""
            providers.setdefault("speech_adapter", {})["enabled"] = False

    # Speech input.
    stt = payload.get("stt")
    if isinstance(stt, dict):
        sc = providers.setdefault("stt", {})
        if stt.get("enabled"):
            surl, serr = validate_endpoint_url(str(stt.get("base_url") or ""), allow_local=allow_local)
            if serr:
                raise ValueError("Speech input: " + serr)
            if surl:
                sc["base_url"] = surl
                sc["require_remote"] = not allow_local
            elif not sc.get("base_url"):
                raise ValueError("Speech input is enabled but no STT URL was provided.")
        else:
            sc["base_url"] = ""

    # Vision / OCR.
    vision = payload.get("vision")
    if isinstance(vision, dict):
        vsec = new_cfg.setdefault("vision", {})
        if vision.get("enabled"):
            vsec["enabled"] = True
            transport = str(vision.get("transport") or vsec.get("transport") or "portable_ssh")
            vsec["transport"] = transport
            if transport == "http":
                vurl, verr = validate_endpoint_url(str(vision.get("base_url") or vsec.get("base_url") or ""), allow_local=allow_local)
                if verr:
                    raise ValueError("Vision: " + verr)
                if not vurl:
                    raise ValueError("Vision with http transport needs a base_url.")
                vsec["base_url"] = vurl
            else:
                host = str(vision.get("ssh_host") or vsec.get("ssh_host") or "").strip()
                if not host:
                    raise ValueError("Vision with SSH transport needs a worker host (user@host).")
                vsec["ssh_host"] = host
                if vision.get("worker_path"):
                    vsec["worker_path"] = str(vision["worker_path"]).strip()
        else:
            vsec["enabled"] = False

    # Optional internet/weather.
    tools = payload.get("tools")
    if isinstance(tools, dict):
        tsec = new_cfg.setdefault("tools", {})
        tsec["internet_enabled"] = bool(tools.get("internet_enabled"))
        if tools.get("weather_location") is not None:
            tsec["weather_location"] = str(tools.get("weather_location") or "").strip()

    # Local embeddings stay opt-in and follow the same policy.
    emb = providers.get("embeddings")
    if isinstance(emb, dict) and emb.get("enabled") and emb.get("base_url"):
        if _is_local_url(str(emb["base_url"])) and not allow_local:
            emb["enabled"] = False
    if isinstance(emb, dict) and emb.get("require_remote") is not None:
        emb["require_remote"] = not allow_local

    setup_section.update(
        {
            "completed": True,
            "mode": mode,
            "wizard_version": "2.2",
            "completed_at": time.time(),
        }
    )
    backup_path = save_config(new_cfg, backup_label="setup")
    return {
        "ok": True,
        "setup": setup_status(new_cfg),
        "deployment": new_cfg.get("deployment"),
        "backup_file": Path(backup_path).name if backup_path else "",
        "config": new_cfg,
        "note": "Setup saved. Untouched settings and user data were preserved.",
        "previous_allow_local_inference": existing_allow,
    }


def suggest_optional_stack(cfg: dict[str, Any]) -> list[dict[str, Any]]:
    """Return optional install suggestions for local providers (no auto-install)."""
    return [
        {
            "id": "ollama",
            "name": "Ollama",
            "capability": "chat",
            "required": False,
            "install": "Install Ollama from https://ollama.com, then run: ollama pull llama3.2:3b",
            "endpoint": "http://127.0.0.1:11434 (single-computer) or http://<LAN-IP>:11434 (LAN)",
            "note": "Pocket never downloads a model automatically. Choose a model you pulled.",
        },
        {
            "id": "llama_cpp",
            "name": "llama.cpp server",
            "capability": "chat",
            "required": False,
            "install": "Run llama-server from https://github.com/ggml-org/llama.cpp with an OpenAI-compatible endpoint, for example: llama-server -m model.gguf --host 0.0.0.0 --port 8080 --alias my-model",
            "endpoint": "http://127.0.0.1:8080 (single-computer) or http://<LAN-IP>:8080 (LAN)",
            "note": "Select the served model alias from the discovered catalog.",
        },
        {
            "id": "tts",
            "name": "Local text-to-speech",
            "capability": "voice_output",
            "required": False,
            "install": "Run a Kokoro-compatible TTS server (for example Kokoro-FastAPI via Docker) or a Kayock-compatible /speak service. The public Kayock Voice repository could not be verified, so only generic compatible instructions are provided.",
            "endpoint": "http://127.0.0.1:8880 or your /speak service URL",
            "note": "Optional. Text-only chat works with no TTS.",
        },
        {
            "id": "stt",
            "name": "Local speech-to-text",
            "capability": "speech_input",
            "required": False,
            "install": "Run an OpenAI-compatible STT worker exposing /health and /v1/audio/transcriptions (for example whisper.cpp server or a compatible local worker).",
            "endpoint": "http://127.0.0.1:8780 or your STT service URL",
            "note": "Optional. Typing and browser speech still work.",
        },
        {
            "id": "ocr_vision",
            "name": "OCR and vision",
            "capability": "vision",
            "required": False,
            "install": "Install tesseract-ocr locally for OCR. For image understanding, configure the Pocket vision worker over SSH or a compatible vision worker.",
            "endpoint": "local tesseract binary or vision worker host",
            "note": "Optional. Camera stays local and text-only chat works without vision.",
        },
        {
            "id": "internet",
            "name": "Internet and weather",
            "capability": "internet",
            "required": False,
            "install": "No account needed. Enable internet lookup in Setup and set an optional weather location.",
            "endpoint": "n/a",
            "note": "Off by default. Offline mode is intentional, not a failure.",
        },
    ]
