"""Lab readiness ("Which machine should I run this on?") fixture tests."""

from __future__ import annotations

import asyncio
import copy
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
ULTRA = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")
GIB = 1024 ** 3


def _cfg():
    from server.config import DEFAULTS

    c = copy.deepcopy(DEFAULTS)
    c["tools"]["internet_enabled"] = False
    c["lab"] = {**c.get("lab", {}), "check_vision_worker": False}
    return c


def _metrics(
    *,
    age=2.0,
    total_gb=32.0,
    avail_gb=20.0,
    cpu=5.0,
    mem_pct=40.0,
    gpu_name="NVIDIA RTX A2000",
    vram_total_gb=4.0,
    vram_used_gb=0.2,
    gpu_util=1.0,
    servers=None,
    now=None,
):
    now = time.time() if now is None else now
    return {
        "ts": now - age,
        "memory": {"total": total_gb * GIB, "available": avail_gb * GIB, "percent": mem_pct},
        "cpu": {"percent": cpu},
        "gpu": {
            "status": "ok",
            "nvidia": {
                "gpus": [
                    {
                        "name": gpu_name,
                        "memory_total_bytes": vram_total_gb * GIB,
                        "memory_used_bytes": vram_used_gb * GIB,
                        "utilization_percent": gpu_util,
                    }
                ]
            },
        },
        "ai_servers": {"servers": servers or []},
    }


def _ollama(qwen_loaded=False):
    return {
        "name": "ollama",
        "type": "ollama",
        "api": "ollama",
        "status": "online",
        "health_ok": True,
        "ready": True,
        "installed_models": [{"name": "qwen3.5:4b"}, {"name": "llama3.2:3b"}],
        "loaded_models": [{"name": "qwen3.5:4b"}] if qwen_loaded else [],
        "active_requests": None,
    }


def _vision_server(ready=True):
    return {
        "name": "llama-server",
        "type": "llama-server",
        "api": "llama-server",
        "status": "online" if ready else "loading",
        "health_ok": ready,
        "ready": True if ready else None,
        "model_name": "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
        "model_path": "/models/Qwen3VL-8B-Instruct-Q4_K_M.gguf",
        "active_requests": 0,
    }


def _render_server():
    return {
        "name": "comic-render-worker",
        "type": "worker",
        "status": "online",
        "health_ok": True,
        "ready": True,
        "model": "comic-diffusion",
        "active_requests": 0,
    }


def _job_idle(now):
    return {"ok": True, "ts": now, "active": False}


def _job_active(now, state="rendering", comic="Test Comic"):
    return {
        "ok": True,
        "ts": now,
        "active_job": {"type": "comic", "state": state, "comic": comic, "current": 4, "total": 20},
    }


def _job_stale_active(now, age=180):
    return {"ok": True, "ts": now - age, "active_job": {"type": "comic", "state": "running"}}


def _iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _live_status(
    now,
    *,
    active_jobs=None,
    max_age_seconds=30,
    age=0.0,
    status="ok",
    reasons=None,
    worker_readiness="ready",
    prepare_ready=True,
    mp4_ready=True,
):
    return {
        "observed_at": _iso(now - age),
        "max_age_seconds": max_age_seconds,
        "status": status,
        "reasons": reasons or [],
        "active_jobs": active_jobs or [],
        "outside_coverage": [],
        "worker": {
            "readiness": worker_readiness,
            "prepare": {"ready": prepare_ready, "reasons": []},
            "mp4_export": {"ready": mp4_ready, "reasons": []},
        },
        "coverage": {
            "job_types": ["prepare", "mp4_export"],
            "manual_jobs": "outside_coverage",
            "comic_contents": "excluded",
        },
    }


