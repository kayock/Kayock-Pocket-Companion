"""Pocket Companion 2.3.0-rc4 — Smart Awareness backend tests (synthetic)."""

from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import awareness as aw  # noqa: E402


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db = tmp_path / "awareness_test.db"
    monkeypatch.setattr(aw, "DB_PATH", db)
    aw._initialized.clear()
    aw.init_db()
    yield db
    aw._initialized.clear()


def _feat(base=0.5, n=16, jitter=0.0):
    return [round(base + (i % 3) * 0.05 + jitter * ((i % 2) - 0.5), 4) for i in range(n)]


# ---------- room store: confirmed examples, no images ----------

def test_room_create_and_add_confirmed_example(isolated_db):
    r1 = aw.save_room("alice", "Kitchen", _feat(0.6), scene="food", confidence=0.82, tags=["cooking"], now=100.0)
    assert r1["ok"] and r1["room"]["name"] == "Kitchen"
    assert r1["room"]["examples_count"] == 1
    assert r1["raw_frames_stored"] == 0
    assert r1["stores_images"] is False
    rid = r1["room"]["id"]
    r2 = aw.save_room("alice", "kitchen", _feat(0.6, jitter=0.02), scene="food", confidence=0.9, tags=None, now=110.0)
    assert r2["room"]["id"] == rid, "same profile + case-insensitive name adds an example"
    assert r2["room"]["examples_count"] == 2
    assert r2["room"]["scene_tags"] == ["food"]
    assert r2["room"]["tags"] == ["cooking"], "empty tags keep existing tags"
    assert len(r2["room"]["features"]) == 16
    assert all(isinstance(v, (int, float)) for v in r2["room"]["features"])
    # The row must never contain image bytes or base64 blobs.
    conn = sqlite3.connect(str(isolated_db))
    raw = conn.execute("SELECT * FROM awareness_rooms").fetchone()
    conn.close()
    blob = " ".join(str(c) for c in raw)
    assert "image" not in blob.lower() and "base64" not in blob.lower()
    assert "/9j/" not in blob
    listing = aw.list_rooms("alice")
    assert listing["count"] == 1 and listing["stores_images"] is False


def test_room_profiles_are_isolated(isolated_db):
    aw.save_room("alice", "Kitchen", _feat(0.6), scene="food", now=1)
    assert aw.list_rooms("alice")["count"] == 1
    assert aw.list_rooms("bob")["count"] == 0
    # Same name in another profile gets a distinct record.
    r = aw.save_room("bob", "Kitchen", _feat(0.2), scene="drink", now=2)
    assert r["room"]["id"].startswith("room-")
    assert aw.list_rooms("bob")["count"] == 1
    assert aw.list_rooms("alice")["count"] == 1


def test_room_rename_edit_tags_and_forget(isolated_db):
    r = aw.save_room("alice", "Kitchen", _feat(0.6), scene="food", tags=["cooking"], now=1)
    rid = r["room"]["id"]
    upd = aw.update_room(rid, "alice", name="Cooking Corner", tags=["quiet", "food"], now=2)
    assert upd["room"]["name"] == "Cooking Corner"
    assert upd["room"]["tags"] == ["quiet", "food"]
    # Duplicate rename rejected.
    aw.save_room("alice", "Study", _feat(0.3), scene="book", now=3)
    with pytest.raises(ValueError):
        aw.update_room(rid, "alice", name="Study")
    # Clearing examples keeps the editable record.
    cl = aw.clear_room_examples(rid, "alice")
    assert cl["examples_cleared"] is True
    assert cl["room"]["examples_count"] == 0
    assert cl["room"]["features"] == []
    # Forget removes the record completely.
    d = aw.delete_room(rid, "alice")
    assert d["forgotten"] is True
    assert aw.get_room(rid, "alice") is None
    with pytest.raises(KeyError):
        aw.delete_room(rid, "alice")
    # Other profile cannot delete Alice's remaining room.
    other = aw.list_rooms("alice")["rooms"][0]["id"]
    with pytest.raises(KeyError):
        aw.delete_room(other, "bob")


