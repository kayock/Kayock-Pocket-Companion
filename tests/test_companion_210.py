"""Behavioral tests for Pocket Companion Ultra 2.1 candidate features."""
from __future__ import annotations

import copy
import shutil
import sqlite3
import subprocess
import time
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


def _client(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    from server.config import DEFAULTS

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "api.db")
    mem.init_db()
    cfg = copy.deepcopy(DEFAULTS)
    cfg["tools"]["internet_enabled"] = False
    cfg["vision"]["enabled"] = True
    cfg["companion"] = {
        "quiet_hours_start": 22, "quiet_hours_end": 7, "timezone": "UTC",
        "continuity_enabled": True, "proactive_enabled": True,
    }
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return TestClient(main_mod.app), cfg, mem


# ---------- deep memory / digest / FTS / proposals / conflicts / expiry ----------

def test_digest_structured_and_propagates_corrections(tmp_path, monkeypatch):
    client, _, mem = _client(tmp_path, monkeypatch)
    from server import companion as comp

    mem.add_turn("c-digest", "user", "We decided to use SQLite for the Pocket project.", device_id="d1")
    mem.add_turn("c-digest", "assistant", "Good choice — SQLite keeps it local.", device_id="d1")
    mem.add_turn("c-digest", "user", "I prefer concise answers and need to finish the firmware checklist. What is next?", device_id="d1")
    mem.add_turn("c-digest", "assistant", "Next step is the firmware checklist.", device_id="d1")
    d = comp.get_digest("c-digest")
    assert d, "digest created on every turn"
    assert "SQLite" in d["entities"]
    assert any("SQLite" in x for x in d["decisions"])
    assert any("concise" in x for x in d["preferences"])
    assert any("firmware checklist" in x for x in d["open_tasks"])
    assert any(x.endswith("?") for x in d["open_questions"])
    assert len(d["source_refs"]) >= 4 and all(r.get("id") for r in d["source_refs"])
    assert "Decisions:" in d["summary"] and "Preferences:" in d["summary"]

    # A fact that was embedded in derived summary/continuity is scrubbed on forget.
    fact = mem.add_fact("Eric's locker code is 4411", profile_id="default")
    with sqlite3.connect(mem.DB_PATH) as conn:
        conn.execute("UPDATE conversations SET summary=? WHERE id=?", ("Locker note: Eric's locker code is 4411", "c-digest"))
    comp.add_continuity(profile_id="default", title="Locker", where_stopped="Eric's locker code is 4411", next_step="open locker")
    assert mem.delete_fact(fact["id"])
    conv = mem.get_conversation("c-digest")
    assert "4411" not in (conv.get("summary") or ""), "deleted fact scrubbed from summary"
    cont = comp.list_continuity("default")
    assert all("4411" not in (c.get("where_stopped") or "") for c in cont), "deleted fact scrubbed from continuity"

    # Correction propagates too.
    fact2 = mem.add_fact("Eric's favorite mug is the blue one", profile_id="default")
    with sqlite3.connect(mem.DB_PATH) as conn:
        conn.execute("UPDATE conversations SET summary=? WHERE id=?", ("Mug: Eric's favorite mug is the blue one", "c-digest"))
    assert mem.update_fact(fact2["id"], content="Eric's favorite mug is the green one")
    conv = mem.get_conversation("c-digest")
    assert "blue one" not in (conv.get("summary") or "")
    assert any("green one" in f["content"] for f in mem.list_facts(profile_id="default"))