def _snapshots(now=None, statuses=None, **override):
    from server import lab

    now = time.time() if now is None else now
    by_id = {
        "station": _metrics(avail_gb=10, cpu=10, gpu_name=None, servers=[_ollama(True)]),
        "portable": _metrics(avail_gb=22, cpu=4, servers=[_ollama(True), _vision_server(True)]),
        "windows": _metrics(avail_gb=35, cpu=9, gpu_name=None, servers=[
            {"name": "llama-server.exe", "type": "llama-server", "status": "online", "health_ok": True, "ready": None}
        ]),
        "future_netbook": _metrics(avail_gb=5.5, cpu=1, vram_total_gb=4, vram_used_gb=0.1, servers=[]),
    }
    by_id.update(override)
    js = {mid: _job_idle(now) for mid in by_id}
    if statuses:
        js.update(statuses)
    mc = {m["id"]: m for m in lab.DEFAULT_MACHINES}
    return [
        {"machine": mc[mid], "raw": raw, "job_status": js.get(mid)}
        for mid, raw in by_id.items()
    ]


def _job(result, job_id):
    return next(j for j in result["jobs"] if j["id"] == job_id)


def test_fresh_chat_recommends_portable_with_reason_and_fallback():
    from server import lab

    now = time.time()
    cfg = _cfg()
    # Make Windows also verifiably ready so there is a fallback.
    snaps = _snapshots(
        now=now,
        windows=_metrics(
            avail_gb=35,
            cpu=9,
            gpu_name=None,
            servers=[_ollama(False)],
        ),
    )
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    chat = _job(result, "chat")
    assert chat["status"] == "recommended"
    assert chat["recommended"]["name"] == "Portable"
    assert chat["fallback"]["name"] == "Windows"
    assert "fresh telemetry" in chat["recommended"]["reason"].lower()
    assert "qwen3.5:4b" in chat["recommended"]["reason"]
    # Station is policy-blocked only for Ultra inference, not blanket excluded.
    station = next(m for m in chat["machines"] if m["name"] == "Station")
    assert station["status"] == "inference_blocked"
    assert "Ultra policy" in station["reason"]
    assert result["station_inference_used"] is False
    rec = lab.chat_reply("Which machine should I run chat on?", result)["extra"]["lab"]["job"]["recommended"]
    assert rec["name"] != "Station"
    # Only configured host /metrics URLs are ever touched.
    assert all(m["url"].startswith("http://10.0.0.") and m["url"].endswith("/metrics") for m in result["machines"])


def test_station_can_win_non_inference_render_but_never_ultra_inference():
    from server import lab

    now = time.time()
    cfg = _cfg()
    snaps = _snapshots(
        now=now,
        station=_metrics(
            avail_gb=30,
            total_gb=64,
            gpu_name="NVIDIA RTX 4090",
            vram_total_gb=8,
            vram_used_gb=0.2,
            servers=[_ollama(True), _vision_server(True), _render_server()],
        ),
    )
    result = lab.evaluate_readiness(cfg, snaps, now=now, vision_worker={"ok": True, "ocr_ok": True})

    # Ultra inference jobs: never Station as target or fallback, even with models + GPU.
    for jid in ("chat", "vision"):
        job = _job(result, jid)
        station = next(e for e in job["machines"] if e["name"] == "Station")
        assert station["status"] == "inference_blocked", jid
        assert "startup, warmup, retries, and fallback" in station["reason"]
        for slot in ("recommended", "fallback"):
            assert not job.get(slot) or job[slot]["name"] != "Station", (jid, slot)
        for e in job["machines"]:
            assert e["status"] != "ready" or e["name"] != "Station"

    # Non-inference render job: Station passes the same worker + capacity checks and can win.
    render = _job(result, "render")
    assert render["recommended"] and render["recommended"]["name"] == "Station"
    assert "worker verified" in render["recommended"]["reason"]
    assert "Comic Reader has no tracked jobs" in render["recommended"]["reason"]
    assert "Portable is idle" not in render["recommended"]["reason"]
    station_ev = next(e for e in render["machines"] if e["name"] == "Station")
    assert station_ev["status"] == "ready"
    assert station_ev["worker"]["status"] == "available"
    assert station_ev["render_activity"]["state"] == "idle"
    assert "No Station model inference" in lab.chat_reply("Which machine should I run chat on?", result)["reply"]


