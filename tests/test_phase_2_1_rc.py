"""Behavioral tests for Pocket Companion Ultra 2.1 RC additions.

Covers:
- FTS5 two-stage re-ranking (unique numbers/session labels)
- optional remote embeddings: localhost guard, disabled default, hybrid recall,
  cleanup on fact update/delete, profile isolation
- vision Compare Observations neutral per-image prompts and uncertainty output
- Vision Lab wiring (Workbench Detective, I-Spy, scavenger hunt, screen pair-reader)
- co-op game rooms: three simulated devices, turns, single-speaker voice lease,
  version conflicts, idempotent offline replay, profile isolation
- gesture landmark and voice-enhance integration hooks
"""
from __future__ import annotations

import copy
import shutil
import subprocess
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


def _client(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    from server.config import DEFAULTS

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "rc.db")
    mem.init_db()
    cfg = copy.deepcopy(DEFAULTS)
    cfg["tools"]["internet_enabled"] = False
    cfg["vision"]["enabled"] = True
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return TestClient(main_mod.app), cfg, mem


def test_fts_rerank_unique_and_session_queries(tmp_path, monkeypatch):
    _, _, mem = _client(tmp_path, monkeypatch)
    for i in range(60):
        subj = "solar" if i % 2 == 0 else "kayak"
        mem.add_fact(
            f"{subj} seed tray number {i} is stored in the garage shelf next to label {i}.",
            subject=subj,
            profile_id="default",
        )
    for i in range(40):
        mem.add_turn(
            f"conv-{i // 10}",
            "assistant" if i % 2 else "user",
            f"Session note {i}: the solar project uses paddle and we decided to keep the garage shelf clear.",
            profile_id="default",
        )
    # Unique label number must rank first even though common words match many rows.
    res = mem.recall_search("where is the solar seed tray label 42", profile_id="default", limit=5)
    assert res and "label 42" in res[0]["content"]
    # Unique session number must beat unrelated facts sharing content words.
    res2 = mem.recall_search("what did we decide about paddle in session 17", profile_id="default", limit=5)
    assert res2 and "Session note 17:" in res2[0]["content"]
    # Profile isolation still enforced.
    other = mem.recall_search("where is the solar seed tray label 42", profile_id="other", limit=5)
    assert all("label 42" not in r["content"] for r in other)


def test_optional_embeddings_guard_hybrid_and_cleanup(tmp_path, monkeypatch):
    _, cfg, mem = _client(tmp_path, monkeypatch)
    # Disabled by default; no network calls.
    assert mem.embeddings_settings(cfg)["enabled"] is False
    assert mem.semantic_search("anything", cfg=cfg) == []
    # Localhost/Station endpoints are rejected.
    import pytest

    with pytest.raises(ValueError):
        mem._remote_embed_url("http://127.0.0.1:11434")
    with pytest.raises(ValueError):
        mem._remote_embed_url("http://localhost:11434")
    # Explicit remote config + deterministic fake embedding transport.
    cfg["providers"]["embeddings"] = {
        "enabled": True, "base_url": "http://10.0.0.45:11434", "model": "nomic-embed-text:v1.5",
    }
    calls = {"n": 0}

    def fake_embed(_cfg, texts):
        calls["n"] += 1
        vecs = []
        for t in texts:
            low = t.lower()
            vecs.append([
                1.0 if ("boat" in low or "kayak" in low or "paddle" in low) else 0.0,
                1.0 if ("sun" in low or "solar" in low) else 0.0,
                1.0 if ("wire" in low or "network" in low or "patch" in low) else 0.0,
            ])
        return vecs

    monkeypatch.setattr(mem, "_embed_texts", fake_embed)
    f1 = mem.add_fact("The kayak paddle is in the garage shelf.", profile_id="default")
    f2 = mem.add_fact("The solar meter is in the desk drawer.", profile_id="default")
    f3 = mem.add_fact("The network patch panel is in the basement rack.", profile_id="other")
    res = mem.index_pending_embeddings(cfg, limit=50)
    assert res["enabled"] is True and res["embedded"] == 3
    hits = mem.semantic_search("where is my boat oar", cfg=cfg, profile_id="default", limit=2)
    assert hits and "kayak paddle" in hits[0]["content"]
    assert all("network" not in h["content"] for h in hits), "profile isolation"
    # Hybrid recall keeps FTS provenance and adds semantic source metadata.
    hybrid = mem.recall_hybrid("boat oar garage", cfg=cfg, profile_id="default", limit=3)
    assert any("kayak paddle" in h["content"] for h in hybrid)
    assert any(h.get("source") == "semantic" or h.get("semantic_score") is not None for h in hybrid)
    # Fact correction removes stale vector; reindex refreshes only pending rows.
    assert mem.update_fact(f1["id"], content="The kayak paddle moved to the mud room.")
    with mem._lock:
        conn = mem._connect()
        try:
            stale = conn.execute("SELECT COUNT(*) FROM memory_embeddings WHERE ref_id=?", (f1["id"],)).fetchone()[0]
        finally:
            conn.close()
    assert stale == 0
    r2 = mem.index_pending_embeddings(cfg, limit=50)
    assert r2["embedded"] == 1
    # Deleting a fact cleans its embedding via trigger.
    assert mem.delete_fact(f2["id"])
    sem = mem.semantic_search("where is solar power meter", cfg=cfg, profile_id="default", limit=5)
    assert all("solar meter" not in h["content"] for h in sem)
    # Disabling returns to exact FTS behavior.
    cfg["providers"]["embeddings"]["enabled"] = False
    assert mem.semantic_search("boat oar", cfg=cfg) == []
    # Reindex endpoint reports disabled cleanly.
    client, _, _ = _client(tmp_path, monkeypatch)
    r = client.post("/api/memory/embeddings/reindex")
    assert r.status_code == 200 and r.json()["enabled"] is False and r.json()["mode"] == "fts5"