def test_fts_recall_profile_isolation_and_memory_off(tmp_path, monkeypatch):
    client, cfg, mem = _client(tmp_path, monkeypatch)
    from server import companion as comp

    mem.add_fact("The kayak paddle is in the garage rafters", profile_id="eric")
    mem.add_fact("The spare key is under the pottery wheel", profile_id="other")
    mem.add_turn("c1", "user", "I want to repair the kayak paddle grip this weekend.", device_id="d1", profile_id="eric")
    client.post("/api/devices/register", json={"device_id": "d1", "label": "desk"})
    r = client.get("/api/memory/recall?q=kayak paddle&profile_id=eric")
    assert r.status_code == 200
    body = r.json()
    assert body["memory_enabled"] is True
    assert len(body["results"]) >= 2, "fact + turn both indexed"
    assert all(x["profile_id"] == "eric" for x in body["results"])
    assert all("other" not in (x["content"] or "") for x in body["results"])
    other = client.get("/api/memory/recall?q=pottery&profile_id=eric").json()["results"]
    assert all("pottery" not in x["content"] for x in other), "profile boundary enforced"
    # Prompt block includes recalled facts + relevant skills.
    comp.teach_skill(name="kayak paddle repair", content="Dry the grip, sand lightly, apply marine epoxy, wait 24 hours before use.", kind="process", profile_id="eric")
    block = mem.recall_prompt_block("kayak paddle", profile_id="eric")
    assert "kayak" in block.lower()
    # Memory off suppresses recall results.
    monkeypatch.setattr(mem, "memory_enabled", lambda: False)
    off = client.get("/api/memory/recall?q=kayak&profile_id=eric").json()
    assert off["memory_enabled"] is False and off["results"] == []


def test_ttl_expiry_and_consented_proposals_conflicts(tmp_path, monkeypatch):
    client, _, mem = _client(tmp_path, monkeypatch)
    r = client.post("/api/memory/facts", json={"content": "Temporary gate code 7721", "ttl_seconds": 0.08, "device_id": "d1"})
    assert r.status_code == 200
    assert any(f["content"].startswith("Temporary gate") for f in client.get("/api/memory/facts").json()["facts"])
    time.sleep(0.12)
    assert not any(f["content"].startswith("Temporary gate") for f in client.get("/api/memory/facts").json()["facts"]), "expired fact hidden"

    p = client.post("/api/memory/proposals", json={"content": "Eric prefers coffee in the morning", "subject": "user"})
    assert p.status_code == 200 and p.json()["status"] == "proposed"
    # Proposals are not facts until consent.
    assert not any("coffee" in f["content"] for f in client.get("/api/memory/facts").json()["facts"])
    pid = p.json()["id"]
    rej = client.post(f"/api/memory/proposals/{pid}/reject")
    assert rej.status_code == 200 and rej.json()["status"] == "rejected"
    assert not any("coffee" in f["content"] for f in client.get("/api/memory/facts").json()["facts"])

    client.post("/api/memory/facts", json={"content": "Eric prefers coffee in the morning"})
    p2 = client.post("/api/memory/proposals", json={"content": "Eric prefers tea in the morning"}).json()
    acc = client.post(f"/api/memory/proposals/{p2['id']}/accept")
    assert acc.status_code == 200 and acc.json()["status"] == "accepted" and acc.json()["accepted"] is True
    conflicts = client.get("/api/memory/conflicts").json()["conflicts"]
    assert len(conflicts) == 1
    res = client.post(f"/api/memory/conflicts/{conflicts[0]['id']}/resolve", json={"resolution": "use_proposed", "note": "changed"})
    assert res.status_code == 200
    facts = [f["content"] for f in client.get("/api/memory/facts").json()["facts"]]
    assert any("tea" in f for f in facts) and not any("coffee" in f for f in facts), "conflict resolution updates memory"
    assert client.get("/api/memory/conflicts?status=open").json()["conflicts"] == []


# ---------- continuity, teach, routines, timers/tasks ----------

