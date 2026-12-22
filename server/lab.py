"""Read-only lab readiness recommendations ("Which machine should I run this on?").

Telemetry and model/worker availability come from the existing Fleet Monitor
read-only /metrics endpoint on configured hosts only. No network scan is done,
no Fleet Monitor/Windows/Samwise state is changed, and no model is loaded or
called. Recommendations are deterministic, so Station model inference is never
used (including fallback).
"""
from __future__ import annotations

import asyncio
import re
import time
from typing import Any

import httpx

GIB = 1024 ** 3

DEFAULT_MACHINES: list[dict[str, Any]] = [
    {
        "id": "station",
        "name": "Station",
        "host": "10.0.0.202",
        "port": 5000,
        "role": "control",
        "ultra_inference_allowed": False,
    },
    {
        "id": "portable",
        "name": "Portable",
        "host": "10.0.0.45",
        "port": 5001,
        "role": "worker",
        "eligible": True,
        "ocr_worker": "portable_vision",
        # Live read-only Comic Reader tracked-job status on Portable.
        "job_status_url": "http://10.0.0.45:8781/api/jobs/status",
    },
    {
        "id": "windows",
        "name": "Windows",
        "host": "10.0.0.104",
        "port": 5000,
        "role": "worker",
        "eligible": True,
    },
    {
        "id": "future_netbook",
        "name": "Future Netbook",
        "host": "10.0.0.157",
        "port": 5001,
        "role": "worker",
        "eligible": True,
    },
]

DEFAULT_JOBS: dict[str, dict[str, Any]] = {
    "chat": {
        "label": "Chat / model inference",
        "uses_ultra_inference": True,
        "min_free_ram_gb": 2.0,
        "required_models": ["qwen3.5:4b", "llama3.2:3b"],
        "vision_model_patterns": ["qwen3-vl", "qwen3vl", "llava", "vision"],
    },
    "vision": {
        "label": "Vision / OCR",
        "uses_ultra_inference": True,
        "min_free_ram_gb": 4.0,
        "vision_model_patterns": ["qwen3-vl", "qwen3vl", "llava", "vision"],
    },
    "render": {
        "label": "Comic / audio rendering",
        "uses_ultra_inference": False,
        "min_free_ram_gb": 4.0,
        "min_free_vram_gb": 2.0,
        "needs_gpu": True,
        "worker_patterns": [
            "comic", "render", "comfy", "audio", "voice",
            "kokoro", "piper", "rvc", "diffus", "stable-diffusion",
        ],
    },
}

MISSING_RENDER_STATUS_DETAIL = (
    "missing status: no read-only Comic Reader job-status endpoint is configured for this machine. "
    "Active render is unknown."
)

JOB_ALIASES: dict[str, list[str]] = {
    "chat": ["chat", "model inference", "inference", "llm", "text model", "chat model"],
    "vision": ["vision", "ocr", "camera", "look", "image model", "read label"],
    "render": ["comic", "audio", "render", "rendering", "comic render", "voice render", "tts"],
}

_QUESTION_RE = re.compile(
    r"\b(which|what)\s+machine\b|\bwhere\s+should\s+i\s+run\b|"
    r"\b(best|right|good)\s+machine\s+(for|to)\b|\brun\s+(this|it|a\s+job)\s+on\s+which\b|"
    r"\bwhich\s+(box|computer|host)\b",
    re.I,
)


def _lab_cfg(cfg: dict[str, Any]) -> dict[str, Any]:
    return (cfg.get("lab") or {}) if isinstance(cfg, dict) else {}


def _machines_cfg(cfg: dict[str, Any]) -> list[dict[str, Any]]:
    lab = _lab_cfg(cfg)
    machines = lab.get("machines")
    if isinstance(machines, list) and machines:
        return machines
    return DEFAULT_MACHINES


def _jobs_cfg(cfg: dict[str, Any]) -> dict[str, dict[str, Any]]:
    lab = _lab_cfg(cfg)
    jobs = lab.get("jobs")
    out = {k: dict(v) for k, v in DEFAULT_JOBS.items()}
    if isinstance(jobs, dict):
        for k, v in jobs.items():
            if k in out and isinstance(v, dict):
                out[k].update(v)
            elif isinstance(v, dict):
                out[k] = v
    return out


def _norm_model(name: str) -> str:
    n = (name or "").strip().lower()
    n = n.replace("\\", "/").split("/")[-1]
    return n


def _model_matches(required: str, candidate: str) -> bool:
    a = _norm_model(required)
    b = _norm_model(candidate)
    if not a or not b:
        return False
    return a == b or b == a + ":latest" or b.startswith(a + ":") or a in b


def _basename(path: str) -> str:
    p = (path or "").replace("\\", "/").rstrip("/")
    return p.split("/")[-1] if p else ""


