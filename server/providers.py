"""Verified provider clients with honest status reporting."""

from __future__ import annotations

import logging
import time
from typing import Any, AsyncIterator

import httpx

log = logging.getLogger("kpc.providers")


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
    base = (cfg.get("providers") or {}).get("ollama", {}).get("base_url", "").rstrip("/")
    if not base:
        st.detail = "not configured"
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            r = await client.get(f"{base}/api/tags")
            st.latency_ms = (time.perf_counter() - t0) * 1000
            if r.status_code != 200:
                st.detail = f"HTTP {r.status_code}"
                return st
            models = [m.get("name") for m in (r.json().get("models") or [])]
            skip = set(
                (cfg.get("providers") or {})
                .get("ollama", {})
                .get("skip_models", [])
            )
            usable = [m for m in models if m not in skip]
            # Embedding-only models are listed but not chat-routable
            chat = [
                m
                for m in usable
                if "embed" not in (m or "").lower() and "nomic-embed" not in (m or "")
            ]
            st.ok = True
            st.state = "healthy" if chat else "degraded"
            st.capabilities = ["chat", "embeddings"] if any("embed" in (m or "") for m in models) else ["chat"]
            st.detail = (
                f"{len(chat)} chat / {len(usable)} usable / {len(models)} listed"
                + (f"; skipped {sorted(skip)}" if skip else "")
            )
            st.extra = {
                "models": models,
                "usable_models": usable,
                "chat_models": chat,
                "default_model": (cfg.get("providers") or {})
                .get("ollama", {})
                .get("default_model"),
                "skip_models": list(skip),
                "skip_reasons": {
                    "als-bryce-q4km:latest": (
                        "Verified broken on Station Ollama: missing tensor "
                        "blk.0.ssm_beta.weight (incompatible SSM/Mamba weights)."
                    )
                },
            }
            if skip:
                st.action = "Skipped models remain listed for honesty; do not select them."
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable: {type(e).__name__}: {e}"
    return st