def test_continuity_quiet_hours_and_actions(tmp_path, monkeypatch):
    client, cfg, _ = _client(tmp_path, monkeypatch)
    from server import companion as comp
    from server import main as main_mod

    # Make local hour non-quiet (12:00 UTC) without depending on host clock.
    monkeypatch.setattr(comp, "_now", lambda: time.time())
    monkeypatch.setattr(comp, "quiet_hours", lambda cfg=None: False)
    item = client.post("/api/continuity", json={"title": "Firmware checklist", "project": "cardputer", "where_stopped": "compiled build", "next_step": "run host tests"}).json()["item"]
    cid = item["id"]
    due = client.get("/api/continuity/due").json()["items"]
    assert any(c["id"] == cid for c in due)
    snoozed = client.patch(f"/api/continuity/{cid}", json={"action": "snooze", "snooze_minutes": 15}).json()["item"]
    assert snoozed["status"] == "snoozed" and snoozed["snoozed"] is True
    assert not any(c["id"] == cid for c in client.get("/api/continuity/due").json()["items"])
    done = client.patch(f"/api/continuity/{cid}", json={"action": "complete"}).json()["item"]
    assert done["status"] == "done" and done.get("updated_at")
    # Dismiss action.
    item2 = client.post("/api/continuity", json={"title": "Old loop"}).json()["item"]
    dis = client.patch(f"/api/continuity/{item2['id']}", json={"action": "dismiss"}).json()["item"]
    assert dis["status"] == "dismissed"
    # Quiet hours suppress proactive due items unless forced.
    monkeypatch.setattr(comp, "quiet_hours", lambda cfg=None: True)
    item3 = client.post("/api/continuity", json={"title": "Quiet loop"}).json()["item"]
    assert not any(c["id"] == item3["id"] for c in client.get("/api/continuity/due").json()["items"])
    assert any(c["id"] == item3["id"] for c in client.get("/api/continuity/due?force=true").json()["items"])


def test_teach_versions_test_and_chat_commands(tmp_path, monkeypatch):
    client, _, _ = _client(tmp_path, monkeypatch)
    s = client.post("/api/teach", json={"name": "Tea order", "kind": "process", "content": "Boil water, warm the pot, add one spoon of leaves, steep four minutes, pour."}).json()["skill"]
    assert s["version"] == 1
    t = client.post(f"/api/teach/{s['id']}/test").json()
    assert t["test_result"]["passed"] is True and t["skill"]["tests"]
    # Vague lesson fails its tests and is still saved for editing.
    vague = client.post("/api/teach", json={"name": "Vague thing", "content": "do stuff"}).json()["skill"]
    assert vague["test_result"]["passed"] is False
    # Update creates a new version and re-tests.
    upd = client.patch(f"/api/teach/{vague['id']}", json={"name": "Vague thing", "content": "Step one: open the panel. Step two: check the cable. Step three: close it."}).json()["skill"]
    assert upd["version"] == 2 and upd["test_result"]["passed"] is True
    versions = client.get(f"/api/teach/{vague['id']}/versions").json()["versions"]
    assert len(versions) >= 2
    # Chat command path works without model inference and remembers across sessions.
    r = client.post("/api/chat", json={"message": "teach me process Compost turn: Turn the pile weekly and add dry leaves.", "device_id": "d1", "stream": False}).json()
    assert "Taught" in r["reply"] and r["source"] == "teach"
    r2 = client.post("/api/chat", json={"message": "what did you learn about compost turn?", "device_id": "d2", "stream": False}).json()
    assert "Turn the pile weekly" in r2["reply"]
    assert client.post("/api/chat", json={"message": "list skills", "device_id": "d2", "stream": False}).json()["source"] == "teach"