def _server_names(s: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for key in ("model", "model_name", "model_path", "name", "type", "api"):
        v = s.get(key)
        if isinstance(v, str) and v.strip():
            out.append(v.strip())
    for key in ("installed_models", "loaded_models"):
        v = s.get(key)
        if isinstance(v, list):
            for item in v:
                if isinstance(item, str):
                    out.append(item)
                elif isinstance(item, dict):
                    for kk in ("name", "path", "model"):
                        val = item.get(kk)
                        if isinstance(val, str) and val.strip():
                            out.append(val.strip())
    return out


def _any_pattern(names: list[str], patterns: list[str]) -> bool:
    blob = " ".join(names).lower()
    return any(p.lower() in blob for p in patterns if p)


def _parse_gpu(raw_gpu: dict[str, Any] | None) -> dict[str, Any]:
    g = raw_gpu if isinstance(raw_gpu, dict) else {}
    nvidia = ((g.get("nvidia") or {}).get("gpus") or []) if isinstance(g.get("nvidia"), dict) else []
    util_section = g.get("utilization") if isinstance(g.get("utilization"), dict) else {}
    mem_section = g.get("memory") if isinstance(g.get("memory"), dict) else {}
    out: dict[str, Any] = {
        "present": False,
        "name": None,
        "vram_total_bytes": None,
        "vram_used_bytes": None,
        "vram_free_bytes": None,
        "vram_verified": False,
        "utilization_percent": None,
        "status": g.get("status"),
        "note": None,
    }
    if nvidia and isinstance(nvidia[0], dict):
        card = nvidia[0]
        total = card.get("memory_total_bytes")
        used = card.get("memory_used_bytes")
        out.update(
            {
                "present": True,
                "name": card.get("name") or "NVIDIA GPU",
                "vram_total_bytes": total,
                "vram_used_bytes": used,
                "utilization_percent": card.get("utilization_percent"),
            }
        )
        if isinstance(total, (int, float)) and isinstance(used, (int, float)):
            out["vram_free_bytes"] = max(0, total - used)
            out["vram_verified"] = True
        return out
    adapters = g.get("adapters") or []
    util = util_section.get("percent")
    total = mem_section.get("total_adapter_bytes")
    used = mem_section.get("dedicated_bytes")
    if used is None:
        used = mem_section.get("shared_bytes")
    present = bool(adapters) or bool(mem_section.get("available")) or util is not None
    name = None
    if adapters and isinstance(adapters[0], dict):
        name = adapters[0].get("name") or adapters[0].get("video_processor")
    out.update(
        {
            "present": present,
            "name": name or ("Graphics adapter" if present else None),
            "vram_total_bytes": total if isinstance(total, (int, float)) else None,
            "vram_used_bytes": used if isinstance(used, (int, float)) else None,
            "utilization_percent": util if isinstance(util, (int, float)) else None,
            "note": mem_section.get("note") or mem_section.get("reason") or g.get("reason"),
        }
    )
    if isinstance(total, (int, float)) and isinstance(used, (int, float)):
        out["vram_free_bytes"] = max(0, total - used)
        out["vram_verified"] = True
    return out


def _status_timestamp(js: dict[str, Any]) -> float | None:
    for key in ("observed_at", "ts", "checked_at", "updated_at", "time"):
        val = js.get(key)
        if isinstance(val, (int, float)):
            return float(val)
        if isinstance(val, str) and val.strip():
            raw = val.strip()
            try:
                return float(raw)
            except ValueError:
                pass
            try:
                from datetime import datetime

                return datetime.fromisoformat(raw.replace("Z", "+00:00")).timestamp()
            except Exception:
                pass
    return None


_RENDER_ACTIVE_STATES = {
    "queued", "running", "active", "rendering", "busy", "in_progress",
    "starting", "extracting", "analyzing", "narrating",
}
_RENDER_IDLE_STATES = {"idle", "none", "no_active_job", "not_running", "completed", "ready"}
_RENDER_WORDS = ("comic", "render", "audio", "narrat", "voice", "video")
_NO_TRACKED_JOBS_DETAIL = "Comic Reader has no tracked jobs"


def _page_progress_text(progress: Any) -> str | None:
    """Format page progress only when the endpoint provides a valid pages object."""
    if not isinstance(progress, dict):
        return None
    unit = str(progress.get("unit") or "").strip().lower()
    current = progress.get("current")
    total = progress.get("total")
    if unit != "pages":
        return None
    if type(current) is not int or type(total) is not int:
        return None
    if total <= 0 or current < 0 or current > total:
        return None
    return f"{current}/{total} pages"


def _comic_reader_worker_info(raw: Any) -> dict[str, Any] | None:
    """Normalize Comic Reader's worker readiness, separate from tracked job activity."""
    if not isinstance(raw, dict):
        return None
    readiness = str(raw.get("readiness") or "").strip().lower()
    if not readiness:
        return None
    bits: list[str] = []
    for key, label in (("prepare", "prepare"), ("mp4_export", "mp4 export")):
        section = raw.get(key)
        if isinstance(section, dict):
            ready = section.get("ready")
            if ready is True:
                bits.append(label + " ready")
            elif ready is False:
                bits.append(label + " not ready")
            elif str(ready).lower() == "unknown":
                bits.append(label + " unknown")
    detail = f"Comic Reader worker readiness is {readiness}"
    if bits:
        detail += " (" + "; ".join(bits) + ")"
    if readiness == "ready":
        status = "available"
    elif readiness == "unknown":
        status = "unknown"
    else:
        status = "missing"
    return {"status": status, "readiness": readiness, "detail": detail}


def _active_render_job(js: dict[str, Any]) -> dict[str, Any] | None:
    active = js.get("active_job") or js.get("current_job") or js.get("job")
    if isinstance(active, dict) and active:
        typ = str(active.get("type") or active.get("kind") or active.get("job_type") or active.get("name") or "").lower()
        state = str(active.get("state") or active.get("status") or "").lower()
        if state in _RENDER_ACTIVE_STATES and (not typ or any(w in typ for w in _RENDER_WORDS)):
            return {
                "comic": active.get("comic") or active.get("title") or active.get("name"),
                "state": state,
                "current": active.get("current"),
                "total": active.get("total"),
            }
    if js.get("active") is True or js.get("rendering") in (True, "comic", "audio", "render"):
        return {
            "comic": js.get("comic") or js.get("title"),
            "state": str(js.get("state") or js.get("status") or "rendering"),
            "current": js.get("current"),
            "total": js.get("total"),
        }
    typ = str(js.get("job_type") or js.get("type") or js.get("workload") or "").lower()
    state = str(js.get("status") or js.get("state") or "").lower()
    if state in _RENDER_ACTIVE_STATES and (not typ or any(w in typ for w in _RENDER_WORDS)):
        return {
            "comic": js.get("comic") or js.get("title"),
            "state": state,
            "current": js.get("current"),
            "total": js.get("total"),
        }
    return None


def _explicit_render_idle(js: dict[str, Any]) -> bool:
    if js.get("active") is False or js.get("rendering") is False:
        return True
    if "active_job" in js and js.get("active_job") in (None, {}, ""):
        return True
    if "current_job" in js and js.get("current_job") in (None, {}, ""):
        return True
    state = str(js.get("status") or js.get("state") or "").lower()
    if state in _RENDER_IDLE_STATES and "active" not in js:
        return True
    if state in _RENDER_IDLE_STATES and js.get("active") is False:
        return True
    return False


def _parse_job_status(
    js: Any,
    *,
    now: float,
    stale_after: float,
    machine_name: str,
) -> dict[str, Any]:
    """Normalize a read-only Comic Reader job status. Never infer idle from missing data."""
    out: dict[str, Any] = {
        "state": "missing",
        "label": "missing status",
        "active": None,
        "age_seconds": None,
        "observed_at": None,
        "max_age_seconds": None,
        "limit_seconds": None,
        "job": None,
        "comic_reader_worker": None,
        "detail": MISSING_RENDER_STATUS_DETAIL,
    }
    if js is None:
        return out
    if not isinstance(js, dict):
        out.update(
            {
                "state": "unknown",
                "label": "unknown status",
                "detail": "unknown: read-only job status returned an unexpected shape; active render is unknown.",
            }
        )
        return out
    if js.get("__fetch_error__"):
        out.update(
            {
                "state": "unavailable",
                "label": "status unavailable",
                "detail": "status unavailable: Comic Reader job status route failed ("
                + str(js["__fetch_error__"])[:160]
                + "). Active render is unknown.",
            }
        )
        return out
    if js.get("ok") is False:
        err = js.get("error") or js.get("detail") or js.get("message") or "reported unavailable"
        out.update(
            {
                "state": "unavailable",
                "label": "status unavailable",
                "detail": "status unavailable: Comic Reader job status says " + str(err)[:160] + ". Active render is unknown.",
            }
        )
        return out
    ts = _status_timestamp(js)
    if ts is None:
        out.update(
            {
                "state": "unknown",
                "label": "unknown status",
                "detail": "unknown: read-only job status has no timestamp, so freshness cannot be verified. Active render is unknown.",
            }
        )
        return out
    max_age_raw = js.get("max_age_seconds")
    max_age = (
        float(max_age_raw)
        if isinstance(max_age_raw, (int, float)) and not isinstance(max_age_raw, bool) and max_age_raw > 0
        else None
    )
    limit = max_age if max_age is not None else stale_after
    out["observed_at"] = js.get("observed_at") if isinstance(js.get("observed_at"), str) else ts
    out["max_age_seconds"] = max_age
    out["limit_seconds"] = limit
    age = round(max(0.0, float(now) - ts), 1)
    out["age_seconds"] = age
    if age > limit:
        out.update(
            {
                "state": "stale",
                "label": "stale status",
                "detail": f"stale: Comic Reader job status is {age:.0f}s old (limit {limit:.0f}s). Active render is unknown.",
            }
        )
        return out
    status_field = str(js.get("status") or "").strip().lower()
    if status_field and status_field != "ok":
        reasons_raw = js.get("reasons")
        reason_bits = [str(r) for r in reasons_raw] if isinstance(reasons_raw, list) else []
        extra = " (" + ", ".join(reason_bits[:4]) + ")" if reason_bits else ""
        out.update(
            {
                "state": "unavailable",
                "label": "status unavailable",
                "active": None,
                "detail": f"status unavailable: Comic Reader job status reports '{status_field}'{extra}. Active render is unknown.",
            }
        )
        return out
    out["comic_reader_worker"] = _comic_reader_worker_info(js.get("worker"))
    if isinstance(js.get("active_jobs"), list):
        entries = [e for e in js["active_jobs"] if isinstance(e, dict)]
        tracked: list[dict[str, Any]] = []
        unconfirmed: list[str] = []
        for entry in entries:
            typ = str(entry.get("type") or entry.get("kind") or "").lower()
            state = str(entry.get("state") or entry.get("status") or "").lower()
            if typ not in ("prepare", "mp4_export") and not any(w in typ for w in _RENDER_WORDS):
                unconfirmed.append(f"{typ or 'job'} ({state or 'unknown'})")
                continue
            if state not in _RENDER_ACTIVE_STATES:
                unconfirmed.append(f"{typ or 'job'} ({state or 'unknown'})")
                continue
            item: dict[str, Any] = {"type": typ or "job", "state": state}
            progress = entry.get("progress")
            if isinstance(progress, dict):
                item["progress"] = progress
            tracked.append(item)
        if tracked:
            if len(tracked) == 1:
                one = tracked[0]
                bits = [str(one["type"]), str(one["state"])]
                progress_text = _page_progress_text(one.get("progress"))
                if progress_text:
                    bits.append(progress_text)
                detail = (
                    f"active render: a render is running on {machine_name} "
                    "(Comic Reader tracked job: " + ", ".join(bits) + ")"
                )
                job: dict[str, Any] = {
                    "type": one["type"],
                    "state": one["state"],
                    "progress": one.get("progress") if progress_text else None,
                    "jobs": tracked,
                }
            else:
                summaries = []
                for one in tracked:
                    summary = f"{one['type']} ({one['state']}"
                    progress_text = _page_progress_text(one.get("progress"))
                    if progress_text:
                        summary += f", {progress_text}"
                    summaries.append(summary + ")")
                detail = (
                    f"active render: a render is running on {machine_name} "
                    "(Comic Reader tracked jobs: " + "; ".join(summaries) + ")"
                )
                job = {"state": "active", "jobs": tracked}
            out.update(
                {
                    "state": "active",
                    "label": "active render",
                    "active": True,
                    "job": job,
                    "detail": detail,
                }
            )
            return out
        if entries:
            out.update(
                {
                    "state": "unknown",
                    "label": "unknown status",
                    "detail": "unknown: Comic Reader lists tracked jobs but none has a confirmed active state ("
                    + ", ".join(unconfirmed[:4])
                    + "). Active render is unknown.",
                }
            )
            return out
        out.update(
            {
                "state": "idle",
                "label": "no tracked jobs",
                "active": False,
                "detail": _NO_TRACKED_JOBS_DETAIL,
            }
        )
        return out
    job_legacy = _active_render_job(js)
    if job_legacy:
        bits = []
        if job_legacy.get("comic"):
            bits.append(str(job_legacy["comic"])[:80])
        if job_legacy.get("current") is not None and job_legacy.get("total") is not None:
            bits.append(f"{job_legacy['current']}/{job_legacy['total']} pages")
        bits.append(str(job_legacy.get("state") or "rendering"))
        out.update(
            {
                "state": "active",
                "label": "active render",
                "active": True,
                "job": job_legacy,
                "detail": f"active render: a render is running on {machine_name} (Comic Reader read-only status: " + ", ".join(bits) + ")",
            }
        )
        return out
    if _explicit_render_idle(js):
        out.update(
            {
                "state": "idle",
                "label": "no tracked jobs",
                "active": False,
                "detail": _NO_TRACKED_JOBS_DETAIL,
            }
        )
        return out
    out.update(
        {
            "state": "unknown",
            "label": "unknown status",
            "detail": "unknown: read-only job status did not clearly say active or idle. Active render is unknown.",
        }
    )
    return out


def _ultra_inference_allowed(mcfg: dict[str, Any]) -> bool:
    mid = str(mcfg.get("id") or "").lower()
    host = str(mcfg.get("host") or "")
    if mid == "station" or host == "10.0.0.202":
        return False
    return bool(mcfg.get("ultra_inference_allowed", True))


def _parse_machine(
    mcfg: dict[str, Any],
    raw: Any,
    *,
    now: float,
    stale_after: float,
    busy_cpu: float,
    busy_gpu: float,
    busy_mem: float,
    job_status: Any = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": mcfg.get("id") or mcfg.get("name"),
        "name": mcfg.get("name") or mcfg.get("id"),
        "host": mcfg.get("host"),
        "port": mcfg.get("port"),
        "role": mcfg.get("role") or "worker",
        "ultra_inference_allowed": _ultra_inference_allowed(mcfg),
        "url": f"http://{mcfg.get('host')}:{mcfg.get('port')}/metrics",
        "telemetry_state": "unknown",
        "state": "unknown",
        "telemetry_age_seconds": None,
        "fresh": False,
        "reachable": False,
        "reason": "",
        "memory": {"total_bytes": None, "available_bytes": None, "percent": None},
        "gpu": _parse_gpu(None),
        "load": {"cpu_percent": None, "active_requests": 0},
        "busy": False,
        "busy_reason": None,
        "workload": "unknown",
        "workload_confirmed": False,
        "servers": [],
        "render_activity": _parse_job_status(
            job_status,
            now=now,
            stale_after=stale_after,
            machine_name=str(mcfg.get("name") or mcfg.get("id") or "machine"),
        ),
    }
    if not isinstance(raw, dict):
        out["state"] = "offline"
        out["telemetry_state"] = "offline"
        out["reason"] = "offline: Fleet Monitor is unreachable"
        return out
    if raw.get("__fetch_error__"):
        out["state"] = "offline"
        out["telemetry_state"] = "offline"
        out["reason"] = "offline: Fleet Monitor is unreachable (" + str(raw["__fetch_error__"])[:160] + ")"
        return out
    out["reachable"] = True
    ts = raw.get("ts")
    if not isinstance(ts, (int, float)):
        out["state"] = "unknown"
        out["telemetry_state"] = "unknown"
        out["reason"] = "unknown: Fleet Monitor telemetry has no timestamp"
        return out
    age = round(max(0.0, float(now) - float(ts)), 1)
    out["telemetry_age_seconds"] = age
    memory = raw.get("memory") if isinstance(raw.get("memory"), dict) else {}
    cpu = raw.get("cpu") if isinstance(raw.get("cpu"), dict) else {}
    total = memory.get("total")
    avail = memory.get("available")
    mem_pct = memory.get("percent")
    cpu_pct = cpu.get("percent")
    out["memory"] = {
        "total_bytes": total if isinstance(total, (int, float)) else None,
        "available_bytes": avail if isinstance(avail, (int, float)) else None,
        "percent": mem_pct if isinstance(mem_pct, (int, float)) else None,
    }
    out["gpu"] = _parse_gpu(raw.get("gpu") if isinstance(raw.get("gpu"), dict) else None)
    out["load"] = {"cpu_percent": cpu_pct if isinstance(cpu_pct, (int, float)) else None, "active_requests": 0}
    ai = raw.get("ai_servers") if isinstance(raw.get("ai_servers"), dict) else {}
    servers = ai.get("servers") if isinstance(ai.get("servers"), list) else []
    out["servers"] = servers
    if age > stale_after:
        out["telemetry_state"] = "stale"
        out["state"] = "stale"
        out["reason"] = f"stale: Fleet Monitor telemetry is {age:.0f}s old (limit {stale_after:.0f}s)"
        return out
    if out["memory"]["total_bytes"] is None or out["memory"]["available_bytes"] is None or cpu_pct is None:
        out["telemetry_state"] = "unknown"
        out["state"] = "unknown"
        out["reason"] = "unknown: telemetry is fresh but RAM or CPU fields are missing"
        return out
    out["fresh"] = True
    out["telemetry_state"] = "fresh"

    busy_reasons: list[str] = []
    if isinstance(cpu_pct, (int, float)) and cpu_pct >= busy_cpu:
        busy_reasons.append(f"CPU {cpu_pct:.0f}%")
    gpu = out["gpu"]
    if isinstance(gpu.get("utilization_percent"), (int, float)) and gpu["utilization_percent"] >= busy_gpu:
        busy_reasons.append(f"GPU {gpu['utilization_percent']:.0f}%")
    if isinstance(mem_pct, (int, float)) and mem_pct >= busy_mem:
        busy_reasons.append(f"memory {mem_pct:.0f}%")
    active_total = 0
    for s in servers:
        if not isinstance(s, dict):
            continue
        ar = s.get("active_requests")
        if isinstance(ar, (int, float)) and ar > 0:
            active_total += int(ar)
        if str(s.get("status") or "").lower() == "busy":
            busy_reasons.append(f"{s.get('name') or 'AI server'} is busy")
    out["load"]["active_requests"] = active_total
    if active_total > 0:
        busy_reasons.append(f"{active_total} active request(s)")
    ra = out["render_activity"]
    ra_active = ra.get("state") == "active"
    load_busy = bool(busy_reasons)
    out["busy"] = load_busy or ra_active
    if ra_active:
        busy_reasons.append("Comic Reader read-only status reports an active render")
    out["busy_reason"] = "; ".join(dict.fromkeys(busy_reasons)) if out["busy"] else None
    if out["busy"]:
        out["state"] = "busy"
        if ra_active:
            out["workload"] = "rendering a comic"
            out["workload_confirmed"] = True
            out["reason"] = str(ra.get("detail") or "active render")
            if load_busy:
                out["reason"] += "; telemetry busy: " + "; ".join(busy_reasons[:-1])
        else:
            out["workload"] = "unknown"
            out["workload_confirmed"] = False
            out["reason"] = (
                f"busy ({out['busy_reason']}); workload: unknown"
                " — active render is not inferred from GPU/CPU load"
            )
        return out
    out["state"] = "fresh"
    if ra.get("state") == "idle":
        out["workload"] = "idle"
        out["reason"] = "fresh telemetry; Comic Reader read-only status reports idle"
    else:
        out["workload"] = "unknown"
        out["workload_confirmed"] = False
        out["reason"] = "fresh telemetry; active render status " + str(ra.get("state") or "unknown") + " (workload unknown)"
    return out


def _evaluate_worker(
    m: dict[str, Any],
    mcfg: dict[str, Any],
    job_id: str,
    job_cfg: dict[str, Any],
    vision_worker: Any,
) -> dict[str, Any]:
    servers = [s for s in (m.get("servers") or []) if isinstance(s, dict)]
    if job_id == "chat":
        required = job_cfg.get("required_models") or DEFAULT_JOBS["chat"]["required_models"]
        vision_patterns = job_cfg.get("vision_model_patterns") or []
        unknown_server = None
        saw_chat_server = False
        for s in servers:
            status = str(s.get("status") or "").lower()
            healthy = bool(s.get("health_ok"))
            if status not in ("online", "busy") or not healthy:
                continue
            names = _server_names(s)
            if vision_patterns and _any_pattern(names, vision_patterns):
                continue
            stype = str(s.get("type") or s.get("api") or "").lower()
            if stype == "ollama" or "ollama" in names:
                saw_chat_server = True
                installed = s.get("installed_models") if isinstance(s.get("installed_models"), list) else []
                installed_names = [
                    (it.get("name") if isinstance(it, dict) else str(it))
                    for it in installed
                ]
                loaded = s.get("loaded_models") if isinstance(s.get("loaded_models"), list) else []
                loaded_names = [
                    (it.get("name") if isinstance(it, dict) else str(it))
                    for it in loaded
                ]
                for req in required:
                    if any(_model_matches(req, n or "") for n in installed_names + loaded_names):
                        is_loaded = any(
                            _model_matches(req, n or "") for n in loaded_names
                        ) or bool(
                            s.get("ready") is True
                            and not loaded_names
                            and _model_matches(req, str(s.get("model_name") or s.get("model") or ""))
                        )
                        return {
                            "status": "available",
                            "model": req,
                            "loaded": is_loaded,
                            "server": s.get("name") or "ollama",
                            "detail": (
                                f"Ollama is online; {req} is "
                                + ("loaded and ready" if is_loaded else "installed (not loaded yet)")
                            ),
                        }
                if s.get("ready") is None and not installed_names:
                    unknown_server = s
            elif stype in ("llama-server", "llama_cpp", "llama.cpp", "openai"):
                saw_chat_server = True
                if s.get("ready") is True:
                    model = (
                        s.get("model_name")
                        or s.get("model_path")
                        or next((n for n in _server_names(s) if n and n != s.get("name")), "")
                    )
                    if model:
                        return {
                            "status": "available",
                            "model": _basename(model) if "/" in str(model) or "\\" in str(model) else str(model),
                            "loaded": True,
                            "server": s.get("name") or "llama-server",
                            "detail": f"{s.get('name') or 'llama-server'} is online with {_basename(str(model)) or model} loaded and ready",
                        }
                elif s.get("ready") is None:
                    unknown_server = s
        if unknown_server:
            return {
                "status": "unknown",
                "model": None,
                "loaded": None,
                "server": unknown_server.get("name"),
                "detail": "chat server is online but its model/load state is not exposed",
            }
        if saw_chat_server:
            return {
                "status": "missing",
                "model": None,
                "loaded": None,
                "server": None,
                "detail": "no required chat model found (need " + " or ".join(required) + ")",
            }
        return {
            "status": "missing",
            "model": None,
            "loaded": None,
            "server": None,
            "detail": "no verified chat model or server available",
        }

    if job_id == "vision":
        patterns = job_cfg.get("vision_model_patterns") or DEFAULT_JOBS["vision"]["vision_model_patterns"]
        saw_matching = False
        unknown = None
        for s in servers:
            status = str(s.get("status") or "").lower()
            healthy = bool(s.get("health_ok"))
            names = _server_names(s)
            if not _any_pattern(names, patterns):
                continue
            saw_matching = True
            if status in ("online", "busy") and healthy and s.get("ready") is True:
                model_display = _basename(str(s.get("model_name") or s.get("model_path") or "")) or s.get("name") or "vision model"
                base = {
                    "status": "available",
                    "model": model_display,
                    "loaded": True,
                    "server": s.get("name") or "llama-server",
                    "detail": f"Vision model {model_display} is online and ready",
                }
                if mcfg.get("ocr_worker"):
                    if not isinstance(vision_worker, dict):
                        return {
                            **base,
                            "status": "unknown",
                            "detail": base["detail"] + "; OCR worker was not checked",
                        }
                    ok = bool(vision_worker.get("ok", vision_worker.get("ocr_ok")))
                    if vision_worker.get("ocr_ok") is not None:
                        ok = ok and bool(vision_worker.get("ocr_ok"))
                    if not ok:
                        return {
                            **base,
                            "status": "missing",
                            "detail": base["detail"] + "; OCR worker is not ready (" + str(vision_worker.get("detail") or "unavailable")[:120] + ")",
                        }
                    base["detail"] += "; OCR worker reports ready"
                return base
            if status in ("online", "busy") and healthy and s.get("ready") is not True:
                unknown = s
        if unknown:
            return {
                "status": "unknown",
                "model": None,
                "loaded": False,
                "server": unknown.get("name"),
                "detail": "vision server is online but ready state is not verified",
            }
        if saw_matching:
            return {
                "status": "missing",
                "model": None,
                "loaded": False,
                "server": None,
                "detail": "vision model/worker is not online and ready",
            }
        return {
            "status": "missing",
            "model": None,
            "loaded": False,
            "server": None,
            "detail": "no verified vision/OCR worker (need a ready vision model + OCR worker)",
        }

    # comic / audio rendering
    patterns = job_cfg.get("worker_patterns") or DEFAULT_JOBS["render"]["worker_patterns"]
    saw_matching = False
    for s in servers:
        status = str(s.get("status") or "").lower()
        healthy = bool(s.get("health_ok"))
        names = _server_names(s)
        if not _any_pattern(names, patterns):
            continue
        saw_matching = True
        if status in ("online", "busy") and healthy and s.get("ready") is not False:
            model = s.get("model_name") or s.get("model_path") or s.get("model") or None
            return {
                "status": "available",
                "model": str(model) if model else None,
                "loaded": s.get("ready") is True,
                "server": s.get("name") or "rendering worker",
                "detail": f"Rendering worker {s.get('name') or 'worker'} is online and available",
            }
    comic_worker = ((m.get("render_activity") or {}).get("comic_reader_worker") or {})
    if comic_worker.get("status") == "available":
        return {
            "status": "available",
            "model": None,
            "loaded": None,
            "server": "Comic Reader",
            "detail": str(comic_worker.get("detail") or "Comic Reader worker readiness is ready"),
            "source": "comic_reader_job_status",
        }
    if comic_worker.get("status") == "unknown":
        return {
            "status": "unknown",
            "model": None,
            "loaded": None,
            "server": "Comic Reader",
            "detail": str(comic_worker.get("detail") or "Comic Reader worker readiness is unknown"),
            "source": "comic_reader_job_status",
        }
    if saw_matching:
        return {
            "status": "missing",
            "model": None,
            "loaded": False,
            "server": None,
            "detail": "rendering worker exists but is not online/available",
        }
    if comic_worker.get("status") == "missing":
        return {
            "status": "missing",
            "model": None,
            "loaded": False,
            "server": None,
            "detail": str(comic_worker.get("detail") or "Comic Reader worker is not ready"),
        }
    return {
        "status": "missing",
        "model": None,
        "loaded": False,
        "server": None,
        "detail": "no verified comic/audio rendering worker found in Fleet Monitor",
    }


def _fmt_gib(n: float | int | None) -> str:
    if not isinstance(n, (int, float)):
        return "?"
    return f"{n / GIB:.1f} GiB"


def _ready_reason(m: dict[str, Any], job_cfg: dict[str, Any], worker: dict[str, Any]) -> str:
    parts: list[str] = []
    mem = m.get("memory") or {}
    gpu = m.get("gpu") or {}
    load = m.get("load") or {}
    parts.append(f"fresh telemetry")
    parts.append(f"{_fmt_gib(mem.get('available_bytes'))} RAM free of {_fmt_gib(mem.get('total_bytes'))}")
    cpu = load.get("cpu_percent")
    if isinstance(cpu, (int, float)):
        parts.append(f"CPU {cpu:.0f}%")
    gpu_bits: list[str] = []
    if gpu.get("name"):
        gpu_bits.append(str(gpu["name"]))
    if isinstance(gpu.get("utilization_percent"), (int, float)):
        gpu_bits.append(f"{gpu['utilization_percent']:.0f}% load")
    if gpu.get("vram_verified"):
        gpu_bits.append(f"{_fmt_gib(gpu.get('vram_free_bytes'))} VRAM free of {_fmt_gib(gpu.get('vram_total_bytes'))}")
    elif gpu.get("present"):
        gpu_bits.append("dedicated VRAM not exposed")
    if gpu_bits:
        parts.append("GPU " + ", ".join(gpu_bits))
    else:
        parts.append("no dedicated GPU reported")
    if worker.get("detail"):
        parts.append("worker verified: " + str(worker["detail"]))
    return "; ".join(parts) + "."


def _evaluate_job(
    m: dict[str, Any],
    mcfg: dict[str, Any],
    job_id: str,
    job_cfg: dict[str, Any],
    vision_worker: Any,
) -> dict[str, Any]:
    out = {
        "machine_id": m["id"],
        "name": m["name"],
        "host": m["host"],
        "state": m["state"],
        "status": "unknown",
        "reason": "",
        "worker": None,
        "render_activity": m.get("render_activity"),
    }
    worker = _evaluate_worker(m, mcfg, job_id, job_cfg, vision_worker)
    out["worker"] = worker
    if m["state"] in ("offline", "stale", "unknown"):
        out["status"] = m["state"]
        out["reason"] = m["reason"]
        return out
    if job_cfg.get("uses_ultra_inference", False) and not _ultra_inference_allowed(mcfg):
        out["status"] = "inference_blocked"
        out["reason"] = (
            "inference blocked: Ultra policy forbids its own inference on Station "
            "(including startup, warmup, retries, and fallback)."
        )
        return out
    if m["state"] == "busy":
        out["status"] = "busy"
        reason = m["reason"]
        if job_id == "render":
            ra = m.get("render_activity") or {}
            if ra.get("state") == "active":
                reason = str(ra.get("detail") or reason)
            else:
                reason = m["reason"] + f"; render status: {ra.get('label') or ra.get('state') or 'unknown'}"
            worker_fact = (
                "worker verified: " + str(worker.get("detail") or "available")
                if worker.get("status") == "available"
                else "worker: " + str(worker.get("detail") or worker.get("status") or "not verified")
            )
            reason += "; separate fact — " + worker_fact
        out["reason"] = reason
        return out
    if worker["status"] == "missing":
        out["status"] = "missing_worker"
        out["reason"] = "missing worker: " + str(worker.get("detail") or "")
        return out
    if worker["status"] == "unknown":
        out["status"] = "unknown"
        out["reason"] = "unknown: " + str(worker.get("detail") or "")
        return out
    mem = m.get("memory") or {}
    avail = mem.get("available_bytes")
    min_ram = float(job_cfg.get("min_free_ram_gb") or 0)
    if not isinstance(avail, (int, float)):
        out["status"] = "unknown"
        out["reason"] = "unknown: free RAM is not reported"
        return out
    if avail / GIB < min_ram:
        out["status"] = "insufficient_resources"
        out["reason"] = f"not enough free RAM ({_fmt_gib(avail)} free; need {min_ram:.1f} GiB)"
        return out
    if job_cfg.get("needs_gpu"):
        gpu = m.get("gpu") or {}
        if not gpu.get("present"):
            out["status"] = "insufficient_resources"
            out["reason"] = "no verified GPU reported"
            return out
        if not gpu.get("vram_verified"):
            out["status"] = "unknown"
            out["reason"] = "unknown: dedicated GPU VRAM is not verified"
            return out
        min_vram = float(job_cfg.get("min_free_vram_gb") or 0)
        free_vram = gpu.get("vram_free_bytes")
        if not isinstance(free_vram, (int, float)) or free_vram / GIB < min_vram:
            out["status"] = "insufficient_resources"
            out["reason"] = f"not enough free VRAM ({_fmt_gib(free_vram)} free; need {min_vram:.1f} GiB)"
            return out
    if job_id == "render":
        ra = m.get("render_activity") or {}
        if ra.get("state") != "idle":
            label = str(ra.get("label") or ra.get("state") or "unknown")
            detail = str(ra.get("detail") or MISSING_RENDER_STATUS_DETAIL)
            out["status"] = "unknown"
            out["reason"] = (
                f"{label}: {detail} Separate fact — verified render worker and capacity are available, "
                "but active render status is not confirmed, so this machine is not recommended."
            )
            return out
    out["status"] = "ready"
    reason = _ready_reason(m, job_cfg, worker)
    if job_id == "render":
        ra = m.get("render_activity") or {}
        reason = reason.rstrip(".") + "; " + str(ra.get("detail") or "render status idle") + "."
    out["reason"] = reason
    return out


def _score(m: dict[str, Any], e: dict[str, Any], job_id: str) -> float:
    mem = m.get("memory") or {}
    gpu = m.get("gpu") or {}
    load = m.get("load") or {}
    free_ram = (mem.get("available_bytes") or 0) / GIB
    free_vram = (gpu.get("vram_free_bytes") or 0) / GIB if gpu.get("vram_verified") else 0.0
    cpu = load.get("cpu_percent") if isinstance(load.get("cpu_percent"), (int, float)) else 0.0
    gpu_util = gpu.get("utilization_percent") if isinstance(gpu.get("utilization_percent"), (int, float)) else 0.0
    worker = e.get("worker") or {}
    score = free_ram - cpu * 0.05 - gpu_util * 0.05
    if job_id == "chat":
        score += 20.0 if worker.get("loaded") else 0.0
    elif job_id == "vision":
        score += 20.0 if worker.get("loaded") else 0.0
        score += free_vram * 2.0
    else:
        score += free_vram * 5.0
    return score


def _rec_payload(e: dict[str, Any], m: dict[str, Any]) -> dict[str, Any]:
    return {
        "machine_id": e["machine_id"],
        "name": e["name"],
        "host": e["host"],
        "reason": e["reason"],
        "worker": e.get("worker"),
        "memory": m.get("memory"),
        "gpu": m.get("gpu"),
        "load": m.get("load"),
    }


def _format_status(e: dict[str, Any]) -> str:
    st = e["status"]
    if st == "offline":
        return "offline (Fleet Monitor unreachable)"
    if st == "stale":
        return e["reason"]
    if st == "busy":
        return e["reason"]
    if st == "missing_worker":
        return e["reason"]
    if st == "unknown":
        return e["reason"]
    if st == "inference_blocked":
        return e["reason"]
    if st == "insufficient_resources":
        return e["reason"]
    return e["reason"]


def _format_job_answer(job: dict[str, Any]) -> str:
    label = job["label"]
    rec = job.get("recommended")
    fb = job.get("fallback")
    if rec:
        text = f"Run {label} on {rec['name']}. {rec['reason']}"
        if fb:
            text += f" Fallback: {fb['name']}. {fb['reason']}"
        else:
            text += " Fallback: none verified."
        return text
    bits = []
    for e in job.get("machines") or []:
        bits.append(f"{e['name']}: {_format_status(e)}")
    text = f"No machine can be verified for {label} now. " + "; ".join(bits) + "."
    if job.get("id") == "render":
        details: list[str] = []
        for e in job.get("machines") or []:
            detail = str((e.get("render_activity") or {}).get("detail") or "")
            if detail and detail not in details:
                details.append(detail)
        if details:
            text += " Render activity check: " + " ".join(details)
    return text


def evaluate_readiness(
    cfg: dict[str, Any],
    snapshots: list[dict[str, Any]],
    *,
    now: float | None = None,
    vision_worker: Any = None,
) -> dict[str, Any]:
    lab = _lab_cfg(cfg)
    now = time.time() if now is None else float(now)
    stale_after = float(lab.get("stale_after_seconds") or 30.0)
    busy_cpu = float(lab.get("busy_cpu_percent") or 85.0)
    busy_gpu = float(lab.get("busy_gpu_percent") or 85.0)
    busy_mem = float(lab.get("busy_memory_percent") or 90.0)
    machines_by_id: dict[str, dict[str, Any]] = {}
    mc_by_id: dict[str, dict[str, Any]] = {}
    machines_out: list[dict[str, Any]] = []
    for snap in snapshots:
        mcfg = snap.get("machine") or {}
        m = _parse_machine(
            mcfg,
            snap.get("raw"),
            now=now,
            stale_after=stale_after,
            busy_cpu=busy_cpu,
            busy_gpu=busy_gpu,
            busy_mem=busy_mem,
            job_status=snap.get("job_status"),
        )
        machines_by_id[m["id"]] = m
        mc_by_id[m["id"]] = mcfg
        machines_out.append(m)
    jobs_out: list[dict[str, Any]] = []
    for job_id, job_cfg in _jobs_cfg(cfg).items():
        evals = [
            _evaluate_job(m, mc_by_id.get(m["id"]) or {}, job_id, job_cfg, vision_worker)
            for m in machines_out
        ]
        ready = [
            (e, machines_by_id[e["machine_id"]])
            for e in evals
            if e["status"] == "ready"
        ]
        ready.sort(key=lambda pair: _score(pair[1], pair[0], job_id), reverse=True)
        rec = _rec_payload(ready[0][0], ready[0][1]) if ready else None
        fb = _rec_payload(ready[1][0], ready[1][1]) if len(ready) > 1 else None
        job_out: dict[str, Any] = {
            "id": job_id,
            "label": job_cfg.get("label") or job_id,
            "status": "recommended" if rec else "none_verified",
            "recommended": rec,
            "fallback": fb,
            "machines": evals,
        }
        job_out["answer"] = _format_job_answer(job_out)
        jobs_out.append(job_out)
    sources = ["Fleet Monitor read-only endpoints (/metrics on configured hosts)"]
    if any((m.get("render_activity") or {}).get("state") in ("active", "idle", "stale", "unavailable") for m in machines_out):
        sources.append("configured read-only Comic Reader job status")
    return {
        "ok": True,
        "read_only": True,
        "source": "; ".join(sources),
        "generated_at": now,
        "stale_after_seconds": stale_after,
        "station_inference_used": False,
        "station_inference_blocked": True,
        "machines": machines_out,
        "jobs": jobs_out,
        "render_status_missing_detail": MISSING_RENDER_STATUS_DETAIL,
        "notes": [
            "Read-only recommendations: no start, stop, model load, or job move.",
            "Ultra inference never runs on Station (startup, warmup, retries, fallback); Station is still checked for non-inference jobs.",
            "Comic Reader tracked activity and worker readiness are separate facts.",
            "GPU/CPU load never confirms an active render; only fresh read-only job status does.",
            "Missing, stale, or unavailable Comic Reader job status leaves active render unknown, not idle.",
            "An empty active_jobs list with status ok means Comic Reader has no tracked jobs, not that the machine is idle.",
            "Page progress is shown only when Comic Reader job status provides it.",
            "Fleet Monitor does not expose every worker; missing worker means not verified.",
        ],
    }


async def _http_get_json(url: str, timeout: float) -> Any:
    async with httpx.AsyncClient(timeout=timeout) as client:
        r = await client.get(url)
        if r.status_code != 200:
            raise RuntimeError(f"HTTP {r.status_code}")
        return r.json()


async def gather_readiness(
    cfg: dict[str, Any],
    *,
    fetcher: Any = None,
    vision_worker: Any = None,
    now: float | None = None,
    job_statuses: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Read configured Fleet Monitor hosts only and return a deterministic view."""
    lab = _lab_cfg(cfg)
    timeout = float(lab.get("timeout_sec") or 4.0)
    mcfgs = _machines_cfg(cfg)
    now = time.time() if now is None else float(now)

    async def fetch(url: str) -> Any:
        if fetcher is not None:
            return await fetcher(url, timeout)
        return await _http_get_json(url, timeout)

    async def collect(mcfg: dict[str, Any]) -> dict[str, Any]:
        url = f"http://{mcfg.get('host')}:{mcfg.get('port')}/metrics"
        try:
            raw = await fetch(url)
        except Exception as e:
            raw = {"__fetch_error__": f"{type(e).__name__}: {e}"}
        js = None
        if job_statuses is not None and mcfg.get("id") in job_statuses:
            js = job_statuses[mcfg["id"]]
        elif mcfg.get("job_status_url") and isinstance(raw, dict) and not raw.get("__fetch_error__"):
            try:
                js = await fetch(str(mcfg["job_status_url"]))
            except Exception as e:
                js = {"__fetch_error__": f"{type(e).__name__}: {e}"}
        return {"machine": mcfg, "raw": raw, "job_status": js}

    snapshots = await asyncio.gather(*(collect(m) for m in mcfgs))
    return evaluate_readiness(cfg, list(snapshots), now=now, vision_worker=vision_worker)


async def probe_portable_vision(cfg: dict[str, Any]) -> dict[str, Any]:
    """Existing read-only Portable vision/OCR worker probe; loads no model."""
    try:
        from . import vision as vis

        st = await vis.status(cfg)
        return {
            "ok": bool(st.get("ok") and st.get("ocr_ok", True)),
            "state": st.get("state"),
            "vision_ok": st.get("vision_ok"),
            "ocr_ok": st.get("ocr_ok"),
            "detail": st.get("detail"),
            "model": st.get("model"),
            "worker": st.get("worker"),
        }
    except Exception as e:
        return {
            "ok": False,
            "state": "unavailable",
            "vision_ok": False,
            "ocr_ok": False,
            "detail": f"{type(e).__name__}: {str(e)[:160]}",
        }


def wants_vision_worker(cfg: dict[str, Any]) -> bool:
    lab = _lab_cfg(cfg)
    if lab.get("check_vision_worker") is False:
        return False
    return any(m.get("ocr_worker") for m in _machines_cfg(cfg))


def job_from_text(text: str) -> str | None:
    t = (text or "").lower()
    for job_id, words in JOB_ALIASES.items():
        for w in words:
            if re.search(r"\b" + re.escape(w) + r"\b", t):
                return job_id
    return None


def is_machine_question(text: str) -> bool:
    return bool(_QUESTION_RE.search(text or ""))


def chat_reply(text: str, readiness: dict[str, Any]) -> dict[str, Any]:
    """Deterministic chat answer from readiness data (no model inference)."""
    jobs = {j["id"]: j for j in readiness.get("jobs") or []}
    job_id = job_from_text(text)
    if job_id and job_id in jobs:
        job = jobs[job_id]
        reply = job["answer"] + " (Read-only Fleet Monitor check: no job started, stopped, or moved. No Station model inference.)"
        return {
            "reply": reply,
            "job_id": job_id,
            "source": "lab",
            "source_label": "Lab readiness (Fleet Monitor, read-only)",
            "extra": {"lab": {"read_only": True, "job": job, "machines": readiness.get("machines") or []}},
        }
    parts = []
    for jid in ("chat", "vision", "render"):
        j = jobs.get(jid)
        if not j:
            continue
        if j.get("recommended"):
            parts.append(f"{j['label']}: run on {j['recommended']['name']}.")
        else:
            parts.append(f"{j['label']}: none verified.")
    reply = (
        "Which job: chat/model inference, vision/OCR, or comic/audio rendering? "
        + " ".join(parts)
        + " Recommendations are read-only and use no Station model inference."
    )
    return {
        "reply": reply,
        "job_id": None,
        "source": "lab",
        "source_label": "Lab readiness (Fleet Monitor, read-only)",
        "extra": {"lab": {"read_only": True, "jobs": list(jobs.values()), "machines": readiness.get("machines") or []}},
    }
