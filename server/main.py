"""Kayock Pocket Companion — FastAPI application."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import secrets
import time
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __version__
from .config import CERT_DIR, DATA_DIR, WEB_DIR, load_config, public_config, save_config
from . import memory as mem
from . import intelligence as intel
from . import personality as persona
from . import providers as prov

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [kpc] %(message)s",
)
log = logging.getLogger("kpc")

app = FastAPI(title="Kayock Pocket Companion", version=__version__)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

START_TS = time.time()
_interrupt_flags: dict[str, bool] = {}
_cfg_cache: dict[str, Any] | None = None
_latency_log: list[dict[str, Any]] = []
_prewarm_state: dict[str, Any] = {"ollama": None, "voice": None, "at": None}


def cfg() -> dict[str, Any]:
    global _cfg_cache
    if _cfg_cache is None:
        _cfg_cache = load_config()
    return _cfg_cache


def reload_cfg() -> dict[str, Any]:
    global _cfg_cache
    _cfg_cache = load_config()
    return _cfg_cache


async def _ollama_keepalive_loop() -> None:
    """Keep default model resident so final→audio does not pay 15–30s cold load."""
    await asyncio.sleep(3)
    while True:
        c = cfg()
        oc = (c.get("providers") or {}).get("ollama") or {}
        interval = float(oc.get("keepalive_interval_sec") or 240)
        base = (oc.get("base_url") or "").rstrip("/")
        model = oc.get("default_model") or "qwen2.5:3b"
        keep = oc.get("keep_alive") or "60m"
        try:
            import httpx

            async with httpx.AsyncClient(timeout=90.0) as client:
                t0 = time.perf_counter()
                r = await client.post(
                    f"{base}/api/chat",
                    json={
                        "model": model,
                        "messages": [{"role": "user", "content": "OK"}],
                        "stream": False,
                        "keep_alive": keep,
                        "options": {"num_predict": 1, "num_ctx": int(oc.get("num_ctx") or 2048)},
                    },
                )
                ms = round((time.perf_counter() - t0) * 1000)
                log.info("ollama keepalive status=%s ms=%s", r.status_code, ms)
                _prewarm_state["ollama"] = {"ok": r.status_code == 200, "ms": ms, "keepalive": True}
                _prewarm_state["at"] = time.time()
        except Exception as e:
            log.warning("ollama keepalive failed: %s", e)
        await asyncio.sleep(max(60.0, interval))


@app.on_event("startup")
async def on_startup() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    mem.init_db()
    reload_cfg()
    log.info("Pocket Companion v%s starting (data=%s)", __version__, DATA_DIR)
    asyncio.create_task(_ollama_keepalive_loop())


def _token_ok(authorization: str | None, x_kpc_token: str | None) -> bool:
    expected = (cfg().get("auth") or {}).get("admin_token") or ""
    if not expected:
        return True
    provided = ""
    if x_kpc_token:
        provided = x_kpc_token.strip()
    elif authorization and authorization.lower().startswith("bearer "):
        provided = authorization[7:].strip()
    return secrets.compare_digest(provided, expected)


def require_admin(
    authorization: str | None = Header(default=None),
    x_kpc_token: str | None = Header(default=None),
) -> None:
    expected = (cfg().get("auth") or {}).get("admin_token") or ""
    if not expected:
        return
    if not _token_ok(authorization, x_kpc_token):
        raise HTTPException(status_code=401, detail="admin token required")


def require_chat_auth(
    authorization: str | None = Header(default=None),
    x_kpc_token: str | None = Header(default=None),
) -> None:
    auth = cfg().get("auth") or {}
    if not auth.get("require_token_for_chat"):
        return
    if not auth.get("admin_token"):
        return
    if not _token_ok(authorization, x_kpc_token):
        raise HTTPException(status_code=401, detail="chat token required")


# ---------- models ----------


class ChatRequest(BaseModel):
    message: str
    device_id: str | None = None
    mode: str = "desktop"
    model: str | None = None
    # quick | smart | deep — optional override of server intelligence.profile
    profile: str | None = None
    # optional style profile — independent of face/voice/intelligence
    personality: str | None = None
    speak: bool = False
    voice: str | None = None
    stream: bool = True
    conversation_id: str | None = None
    use_semantic_memory: bool | None = None


class SpeakRequest(BaseModel):
    text: str
    voice: str | None = None
    speed: float | None = None
    pitch: float | None = None  # reserved; forwarded when upstream supports it


class DeviceRequest(BaseModel):
    device_id: str
    label: str = ""
    meta: dict[str, Any] = Field(default_factory=dict)


class FactRequest(BaseModel):
    content: str
    subject: str = "user"
    pinned: bool = False
    device_id: str | None = None


class EnrollmentRequest(BaseModel):
    label: str
    consent: bool
    embedding: list[float] = Field(default_factory=list)


class InterruptRequest(BaseModel):
    conversation_id: str


class ClientSettings(BaseModel):
    settings: dict[str, Any]


# ---------- health / meta ----------


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "version": __version__,
        "uptime_sec": round(time.time() - START_TS, 1),
        "time": time.time(),
        "prewarm": _prewarm_state,
    }


@app.post("/api/prewarm")
async def prewarm() -> dict[str, Any]:
    """Warm Ollama + Kayock Voice without changing the recognition pathway."""
    import httpx

    c = cfg()
    out: dict[str, Any] = {"ok": True, "steps": {}}
    # Ollama tiny chat (keep model resident)
    oc = (c.get("providers") or {}).get("ollama") or {}
    base = (oc.get("base_url") or "").rstrip("/")
    model = oc.get("default_model") or "qwen2.5:3b"
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            r = await client.post(
                f"{base}/api/chat",
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": "Reply OK"}],
                    "stream": False,
                    "keep_alive": oc.get("keep_alive") or "60m",
                    "options": {
                        "num_predict": 4,
                        "num_ctx": int(oc.get("num_ctx") or 2048),
                    },
                },
            )
            out["steps"]["ollama"] = {
                "ok": r.status_code == 200,
                "ms": round((time.perf_counter() - t0) * 1000),
                "status": r.status_code,
            }
    except Exception as e:
        out["steps"]["ollama"] = {"ok": False, "error": str(e)}
        out["ok"] = False
    # Voice short speak
    t1 = time.perf_counter()
    try:
        wav = await prov.speak_wav(c, "Ready.")
        out["steps"]["voice"] = {
            "ok": True,
            "ms": round((time.perf_counter() - t1) * 1000),
            "bytes": len(wav),
        }
    except Exception as e:
        out["steps"]["voice"] = {"ok": False, "error": str(e)}
        out["ok"] = False
    _prewarm_state.update(
        {
            "ollama": out["steps"].get("ollama"),
            "voice": out["steps"].get("voice"),
            "at": time.time(),
        }
    )
    return out


@app.post("/api/latency")
async def latency_report(body: dict[str, Any]) -> dict[str, Any]:
    """Store client pipeline timing snapshots (ring buffer)."""
    entry = {"ts": time.time(), **body}
    _latency_log.insert(0, entry)
    del _latency_log[40:]
    log.info(
        "latency turn=%s total_after_final_ms=%s top=%s",
        body.get("turnId"),
        (body.get("total_after_final_ms")),
        (body.get("bottlenecks") or [{}])[0],
    )
    return {"ok": True}


@app.get("/api/latency/recent")
async def latency_recent() -> dict[str, Any]:
    return {"entries": _latency_log[:12]}


@app.get("/api/config")
async def get_public_config() -> dict[str, Any]:
    return public_config(cfg())


@app.get("/api/providers/status")
async def providers_status() -> dict[str, Any]:
    return await prov.gather_status(cfg())


@app.get("/api/intelligence/profiles")
async def intelligence_profiles() -> dict[str, Any]:
    c = cfg()
    return {
        "ok": True,
        "active": ((c.get("intelligence") or {}).get("profile") or "smart"),
        "profiles": intel.list_profiles(c),
    }


@app.post("/api/intelligence/mcp/call")
async def intelligence_mcp_call(body: dict[str, Any], _: None = Depends(require_admin)) -> dict[str, Any]:
    """Restricted Samwise MCP tool call (allowlisted memory tools only)."""
    tool = str(body.get("tool") or "")
    args = body.get("arguments") if isinstance(body.get("arguments"), dict) else {}
    allow_writes = bool(body.get("allow_writes"))
    return await intel.samwise_mcp_call(cfg(), tool, args, allow_writes=allow_writes)


@app.get("/api/models")
async def list_models() -> dict[str, Any]:
    st = await prov.probe_ollama(cfg())
    return {
        "ok": st.ok,
        "detail": st.detail,
        "state": st.state,
        "models": st.extra.get("chat_models") or st.extra.get("usable_models") or [],
        "usable_models": st.extra.get("usable_models") or [],
        "all_models": st.extra.get("models") or [],
        "skip_models": st.extra.get("skip_models") or [],
        "skip_reasons": st.extra.get("skip_reasons") or {},
        "default_model": st.extra.get("default_model"),
        "profiles": intel.list_profiles(cfg()),
    }


@app.get("/api/starship/snapshot")
async def starship_snapshot() -> dict[str, Any]:
    """Read-only local system snapshot for Starship Computer mode."""
    import shutil

    disk = shutil.disk_usage("/")
    load1, load5, load15 = os.getloadavg()
    meminfo: dict[str, int] = {}
    try:
        with open("/proc/meminfo", encoding="utf-8") as f:
            for line in f:
                if ":" not in line:
                    continue
                k, v = line.split(":", 1)
                parts = v.strip().split()
                if parts and parts[0].isdigit():
                    meminfo[k] = int(parts[0])
    except Exception:
        pass
    total = meminfo.get("MemTotal", 0)
    avail = meminfo.get("MemAvailable", 0)
    providers = await prov.gather_status(cfg())
    return {
        "host": os.uname().nodename,
        "loadavg": {"1": load1, "5": load5, "15": load15},
        "memory_kb": {"total": total, "available": avail},
        "disk": {
            "total": disk.total,
            "used": disk.used,
            "free": disk.free,
        },
        "providers": {
            k: {"ok": v.get("ok"), "detail": v.get("detail")}
            for k, v in providers.items()
        },
        "companion_uptime_sec": round(time.time() - START_TS, 1),
        "note": "Read-only monitoring. No shell or admin actions exposed.",
    }


# ---------- devices / memory ----------


@app.post("/api/devices/register")
async def register_device(body: DeviceRequest) -> dict[str, Any]:
    return mem.upsert_device(body.device_id, body.label, body.meta)


@app.get("/api/devices")
async def devices() -> dict[str, Any]:
    return {"devices": mem.list_devices()}


@app.get("/api/history")
async def history(limit: int = 40, device_id: str | None = None) -> dict[str, Any]:
    return {"messages": mem.recent_messages(limit=min(limit, 200), device_id=device_id)}


@app.get("/api/memory/facts")
async def facts() -> dict[str, Any]:
    return {"facts": mem.list_facts()}


@app.post("/api/memory/facts")
async def create_fact(
    body: FactRequest, _: None = Depends(require_chat_auth)
) -> dict[str, Any]:
    return mem.add_fact(
        body.content, subject=body.subject, pinned=body.pinned, device_id=body.device_id
    )


@app.delete("/api/memory/facts/{fact_id}")
async def remove_fact(fact_id: str, _: None = Depends(require_admin)) -> dict[str, Any]:
    ok = mem.delete_fact(fact_id)
    if not ok:
        raise HTTPException(404, "fact not found")
    return {"ok": True}


@app.post("/api/privacy/enroll")
async def enroll_face(body: EnrollmentRequest) -> dict[str, Any]:
    if not body.consent:
        raise HTTPException(400, "explicit consent required")
    if not body.embedding:
        raise HTTPException(400, "embedding required")
    # Store only locally; embeddings never leave this host by default
    return mem.remember_enrollment(body.label, body.embedding, True)


@app.get("/api/privacy/enrollments")
async def enrollments() -> dict[str, Any]:
    return {"enrollments": mem.list_enrollments()}


@app.delete("/api/privacy/enrollments/{eid}")
async def delete_enrollment(eid: str, _: None = Depends(require_admin)) -> dict[str, Any]:
    ok = mem.delete_enrollment(eid)
    if not ok:
        raise HTTPException(404, "not found")
    return {"ok": True}


@app.get("/api/client-settings/{device_id}")
async def get_client_settings(device_id: str) -> dict[str, Any]:
    return {"settings": mem.get_kv(f"client:{device_id}", {})}


@app.put("/api/client-settings/{device_id}")
async def put_client_settings(device_id: str, body: ClientSettings) -> dict[str, Any]:
    mem.set_kv(f"client:{device_id}", body.settings)
    return {"ok": True}


@app.get("/api/admin/config")
async def admin_get_config(_: None = Depends(require_admin)) -> dict[str, Any]:
    c = cfg()
    safe = json.loads(json.dumps(c))
    # Never echo raw token in clear if set — mask it
    tok = (safe.get("auth") or {}).get("admin_token") or ""
    if tok:
        safe["auth"]["admin_token"] = "***"
        safe["auth"]["admin_token_set"] = True
    else:
        safe["auth"]["admin_token_set"] = False
    return safe


@app.put("/api/admin/config")
async def admin_put_config(
    body: dict[str, Any], _: None = Depends(require_admin)
) -> dict[str, Any]:
    current = cfg()
    # Preserve token if masked
    if (
        isinstance(body.get("auth"), dict)
        and body["auth"].get("admin_token") in ("", "***", None)
        and (current.get("auth") or {}).get("admin_token")
    ):
        body["auth"]["admin_token"] = current["auth"]["admin_token"]
    # Shallow-deep merge for top sections
    from .config import _deep_merge

    merged = _deep_merge(current, body)
    save_config(merged)
    reload_cfg()
    return {"ok": True}


# ---------- voice / chat ----------


@app.post("/api/speak")
async def speak(body: SpeakRequest, _: None = Depends(require_chat_auth)):
    try:
        wav = await prov.speak_wav(cfg(), body.text, body.voice, body.speed)
    except Exception as e:
        raise HTTPException(502, f"TTS failed: {e}") from e
    return Response(content=wav, media_type="audio/wav")


@app.get("/api/voices")
async def list_voices() -> dict[str, Any]:
    """Discover Kayock network voices via Voice SDK (falls back to Portable adapter)."""
    return await prov.discover_voices(cfg())


@app.get("/api/voices/defaults")
async def voice_defaults() -> dict[str, Any]:
    return {
        "face_voice_defaults": persona.FACE_VOICE_DEFAULTS,
        "personalities": persona.list_personalities(),
    }


@app.post("/api/voices/preview")
async def voice_preview(body: SpeakRequest, _: None = Depends(require_chat_auth)):
    text = (body.text or "").strip() or "Pocket Companion voice preview."
    try:
        wav = await prov.speak_wav(cfg(), text, body.voice, body.speed)
    except Exception as e:
        raise HTTPException(502, f"preview failed: {e}") from e
    return Response(content=wav, media_type="audio/wav")


@app.get("/api/stt/health")
async def stt_health() -> dict[str, Any]:
    """End-to-end Local STT path check (Pocket → SDK → Portable Craft)."""
    return await prov.stt_path_health(cfg())


@app.get("/api/stt/traces")
async def stt_traces(limit: int = 12) -> dict[str, Any]:
    from . import stt_trace

    return {"entries": stt_trace.recent(limit), "version": __version__}


@app.get("/api/stt/traces/{corr_id}")
async def stt_trace_one(corr_id: str) -> dict[str, Any]:
    from . import stt_trace

    entry = stt_trace.get(corr_id)
    if not entry:
        raise HTTPException(404, f"no trace for {corr_id}")
    return entry


@app.post("/api/stt/client-trace")
async def stt_client_trace(body: dict[str, Any]) -> dict[str, Any]:
    """Merge browser-side capture diagnostics into the correlation ring buffer."""
    from . import stt_trace

    corr = str(body.get("corr_id") or "").strip()
    if not corr:
        raise HTTPException(400, "corr_id required")
    existing = stt_trace.get(corr) or {"corr_id": corr, "hops": []}
    existing["client"] = body
    existing["ts"] = time.time()
    stt_trace.remember(existing)
    log.info("stt client-trace corr_id=%s keys=%s", corr, list(body.keys()))
    return {"ok": True, "corr_id": corr}


@app.post("/api/stt")
async def stt_transcribe(
    request: Request,
    file: UploadFile = File(...),
    language: str = "en",
    trace_client: str | None = Form(default=None),
    x_kpc_stt_id: str | None = Header(default=None, alias="X-KPC-Stt-Id"),
    _: None = Depends(require_chat_auth),
) -> dict[str, Any]:
    """Proxy browser audio to Kayock Voice SDK STT (local LAN). Audio not retained on disk."""
    from . import stt_trace

    corr = (x_kpc_stt_id or "").strip() or f"stt_{secrets.token_hex(8)}"
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "empty audio")
    fname = file.filename or "audio.webm"
    ctype = file.content_type or "application/octet-stream"
    client_meta: dict[str, Any] = {}
    if trace_client:
        try:
            client_meta = json.loads(trace_client)
        except Exception:
            client_meta = {"raw": (trace_client or "")[:400]}
    log.info(
        "stt corr_id=%s bytes=%s filename=%s content_type=%s language=%s client=%s",
        corr,
        len(raw),
        fname,
        ctype,
        language,
        {k: client_meta.get(k) for k in ("build", "sw", "mime", "bytes", "duration_ms") if k in client_meta},
    )
    entry: dict[str, Any] = {
        "corr_id": corr,
        "ok": False,
        "pocket": {
            "version": __version__,
            "bytes": len(raw),
            "filename": fname,
            "content_type": ctype,
            "language": language,
            "client_host": request.client.host if request.client else None,
        },
        "client": client_meta,
        "hops": [],
    }
    try:
        result = await prov.transcribe_wav(
            cfg(),
            raw,
            filename=fname,
            language=language,
            content_type=ctype,
            corr_id=corr,
        )
        entry["ok"] = True
        entry["hops"] = list(result.get("hops") or [])
        entry["result"] = {
            "text": result.get("text"),
            "original_text": result.get("original_text"),
            "worker": result.get("worker"),
            "model": result.get("model"),
            "duration": result.get("duration"),
            "stages": result.get("stages"),
            "upstream": result.get("_upstream"),
        }
        stt_trace.remember(entry)
        log.info(
            "stt ok corr_id=%s text_len=%s worker=%s ms=%s",
            corr,
            len((result.get("text") or "")),
            result.get("worker"),
            (result.get("stages") or {}).get("upstream_ms"),
        )
        result["corr_id"] = corr
        result["trace"] = entry
        return result
    except Exception as e:
        detail = prov.format_stt_error(e)
        hops = getattr(e, "hops", None) or []
        entry["ok"] = False
        entry["hops"] = hops
        entry["error"] = detail
        stt_trace.remember(entry)
        log.warning("stt failed corr_id=%s detail=%s", corr, detail)
        raise HTTPException(
            502,
            {
                "detail": detail,
                "corr_id": corr,
                "trace": entry,
            },
        ) from e


@app.post("/api/interrupt")
async def interrupt(body: InterruptRequest) -> dict[str, Any]:
    _interrupt_flags[body.conversation_id] = True
    return {"ok": True}


@app.post("/api/chat")
async def chat(
    body: ChatRequest,
    _: None = Depends(require_chat_auth),
):
    text = (body.message or "").strip()
    if not text:
        raise HTTPException(400, "empty message")
    if body.device_id:
        mem.upsert_device(body.device_id, meta={"mode": body.mode})

    remember = mem.extract_remember_command(text)
    if remember:
        mem.add_fact(remember, device_id=body.device_id)
        reply = f"Got it — I'll remember: {remember}"
        mem.add_message("user", text, body.device_id)
        mem.add_message("assistant", reply, body.device_id)
        return {"reply": reply, "remembered": remember, "streamed": False}

    mem.add_message("user", text, body.device_id)
    profile = intel.resolve_profile(cfg(), body.profile)
    hist_limit = int(profile.get("max_history_messages") or 8)
    history = mem.recent_messages(limit=hist_limit, device_id=body.device_id)
    memory_block = mem.memory_prompt_block()
    # Optional Qdrant semantic retrieval (never required)
    qcfg = (cfg().get("providers") or {}).get("qdrant") or {}
    use_sem = body.use_semantic_memory
    if use_sem is None:
        use_sem = bool(qcfg.get("enabled")) and bool(qcfg.get("inject_on_chat", True))
    if use_sem:
        try:
            qres = await intel.qdrant_search(cfg(), text, limit=4)
            sem = intel.memory_block_from_hits(qres.get("hits") or [])
            if sem:
                memory_block = (memory_block + "\n\n" + sem).strip() if memory_block else sem
        except Exception as e:
            log.info("semantic memory skipped: %s", e)
    personality = persona.resolve_personality(cfg(), body.personality)
    system = prov.system_prompt(
        cfg(), memory_block, body.mode, personality_profile=personality
    )
    messages = [{"role": "system", "content": system}]
    for m in history:
        if m["role"] in ("user", "assistant"):
            messages.append({"role": m["role"], "content": m["content"]})

    conv_id = body.conversation_id or secrets.token_hex(8)
    _interrupt_flags[conv_id] = False

    model_candidates: list[str] = []
    if body.model:
        model_candidates.append(body.model)
    model_candidates.append(profile["model"])
    for m in profile.get("failover_models") or []:
        if m not in model_candidates:
            model_candidates.append(m)

    async def _stream_with_failover():
        errors: list[str] = []
        for model in model_candidates:
            try:
                async for piece in prov.chat_stream_ollama(
                    cfg(), messages, model, profile=profile
                ):
                    yield ("ollama", model, piece)
                return
            except Exception as e:
                errors.append(f"ollama/{model}: {e}")
                log.warning("chat failover after %s: %s", model, e)
        # llama.cpp OpenAI-compat fallback
        llama = (cfg().get("providers") or {}).get("llama_cpp", {})
        if llama.get("base_url"):
            try:
                reply = await prov.chat_complete_openai_compat(
                    llama["base_url"],
                    messages,
                    body.model or profile["model"] or "local",
                )
                yield ("llama_cpp", body.model or profile["model"], reply)
                return
            except Exception as e2:
                errors.append(f"llama_cpp: {e2}")
        raise RuntimeError("; ".join(errors) if errors else "no AI providers")

    if not body.stream:
        chunks: list[str] = []
        provider = "ollama"
        used_model = profile["model"]
        try:
            async for prov_name, model, piece in _stream_with_failover():
                provider = prov_name
                used_model = model
                if prov_name == "llama_cpp":
                    chunks = [piece]
                    break
                chunks.append(piece)
        except Exception as e:
            raise HTTPException(502, f"AI routing failed: {e}") from e
        reply = "".join(chunks).strip() or "(no response)"
        mem.add_message("assistant", reply, body.device_id)
        audio_note = None
        if body.speak and reply:
            try:
                await prov.speak_wav(cfg(), reply, body.voice)
                audio_note = "use /api/speak for audio bytes"
            except Exception as e:
                audio_note = f"speak failed: {e}"
        return {
            "reply": reply,
            "provider": provider,
            "model": used_model,
            "profile": profile["id"],
            "conversation_id": conv_id,
            "audio": audio_note,
        }

    async def event_gen():
        yield f"data: {json.dumps({'type': 'start', 'conversation_id': conv_id, 'profile': profile['id']})}\n\n"
        buf: list[str] = []
        used_model = profile["model"]
        try:
            async for prov_name, model, piece in _stream_with_failover():
                used_model = model
                if _interrupt_flags.get(conv_id):
                    yield f"data: {json.dumps({'type': 'interrupted'})}\n\n"
                    break
                if prov_name == "llama_cpp":
                    buf.append(piece)
                    yield f"data: {json.dumps({'type': 'delta', 'text': piece})}\n\n"
                    break
                buf.append(piece)
                yield f"data: {json.dumps({'type': 'delta', 'text': piece})}\n\n"
                await asyncio.sleep(0)
            reply = "".join(buf).strip()
            if reply:
                mem.add_message("assistant", reply, body.device_id)
            yield f"data: {json.dumps({'type': 'done', 'reply': reply, 'model': used_model, 'profile': profile['id']})}\n\n"
        except Exception as e:
            err = str(e)
            log.warning("chat stream error: %s", err)
            fallback = (
                "I'm having trouble reaching the local model right now. "
                "Voice and animations still work — check Intelligence / Providers in Settings."
            )
            mem.add_message("assistant", fallback, body.device_id, meta={"error": err})
            yield f"data: {json.dumps({'type': 'error', 'error': err, 'reply': fallback})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'reply': fallback})}\n\n"

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@app.get("/api/briefing")
async def morning_briefing(device_id: str | None = None) -> dict[str, Any]:
    facts = mem.list_facts(limit=5)
    providers = await prov.gather_status(cfg())
    name = (cfg().get("companion") or {}).get("name") or "Pocket"
    lines = [
        f"Good morning. {name} here.",
        f"Local model: {'online' if providers['ollama']['ok'] else 'offline'}.",
        f"Voice: {'online' if providers['kayock_voice']['ok'] else 'offline'}.",
    ]
    if facts:
        lines.append("Things I remember:")
        for f in facts[:3]:
            lines.append(f"• {f['content']}")
    else:
        lines.append("No lasting memories yet — tell me something to remember.")
    text = " ".join(lines) if len(lines) <= 3 else "\n".join(lines)
    if device_id:
        mem.add_message("assistant", text, device_id, meta={"kind": "briefing"})
    return {"text": text, "facts": facts[:5], "providers": {
        "ollama": providers["ollama"]["ok"],
        "voice": providers["kayock_voice"]["ok"],
    }}


# ---------- static / PWA ----------


@app.get("/")
async def index():
    return FileResponse(WEB_DIR / "index.html")


@app.get("/settings")
async def settings_page():
    return FileResponse(WEB_DIR / "settings.html")


@app.get("/product")
@app.get("/product/")
async def product_page():
    """Public product homepage (also mirrored for GitHub Pages)."""
    path = WEB_DIR / "product" / "index.html"
    if path.is_file():
        return FileResponse(path)
    return FileResponse(WEB_DIR / "index.html")


@app.get("/manifest.webmanifest")
async def manifest():
    return FileResponse(
        WEB_DIR / "manifest.webmanifest", media_type="application/manifest+json"
    )


@app.get("/sw.js")
async def service_worker():
    return FileResponse(WEB_DIR / "sw.js", media_type="application/javascript")


if (WEB_DIR / "css").is_dir():
    app.mount("/css", StaticFiles(directory=str(WEB_DIR / "css")), name="css")
if (WEB_DIR / "js").is_dir():
    app.mount("/js", StaticFiles(directory=str(WEB_DIR / "js")), name="js")
if (WEB_DIR / "icons").is_dir():
    app.mount("/icons", StaticFiles(directory=str(WEB_DIR / "icons")), name="icons")
if (WEB_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIR / "assets")), name="assets")
if (WEB_DIR / "product").is_dir():
    app.mount("/product/static", StaticFiles(directory=str(WEB_DIR / "product")), name="product_static")


def run() -> None:
    import uvicorn

    c = load_config()
    host = c.get("host") or "0.0.0.0"
    port = int(c.get("port") or 7474)
    log.info("Listening http://%s:%s", host, port)
    uvicorn.run("server.main:app", host=host, port=port, reload=False, log_level="info")


if __name__ == "__main__":
    run()