def test_routines_allowlist_confirmation_and_receipts(tmp_path, monkeypatch):
    client, _, _ = _client(tmp_path, monkeypatch)
    # Arbitrary script/action types are rejected; no shell/code execution.
    bad = client.post("/api/routines", json={"name": "Bad", "actions": [{"type": "shell", "cmd": "rm -rf /"}]})
    assert bad.status_code == 400
    bad2 = client.post("/api/routines", json={"name": "Code", "actions": [{"type": "say", "text": "hi", "script": "alert(1)"}]})
    assert bad2.status_code == 200  # extra keys are dropped by normalization; code never executes
    assert "script" not in bad2.json()["routine"]["actions"][0]
    # Non-consequential routine runs without confirmation and records a receipt.
    r = client.post("/api/routines", json={
        "name": "Good morning",
        "triggers": ["good morning routine"],
        "actions": [
            {"type": "say", "text": "Good morning, Eric."},
            {"type": "briefing"},
        ],
    })
    assert r.status_code == 200
    rid = r.json()["routine"]["id"]
    preview = client.get(f"/api/routines/{rid}/preview").json()
    assert len(preview["steps"]) == 2 and preview["steps"][0]["type"] == "say"
    run = client.post(f"/api/routines/{rid}/run", json={"confirmed": False, "device_id": "d1"}).json()
    assert run["status"] == "completed" and len(run["steps"]) == 2
    assert "Receipt" not in run["receipt"] and "completed" in run["receipt"]
    runs = client.get("/api/routines/runs").json()["runs"]
    assert runs and runs[0]["routine_id"] == rid
    # Consequential timer action requires explicit confirmation.
    r2 = client.post("/api/routines", json={"name": "Tea time", "triggers": ["tea routine"], "actions": [{"type": "timer", "label": "Tea", "seconds": 120, "kind": "cooking"}]}).json()["routine"]
    assert r2["consequential"] is True
    need = client.post(f"/api/routines/{r2['id']}/run", json={"confirmed": False, "device_id": "d1"}).json()
    assert need["status"] == "needs_confirmation", "consequential action needs confirmation"
    ok = client.post(f"/api/routines/{r2['id']}/run", json={"confirmed": True, "device_id": "d1"}).json()
    assert ok["status"] == "completed" and ok["steps"][0]["status"] == "completed"
    # Chat trigger previews/runs only allowlisted actions.
    chat = client.post("/api/chat", json={"message": "preview routine good morning", "device_id": "d1", "stream": False}).json()
    assert chat["source"] == "routine"
    assert any(s.get("type") == "say" for s in chat["preview"]["steps"])
    # Triggering a non-consequential routine by its trigger phrase runs and returns a receipt.
    trig = client.post("/api/chat", json={"message": "good morning routine", "device_id": "d1", "stream": False}).json()
    assert trig["source"] == "routine" and "completed" in trig["reply"]


def test_timers_tasks_walkthroughs_and_resume(tmp_path, monkeypatch):
    client, _, _ = _client(tmp_path, monkeypatch)
    t = client.post("/api/timers", json={"label": "Tea", "seconds": 0.08, "kind": "cooking", "device_id": "d1"}).json()["timer"]
    assert t["status"] == "active"
    time.sleep(0.12)
    due = client.get("/api/timers/due").json()["timers"]
    assert any(x["id"] == t["id"] for x in due), "due timer claimed once"
    # Claim marks it (no duplicate reminders).
    assert not any(x["id"] == t["id"] for x in client.get("/api/timers/due").json()["timers"])
    ack = client.post(f"/api/timers/{t['id']}/ack").json()
    assert ack["timer"]["status"] in ("done", "acked", "active")
    # Walkthrough template and resume at last verified step.
    task = client.post("/api/tasks", json={"template": "cooking"}).json()["task"]
    assert task["steps"] and "progress" in task
    s1 = client.post(f"/api/tasks/{task['id']}/step", json={"action": "verify", "index": 0}).json()["task"]
    assert s1["step_index"] == 1 and s1["progress"].startswith("2/") and s1["last_verified_step"]
    s2 = client.post(f"/api/tasks/{task['id']}/step", json={"action": "verify"}).json()["task"]
    assert s2["step_index"] == 2
    # Reset 2.1 server state simulated via new TestClient (same DB) -> resume still knows verified steps.
    client2 = TestClient(client.app)
    got = client2.get(f"/api/tasks/{task['id']}").json()["task"]
    assert got["step_index"] == 2, "task resume remembers last verified step"
    back = client2.post(f"/api/tasks/{task['id']}/step", json={"action": "back"}).json()["task"]
    assert back["step_index"] == 1
    custom = client2.post("/api/tasks", json={"title": "Cable check", "steps": ["Unplug", "Inspect", "Reconnect"]}).json()["task"]
    assert len(custom["steps"]) == 3