def test_telemetry_states_distinct():
    from server import lab

    now = time.time()
    cfg = _cfg()
    snaps = _snapshots(
        now=now,
        portable=_metrics(age=180, avail_gb=22, servers=[_ollama(True)]),
        windows=_metrics(age=2, cpu=95, servers=[_ollama(False)]),
        future_netbook=_metrics(age=2, avail_gb=5, servers=[]),
        station=None,
    )
    # Offline: fetch failure sentinel, not an empty snapshot.
    snaps[0]["raw"] = {"__fetch_error__": "ConnectError: refused"}
    result = lab.evaluate_readiness(cfg, snaps, now=now)

    chat = _job(result, "chat")
    by = {e["name"]: e for e in chat["machines"]}
    assert by["Station"]["status"] == "offline"
    assert by["Portable"]["status"] == "stale"
    assert "stale" in by["Portable"]["reason"].lower()
    assert by["Windows"]["status"] == "busy"
    assert "workload: unknown" in by["Windows"]["reason"].lower()
    assert "rendering a comic" not in by["Windows"]["reason"].lower()
    assert by["Future Netbook"]["status"] == "missing_worker"
    assert chat["recommended"] is None
    assert "No machine can be verified" in chat["answer"]

    # Missing timestamp is unknown, not stale/offline.
    snaps = _snapshots(now=now, portable={"memory": {}, "cpu": {}})
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    by = {e["name"]: e for e in _job(result, "chat")["machines"]}
    assert by["Portable"]["status"] == "unknown"