async def probe_llama_cpp(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("llama_cpp")
    st.capabilities = ["chat", "openai_compat"]
    base = (cfg.get("providers") or {}).get("llama_cpp", {}).get("base_url", "").rstrip(
        "/"
    )
    if not base:
        st.state = "optional"
        st.detail = "not configured (optional) — set providers.llama_cpp.base_url"
        st.action = "Station forward :11436 → kayock-model when that service is running"
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get(f"{base}/v1/models")
            st.latency_ms = (time.perf_counter() - t0) * 1000
            ctype = (r.headers.get("content-type") or "").lower()
            text = r.text or ""
            if r.status_code == 200 and "application/json" in ctype:
                st.ok = True
                st.state = "healthy"
                data = r.json()
                ids = [
                    m.get("id")
                    for m in (data.get("data") or [])
                    if isinstance(m, dict)
                ]
                st.detail = f"{len(ids)} models via {base}"
                st.extra = {"models": ids, "base_url": base}
            elif "text/html" in ctype or "<html" in text[:200].lower():
                st.state = "unavailable"
                st.detail = (
                    f"{base} reachable but not llama.cpp (got HTML — kayock-model upstream likely down)"
                )
                st.action = "Start kayock-model / llama-server on Docker host :11435"
            else:
                st.state = "degraded"
                st.detail = f"HTTP {r.status_code}: {text[:160]}"
    except Exception as e:
        st.state = "unavailable"
        st.detail = f"unreachable: {type(e).__name__}: {e}"
        st.action = "Check kayock-station-llama-forward.service and upstream kayock-model"
    return st


async def probe_kayock_voice(cfg: dict) -> ProviderStatus:
    st = ProviderStatus("kayock_voice")
    vc = (cfg.get("providers") or {}).get("kayock_voice", {})
    primary = (vc.get("base_url") or "").rstrip("/")
    fallback = (vc.get("fallback_base_url") or "").rstrip("/")
    if not primary and not fallback:
        st.detail = "not configured"
        return st
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            # Prefer SDK3 health, then production Voice
            for base, path in (
                (primary, vc.get("health_path") or "/api/health"),
                (fallback, vc.get("fallback_health_path") or "/health"),
            ):
                if not base:
                    continue
                r = await client.get(f"{base}{path}")
                st.latency_ms = (time.perf_counter() - t0) * 1000
                if r.status_code == 200:
                    st.ok = True
                    try:
                        body = r.json()
                    except Exception:
                        body = {}
                    st.state = "healthy"
                    st.capabilities = ["tts", "stt_proxy"] if ":8776" in base else ["tts"]
                    st.detail = f"healthy via {base}"
                    st.extra = {
                        "health": body,
                        "default_voice": vc.get("default_voice"),
                        "speak": f"{base}{vc.get('speak_path', '/speak')}",
                        "fallback": fallback or None,
                        "sdk3": ":8776" in base,
                    }
                    return st
            st.state = "unavailable"
            st.detail = "no healthy voice endpoint"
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
        st.detail = "disabled by config — Kayock Voice SDK / production Voice cover TTS"
        st.action = "Leave disabled; :8768 on this Station is Kayock Writer, not a speech adapter"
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


async def gather_status(cfg: dict) -> dict[str, Any]:
    from . import intelligence as intel

    ollama = await probe_ollama(cfg)
    voice = await probe_kayock_voice(cfg)
    adapter = await probe_speech_adapter(cfg)
    llama = await probe_llama_cpp(cfg)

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

    mcp_info = await intel.samwise_mcp_status(cfg)
    mcp = ProviderStatus("samwise_mcp")
    mcp.ok = bool(mcp_info.get("ok"))
    mcp.state = mcp_info.get("state") or "disabled"
    mcp.detail = mcp_info.get("detail") or ""
    mcp.capabilities = ["mcp_tools_restricted"]
    mcp.extra = {k: v for k, v in mcp_info.items() if k not in ("ok", "state", "detail")}
    if mcp.state == "disabled":
        mcp.action = "Bridge runs on Windows (:8793/mcp typically); not inventing a live endpoint"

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

    qinfo = await intel.qdrant_status(cfg)
    qdrant = ProviderStatus("qdrant")
    qdrant.ok = bool(qinfo.get("ok"))
    qdrant.state = qinfo.get("state") or "optional"
    qdrant.detail = qinfo.get("detail") or ""
    qdrant.capabilities = ["semantic_memory"]
    qdrant.extra = {k: v for k, v in qinfo.items() if k not in ("ok", "state", "detail")}
    if qdrant.state == "optional":
        qdrant.action = "Enable providers.qdrant.enabled to use pocket_companion_memory (separate from nomad_knowledge_base)"

    stt_url = (cfg.get("providers") or {}).get("stt", {}).get("base_url") or ""
    health_path = "/api/health" if "8776" in stt_url or "voice" in stt_url.lower() else "/health"
    stt = ProviderStatus("stt")
    stt.capabilities = ["speech_to_text"]
    if stt_url:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                r = await client.get(f"{stt_url.rstrip('/')}{health_path}")
                if r.status_code == 200:
                    body = r.json()
                    nested = (body.get("stt") or {}) if isinstance(body, dict) else {}
                    stt.ok = bool(nested.get("ok") if "ok" in nested else True)
                    stt.state = "healthy" if stt.ok else "degraded"
                    stt.detail = nested.get("detail") or "SDK health ok"
                    stt.extra["sdk_stt"] = nested
                else:
                    stt.state = "unavailable"
                    stt.detail = f"HTTP {r.status_code}"
        except Exception as e:
            stt.state = "unavailable"
            stt.detail = f"unreachable: {type(e).__name__}: {e}"
    else:
        stt.state = "optional"
        stt.detail = "not configured — Classic Web Speech remains available"

    # LocalForge companion — public /health ok; APIs need browser pairing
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

    return {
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


def format_stt_error(exc: BaseException) -> str:
    """Human-readable STT failure (never a bare 'offline')."""
    msg = str(exc) or type(exc).__name__
    # Prefer FastAPI/httpx response bodies when present
    lower = msg.lower()
    if "audio convert failed" in lower or "ebml" in lower:
        return (
            "Audio convert failed on Craft STT (ffmpeg) — the uploaded recording was not a valid "
            "container. Pocket Companion Local STT should send 16 kHz mono WAV (hard-refresh "
            "to pick up voice.js). Classic browser recognition remains available. "
            f"Detail: {msg[:400]}"
        )
    if "worker token" in lower:
        return "STT worker authentication failed (token mismatch between Station SDK and Portable)."
    if "connect" in lower or "unreachable" in lower or "timed out" in lower:
        return (
            "STT upstream unreachable (Station SDK :8776 or Portable :8780/:8769). "
            f"Detail: {msg[:400]}"
        )
    return f"STT failed: {msg[:600]}"


async def stt_path_health(cfg: dict) -> dict[str, Any]:
    """Probe Pocket → SDK health → Portable Craft nested STT."""
    stt = (cfg.get("providers") or {}).get("stt") or {}
    voice = (cfg.get("providers") or {}).get("kayock_voice") or {}
    base = (stt.get("base_url") or voice.get("base_url") or "http://127.0.0.1:8776").rstrip("/")
    out: dict[str, Any] = {
        "ok": False,
        "path": "pocket → voice-sdk → portable-worker → craft-stt",
        "sdk_base": base,
        "steps": {},
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(f"{base}/api/health")
            out["steps"]["sdk_health"] = {"status": r.status_code, "ms": None}
            if r.status_code != 200:
                out["detail"] = f"SDK health HTTP {r.status_code}"
                return out
            body = r.json()
            nested = body.get("stt") or {}
            out["steps"]["sdk_stt"] = nested
            out["ok"] = bool(nested.get("ok"))
            out["detail"] = nested.get("detail") or ("STT path healthy" if out["ok"] else "STT not ok")
            out["model"] = ((nested.get("health") or {}).get("stt") or {}).get("body") or {}
            # Lightweight round-trip: tiny silence WAV (0.2s) — proves multipart path
            import io
            import wave
            import struct

            buf = io.BytesIO()
            with wave.open(buf, "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(16000)
                w.writeframes(struct.pack("<" + "h" * 3200, *([0] * 3200)))
            wav = buf.getvalue()
            t0 = time.perf_counter()
            tr = await client.post(
                f"{base}/api/v1/stt",
                params={"language": "en"},
                files={"file": ("health.wav", wav, "audio/wav")},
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
                out["detail"] = f"STT path healthy (round-trip {ms}ms)"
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
    """POST audio to Voice SDK 3 /api/v1/stt (or configured STT base)."""
    from . import vocab as vocab_mod

    stt = (cfg.get("providers") or {}).get("stt") or {}
    voice = (cfg.get("providers") or {}).get("kayock_voice") or {}
    bases: list[str] = []
    for candidate in (
        (stt.get("base_url") or "").rstrip("/"),
        (voice.get("base_url") or "").rstrip("/"),
        "http://127.0.0.1:8776",
    ):
        if candidate and candidate not in bases:
            bases.append(candidate)
    path = stt.get("transcribe_path") or "/api/v1/stt"
    errors: list[str] = []
    hops: list[dict[str, Any]] = []
    prompt = vocab_mod.initial_prompt()
    headers = {}
    if corr_id:
        headers["X-KPC-Stt-Id"] = corr_id
        headers["X-KVS-Stt-Id"] = corr_id
    async with httpx.AsyncClient(timeout=float(stt.get("timeout_sec") or 120)) as client:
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
                    "hop": "pocket→sdk",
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
                        "hop": "pocket→sdk",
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


async def speak_wav(cfg: dict, text: str, voice: str | None = None, speed: float | None = None) -> bytes:
    vc = (cfg.get("providers") or {}).get("kayock_voice", {})
    bases = [
        (vc.get("base_url") or "").rstrip("/"),
        (vc.get("fallback_base_url") or "").rstrip("/"),
    ]
    # Portable Kayock Voice HTTPS — required for Piper/RVC when SDK path is down
    portable = (vc.get("portable_speak_url") or "https://10.0.0.45:8766/speak").rstrip("/")
    if portable.endswith("/speak"):
        portable_base = portable[: -len("/speak")]
    else:
        portable_base = portable
        portable = portable + "/speak"
    path = vc.get("speak_path") or "/speak"
    payload = {
        "text": text,
        "voice": voice or vc.get("default_voice") or "am_onyx",
        "speed": speed if speed is not None else vc.get("default_speed", 1.0),
        "priority": "interactive",
        "app": vc.get("app_id") or "pocket-companion",
    }
    errors: list[str] = []
    async with httpx.AsyncClient(timeout=90.0, verify=False) as client:
        for base in bases:
            if not base:
                continue
            try:
                r = await client.post(f"{base}{path}", json=payload)
                r.raise_for_status()
                return r.content
            except Exception as e:
                errors.append(f"{base}: {e}")
        try:
            r = await client.post(portable, json=payload)
            r.raise_for_status()
            return r.content
        except Exception as e:
            errors.append(f"{portable_base}: {e}")
    raise RuntimeError("TTS failed all endpoints: " + "; ".join(errors))


async def discover_voices(cfg: dict) -> dict:
    """Prefer Voice SDK /api/v1/voices; fall back to Portable OpenAI adapter."""
    vc = (cfg.get("providers") or {}).get("kayock_voice", {})
    sdk = (vc.get("base_url") or "http://127.0.0.1:8776").rstrip("/")
    adapter = (vc.get("voices_url") or "http://10.0.0.45:8768/v1/voices").rstrip("/")
    from . import personality as persona

    async with httpx.AsyncClient(timeout=8.0, verify=False) as client:
        try:
            r = await client.get(f"{sdk}/api/v1/voices")
            if r.status_code == 200:
                data = r.json()
                data["face_voice_defaults"] = persona.FACE_VOICE_DEFAULTS
                data["personalities"] = persona.list_personalities()
                return data
        except Exception as e:
            log.info("SDK voices unavailable: %s", e)
        try:
            r = await client.get(adapter if adapter.endswith("/voices") else adapter)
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
    opts = {
        # Cap context — Station CPU prefill of long histories caused ~15–30s to first token
        "num_ctx": int(oc.get("num_ctx") or 2048),
        "temperature": float(oc.get("temperature") or 0.6),
    }
    if oc.get("num_predict") is not None:
        opts["num_predict"] = int(oc["num_predict"])
    return opts


def trim_messages_for_latency(
    messages: list[dict[str, str]],
    *,
    max_history: int = 8,
    max_chars: int = 480,
) -> list[dict[str, str]]:
    """Keep system + last N turns; truncate long turns for faster Ollama prefill."""
    if not messages:
        return messages
    system = [m for m in messages if m.get("role") == "system"][:1]
    rest = [m for m in messages if m.get("role") != "system"]
    # Keep trailing turns only
    rest = rest[-max_history:]
    out = list(system)
    for m in rest:
        content = m.get("content") or ""
        if len(content) > max_chars:
            content = content[: max_chars - 1].rstrip() + "…"
        out.append({"role": m["role"], "content": content})
    return out


async def chat_stream_ollama(
    cfg: dict,
    messages: list[dict[str, str]],
    model: str | None = None,
    *,
    profile: dict | None = None,
) -> AsyncIterator[str]:
    oc = (cfg.get("providers") or {}).get("ollama", {})
    base = (oc.get("base_url") or "").rstrip("/")
    model = model or (profile or {}).get("model") or oc.get("default_model") or "qwen2.5:3b"
    skip = set(oc.get("skip_models") or [])
    if model in skip:
        raise RuntimeError(
            f"Model {model} is on the skip list (known broken on this Station)."
        )
    max_hist = int(
        (profile or {}).get("max_history_messages")
        or oc.get("max_history_messages")
        or 8
    )
    messages = trim_messages_for_latency(messages, max_history=max_hist)
    keep_alive = oc.get("keep_alive") or "60m"
    opts = _ollama_options(cfg)
    if profile:
        if profile.get("num_ctx") is not None:
            opts["num_ctx"] = int(profile["num_ctx"])
        if profile.get("temperature") is not None:
            opts["temperature"] = float(profile["temperature"])
        if profile.get("num_predict") is not None:
            opts["num_predict"] = int(profile["num_predict"])
    payload = {
        "model": model,
        "messages": messages,
        "stream": True,
        "keep_alive": keep_alive,
        "options": opts,
    }
    async with httpx.AsyncClient(timeout=120.0) as client:
        async with client.stream(
            "POST", f"{base}/api/chat", json=payload
        ) as resp:
            if resp.status_code >= 400:
                body = await resp.aread()
                raise RuntimeError(f"Ollama HTTP {resp.status_code}: {body[:300]!r}")
            yielded = False
            thinking_tail = ""
            async for line in resp.aiter_lines():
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
                # deepseek-r1 may fill thinking before content; keep a short tail for fallback
                think = msg.get("thinking") or ""
                if think:
                    thinking_tail = (thinking_tail + think)[-800:]
                if data.get("done"):
                    if not yielded:
                        # deepseek-r1 often spends the whole num_predict budget on
                        # `thinking` with empty `content` — fail so profile failover runs.
                        hint = (
                            " (had thinking tokens)" if thinking_tail.strip() else ""
                        )
                        raise RuntimeError(
                            f"Ollama model {model} returned empty content{hint}"
                        )
                    break


async def chat_complete_openai_compat(
    base_url: str, messages: list[dict[str, str]], model: str
) -> str:
    base = base_url.rstrip("/")
    if not base.endswith("/v1"):
        base = base + "/v1"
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
    return "\n".join(parts)