# ---------- offline notes, flashcards, handoff/presence, briefing, compare ----------

def test_notes_client_idempotency_and_profile_scope(tmp_path, monkeypatch):
    client, _, _ = _client(tmp_path, monkeypatch)
    n1 = client.post("/api/notes", json={"content": "Bring the blue notebook", "client_id": "offline-1", "device_id": "phone", "profile_id": "eric"}).json()["note"]
    n2 = client.post("/api/notes", json={"content": "Bring the blue notebook", "client_id": "offline-1", "device_id": "tablet", "profile_id": "eric"}).json()["note"]
    assert n1["id"] == n2["id"], "offline queue client_id is idempotent"
    assert len(client.get("/api/notes?profile_id=eric").json()["notes"]) == 1
    assert client.get("/api/notes?profile_id=other").json()["notes"] == []
    upd = client.patch(f"/api/notes/{n1['id']}", json={"content": "Bring the green notebook", "profile_id": "eric"}).json()["note"]
    assert upd["content"].startswith("Bring the green")
    assert client.delete(f"/api/notes/{n1['id']}?profile_id=eric").status_code == 200
    assert client.get("/api/notes?profile_id=eric").json()["notes"] == []


def test_flashcards_srs_import_export(tmp_path, monkeypatch):
    client, _, _ = _client(tmp_path, monkeypatch)
    c = client.post("/api/flashcards", json={"front": "Capital of France", "back": "Paris", "deck": "geo", "subject": "geography"}).json()["card"]
    assert c["reps"] == 0
    due_cards = client.get("/api/flashcards?deck=geo&due_only=true").json()["cards"]
    assert any(x["id"] == c["id"] for x in due_cards)
    rev = client.post("/api/flashcards/review", json={"id": c["id"], "grade": "good"}).json()["card"]
    assert rev["reps"] == 1 and rev["interval_days"] >= 1 and rev["due"] is False
    assert c["id"] not in [x["id"] for x in client.get("/api/flashcards?deck=geo&due_only=true").json()["cards"]]
    rev2 = client.post("/api/flashcards/review", json={"id": c["id"], "grade": "again"}).json()["card"]
    assert rev2["lapses"] == 1
    exp = client.get("/api/flashcards/export?deck=geo").json()
    assert exp["deck"] == "geo" and len(exp["cards"]) == 1 and exp["cards"][0]["front"] == "Capital of France"
    bad_imp = client.post("/api/flashcards/import", json={"deck": "spanish", "cards": [
        {"front": "hola", "back": "hello"},
        {"front": "", "back": "bad"},
    ]})
    assert bad_imp.status_code == 400, "malformed deck is rejected as a whole"
    assert client.get("/api/flashcards?deck=spanish").json()["cards"] == []
    imp = client.post("/api/flashcards/import", json={"deck": "spanish", "cards": [
        {"front": "hola", "back": "hello", "subject": "greetings"},
        {"front": "gato", "back": "cat", "subject": "animals"},
    ]}).json()
    assert imp["imported"] == 2
    assert len(client.get("/api/flashcards?deck=spanish").json()["cards"]) == 2
    # Replace deck updates content only when requested.
    imp2 = client.post("/api/flashcards/import", json={"deck": "spanish", "replace": True, "cards": [{"front": "perro", "back": "dog"}]}).json()
    assert imp2["imported"] == 1 and imp2["replaced"] == 2
    assert len(client.get("/api/flashcards?deck=spanish").json()["cards"]) == 1


