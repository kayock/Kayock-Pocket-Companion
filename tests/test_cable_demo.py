"""Cable demo rules: appearance vs user test evidence, note scope, API."""

from __future__ import annotations

import copy
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
ULTRA = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")


def _client(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    from server.config import DEFAULTS

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "cable.db")
    mem.init_db()
    mem.set_memory_enabled(True)
    cfg = copy.deepcopy(DEFAULTS)
    cfg["tools"]["internet_enabled"] = False
    cfg["vision"]["enabled"] = True
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return TestClient(main_mod.app), mem


def test_unmarked_cable_is_unknown_from_appearance(tmp_path, monkeypatch):
    from server import cable

    _, mem = _client(tmp_path, monkeypatch)
    res = {"ok": True, "ocr_text": "", "answer": "a cable", "blurry": False}
    info = cable.analyze_frame("Does this cable carry video?", res, profile_id="default")
    assert info["unmarked"] is True
    assert "unknown" in info["answer"].lower()
    assert "no visible label" in info["answer"].lower()
    assert info["matched_note"] is None
    assert any("appearance alone" in x.lower() for x in info["unknown"])
    assert info["frame_retained"] is False
    assert mem.list_cable_notes() == []


def test_100w_label_is_charging_not_video(tmp_path, monkeypatch):
    from server import cable

    _client(tmp_path, monkeypatch)
    res = {"ok": True, "ocr_text": "100W", "answer": "cable", "blurry": False}
    info = cable.analyze_frame("Does this cable carry video?", res, profile_id="default")
    assert info["wattage_labels"] == ["100W"]
    assert info["unmarked"] is False
    assert "charging" in info["answer"].lower()
    assert "not video" in info["answer"].lower()
    assert "unknown" in info["answer"].lower()
    assert info["video_labels"] == []


def test_saved_user_result_recalled_for_matching_cable_only(tmp_path, monkeypatch):
    from server import cable

    _, mem = _client(tmp_path, monkeypatch)
    draft = cable.make_draft("the short unmarked cable gave me a picture with my travel monitor")
    assert draft["content"] == "Short unmarked cable: video worked with my travel monitor."
    note = mem.add_cable_note(
        content=draft["content"],
        descriptor=draft["descriptor"],
        setup=draft["setup"],
        result=draft["result"],
        profile_id="default",
    )
    res = {"ok": True, "ocr_text": "", "answer": "cable", "blurry": False}
    match = cable.analyze_frame(
        "Does my short unmarked cable carry video?", res, profile_id="default"
    )
    assert match["matched_note"] and match["matched_note"]["id"] == note["id"]
    assert "travel monitor" in match["answer"]
    assert "not every identical-looking cable" in match["answer"].lower()

    other = cable.analyze_frame(
        "Does this different cable carry video?", res, profile_id="default"
    )
    assert other["matched_note"] is None
    assert "different cable" in other["answer"].lower() or "no saved" in " ".join(other["tested"]).lower()

    long_other = cable.analyze_frame(
        "Does this long unmarked cable carry video?", res, profile_id="default"
    )
    assert long_other["matched_note"] is None

    no_ref = cable.analyze_frame("Does this cable carry video?", res, profile_id="default")
    assert no_ref["matched_note"] is None
    assert any("did not identify" in x.lower() for x in no_ref["tested"])

    # Notes are profile-scoped.
    guest = cable.analyze_frame(
        "Does my short unmarked cable carry video?", res, profile_id="guest"
    )
    assert guest["matched_note"] is None


