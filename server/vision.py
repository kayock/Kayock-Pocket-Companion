"""Vision / OCR client for Pocket Companion (LOOI Ultra).

The heavy vision model (Qwen3-VL-8B) and tesseract OCR live on Portable.
Station calls the Portable worker over the existing SSH key (stdin/stdout), so
no new network port is opened. Concurrency is capped (default 1) so vision jobs
never compete with each other or with comic renders.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import time
from typing import Any

log = logging.getLogger("kpc.vision")


class VisionUnavailable(RuntimeError):
    """Vision/OCR worker is unreachable or failed."""


class VisionBusy(RuntimeError):
    """Too many vision jobs are already queued."""


_semaphores: dict[int, asyncio.Semaphore] = {}
_state: dict[str, Any] = {"active": 0, "queued": 0, "last": None, "status": None, "status_at": 0.0}
# Bounded result cache for unchanged images (keyed by image sha256 + request shape).
# No image bytes or frame data are stored; only transient analysis metadata/text.
_result_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_CACHE_MAX = 32


def _settings(cfg: dict[str, Any]) -> dict[str, Any]:
    v = (cfg.get("vision") or {}) if isinstance(cfg, dict) else {}
    return {
        "enabled": v.get("enabled", False) is not False,
        "transport": v.get("transport") or "portable_ssh",
        "ssh_host": v.get("ssh_host") or "",
        "worker_path": v.get("worker_path") or "~/pocket-vision-worker.py",
        "base_url": v.get("base_url") or "",
        "max_concurrent": max(1, int(v.get("max_concurrent") or 1)),
        "max_queue": max(0, int(v.get("max_queue") if v.get("max_queue") is not None else 2)),
        "queue_timeout_sec": float(v.get("queue_timeout_sec") or 45),
        "timeout_sec": float(v.get("timeout_sec") or 165),
        "max_image_bytes": int(v.get("max_image_bytes") or 8 * 1024 * 1024),
        "observation_ttl_sec": float(v.get("observation_ttl_sec") or 1800),
        "cache_ttl_sec": float(v.get("cache_ttl_sec") if v.get("cache_ttl_sec") is not None else 120),
    }


def _sem(max_concurrent: int) -> asyncio.Semaphore:
    sem = _semaphores.get(max_concurrent)
    if sem is None:
        sem = asyncio.Semaphore(max_concurrent)
        _semaphores[max_concurrent] = sem
    return sem


def _ssh_cmd(vs: dict[str, Any], remote_args: str = "") -> list[str]:
    if not vs.get("ssh_host"):
        raise VisionUnavailable("Vision worker SSH host is not configured.")
    return [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=6",
        "-o",
        "StrictHostKeyChecking=accept-new",
        vs["ssh_host"],
        f"python3 {vs['worker_path']} {remote_args}".strip(),
    ]


async def _reap(proc: asyncio.subprocess.Process | None) -> None:
    """Kill and reap a child process so timed out/cancelled SSH jobs do not leak."""
    if proc is None:
        return
    try:
        if proc.returncode is None:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
        try:
            await asyncio.wait_for(proc.wait(), timeout=3.0)
        except Exception:
            pass
    finally:
        for stream in (proc.stdin, proc.stdout, proc.stderr):
            try:
                if stream is not None:
                    stream.close()
            except Exception:
                pass


async def cancel_remote(cfg: dict[str, Any], *, timeout: float = 4.0) -> bool:
    """Best-effort stop of the single active Portable worker after cancellation.

    Closing the local SSH channel does not always terminate the remote Python
    process, so a bounded remote pkill is sent. Guarded by the caller holding
    the vision slot (max_concurrent=1 by default).
    """
    vs = _settings(cfg)
    if not vs["enabled"]:
        return False
    if vs["transport"] == "http":
        # Best-effort if an HTTP worker exposes /cancel; optional and non-fatal.
        base = str(vs.get("base_url") or "").rstrip("/")
        if not base:
            return False
        try:
            import httpx

            async with httpx.AsyncClient(timeout=min(4.0, timeout)) as client:
                r = await client.post(f"{base}/cancel")
            return r.status_code < 400
        except Exception:
            return False
    cmd = [
        "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3",
        "-o", "StrictHostKeyChecking=accept-new", vs["ssh_host"],
        "pkill -f 'pocket-vision-worker.py' 2>/dev/null || true",
    ]
    proc = None
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL
        )
        try:
            await asyncio.wait_for(proc.wait(), timeout=timeout)
            return True
        except asyncio.TimeoutError:
            await _reap(proc)
            return False
    except Exception:
        await _reap(proc)
        return False


async def _run_http(cfg: dict[str, Any], payload: dict[str, Any] | None, timeout: float) -> dict[str, Any]:
    """POST one analysis job to a LAN/local HTTP vision worker.

    Contract: POST <base_url>/analyze with JSON {image_b64, question, mode,
    context, ocr}; returns the same JSON shape as the SSH worker. GET /health
    is used for status. Set vision.transport: http and vision.base_url in
    Setup/config. Localhost URLs obey the same standalone/LAN policy as chat.
    """
    import httpx

    vs = _settings(cfg)
    base = str(vs.get("base_url") or "").rstrip("/")
    if not base:
        raise VisionUnavailable("Vision HTTP worker URL is not configured.")
    url = f"{base}/analyze"
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.post(url, json=payload or {})
            if r.status_code >= 400:
                raise VisionUnavailable(f"vision HTTP worker HTTP {r.status_code}: {(r.text or '')[:300]}")
            try:
                data = r.json()
            except Exception as exc:
                raise VisionUnavailable(f"bad vision HTTP worker response: {(r.text or '')[:200]} ({exc})") from exc
            if not isinstance(data, dict):
                raise VisionUnavailable("bad vision HTTP worker response: JSON object expected")
            return data
    except VisionUnavailable:
        raise
    except Exception as exc:
        raise VisionUnavailable(f"vision HTTP worker unreachable: {type(exc).__name__}: {exc}") from exc


async def _run_ssh(cfg: dict[str, Any], payload: dict[str, Any] | None, timeout: float) -> dict[str, Any]:
    vs = _settings(cfg)
    proc = await asyncio.create_subprocess_exec(
        *_ssh_cmd(vs),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    raw_in = json.dumps(payload or {}).encode("utf-8")
    try:
        out, err = await asyncio.wait_for(proc.communicate(raw_in), timeout=timeout)
    except asyncio.TimeoutError as exc:
        await _reap(proc)
        raise VisionUnavailable(f"vision worker timed out after {int(timeout)}s") from exc
    except BaseException:
        # Covers task cancellation (client disconnect / server shutdown).
        await _reap(proc)
        raise
    text = (out or b"").decode("utf-8", "replace").strip()
    err_text = (err or b"").decode("utf-8", "replace").strip()
    await _reap(proc)
    if not text:
        raise VisionUnavailable(f"vision worker returned no output: {err_text[:300] or 'ssh error'}")
    # Last line is JSON (ssh warnings may precede it).
    line = text.splitlines()[-1]
    try:
        return json.loads(line)
    except Exception as e:
        raise VisionUnavailable(f"bad vision worker response: {line[:200]} ({e})")


async def status(cfg: dict[str, Any], *, max_age: float = 15.0) -> dict[str, Any]:
    vs = _settings(cfg)
    now = time.time()
    if _state["status"] is not None and now - _state["status_at"] < max_age:
        return {**_state["status"], "cached": True, "active_jobs": _state["active"], "queued": _state["queued"]}
    out: dict[str, Any] = {
        "ok": False,
        "enabled": vs["enabled"],
        "transport": vs["transport"],
        "max_concurrent": vs["max_concurrent"],
        "active_jobs": _state["active"],
        "queued": _state["queued"],
    }
    if not vs["enabled"]:
        out["state"] = "disabled"
        out["detail"] = "vision disabled in config"
    elif vs["transport"] == "http":
        base = str(vs.get("base_url") or "").rstrip("/")
        if not base:
            out["state"] = "optional"
            out["detail"] = "vision HTTP worker URL not configured"
        else:
            from .config import local_inference_allowed
            from .providers import is_local_inference_url

            if is_local_inference_url(base, cfg) and not local_inference_allowed(cfg):
                out["state"] = "disabled"
                out["ok"] = False
                out["detail"] = "Local vision worker is disabled in LAN/remote-only mode"
                out["base_url"] = base
            else:
                try:
                    import httpx

                    async with httpx.AsyncClient(timeout=4.0) as client:
                        r = await client.get(f"{base}/health")
                    out["state"] = "healthy" if r.status_code == 200 else "degraded"
                    out["ok"] = r.status_code == 200
                    out["detail"] = f"vision HTTP worker HTTP {r.status_code} at {base}"
                except Exception as e:
                    out["state"] = "unavailable"
                    out["ok"] = False
                    out["detail"] = f"vision HTTP worker unreachable: {type(e).__name__}: {e}"
    elif not vs["ssh_host"]:
        out["state"] = "optional"
        out["detail"] = "vision worker SSH host not configured"
    else:
        # Status uses --status (no stdin).
        proc = None
        try:
            proc = await asyncio.create_subprocess_exec(
                *_ssh_cmd(vs, "--status"),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            try:
                so, se = await asyncio.wait_for(proc.communicate(), timeout=10.0)
            except (asyncio.TimeoutError, asyncio.CancelledError) as exc:
                await _reap(proc)
                if isinstance(exc, asyncio.CancelledError):
                    raise
                raise VisionUnavailable("vision status timed out after 10s") from exc
            await _reap(proc)
            txt = (so or b"").decode("utf-8", "replace").strip()
            line = txt.splitlines()[-1] if txt else ""
            data = json.loads(line) if line else {}
            out.update(data)
            out["state"] = "healthy" if data.get("ok") else "degraded"
            out["ok"] = bool(data.get("ok"))
            out["detail"] = (
                "Portable vision (Qwen3-VL-8B) + tesseract OCR ready"
                if out["ok"]
                else (data.get("vision_error") or data.get("ocr_error") or "worker not ready")
            )
        except Exception as e:
            out["state"] = "unavailable"
            detail = ""
            try:
                if proc and proc.returncode is not None:
                    detail = (await proc.stderr.read()).decode("utf-8", "replace")[:200]
            except Exception:
                pass
            out["detail"] = (
                f"Portable vision worker unreachable: {type(e).__name__}: {e}"
                + (f" ({detail})" if detail else "")
            )
            await _reap(proc)
    out["queued"] = _state["queued"]
    out["active_jobs"] = _state["active"]
    _state["status"] = out
    _state["status_at"] = now
    return {**out, "cached": False}


async def analyze(
    cfg: dict[str, Any],
    image_bytes: bytes,
    *,
    question: str = "",
    mode: str = "object",
    context: str = "",
    ocr: bool | None = None,
    max_tokens: int | None = None,
) -> dict[str, Any]:
    vs = _settings(cfg)
    if not vs["enabled"]:
        raise VisionUnavailable("Vision is disabled in configuration")
    if vs["transport"] == "http":
        from .config import local_inference_allowed
        from .providers import is_local_inference_url

        base = str(vs.get("base_url") or "").rstrip("/")
        if base and is_local_inference_url(base, cfg) and not local_inference_allowed(cfg):
            raise VisionUnavailable(
                "Local vision worker is disabled in LAN/remote-only mode. "
                "Choose single-computer mode or use a LAN vision worker URL."
            )
    if not image_bytes:
        raise VisionUnavailable("empty image")
    if len(image_bytes) > vs["max_image_bytes"]:
        raise VisionUnavailable("image too large")
    if not (image_bytes[:3] == b"\xff\xd8\xff" or image_bytes[:8] == b"\x89PNG\r\n\x1a\n" or image_bytes[:4] == b"RIFF"):
        raise VisionUnavailable("unsupported image format (use JPEG or PNG)")

    # Cache successful results for unchanged image bytes (explicit opt-out
    # is possible by question prefix "!fresh"; cache stores no image).
    cache_key = ""
    if vs["cache_ttl_sec"] > 0 and not (question or "").startswith("!fresh"):
        digest = hashlib.sha256(image_bytes).hexdigest()
        shape = json.dumps([digest, mode, (question or "").strip()[:2000], (context or "")[:900], ocr, max_tokens], sort_keys=True)
        cache_key = hashlib.sha256(shape.encode()).hexdigest()
        hit = _result_cache.get(cache_key)
        if hit and time.time() - hit[0] <= vs["cache_ttl_sec"]:
            cached = json.loads(json.dumps(hit[1]))
            cached["cache_hit"] = True
            cached["source"] = "local-cache"
            _state["last"] = {"ts": time.time(), "mode": mode, "ok": True, "cache_hit": True, "total_ms": 0}
            return cached
        if hit:
            _result_cache.pop(cache_key, None)

    sem = _sem(vs["max_concurrent"])
    t0 = time.time()
    if sem.locked() and _state["queued"] >= vs["max_queue"]:
        raise VisionBusy(
            f"Vision queue is full ({_state['active']} active, {_state['queued']} queued). Try again shortly."
        )
    queued_here = False
    if sem.locked():
        _state["queued"] += 1
        queued_here = True
    try:
        await asyncio.wait_for(sem.acquire(), timeout=vs["queue_timeout_sec"])
    except asyncio.TimeoutError as e:
        if queued_here:
            _state["queued"] = max(0, _state["queued"] - 1)
        raise VisionBusy(
            f"Vision queue is full (waited {int(vs['queue_timeout_sec'])}s). Try again shortly."
        ) from e
    except BaseException:
        if queued_here:
            _state["queued"] = max(0, _state["queued"] - 1)
        raise
    if queued_here:
        _state["queued"] = max(0, _state["queued"] - 1)
    t_run = time.time()
    _state["active"] += 1
    try:
        allowed_modes = ("object", "label", "screen", "document")
        payload: dict[str, Any] = {
            "image_b64": base64.b64encode(image_bytes).decode("ascii"),
            "question": (question or "").strip()[:2000],
            "mode": mode if mode in allowed_modes else "object",
            "context": (context or "")[:900],
            "ocr": ocr,
        }
        if max_tokens is not None:
            try:
                payload["max_tokens"] = max(128, min(2048, int(max_tokens)))
            except (TypeError, ValueError):
                pass
        if vs["transport"] == "http":
            data = await _run_http(cfg, payload, vs["timeout_sec"])
        else:
            data = await _run_ssh(cfg, payload, vs["timeout_sec"])
        t_done = time.time()
        if not data.get("ok"):
            if data.get("error") == "gpu_busy":
                raise VisionBusy(data.get("detail") or "Portable GPU is busy with another render")
            raise VisionUnavailable(data.get("detail") or data.get("error") or "vision worker failed")
        data["total_ms"] = round((t_done - t0) * 1000)
        data["ms_queue"] = round((t_run - t0) * 1000)
        worker_ms = data.get("ms_total")
        data["ms_transport"] = (
            max(0, round((t_done - t_run) * 1000 - float(worker_ms))) if worker_ms is not None else None
        )
        data["source"] = "local"
        data["cache_hit"] = False
        if cache_key:
            if len(_result_cache) >= _CACHE_MAX:
                oldest = min(_result_cache.items(), key=lambda kv: kv[1][0])[0]
                _result_cache.pop(oldest, None)
            _result_cache[cache_key] = (time.time(), json.loads(json.dumps(data)))
        _state["last"] = {
            "ts": time.time(),
            "mode": mode,
            "ok": True,
            "total_ms": data["total_ms"],
            "ms_queue": data.get("ms_queue"),
            "ms_transport": data.get("ms_transport"),
            "ms_worker": worker_ms,
            "ms_ocr": data.get("ms_ocr"),
            "ms_vision": data.get("ms_vision"),
            "ms_prompt": data.get("ms_prompt"),
            "ms_predict": data.get("ms_predict"),
            "blurry": data.get("blurry"),
        }
        log.info(
            "vision ok mode=%s total_ms=%s queue_ms=%s transport_ms=%s worker_ms=%s ocr_ms=%s vision_ms=%s prompt_ms=%s predict_ms=%s blurry=%s",
            mode,
            data["total_ms"],
            data.get("ms_queue"),
            data.get("ms_transport"),
            worker_ms,
            data.get("ms_ocr"),
            data.get("ms_vision"),
            data.get("ms_prompt"),
            data.get("ms_predict"),
            data.get("blurry"),
        )
        return data
    except VisionUnavailable as e:
        _state["last"] = {"ts": time.time(), "mode": mode, "ok": False, "error": str(e)[:300]}
        log.warning("vision unavailable: %s", e)
        raise
    finally:
        _state["active"] -= 1
        sem.release()


def cache_status() -> dict[str, Any]:
    return {"entries": len(_result_cache), "max": _CACHE_MAX, "stores_images": False}


def clear_cache() -> None:
    _result_cache.clear()


def last_job() -> dict[str, Any] | None:
    return _state.get("last")