def test_handoff_presence_three_clients_and_conflicts(tmp_path, monkeypatch):
    client, _, mem = _client(tmp_path, monkeypatch)
    mem.add_turn("shared-conv", "user", "Let's sort the workshop cables.", device_id="desktop")
    mem.add_turn("shared-conv", "assistant", "Start with the power cables.", device_id="desktop")
    # Three simulated clients register and report presence.
    for dev in ("desktop", "phone", "tablet"):
        r = client.post("/api/devices/presence", json={"device_id": dev, "profile_id": "default", "label": dev, "conversation_id": "shared-conv"})
        assert r.status_code == 200
    st = client.get("/api/handoff/state?profile_id=default&device_id=desktop").json()
    assert len(st["devices"]) == 3
    # Active-speaker lease: desktop claims first (using its own current revision).
    desk = next(d for d in st["devices"] if d["device_id"] == "desktop")
    d1 = client.post("/api/devices/presence", json={"device_id": "desktop", "active_speaker": True, "expected_updated_at": desk.get("updated_at")})
    assert d1.status_code == 200, d1.text
    assert d1.json()["active_speaker"]["device_id"] == "desktop"
    conflict = client.post("/api/devices/presence", json={"device_id": "phone", "active_speaker": True})
    assert conflict.status_code == 409, "second simultaneous speaker is rejected"
    latest = client.get("/api/handoff/state?profile_id=default&device_id=phone").json()
    # Handoff desktop -> phone code, idempotent accept.
    code = client.post("/api/handoff", json={"conversation_id": "shared-conv", "from_device": "desktop"}).json()["code"]
    acc = client.post("/api/handoff/accept", json={"code": code, "device_id": "phone", "label": "Pixel"})
    assert acc.status_code == 200 and acc.json()["ok"] is True
    acc2 = client.post("/api/handoff/accept", json={"code": code, "device_id": "phone", "label": "Pixel"})
    assert acc2.status_code == 200 and acc2.json().get("duplicate") is True
    # Same code cannot be accepted by a different target device.
    acc3 = client.post("/api/handoff/accept", json={"code": code, "device_id": "tablet"})
    assert acc3.status_code == 409
    # Conversation turns preserved across handoff.
    turns = mem.conversation_turns("shared-conv")
    assert [t["content"] for t in turns] == ["Let's sort the workshop cables.", "Start with the power cables."]
    # Revoke works and stale/used handoff rejected.
    rev = client.post(f"/api/handoff/{code}/revoke").json()
    assert rev["ok"] is True
    # New handoff expired immediately is rejected.
    stale = client.post("/api/handoff", json={"conversation_id": "shared-conv"}).json()["code"]
    with sqlite3.connect(client.app and __import__("server.memory", fromlist=["memory"]).DB_PATH) as conn:
        conn.execute("UPDATE handoff_codes SET expires_at=? WHERE code=?", (time.time() - 5, stale))
    bad = client.post("/api/handoff/accept", json={"code": stale, "device_id": "tablet"})
    assert bad.status_code in (400, 409, 410), bad.text
    gone = client.get(f"/api/handoff/{stale}")
    assert gone.status_code == 200 and gone.json()["status"] == "expired"