def test_room_validation_rejects_non_numeric_and_oversize(isolated_db):
    with pytest.raises(ValueError):
        aw.save_room("alice", "Kitchen", ["data:image/jpeg;base64,AAAA"] * 16)
    with pytest.raises(ValueError):
        aw.save_room("alice", "Kitchen", [0.1, 0.2])
    with pytest.raises(ValueError):
        aw.save_room("alice", "Kitchen", [0.1] * 40)
    with pytest.raises(ValueError):
        aw.save_room("alice", "  ", _feat())
    with pytest.raises(ValueError):
        aw.save_room("alice", "Kitchen", [float("nan")] * 16)
    # Tags get sanitized and bounded.
    r = aw.save_room("alice", "Kitchen", _feat(), tags=["<b>quiet</b>", "quiet", "x" * 80], now=1)
    assert "quiet" in r["room"]["tags"]
    assert all(len(t) <= 24 for t in r["room"]["tags"])


# ---------- matching: evidence required; unfamiliar rooms not guessed ----------

def test_match_requires_two_confirmed_examples(isolated_db):
    r = aw.save_room("alice", "Kitchen", _feat(0.6), scene="food", now=1)
    rid = r["room"]["id"]
    m = aw.match_room("alice", _feat(0.6), scene="food")
    assert m["room"] is None
    assert m["reason"] == "too_few_examples"
    aw.save_room("alice", "Kitchen", _feat(0.6, jitter=0.04), scene="food", now=2)
    m2 = aw.match_room("alice", _feat(0.6, jitter=0.01), scene="food")
    assert m2["reason"] == "matched"
    assert m2["room"]["id"] == rid
    assert m2["supported_by_examples"] == 2
    assert m2["score"] >= aw.ROOM_MIN_SIMILARITY
    assert m2["room"]["stores_images"] is False


def test_match_rejects_different_scene_and_low_light_needs_more_evidence(isolated_db):
    aw.save_room("alice", "Kitchen", _feat(0.6), scene="food", now=1)
    aw.save_room("alice", "Kitchen", _feat(0.6, jitter=0.02), scene="food", now=2)
    wrong_scene = aw.match_room("alice", _feat(0.6), scene="book")
    assert wrong_scene["room"] is None
    assert wrong_scene["reason"] in ("scene_mismatch", "too_few_examples", "low_similarity")
    # Similar but not identical features pass normal threshold; low-light needs 0.90.
    near = _feat(0.6, jitter=2.0)
    normal = aw.match_room("alice", _feat(0.72), scene="food")
    low = aw.match_room("alice", _feat(0.72), scene="food", low_light=True)
    assert low["threshold"] == aw.ROOM_LOW_LIGHT_SIMILARITY
    assert low["score"] == normal["score"]
    assert low["room"] is None or low["score"] >= aw.ROOM_LOW_LIGHT_SIMILARITY
    assert aw.match_room("alice", near, scene="food")["room"] is None


def test_unfamiliar_room_is_never_guessed(isolated_db):
    assert aw.match_room("nobody", _feat(0.5), scene="food")["reason"] == "no_rooms"
    aw.save_room("alice", "Kitchen", _feat(0.1), scene="food")
    aw.save_room("alice", "Kitchen", _feat(0.1, jitter=0.02), scene="food")
    other = aw.match_room("alice", _feat(0.95), scene="food")
    assert other["room"] is None
    assert other["score"] < aw.ROOM_MIN_SIMILARITY
    assert "does not guess" in other["note"]
    # Invalid features never match.
    bad = aw.match_room("alice", ["frame-bytes"], scene="food")
    assert bad["room"] is None and bad["reason"] == "invalid_features"