def test_compare_uses_neutral_per_image_prompt_and_filters_stopwords(tmp_path, monkeypatch):
    from server import vision
    import asyncio

    client, cfg, mem = _client(tmp_path, monkeypatch)
    prompts = []

    async def fake_analyze(c, image_bytes, **kw):
        prompts.append(kw.get("question", ""))
        if len(prompts) == 1:
            return {"answer": "There is a red square and a black line on a white background.", "source": "mock"}
        return {"answer": "There is a red square, a blue square, and a black line on a white background.", "source": "mock"}

    monkeypatch.setattr(vision, "analyze", fake_analyze)
    png_a = b"\x89PNG\r\n\x1a\n" + b"image-a"
    png_b = b"\x89PNG\r\n\x1a\n" + b"image-b"
    r = client.post(
        "/api/vision/compare",
        files={"image_a": ("a.png", png_a, "image/png"), "image_b": ("b.png", png_b, "image/png")},
        data={"question": "What changed?", "mode": "object", "save_context": "false"},
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["uncertain"] is True and out["images_saved"] is False and out["frame_retained"] is False
    assert "what changed" not in prompts[0].lower() and "describe" in prompts[0].lower()
    # Common stopwords/boilerplate are not reported as visible changes.
    change_text = " ".join(out["changes"]).lower()
    words = {w.strip(".,") for c in out["changes"] for w in c.split(":", 1)[-1].split()}
    assert "blue" in words
    for word in ("the", "and", "identical", "snapshot", "nothing", "changed", "color", "position"):
        assert word not in words
    assert isinstance(out.get("total_ms"), int)
    # Identical bytes short-circuit with no worker call.
    before = len(prompts)
    r2 = client.post(
        "/api/vision/compare",
        files={"image_a": ("a.png", png_a, "image/png"), "image_b": ("a.png", png_a, "image/png")},
        data={"question": "Anything new?"},
    )
    assert r2.json()["identical"] is True and len(prompts) == before
    # Oversized/empty image rejected.
    bad = client.post(
        "/api/vision/compare",
        files={"image_a": ("a.png", b"", "image/png"), "image_b": ("b.png", png_b, "image/png")},
    )
    assert bad.status_code == 400


def test_vision_lab_and_2_1_assets_wiring():
    life = (ROOT / "web" / "js" / "life-tools.js").read_text(encoding="utf-8")
    index = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
    for marker in (
        "Workbench Detective", "I-Spy", "Visual scavenger hunt", "Screen pair-reader",
        "visionVerdict", "stopVisionLabStream", "/api/vision/analyze", "/api/vision/compare",
        "pairReaderStop", "visionLabStop", "Co-op game rooms", "/api/coop/rooms",
        "Start 5-sample calibration", "Calibrate echo/noise now", "Experimental opt-in wake-word scout",
    ):
        assert marker in life, marker
    for asset in ("gesture-landmark.js", "voice-enhance.js"):
        assert asset in index, asset
        assert asset in sw, "service worker caches " + asset
    app = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert "gestureLandmarkStore" in app and "kpc-mic-device-changed" in app and "setExperimentalWake" in app
    ultra = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")
    assert "kpc.voice.micDevice" in ultra and "kpc-mic-device-changed" in ultra
    gesture = (ROOT / "web" / "js" / "gesture-engine.js").read_text(encoding="utf-8")
    assert "opts.classify" in gesture and "classifyFrame(image, {})" in gesture
    assert (ROOT / "web" / "vendor" / "mediapipe" / "VERSION.json").exists()
    assert (ROOT / "web" / "vendor" / "mediapipe" / "LICENSE").exists()
    main_py = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert 'app.mount("/vendor"' in main_py and '(WEB_DIR / "vendor").is_dir()' in main_py


def test_coop_rooms_three_devices_turns_speaker_conflicts_and_offline_replay(tmp_path, monkeypatch):
    client, _, _ = _client(tmp_path, monkeypatch)
    r = client.post("/api/coop/rooms", json={"game": "story_chain", "device_id": "desktop", "label": "Desktop", "prompt": "The lantern flickered."})
    assert r.status_code == 200, r.text
    room = r.json()
    code = room["code"]
    assert len(code) == 6 and room["version"] == 0 and room["state"]["turn_device"] == "desktop"
    # Other two simulated devices join.
    for dev, label in (("phone", "Pixel"), ("tablet", "Eric tablet")):
        j = client.post(f"/api/coop/rooms/{code}/join", json={"device_id": dev, "label": label})
        assert j.status_code == 200 and len(j.json()["members"]) >= 2
    # Desktop takes the active-speaker lease; phone is rejected as second speaker.
    sp = client.post("/api/devices/presence", json={"device_id": "desktop", "active_speaker": True})
    assert sp.status_code == 200
    conflict = client.post("/api/devices/presence", json={"device_id": "phone", "active_speaker": True})
    assert conflict.status_code == 409
    # Turn order: desktop contributes, then turn passes to phone.
    a1 = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "desktop", "action": "contribute", "payload": {"text": "The lantern flickered twice."}, "version": 0, "idempotency_key": "d-1"})
    assert a1.status_code == 200, a1.text
    st = a1.json()
    assert st["version"] == 1 and st["state"]["turn_device"] == "phone"
    assert st["state"]["contributions"][-1]["device_id"] == "desktop"
    # Out-of-turn phone attempt (desktop still not its turn? phone IS next; tablet is not).
    out_of_turn = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "tablet", "action": "contribute", "payload": {"text": "too early"}, "version": 1})
    assert out_of_turn.status_code == 403
    # Offline queue replay: same idempotency key applied exactly once.
    off = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "phone", "action": "contribute", "payload": {"text": "Then the room went dark."}, "version": 1, "idempotency_key": "phone-offline-1"})
    assert off.status_code == 200
    replay = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "phone", "action": "contribute", "payload": {"text": "Then the room went dark."}, "version": 1, "idempotency_key": "phone-offline-1"})
    assert replay.status_code == 200 and replay.json().get("duplicate") is True
    assert len(replay.json()["state"]["contributions"]) == 2, "replay did not duplicate contribution"
    # Stale version is rejected with 409.
    stale = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "tablet", "action": "next_turn", "payload": {}, "version": 0})
    assert stale.status_code == 409
    # Voice contribution requires the active speaker (desktop), phone is blocked.
    voice_block = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "phone", "action": "voice_contribute", "payload": {"text": "hello"}})
    assert voice_block.status_code in (403, 409), voice_block.text
    assert "speaker" in voice_block.text.lower() or "active" in voice_block.text.lower()
    # Turn is tablet now; pass to desktop, then desktop voice contribution allowed.
    cur = client.get(f"/api/coop/rooms/{code}").json()
    assert cur["state"]["turn_device"] == "tablet"
    nt = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "tablet", "action": "next_turn", "payload": {}, "version": cur["version"]})
    assert nt.status_code == 200 and nt.json()["state"]["turn_device"] == "desktop"
    cur = nt.json()
    vok = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "desktop", "action": "voice_contribute", "payload": {"text": "We found the spare batteries."}, "version": cur["version"]})
    assert vok.status_code == 200 and vok.json()["state"]["contributions"][-1].get("voice") is True
    # Score shares across members.
    sc = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "desktop", "action": "score", "payload": {"delta": 3}, "version": vok.json()["version"]})
    assert sc.status_code == 200 and sc.json()["state"]["score"] == 6
    # Only host can reset; finish then blocks contribute until reset.
    reset_bad = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "phone", "action": "reset", "payload": {}})
    assert reset_bad.status_code == 403
    fin = client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "desktop", "action": "finish", "payload": {}})
    assert fin.status_code == 200 and fin.json()["state"]["finished"] is True
    # Profile isolation: another profile can't join or view.
    pj = client.post(f"/api/coop/rooms/{code}/join", json={"device_id": "stranger", "profile_id": "other"})
    assert pj.status_code == 403
    pg = client.get(f"/api/coop/rooms/{code}?profile_id=other")
    assert pg.status_code == 403
    # Unknown games/actions rejected.
    assert client.post("/api/coop/rooms", json={"game": "chess", "device_id": "x"}).status_code == 400
    assert client.post(f"/api/coop/rooms/{code}/action", json={"device_id": "desktop", "action": "shell"}).status_code == 400
    # Status advertises the new feature set.
    st = client.get("/api/companion/status").json()
    for feature in ("vision_lab", "coop_game_rooms", "gesture_landmark_opt_in", "voice_prefetch_recovery", "semantic_recall_optional"):
        assert feature in st["features"]
    assert st["semantic_recall"]["enabled"] is False


def test_new_js_suites_run():
    node = shutil.which("node")
    assert node
    for name in ("js_gesture_landmark.test.js", "js_voice_enhance.test.js", "js_companion_2_1.test.js"):
        proc = subprocess.run([node, str(ROOT / "tests" / name)], cwd=str(ROOT), capture_output=True, text=True, timeout=90)
        assert proc.returncode == 0, name + "\n" + proc.stdout + proc.stderr