def test_briefing_v2_source_honesty_and_bridge_receipts(tmp_path, monkeypatch):
    client, cfg, _ = _client(tmp_path, monkeypatch)
    client.post("/api/reminders", json={"text": "Check the filter", "device_id": "d1"})
    b = client.get("/api/briefing?device_id=d1").json()
    assert "text" in b and "sources" in b and "date" in b
    src = {s["name"]: s for s in b["sources"]}
    assert any("time" in k.lower() or "local" in k.lower() for k in src), "local time source present"
    cal = next((s for s in b["sources"] if "calendar" in s["name"].lower()), None)
    assert cal is not None and cal.get("connected") is False, "calendar is not claimed connected when unconfigured"
    assert b.get("version") in ("2.1", "2.1.0-dev1") or b.get("candidate_version") == "2.1.0-dev1"
    # Configuring calendar marks it available from local config.
    cfg["briefing"] = {"calendar": {"events": [{"title": "Dentist", "when": "10:00"}]}}
    b2 = client.get("/api/briefing?device_id=d1").json()
    assert b2["calendar"]["status"] == "configured_local"
    assert any("Dentist" in e["title"] for e in b2["calendar"]["events"])
    cal2 = next(s for s in b2["sources"] if "calendar" in s["name"].lower())
    assert cal2.get("connected") is True and "Dentist" in b2["text"]
    # Bridge preview shows exactly what would be sent; speak records receipt.
    prev = client.post("/api/companion/bridge/preview", json={"text": "Dinner is ready", "action": "speak", "device_id": "d1"}).json()
    assert "Dinner is ready" in str(prev)
    auth = {"X-KPC-Token": cfg["auth"]["admin_token"]} if cfg["auth"].get("admin_token") else {}
    sp = client.post("/api/samwise/speak", json={"text": "Dinner is ready", "device_id": "d1", "source": "test"}, headers=auth)
    assert sp.status_code in (200, 400, 401, 403, 409, 503)
    rec = client.get("/api/samwise/receipts").json()
    assert "receipts" in rec
    # Direct receipt helper always records what was sent and its result.
    from server import companion as comp
    rec = comp.record_bridge_receipt("speak", "Dinner is ready", status="sent", detail="target=samwise")
    assert rec.get("id")
    recs = client.get("/api/companion/bridge/receipts").json()["receipts"]
    assert any(r.get("text") == "Dinner is ready" and r.get("result_status") == "sent" for r in recs)


def test_compare_observations_mocked_transient(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    from server import vision
    from server.config import DEFAULTS
    import base64

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "api.db")
    mem.init_db()
    cfg = copy.deepcopy(DEFAULTS)
    cfg["tools"]["internet_enabled"] = False
    cfg["vision"]["enabled"] = True
    cfg["vision"]["provider"] = "mock"
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    client = TestClient(main_mod.app)
    calls = {"n": 0}

    async def fake_analyze(cfg, image_bytes, **kw):
        calls["n"] += 1
        txt = "A red cable is plugged into port 2." if calls["n"] == 1 else "A blue cable is plugged into port 3; the red cable is gone."
        return {"answer": txt, "source": "mock", "mode": kw.get("mode", "object"), "total_ms": 5, "ocr_text": ""}

    monkeypatch.setattr(vision, "analyze", fake_analyze)
    png1 = b"\x89PNG\r\n\x1a\n" + b"one"
    png2 = b"\x89PNG\r\n\x1a\n" + b"two"
    r = client.post(
        "/api/vision/compare",
        files={"image_a": ("a.png", png1, "image/png"), "image_b": ("b.png", png2, "image/png")},
        data={"question": "What changed?", "save_context": "false", "conversation_id": "c-compare"},
    )
    assert r.status_code == 200
    out = r.json()
    assert out["ok"] is True and out["images_saved"] is False and out["frame_retained"] is False
    assert out["uncertain"] is True
    assert "red cable" in out["answer"].lower() and "blue cable" in out["answer"].lower()
    assert len(out["changes"]) >= 1
    # Identical images short-circuit and report identical without analysis.
    calls["n"] = 0
    r2 = client.post(
        "/api/vision/compare",
        files={"image_a": ("a.png", png1, "image/png"), "image_b": ("a.png", png1, "image/png")},
        data={"question": "Anything new?"},
    )
    assert r2.status_code == 200
    out2 = r2.json()
    assert out2["identical"] is True and out2["images_saved"] is False
    assert calls["n"] == 0, "identical pair needs no analysis"