def test_feature_length_change_restarts_examples(isolated_db):
    aw.save_room("alice", "Study", _feat(0.4, n=8), scene="book", now=1)
    aw.save_room("alice", "Study", _feat(0.4, n=8), scene="book", now=2)
    assert aw.match_room("alice", _feat(0.4, n=8), scene="book")["reason"] == "matched"
    # New browser layout (16 values) must not mix with the 8-value history.
    r = aw.save_room("alice", "Study", _feat(0.4, n=16), scene="book", now=3)
    assert r["room"]["examples_count"] == 1
    assert aw.match_room("alice", _feat(0.4, n=16), scene="book")["reason"] == "too_few_examples"


# ---------- scene result normalization ----------

def test_normalize_scene_valid_json_and_discards_identity():
    res = aw.normalize_scene_result(
        {"answer": '```json\n{"scene":"toast","confidence":"82%","evidence":"raised glass near friends","person_id":"alice","name":"Bob"}\n```', "blurry": False, "model": "llava", "worker": "portable"},
        {"low_light": False},
    )
    assert res["scene"] == "toast"
    assert abs(res["confidence"] - 0.82) < 0.01
    assert res["frame_retained"] is False and res["saved"] is False
    assert res["station_inference"] is False and res["lan_only"] is True
    assert res["cloud_upload"] is False and res["identifies_people"] is False
    assert "person_id" not in res and "name" not in res
    assert "person" not in res["evidence"].lower()


def test_normalize_scene_low_light_blur_noise_and_unknown():
    base = aw.normalize_scene_result({"answer": '{"scene":"food","confidence":0.86,"evidence":"plate"}'}, {"low_light": False})
    dim = aw.normalize_scene_result({"answer": '{"scene":"food","confidence":0.86,"evidence":"plate"}'}, {"low_light": True})
    blur = aw.normalize_scene_result({"answer": '{"scene":"food","confidence":0.86,"evidence":"plate"}', "blurry": True}, {})
    noisy = aw.normalize_scene_result({"answer": '{"scene":"food","confidence":0.86,"evidence":"plate"}'}, {"noisy": True})
    assert base["confidence"] == 0.86
    assert dim["confidence"] < base["confidence"] and dim["low_light"] is True
    assert blur["confidence"] < base["confidence"] and blur["blurry"] is True
    assert noisy["confidence"] < base["confidence"]
    for text in ("I am not sure", "a blurry dark room", "", "not json"):
        out = aw.normalize_scene_result({"answer": text}, {})
        assert out["scene"] == "unknown" and out["confidence"] <= 0.25
    # Aliases map to canonical scenes.
    for raw, expected in [("raised_glass", "toast"), ("guitar", "instrument"), ("birthday cake", "celebration"), ("laptop", "workspace"), ("cat", "pet"), ("burger", "food"), ("coffee", "drink")]:
        out = aw.normalize_scene_result({"answer": json.dumps({"scene": raw, "confidence": 0.9, "evidence": "clue"})}, {})
        assert out["scene"] == expected, (raw, out["scene"])
    # Clamping out-of-range confidence.
    out = aw.normalize_scene_result({"answer": '{"scene":"food","confidence":5,"evidence":"x"}'}, {})
    assert out["confidence"] <= 1.0
    assert wr_ok(out)


def wr_ok(out):
    return out["frame_retained"] is False


def test_scene_prompt_forbids_identity_and_station_inference_note():
    p = aw.AWARENESS_SCENE_PROMPT.lower()
    assert "never identify a person" in p
    assert "confidence" in p and "unknown" in p
    for scene in ("food", "drink", "toast", "popcorn", "workspace", "book", "instrument", "pet", "celebration"):
        assert scene in p
    assert "face" in p


# ---------- API routes + vision path (mock LAN worker only) ----------