def test_active_render_is_confirmed_only_by_fresh_job_status_not_gpu_load():
    from server import lab

    now = time.time()
    cfg = _cfg()
    portable_servers = [_ollama(False), _render_server()]
    # High GPU load + no job status: busy, workload unknown, not called a render.
    base = _snapshots(
        now=now,
        portable=_metrics(avail_gb=22, gpu_util=97, servers=portable_servers),
        statuses={"portable": None},
    )
    result = lab.evaluate_readiness(cfg, base, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    assert portable["status"] == "busy"
    assert "workload: unknown" in portable["reason"].lower()
    assert "not inferred from gpu/cpu load" in portable["reason"].lower()
    assert "rendering a comic" not in portable["reason"].lower()
    assert portable["render_activity"]["state"] == "missing"
    assert portable["worker"]["status"] == "available"  # separate worker fact
    assert render["recommended"] is None

    # Fresh active status with low GPU load: active render is confirmed.
    active = _snapshots(
        now=now,
        portable=_metrics(avail_gb=22, gpu_util=0, servers=portable_servers),
        statuses={"portable": _job_active(now)},
    )
    result = lab.evaluate_readiness(cfg, active, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    assert portable["status"] == "busy"
    assert "a render is running on Portable" in portable["reason"]
    assert "Test Comic" in portable["reason"]
    assert portable["render_activity"]["state"] == "active"
    assert portable["worker"]["status"] == "available"
    assert render["recommended"] is None


def test_render_status_idle_stale_unavailable_missing_are_distinct():
    from server import lab

    now = time.time()
    cfg = _cfg()
    portable_servers = [_ollama(False), _render_server()]

    def portable_with(status):
        snaps = _snapshots(
            now=now,
            portable=_metrics(avail_gb=22, gpu_util=1, servers=portable_servers),
            statuses={"portable": status},
        )
        res = lab.evaluate_readiness(cfg, snaps, now=now)
        return res, _job(res, "render"), next(
            e for e in _job(res, "render")["machines"] if e["name"] == "Portable"
        )

    # Idle: worker + capacity verified, explicit fresh idle status -> recommendation.
    res, job, ev = portable_with(_job_idle(now))
    assert ev["status"] == "ready"
    assert job["recommended"]["name"] == "Portable"
    assert ev["render_activity"]["state"] == "idle"
    assert ev["render_activity"]["label"] == "no tracked jobs"
    assert ev["worker"]["status"] == "available"
    assert "worker verified" in job["recommended"]["reason"]
    assert "Comic Reader has no tracked jobs" in job["recommended"]["reason"]
    assert "Portable is idle" not in job["recommended"]["reason"]

    # Stale: never active, never idle; worker fact remains separate.
    res, job, ev = portable_with(_job_stale_active(now, age=180))
    assert ev["status"] == "unknown"
    assert ev["render_activity"]["state"] == "stale"
    assert "stale" in ev["reason"].lower()
    assert "a render is running" not in ev["reason"].lower()
    assert ev["worker"]["status"] == "available"
    assert job["recommended"] is None

    # Unavailable: route failure is labelled unavailable, not idle.
    res, job, ev = portable_with({"__fetch_error__": "HTTP 404"})
    assert ev["status"] == "unknown"
    assert ev["render_activity"]["state"] == "unavailable"
    assert "status unavailable" in ev["reason"].lower()
    assert "404" in ev["reason"]
    assert ev["worker"]["status"] == "available"
    assert job["recommended"] is None

    # Missing: no endpoint/status at all -> unknown, not idle.
    res, job, ev = portable_with(None)
    assert ev["status"] == "unknown"
    assert ev["render_activity"]["state"] == "missing"
    assert "missing status" in ev["reason"].lower()
    assert "active render is unknown" in ev["reason"].lower()
    assert ev["worker"]["status"] == "available"
    assert job["recommended"] is None
    assert "no read-only Comic Reader job-status endpoint is configured" in res["render_status_missing_detail"]


def test_vision_requires_ready_model_and_ocr_worker():
    from server import lab

    now = time.time()
    cfg = _cfg()
    snaps = _snapshots(now=now)
    ok = lab.evaluate_readiness(cfg, snaps, now=now, vision_worker={"ok": True, "ocr_ok": True})
    vision = _job(ok, "vision")
    assert vision["recommended"]["name"] == "Portable"
    assert "Qwen3VL" in vision["recommended"]["reason"]
    assert "OCR worker reports ready" in vision["recommended"]["reason"]
    win = next(e for e in vision["machines"] if e["name"] == "Windows")
    assert win["status"] == "unknown" or win["status"] == "missing_worker"
    none = lab.evaluate_readiness(
        cfg,
        _snapshots(now=now, portable=_metrics(avail_gb=22, servers=[_ollama(True)])),
        now=now,
    )
    assert _job(none, "vision")["recommended"] is None
    bad_ocr = lab.evaluate_readiness(
        cfg, snaps, now=now, vision_worker={"ok": False, "ocr_ok": False, "detail": "ocr down"}
    )
    portable = next(e for e in _job(bad_ocr, "vision")["machines"] if e["name"] == "Portable")
    assert portable["status"] == "missing_worker"
    assert "OCR worker is not ready" in portable["reason"]


def test_render_recommendation_when_worker_exists_and_none_when_missing():
    from server import lab

    now = time.time()
    cfg = _cfg()
    # No render worker anywhere in live-like defaults -> honest none verified.
    default = lab.evaluate_readiness(cfg, _snapshots(now=now), now=now)
    assert _job(default, "render")["recommended"] is None
    assert "None verified" not in _job(default, "render")["answer"]
    assert "No machine can be verified" in _job(default, "render")["answer"]
    # With a worker fixture on Future Netbook + idle status, it becomes the recommendation.
    snaps = _snapshots(
        now=now,
        future_netbook=_metrics(avail_gb=6, vram_total_gb=4, vram_used_gb=0.2, servers=[_render_server()]),
    )
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    rec = _job(result, "render")["recommended"]
    assert rec and rec["name"] == "Future Netbook"
    assert "VRAM" in rec["reason"] and "worker verified" in rec["reason"]
    assert "Comic Reader has no tracked jobs" in rec["reason"]
    assert "Portable is idle" not in rec["reason"]


def test_gather_only_uses_configured_hosts_and_job_status_read_only():
    from server import lab

    seen = []

    async def fetcher(url, timeout):
        seen.append(url)
        now = time.time()
        if url.endswith("/comic-status"):
            return {"ok": True, "ts": now, "active": False}
        if url.endswith("/api/jobs/status"):
            return _live_status(now)
        return _metrics(now=now, servers=[_ollama(False)])

    cfg = _cfg()
    result = asyncio.run(lab.gather_readiness(cfg, fetcher=fetcher, now=time.time()))
    assert len(seen) == 5
    assert set(seen) == {
        "http://10.0.0.202:5000/metrics",
        "http://10.0.0.45:5001/metrics",
        "http://10.0.0.45:8781/api/jobs/status",
        "http://10.0.0.104:5000/metrics",
        "http://10.0.0.157:5001/metrics",
    }
    assert result["read_only"] is True
    assert result["source"].startswith("Fleet Monitor")
    portable = next(m for m in result["machines"] if m["name"] == "Portable")
    assert portable["render_activity"]["state"] == "idle"
    assert portable["render_activity"]["detail"] == "Comic Reader has no tracked jobs"
    assert portable["render_activity"]["comic_reader_worker"]["status"] == "available"
    assert "configured read-only Comic Reader job status" in result["source"]
    render_job = _job(result, "render")
    portable_job = next(e for e in render_job["machines"] if e["name"] == "Portable")
    assert portable_job["worker"]["status"] == "available"
    assert portable_job["worker"]["source"] == "comic_reader_job_status"

    # A configured read-only job-status URL is fetched too; an HTTP failure is unavailable.
    cfg2 = _cfg()
    mcfg = copy.deepcopy(lab.DEFAULT_MACHINES)
    for m in mcfg:
        if m["id"] == "portable":
            m["job_status_url"] = "http://10.0.0.45:8781/comic-status"
    cfg2["lab"]["machines"] = mcfg
    seen.clear()
    result = asyncio.run(lab.gather_readiness(cfg2, fetcher=fetcher, now=time.time()))
    assert "http://10.0.0.45:8781/comic-status" in seen
    portable = next(m for m in result["machines"] if m["name"] == "Portable")
    assert portable["render_activity"]["state"] == "idle"

    async def failing(url, timeout):
        if url.endswith("/comic-status"):
            raise RuntimeError("HTTP 404")
        return await fetcher(url, timeout)

    result = asyncio.run(lab.gather_readiness(cfg2, fetcher=failing, now=time.time()))
    portable = next(m for m in result["machines"] if m["name"] == "Portable")
    assert portable["render_activity"]["state"] == "unavailable"
    assert "404" in portable["render_activity"]["detail"]


def test_live_comic_reader_job_status_observed_at_max_age_worker_progress():
    from server import lab

    now = time.time()
    cfg = _cfg()
    # No render worker in Fleet Monitor: Comic Reader worker readiness verifies it separately.
    portable_metrics = _metrics(avail_gb=22, gpu_util=1, servers=[_ollama(False)])

    # Empty list + status ok means no tracked jobs, not that the machine is idle.
    snaps = _snapshots(
        now=now,
        portable=portable_metrics,
        statuses={"portable": _live_status(now)},
    )
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    ra = portable["render_activity"]
    assert ra["state"] == "idle"
    assert ra["label"] == "no tracked jobs"
    assert ra["detail"] == "Comic Reader has no tracked jobs"
    assert ra["active"] is False
    assert ra["max_age_seconds"] == 30.0 and ra["limit_seconds"] == 30.0
    assert ra["observed_at"]
    assert portable["worker"]["status"] == "available"
    assert portable["worker"]["source"] == "comic_reader_job_status"
    assert "Comic Reader worker readiness is ready" in portable["worker"]["detail"]
    assert render["recommended"]["name"] == "Portable"
    assert "Comic Reader has no tracked jobs" in render["recommended"]["reason"]
    assert "Portable is idle" not in render["recommended"]["reason"]
    chat = lab.chat_reply("Which machine should I run a comic render on?", result)["reply"]
    assert "Comic Reader has no tracked jobs" in chat
    assert "Portable is idle" not in chat

    # Active tracked job with endpoint-provided page progress.
    active_jobs = [
        {
            "id": "prepare:abc123",
            "type": "prepare",
            "state": "analyzing",
            "updated_at": _iso(now),
            "progress": {"unit": "pages", "current": 3, "total": 12},
        }
    ]
    snaps = _snapshots(
        now=now,
        portable=portable_metrics,
        statuses={"portable": _live_status(now, active_jobs=active_jobs)},
    )
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    ra = portable["render_activity"]
    assert ra["state"] == "active" and ra["active"] is True
    assert "a render is running on Portable" in ra["detail"]
    assert "prepare" in ra["detail"] and "analyzing" in ra["detail"]
    assert "3/12 pages" in ra["detail"]
    assert ra["job"]["progress"] == {"unit": "pages", "current": 3, "total": 12}
    assert portable["status"] == "busy"
    assert portable["worker"]["status"] == "available"  # separate worker fact
    assert render["recommended"] is None

    # Active job without progress: never show page progress that was not provided.
    no_progress_jobs = [{"id": "mp4_export:x", "type": "mp4_export", "state": "running"}]
    snaps = _snapshots(
        now=now,
        portable=portable_metrics,
        statuses={"portable": _live_status(now, active_jobs=no_progress_jobs)},
    )
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    portable = next(e for e in _job(result, "render")["machines"] if e["name"] == "Portable")
    ra = portable["render_activity"]
    assert ra["state"] == "active"
    assert "pages" not in ra["detail"]
    assert "/" not in ra["detail"]
    assert ra["job"]["progress"] is None

    # observed_at older than max_age_seconds is stale; a larger max_age_seconds allows it.
    stale = _live_status(now, age=20, max_age_seconds=10)
    snaps = _snapshots(now=now, portable=portable_metrics, statuses={"portable": stale})
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    assert portable["render_activity"]["state"] == "stale"
    assert portable["render_activity"]["limit_seconds"] == 10.0
    assert portable["render_activity"]["active"] is None
    assert portable["render_activity"]["comic_reader_worker"] is None  # stale data verifies no worker
    assert render["recommended"] is None

    fresh_limit = _live_status(now, age=20, max_age_seconds=60)
    snaps = _snapshots(now=now, portable=portable_metrics, statuses={"portable": fresh_limit})
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    portable = next(e for e in _job(result, "render")["machines"] if e["name"] == "Portable")
    assert portable["render_activity"]["state"] == "idle"
    assert portable["render_activity"]["limit_seconds"] == 60.0
    assert portable["render_activity"]["detail"] == "Comic Reader has no tracked jobs"

    # Top-level unknown status preserves unknown/unavailable, never idle or active.
    bad = _live_status(now, status="unknown", reasons=["status_unavailable"])
    snaps = _snapshots(now=now, portable=portable_metrics, statuses={"portable": bad})
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    assert portable["render_activity"]["state"] == "unavailable"
    assert portable["render_activity"]["active"] is None
    assert "status_unavailable" in portable["render_activity"]["detail"]
    assert render["recommended"] is None

    # Worker readiness is separate from tracked activity: not ready keeps activity fresh but blocks rec.
    not_ready = _live_status(now, worker_readiness="not_ready", prepare_ready=False)
    snaps = _snapshots(now=now, portable=portable_metrics, statuses={"portable": not_ready})
    result = lab.evaluate_readiness(cfg, snaps, now=now)
    render = _job(result, "render")
    portable = next(e for e in render["machines"] if e["name"] == "Portable")
    assert portable["render_activity"]["state"] == "idle"
    assert portable["render_activity"]["detail"] == "Comic Reader has no tracked jobs"
    assert portable["worker"]["status"] == "missing"
    assert "not_ready" in portable["worker"]["detail"]
    assert render["recommended"] is None


def test_ultra_inference_guard_blocks_station_ip_for_remote_settings():
    from server import providers as prov
    from server.config import DEFAULTS

    cfg = copy.deepcopy(DEFAULTS)
    cfg["lan_https"] = "https://10.0.0.202:7476"
    cfg["providers"]["ollama"]["base_url"] = "http://10.0.0.202:11434"
    assert prov.is_local_inference_url("http://10.0.0.202:11434", cfg) is True
    with pytest.raises(prov.LocalInferenceBlocked):
        prov.assert_remote_inference_url("http://10.0.0.202:11434", cfg, "chat")
    st = asyncio.run(prov.probe_ollama(cfg))
    assert st.ok is False and st.extra.get("remote") is False and st.extra.get("blocked_local") is True
    with pytest.raises(prov.LocalInferenceBlocked):
        asyncio.run(prov.chat_complete_openai_compat("http://10.0.0.202:8080", [{"role": "user", "content": "hi"}], "m"))
    cfg["providers"]["kayock_voice"]["base_url"] = "https://10.0.0.202:8766"
    cfg["providers"]["kayock_voice"]["portable_speak_url"] = ""
    with pytest.raises(RuntimeError, match="Station inference disabled"):
        asyncio.run(prov.speak_wav(cfg, "hello"))
    cfg["providers"]["stt"]["base_url"] = "http://10.0.0.202:8780"
    with pytest.raises(RuntimeError, match="Station inference disabled"):
        asyncio.run(prov.transcribe_wav(cfg, b"RIFF", filename="x.wav"))


def _client(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "lab.db")
    mem.init_db()
    mem.set_memory_enabled(True)
    cfg = _cfg()
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return TestClient(main_mod.app), main_mod, cfg


def test_api_and_chat_machine_question_without_model_inference(tmp_path, monkeypatch):
    from server import lab

    client, main_mod, cfg = _client(tmp_path, monkeypatch)
    now = time.time()
    result = lab.evaluate_readiness(
        cfg,
        _snapshots(now=now, portable=_metrics(avail_gb=22, servers=[_ollama(True), _vision_server(True), _render_server()])),
        now=now,
        vision_worker={"ok": True, "ocr_ok": True},
    )
    calls = []

    async def fake_readiness(c):
        calls.append("lab")
        return result

    async def no_inference(*a, **k):
        raise AssertionError("LAN model inference must not run for machine questions")

    monkeypatch.setattr(main_mod, "_lab_readiness", fake_readiness)
    monkeypatch.setattr(main_mod, "_lan_chat", no_inference, raising=False)

    r = client.get("/api/lab/readiness?job=vision")
    assert r.status_code == 200
    body = r.json()
    assert body["read_only"] is True and body["selected_job"] == "vision"
    assert [j["id"] for j in body["jobs"]] == ["vision"]
    assert body["jobs"][0]["recommended"]["name"] == "Portable"
    assert "Qwen3VL" in body["jobs"][0]["answer"]

    r_bad = client.get("/api/lab/readiness?job=nope")
    assert r_bad.status_code == 400

    r_chat = client.post(
        "/api/chat",
        json={
            "message": "Which machine should I run a comic render on?",
            "device_id": "dev1",
            "profile_id": "default",
            "conversation_id": "lab-conv",
            "stream": False,
        },
    )
    assert r_chat.status_code == 200
    chat = r_chat.json()
    assert chat["source"] == "lab"
    assert "Lab readiness" in chat["source_label"]
    assert "read-only" in chat["reply"].lower()
    assert chat["lab"]["read_only"] is True
    assert "render" in chat["lab"]["job"]["id"]
    assert len(calls) >= 2
    for j in result["jobs"]:
        rec = j.get("recommended")
        fb = j.get("fallback")
        if j["id"] in ("chat", "vision"):
            assert not rec or rec["name"] != "Station"
            assert not fb or fb["name"] != "Station"
    render_chat = client.post(
        "/api/chat",
        json={
            "message": "Which machine should I run a comic render on?",
            "device_id": "dev1",
            "profile_id": "default",
            "conversation_id": "lab-conv",
            "stream": False,
        },
    ).json()
    assert "Render activity:" in render_chat["lab"]["job"]["answer"] or "worker verified" in render_chat["lab"]["job"]["answer"]
    for e in render_chat["lab"]["job"]["machines"]:
        assert "render_activity" in e and "worker" in e


def test_lab_tools_ui_and_chat_question_wired():
    for token in (
        "Lab readiness",
        "Which machine should I run this on?",
        "Check lab",
        "/api/lab/readiness",
        "No start, stop, model load, or job move",
        "No Station model inference",
        "Fallback: none verified",
        "No machine verified for this job",
        "Render activity:",
        "Worker for this render:",
        "Station is checked for non-inference jobs",
        "Ultra inference never runs on Station",
    ):
        assert token in ULTRA, token