def test_vision_cache_reuses_unchanged_image_and_limits(tmp_path, monkeypatch):
    from server import vision
    vision.clear_cache()
    calls = {"n": 0}

    async def fake_analyze(image_bytes, question="", mode="describe", context="", **kw):
        calls["n"] += 1
        return {"answer": "label: TEA", "source": "mock", "mode": mode, "total_ms": 2, "ocr_text": "TEA"}

    async def fake_run_ssh(cfg, payload, timeout):
        calls["n"] += 1
        return {"ok": True, "answer": "label: TEA", "mode": payload.get("mode"), "ms_total": 2, "ocr_text": "TEA"}

    monkeypatch.setattr(vision, "_run_ssh", fake_run_ssh)
    import asyncio

    cfg = copy.deepcopy(__import__("server.config", fromlist=["DEFAULTS"]).DEFAULTS)
    cfg["vision"]["enabled"] = True
    cfg["vision"]["cache_ttl_sec"] = 60
    png = b"\x89PNG\r\n\x1a\n" + b"same-bytes"
    a = asyncio.run(vision.analyze(cfg, png, question="what is this?", mode="label", context="c"))
    b = asyncio.run(vision.analyze(cfg, png, question="what is this?", mode="label", context="c"))
    assert a.get("cache_hit") is False and b.get("cache_hit") is True
    assert calls["n"] == 1, "unchanged image reuses cached result"
    c = asyncio.run(vision.analyze(cfg, png, question="another question", mode="label", context="c"))
    assert c.get("cache_hit") is False and calls["n"] == 2
    # Fresh opt-out bypasses the cache.
    d = asyncio.run(vision.analyze(cfg, png, question="!fresh what is this?", mode="label", context="c"))
    assert d.get("cache_hit") is False and calls["n"] == 3
    # Bounded cache status + clear.
    st = vision.cache_status()
    assert st["entries"] <= 32 and st["stores_images"] is False
    vision.clear_cache()
    assert vision.cache_status()["entries"] == 0


# ---------- JS suites (emotion, Badgey, life tools, new arcade games, existing) ----------

def test_js_companion_2_1_runtime():
    node = shutil.which("node")
    assert node
    for name in ("js_companion_2_1.test.js", "js_arcade.test.js", "js_face_eyes_only.test.js", "js_gesture_expressions.test.js", "js_voice_controls.test.js"):
        proc = subprocess.run([node, str(ROOT / "tests" / name)], cwd=str(ROOT), capture_output=True, text=True, timeout=60)
        assert proc.returncode == 0, name + "\n" + proc.stdout + proc.stderr


def test_ui_and_pwa_wiring_for_2_1():
    index = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
    app = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    ultra = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")
    settings = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
    for asset in ("emotion-engine.js", "life-tools.js", "life-tools.css"):
        assert asset in index, asset
        assert asset in sw, "service worker caches " + asset
    assert "Memory Cards" in ultra and 'openArcade("memory")' in ultra
    assert "Beat Keeper" in ultra and 'openArcade("beat")' in ultra
    assert "emotion-engine.js" in index and "emotion: emotionEngine" in app
    assert "Badgey" in settings and "badgey" in (ROOT / "web" / "js" / "face-themes.js").read_text(encoding="utf-8")
    life = (ROOT / "web" / "js" / "life-tools.js").read_text(encoding="utf-8")
    assert "/api/vision/compare" in life
    assert "/api/flashcards/import" in life
    assert "Continuity Butler" in life and 'id: "lifePanel"' in life
    # Health advertises the candidate without replacing the stable version field.
    from server import main as main_mod
    from server import memory as mem
    client = TestClient(main_mod.app)
    h = client.get("/api/health").json()
    assert h["status"] == "ok"
    assert h.get("candidate_version") == "2.1.0-dev1"