def test_router_rooms_and_meta(isolated_db):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    app = FastAPI()
    app.include_router(aw.create_router(lambda: None, lambda: None))
    client = TestClient(app)
    meta = client.get("/api/awareness/status").json()
    assert meta["ok"] and meta["engine_version"] == "2.3.0-rc4"
    assert meta["room_matching"]["min_confirmed_examples"] == 2
    assert meta["privacy"]["stores_images"] is False
    assert meta["privacy"]["station_inference"] is False
    assert meta["privacy"]["cloud_upload"] is False
    assert meta["privacy"]["identifies_people"] is False
    assert meta["privacy"]["frame_retained"] is False
    for scene in ("food", "drink", "toast", "popcorn", "workspace", "book", "instrument", "pet", "celebration"):
        assert scene in meta["scenes"]

    # Create two examples, then match.
    for i in range(2):
        r = client.post("/api/awareness/rooms", json={
            "profile_id": "alice", "name": "Kitchen", "features": _feat(0.55, jitter=0.02 * i),
            "scene": "food", "confidence": 0.85, "tags": ["cooking"], "low_light": False,
        })
        assert r.status_code == 200, r.text
        room = r.json()["room"]
    assert room["examples_count"] == 2
    match = client.post("/api/awareness/rooms/match", json={"profile_id": "alice", "features": _feat(0.55), "scene": "food"}).json()
    assert match["room"] is not None and match["room"]["name"] == "Kitchen"
    # Patch rename + tags.
    rid = room["id"]
    p = client.patch(f"/api/awareness/rooms/{rid}", json={"profile_id": "alice", "name": "Kitchen Nook", "tags": "cooking, quiet"})
    assert p.status_code == 200 and p.json()["room"]["name"] == "Kitchen Nook"
    assert p.json()["room"]["tags"] == ["cooking", "quiet"]
    # Bad features -> 400.
    bad = client.post("/api/awareness/rooms", json={"profile_id": "alice", "name": "Bad", "features": ["x"] * 16})
    assert bad.status_code in (400, 422)
    # Delete example endpoint and room endpoint.
    c = client.delete(f"/api/awareness/rooms/{rid}/examples", params={"profile_id": "alice"})
    assert c.status_code == 200 and c.json()["room"]["examples_count"] == 0
    d = client.delete(f"/api/awareness/rooms/{rid}", params={"profile_id": "alice"})
    assert d.status_code == 200 and d.json()["forgotten"] is True
    assert client.delete(f"/api/awareness/rooms/{rid}", params={"profile_id": "alice"}).status_code == 404
    assert client.get("/api/awareness/rooms", params={"profile_id": "alice"}).json()["count"] == 0