def test_note_requires_confirmation_and_can_be_corrected_or_forgotten(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    draft = client.post(
        "/api/cable/draft",
        json={"test_text": "the short unmarked cable gave me a picture with my travel monitor", "profile_id": "default"},
    ).json()["draft"]
    assert draft["confirmed"] is False
    # Saving without explicit confirmation is refused.
    r0 = client.post("/api/cable/notes", json={"content": draft["content"], "profile_id": "default"})
    assert r0.status_code == 400
    assert client.get("/api/cable/notes?profile_id=default").json()["notes"] == []
    # Confirmed save.
    r = client.post(
        "/api/cable/notes",
        json={**draft, "confirmed": True, "profile_id": "default"},
    )
    assert r.status_code == 200 and r.json()["saved"] is True
    note = r.json()["note"]
    assert note["content"] == "Short unmarked cable: video worked with my travel monitor."
    # Correct.
    p = client.patch(
        f"/api/cable/notes/{note['id']}",
        json={"content": "Short unmarked cable: video worked with my living room TV."},
    )
    assert p.status_code == 200
    assert "living room TV" in p.json()["note"]["content"]
    assert "long" in p.json()["note"]["descriptor"] or "short" in p.json()["note"]["descriptor"]
    # Forget.
    d = client.delete(f"/api/cable/notes/{note['id']}")
    assert d.status_code == 200 and d.json()["deleted"] is True
    assert client.get("/api/cable/notes?profile_id=default").json()["notes"] == []


def test_chat_asks_before_saving_cable_note_and_recalls(tmp_path, monkeypatch):
    client, _ = _client(tmp_path, monkeypatch)
    r = client.post(
        "/api/chat",
        json={
            "message": "the short unmarked cable gave me a picture with my travel monitor",
            "device_id": "dev1",
            "profile_id": "default",
            "conversation_id": "cable-conv",
            "stream": False,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert "Should I save this note" in body["reply"]
    assert "Short unmarked cable: video worked with my travel monitor." in body["reply"]
    assert client.get("/api/cable/notes?profile_id=default").json()["notes"] == []
    # Confirm via chat.
    r2 = client.post(
        "/api/chat",
        json={
            "message": "save it",
            "device_id": "dev1",
            "profile_id": "default",
            "conversation_id": "cable-conv",
            "stream": False,
        },
    )
    assert r2.status_code == 200 and "Saved:" in r2.json()["reply"]
    notes = client.get("/api/cable/notes?profile_id=default").json()["notes"]
    assert len(notes) == 1
    # Recall for the described cable.
    r3 = client.post(
        "/api/chat",
        json={
            "message": "Does my short unmarked cable carry video?",
            "device_id": "dev1",
            "profile_id": "default",
            "stream": False,
        },
    )
    assert "travel monitor" in r3.json()["reply"]
    # Do not apply to a different cable.
    r4 = client.post(
        "/api/chat",
        json={
            "message": "Does this different cable carry video?",
            "device_id": "dev1",
            "profile_id": "default",
            "stream": False,
        },
    )
    assert "will not apply" in r4.json()["reply"].lower()
    assert "travel monitor" not in r4.json()["reply"]


def test_cable_vision_unavailable_no_guess_and_no_station_model(tmp_path, monkeypatch):
    from server import vision as vis

    client, _ = _client(tmp_path, monkeypatch)

    async def boom(*a, **k):
        raise vis.VisionUnavailable("worker down (mock)")

    monkeypatch.setattr(vis, "analyze", boom)
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
    r = client.post(
        "/api/vision/analyze",
        files={"file": ("snap.png", png, "image/png")},
        data={
            "mode": "cable",
            "source": "camera",
            "question": "Does this cable carry video?",
            "conversation_id": "c1",
        },
    )
    assert r.status_code == 503
    detail = r.json()["detail"]
    assert detail["voice_still_works"] is True
    assert "unavailable" in detail["cable_message"].lower()
    assert "no model was loaded on station" in detail["cable_message"].lower()
    assert "guess" in detail["cable_message"].lower()


def test_cable_ui_uses_look_flow_and_asks_before_save():
    for token in (
        "Look at this cable",
        "Cable check — evidence",
        "What Pocket can see",
        "What you tested",
        "Still unknown",
        "Save this note?",
        "Save note",
        "Prepare note",
        "Correct",
        "Forget",
        "Frame not saved",
    ):
        assert token in ULTRA, token
    # No automatic save: save only runs from the explicit Save note action.
    save_fn = ULTRA.split("async function saveCableDraft", 1)[1].split("async function correctCableNote", 1)[0]
    assert "confirmed: true" in save_fn
    assert "/api/cable/notes" in save_fn
    # No camera frame storage/upload in the cable path beyond the existing analyze call.
    assert "data:image" not in ULTRA