def test_scene_endpoint_uses_lan_worker_only_and_no_save(monkeypatch):
    """Exercise the FastAPI route with a mocked vis.analyze; no real model/worker."""
    from fastapi import FastAPI, File, Form, UploadFile
    from fastapi.testclient import TestClient
    import server.main as main_mod

    calls = []
    async def fake_analyze(c, raw, question="", mode="object", context=""):
        calls.append({"question": question, "mode": mode, "context": context, "bytes": len(raw)})
        return {"answer": '{"scene":"book","confidence":0.88,"evidence":"open book on table"}', "blurry": False, "uncertain": False, "model": "lan-model", "worker": "portable"}

    monkeypatch.setattr(main_mod.vis, "analyze", fake_analyze)
    client = TestClient(main_mod.app)
    # Ensure no cloud/station provider was invoked.
    def forbidden(*a, **k):
        raise AssertionError("Station/cloud provider must not be called by awareness scene")
    monkeypatch.setattr(main_mod.prov, "chat", forbidden, raising=False)
    r = client.post(
        "/api/awareness/scene",
        files={"file": ("frame.jpg", b"\xff\xd8\xff\xd9fakejpeg", "image/jpeg")},
        data={"profile_id": "alice", "device_id": "dev", "no_save": "true", "local_json": json.dumps({"low_light": False, "noisy": False, "features": [1] * 16})},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["scene"] == "book"
    assert body["frame_retained"] is False and body["saved"] is False
    assert body["lan_only"] is True and body["station_inference"] is False
    assert body["worker"] == "portable"
    assert len(calls) == 1
    assert "NEVER identify a person" in calls[0]["question"]
    assert calls[0]["mode"] == "object" and calls[0]["context"] == ""


def test_scene_endpoint_handles_offline_worker_and_busy(monkeypatch):
    from fastapi.testclient import TestClient
    import server.main as main_mod

    async def unavailable(c, raw, question="", mode="object", context=""):
        raise main_mod.vis.VisionUnavailable("worker offline")
    monkeypatch.setattr(main_mod.vis, "analyze", unavailable)
    client = TestClient(main_mod.app)
    r = client.post("/api/awareness/scene", files={"file": ("f.jpg", b"x" * 100, "image/jpeg")}, data={"profile_id": "alice"})
    assert r.status_code == 503
    d = r.json()["detail"]
    assert d["error"] == "vision_unavailable"
    assert d["station_inference"] is False and d["frame_retained"] is False
    assert "local cues only" in d["note"]

    async def busy(c, raw, question="", mode="object", context=""):
        raise main_mod.vis.VisionBusy("worker busy")
    monkeypatch.setattr(main_mod.vis, "analyze", busy)
    r2 = client.post("/api/awareness/scene", files={"file": ("f.jpg", b"x" * 100, "image/jpeg")}, data={"profile_id": "alice"})
    assert r2.status_code == 429
    assert r2.json()["detail"]["station_inference"] is False


def test_scene_endpoint_rejects_oversize_and_ignores_image_in_local_json(monkeypatch):
    from fastapi.testclient import TestClient
    import server.main as main_mod

    cfg = main_mod.cfg()
    old = (cfg.get("vision") or {}).get("max_image_bytes")
    try:
        cfg.setdefault("vision", {})["max_image_bytes"] = 64
        client = TestClient(main_mod.app)
        r = client.post("/api/awareness/scene", files={"file": ("f.jpg", b"x" * 200, "image/jpeg")}, data={"profile_id": "alice"})
        assert r.status_code == 413
    finally:
        if old is None:
            cfg["vision"].pop("max_image_bytes", None)
        else:
            cfg["vision"]["max_image_bytes"] = old

    seen = {}
    async def fake(c, raw, question="", mode="object", context=""):
        seen["raw"] = raw
        return {"answer": '{"scene":"food","confidence":0.8,"evidence":"plate"}'}
    monkeypatch.setattr(main_mod.vis, "analyze", fake)
    client = TestClient(main_mod.app)
    r2 = client.post(
        "/api/awareness/scene",
        files={"file": ("f.jpg", b"abc123", "image/jpeg")},
        data={"profile_id": "alice", "local_json": json.dumps({"low_light": True, "noisy": True, "image": "data:image/jpeg;base64,AAAA"})},
    )
    assert r2.status_code == 200
    assert seen["raw"] == b"abc123"
    assert "image" not in r2.json()
    assert r2.json()["frame_retained"] is False


# ---------- static guarantees ----------

def test_no_station_inference_or_person_identity_in_code():
    src = (ROOT / "server" / "awareness.py").read_text(encoding="utf-8")
    assert "ollama" not in src.lower()
    assert "llama_cpp" not in src.lower()
    assert "cloud" in src.lower()
    assert "vis.analyze" in src
    main_src = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    start = main_src.index("async def awareness_scene")
    end = main_src.index("@app.get(\"/api/vision/status\")", start)
    block = main_src[start:end]
    assert "vis.analyze" in block
    assert "ollama" not in block.lower() and "llama_cpp" not in block.lower()
    assert "frame_retained" in block
    # No raw image writes in awareness module.
    assert "write_bytes" not in src and "open(" not in src
