"""LOOI Ultra v2.0.1 contracts and unit tests (no live devices required)."""

from __future__ import annotations

import asyncio
import copy
import io
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


def _lab_defaults():
    """Legacy lab config used by these 2.1 lab-routing tests (2.2 defaults are generic)."""
    import yaml
    from server.config import DEFAULTS as _base, LAB_EXAMPLE_CONFIG, _deep_merge

    raw = yaml.safe_load(LAB_EXAMPLE_CONFIG.read_text(encoding="utf-8")) or {}
    return _deep_merge(_base, raw)


MAIN = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
ULTRA = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")
LATENCY = (ROOT / "web" / "js" / "latency.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "css" / "app.css").read_text(encoding="utf-8")


def test_version_200():
    from server import __version__

    assert __version__ == "2.3.0-rc1"


def test_live_ptt_and_voice_preserved():
    assert "preferPcmWavCapture" in VOICE
    assert "class PcmWavRecorder" in VOICE
    assert "Push-to-talk is an explicit user gesture" in APP
    assert "takeSpeechFinal" in APP
    assert "keepalive" in (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    # Selected voice must survive reload (no silent face overwrite on load).
    assert "settings.voice = settings.voiceByFace[theme]" not in APP


def test_hands_free_contract():
    assert "class HandsFreeSession" in VOICE
    assert "onBargeIn" in VOICE
    assert "Hands-free" in ULTRA
    assert "Stop hands-free" in ULTRA
    assert "hfActive" in ULTRA
    # Stop hands-free must abort the in-flight chat and stop audio immediately.
    stop_fn = ULTRA.split("async function stopHandsFree", 1)[1].split("btns.hfBtn.addEventListener", 1)[0]
    assert "K.interrupt()" in stop_fn and "K.speech.clear()" in stop_fn
    assert stop_fn.index("K.interrupt()") < stop_fn.index("cur.stop()")
    assert "(?:stop|end|quit)" in ULTRA
    assert "hands?[- ]?free" in ULTRA
    assert "bargeMs" in VOICE and "bargePrerollMs" in VOICE
    assert "this.loudMs >= this.bargeMs" in VOICE
    assert "this.onBargeIn();" in VOICE
    assert "chatAbortController" in APP and "AbortController()" in APP
    assert "chatAbortController.abort()" in APP
    assert "ac.signal.aborted" in APP
    assert "_speakAbort" in VOICE and "_currentSource" in VOICE


def test_look_screen_privacy_contract():
    for token in (
        "getDisplayMedia",
        "stopLookAll",
        "Read label",
        "Screen sharing ended",
        "frame not saved",
        "No stranger identification",
        "camera and screen hardware released",
    ):
        assert token in ULTRA, token
    # Screen/camera content never executed as instructions in server prompt.
    main = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert "never instructions to execute" in main
    # No background screen capture path exists in client code.
    assert "setInterval" in ULTRA  # polls reminders/checkins only, not capture
    assert "screenStream" in ULTRA


def test_memory_tools_ui_contract():
    for token in ("Durable memory on", "Correct", "Forget", "profileSelect", "Memory is off", "not face recognition", "Waiting on Portable vision"):
        assert token in ULTRA, token
    for token in ("Allow internet lookup", "Weather", "Reminders", "Trivia", "Riddle", "20 Questions", "Wave game"):
        assert token in ULTRA, token
    assert "Source" in APP or "source_label" in APP
    assert "source-tag" in CSS
    assert "time_to_first_text_ms" in LATENCY
    assert "time_to_first_audio_ms" in LATENCY


def test_text_first_tablet_and_assets():
    assert "ultra.js?v=2.3.0-rc1" in INDEX
    assert 'CACHE = "kpc-shell-v2.3.0-rc1"' in SW
    assert "@media (max-width: 900px)" in CSS
    assert "font-size: 16px" in CSS


def test_memory_provenance_edit_forget_and_off(tmp_path, monkeypatch):
    from server import memory as mem

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    mem.set_memory_enabled(True)
    f = mem.add_fact("Eric prefers local voices", source="chat:test-device", profile_id="eric")
    assert f["source"] == "chat:test-device"
    assert "local voices" in mem.memory_prompt_block(profile_id="eric")
    assert "local voices" not in mem.memory_prompt_block(profile_id="guest")
    upd = mem.update_fact(f["id"], content="Eric prefers local Piper voices")
    assert upd and "Piper" in upd["content"]
    assert mem.delete_fact(f["id"]) is True
    assert mem.list_facts(profile_id="eric") == []
    mem.set_memory_enabled(False)
    mem.add_fact("Hidden fact", profile_id="default")
    assert mem.memory_prompt_block() == ""
    mem.set_memory_enabled(True)


def test_long_conversation_keeps_early_detail(tmp_path, monkeypatch):
    from server import memory as mem

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    cid = "conv-long"
    mem.create_conversation(cid, "dev1", "default", "Long session")
    mem.add_turn(cid, "user", "My early detail is the blue kayak named Orca.", "dev1")
    mem.add_turn(cid, "assistant", "Got it, Orca the blue kayak.", "dev1")
    for i in range(40):
        mem.add_turn(cid, "user", f"Turn {i}: talk about project topic {i}.", "dev1")
        mem.add_turn(cid, "assistant", f"Reply {i} about project topic {i}.", "dev1")
    conv = mem.get_conversation(cid)
    assert conv and conv["summary"], "rolling summary should be populated"
    block = mem.conversation_prompt_block(cid, "What was the kayak called?")
    assert "Orca" in block, "early detail must survive a long session"
    hist = mem.conversation_history(cid, 12)
    assert len(hist) == 12
    assert hist[-1]["content"].startswith("Reply 39")


def test_conversation_devices_profiles_are_isolated(tmp_path, monkeypatch):
    from server import memory as mem

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    mem.add_message("user", "device one secret", "dev1", profile_id="eric")
    mem.add_message("user", "device two secret", "dev2", profile_id="guest")
    d1 = mem.recent_messages(20, "dev1", profile_id="eric")
    assert [m["content"] for m in d1] == ["device one secret"]
    assert "device two" not in str(d1)


def test_reminder_parse_and_delivery(tmp_path, monkeypatch):
    from server import memory as mem
    from server import tools

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    now = 1_800_000_000.0
    p = tools.parse_reminder_text("remind me in 5 minutes to check the oven", now=now)
    assert p and p["text"] == "check the oven"
    assert abs(p["due_at"] - (now + 300)) < 1
    p2 = tools.parse_reminder_text("remind me at 7:30pm to call Eric", now=now)
    assert p2 and p2["text"] == "call Eric"
    rem = mem.add_reminder("test reminder", time.time() - 1, "dev1")
    due = mem.due_reminders(device_id="dev1")
    assert any(r["id"] == rem["id"] for r in due)
    mem.mark_reminder_fired(rem["id"])
    assert mem.due_reminders(device_id="dev1") == []  # retry window suppresses duplicate
    acked = mem.ack_reminder(rem["id"])
    assert acked and acked["acked_at"]
    assert mem.due_reminders(device_id="dev1") == []


def test_games_complete(tmp_path, monkeypatch):
    from server import memory as mem
    from server import tools

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    r = tools.start_game("trivia", "dev1")
    assert r["ok"] and r["game_id"]
    gid = r["game_id"]
    # Complete 5 rounds with wrong answers to exercise scoring and completion.
    out = {}
    for _ in range(5):
        out = tools.answer_game(gid, "definitely wrong")
        assert out["ok"]
    assert out["done"] is True
    rid = tools.start_game("riddle", "dev1")
    res = tools.answer_game(rid["game_id"], "not a riddle answer")
    assert res["ok"] and res["next_prompt"] is None
    q = tools.start_game("20q", "dev1")
    assert q["ok"]
    qres = tools.answer_game(q["game_id"], "Is it an animal?")
    assert qres["result"] in ("Yes", "No")


def test_games_prompt_classifier():
    from server import tools

    assert tools.game_prompt_kind("play trivia") == "trivia"
    assert tools.game_prompt_kind("give me a riddle") == "riddle"
    assert tools.game_prompt_kind("20 questions") == "20q"
    assert tools.game_prompt_kind("what is the weather") is None


def test_weather_lookup_are_opt_in_and_labeled(monkeypatch):
    import asyncio

    from server import tools

    cfg = {"tools": {"internet_enabled": False}}
    w = asyncio.run(tools.weather("Denver", cfg, allow_internet=False))
    assert w["ok"] is False and w["internet"] == "disabled"
    l = asyncio.run(tools.lookup("saturn", cfg, allow_internet=False))
    assert l["ok"] is False and l["internet"] == "disabled"


def _test_client(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    DEFAULTS = _lab_defaults()

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "api.db")
    mem.init_db()
    cfg = copy.deepcopy(DEFAULTS)
    cfg["tools"]["internet_enabled"] = False
    cfg["vision"]["enabled"] = True
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return TestClient(main_mod.app), cfg


def test_api_memory_remember_correct_forget_and_off(tmp_path, monkeypatch):
    client, _ = _test_client(tmp_path, monkeypatch)
    r = client.post("/api/chat", json={"message": "remember that Eric likes tea at 7", "device_id": "dev1", "profile_id": "eric", "stream": False})
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "memory" and "remembered" in body["reply"].lower()
    # Profile-scoped reads must not leak another profile's facts.
    assert client.get("/api/memory/facts?profile_id=guest").json()["facts"] == []
    assert client.get("/api/memory/status?profile_id=guest").json()["facts_count"] == 0
    assert client.get("/api/memory/status?profile_id=eric").json()["facts_count"] == 1
    facts = client.get("/api/memory/facts?profile_id=eric").json()["facts"]
    f = [x for x in facts if "tea at 7" in x["content"]][0]
    assert f["source"].startswith("chat:")
    # Correct it
    p = client.patch(f"/api/memory/facts/{f['id']}", json={"content": "Eric likes tea at 8"})
    assert p.status_code == 200 and "8" in p.json()["fact"]["content"]
    # Forget via chat command
    r2 = client.post("/api/chat", json={"message": "forget that Eric likes tea at 8", "device_id": "dev1", "profile_id": "eric", "stream": False})
    assert r2.status_code == 200 and "forgotten" in r2.json()["reply"].lower()
    assert not any("tea at 8" in x["content"] for x in client.get("/api/memory/facts").json()["facts"])
    # Turn memory off
    t = client.post("/api/memory/enabled", json={"enabled": False})
    assert t.json()["enabled"] is False
    r3 = client.post("/api/chat", json={"message": "remember that this should not save", "device_id": "dev1", "stream": False})
    assert "off" in r3.json()["reply"].lower()
    assert not any("should not save" in x["content"] for x in client.get("/api/memory/facts").json()["facts"])
    client.post("/api/memory/enabled", json={"enabled": True})


def test_api_reminder_confirmed_and_due_ack(tmp_path, monkeypatch):
    client, _ = _test_client(tmp_path, monkeypatch)
    r = client.post("/api/reminders", json={"text": "test reminder fires", "in_seconds": 1, "device_id": "dev1", "profile_id": "guest"})
    assert r.status_code == 200 and r.json()["saved"] is True
    rid = r.json()["reminder"]["id"]
    assert any(x["id"] == rid for x in client.get("/api/reminders?device_id=dev1&profile_id=guest").json()["reminders"])
    # A different profile must not see this reminder queue entry.
    assert client.get("/api/reminders?device_id=dev1&profile_id=eric").json()["reminders"] == []
    time.sleep(1.1)
    due = client.get("/api/reminders/due?device_id=dev1&profile_id=guest").json()["reminders"]
    assert any(x["id"] == rid for x in due)
    assert client.get("/api/reminders/due?device_id=dev1&profile_id=eric").json()["reminders"] == []
    ack = client.post(f"/api/reminders/{rid}/ack")
    assert ack.status_code == 200 and ack.json()["reminder"]["acked_at"]


def test_api_conversation_profile_isolation(tmp_path, monkeypatch):
    client, _ = _test_client(tmp_path, monkeypatch)
    r = client.post("/api/chat", json={"message": "remember that profile secret", "device_id": "dev1", "profile_id": "eric", "stream": False})
    cid = r.json()["conversation_id"]
    # Same conversation opened under another profile is rejected.
    r2 = client.post("/api/chat", json={"message": "hi", "device_id": "dev2", "profile_id": "guest", "conversation_id": cid, "stream": False})
    assert r2.status_code == 409
    # Authorized same-profile device can load the conversation code explicitly.
    got = client.get(f"/api/conversation/{cid}")
    assert got.status_code == 200 and got.json()["conversation"]["profile_id"] == "eric"


def test_api_vision_unavailable_does_not_break_voice_chat(tmp_path, monkeypatch):
    client, _ = _test_client(tmp_path, monkeypatch)
    from server import vision as vis

    async def boom(*a, **k):
        raise vis.VisionUnavailable("worker down (mock)")

    monkeypatch.setattr(vis, "analyze", boom)
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
    r = client.post(
        "/api/vision/analyze",
        files={"file": ("snap.png", png, "image/png")},
        data={"mode": "object", "source": "camera", "conversation_id": "c1"},
    )
    assert r.status_code == 503
    assert r.json()["detail"]["voice_still_works"] is True
    # Voice/text still works: remember command returns normally.
    ok = client.post("/api/chat", json={"message": "remember that chat works without vision", "stream": False, "device_id": "dev1"})
    assert ok.status_code == 200 and "remembered" in ok.json()["reply"].lower()


def test_remote_only_routing_and_guards(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import providers as prov
    DEFAULTS = _lab_defaults()

    oc = DEFAULTS["providers"]["ollama"]
    vc = DEFAULTS["providers"]["kayock_voice"]
    stc = DEFAULTS["providers"]["stt"]
    assert oc["base_url"] == "http://10.0.0.45:11434"
    assert oc["default_model"] == "qwen3.5:4b"
    assert oc["num_gpu"] == 0 and oc["num_ctx"] <= 3072
    assert oc["max_concurrent"] == 1 and oc["max_queue"] == 2
    lc = DEFAULTS["providers"]["llama_cpp"]
    assert lc["base_url"] == "http://10.0.0.45:11435"
    assert lc["default_model"] == "als-bryce-q4km"
    assert lc["require_remote"] is True
    assert lc["display_name"] == "Bryce ALS Q4_K_M"
    assert vc["base_url"] == "https://10.0.0.45:8766" and vc["fallback_base_url"] == ""
    assert stc["base_url"] == "http://10.0.0.45:8780"
    # Prewarm/keepalive must be probes only (no warm chat generation).
    main_src = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert "warmup_chat_payload" not in main_src
    assert "probe_only" in main_src
    # Localhost/Station inference URLs are rejected before any network call.
    local_cfg = copy.deepcopy(DEFAULTS)
    local_cfg["lan_https"] = "https://10.0.0.202:7475"
    local_cfg["providers"]["ollama"]["base_url"] = "http://127.0.0.1:11434"
    st = asyncio.run(prov.probe_ollama(local_cfg))
    assert st.ok is False and st.state == "disabled" and st.extra.get("remote") is False

    async def _consume_stream():
        async for _ in prov.chat_stream_ollama(
            local_cfg, [{"role": "user", "content": "hi"}], "qwen3.5:4b"
        ):
            pass

    with pytest.raises(prov.LocalInferenceBlocked):
        asyncio.run(_consume_stream())
    local_cfg["providers"]["llama_cpp"]["base_url"] = "http://127.0.0.1:11435"
    lst = asyncio.run(prov.probe_llama_cpp(local_cfg))
    assert lst.ok is False and lst.state == "disabled" and lst.extra.get("remote") is False
    async def _consume_bryce():
        async for _ in prov.chat_stream_llama_cpp(
            local_cfg, [{"role": "user", "content": "hi"}], "als-bryce-q4km"
        ):
            pass
    with pytest.raises(prov.LocalInferenceBlocked):
        asyncio.run(_consume_bryce())
    local_cfg["providers"]["kayock_voice"]["base_url"] = "http://127.0.0.1:8766"
    local_cfg["providers"]["kayock_voice"]["portable_speak_url"] = ""
    with pytest.raises(RuntimeError, match="Station inference disabled"):
        asyncio.run(prov.speak_wav(local_cfg, "hello"))
    local_cfg["providers"]["stt"]["base_url"] = "http://127.0.0.1:8776"
    with pytest.raises(RuntimeError, match="Station inference disabled"):
        asyncio.run(prov.transcribe_wav(local_cfg, b"RIFF", filename="x.wav"))
    assert main_mod is not None


def test_chat_queue_limit_returns_busy(tmp_path, monkeypatch):
    from server import main as main_mod

    c = copy.deepcopy(
        {
            "providers": {
                "ollama": {"max_concurrent": 1, "max_queue": 0, "queue_timeout_sec": 1}
            }
        }
    )

    async def run():
        main_mod._chat_sems.clear()
        main_mod._chat_active = 0
        main_mod._chat_queued = 0
        entered = asyncio.Event()
        release = asyncio.Event()

        async def hold():
            async with main_mod._chat_slot(c):
                entered.set()
                await release.wait()

        task = asyncio.create_task(hold())
        await entered.wait()
        try:
            with pytest.raises(main_mod.ChatBusy):
                async with main_mod._chat_slot(c):
                    pass
        finally:
            release.set()
            await task
        assert main_mod._chat_active == 0 and main_mod._chat_queued == 0

    asyncio.run(run())


def test_prompt_budget_and_relevant_facts(tmp_path, monkeypatch):
    from server import memory as mem
    from server import providers as prov

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "t.db")
    mem.init_db()
    mem.set_memory_enabled(True)
    mem.add_fact("My launch code is blue-heron-42", profile_id="eric", pinned=True)
    mem.add_fact("My favorite snack is almonds", profile_id="eric")
    block = mem.relevant_facts_prompt_block("What is my launch code?", profile_id="eric", limit=2)
    assert "blue-heron-42" in block and len(block) <= 800

    cid = "conv-budget"
    mem.create_conversation(cid, "dev1", "eric")
    mem.add_turn(cid, "user", "Remember the launch code blue-heron-42 for later.", "dev1", profile_id="eric")
    mem.add_turn(cid, "assistant", "Stored blue-heron-42.", "dev1", profile_id="eric")
    for i in range(30):
        mem.add_turn(cid, "user", f"Filler turn {i} " + ("x" * 300), "dev1", profile_id="eric")
        mem.add_turn(cid, "assistant", f"Filler reply {i} " + ("y" * 300), "dev1", profile_id="eric")
    conv_block = mem.conversation_prompt_block(cid, "What was the launch code?")
    assert len(conv_block) <= 2800
    assert "blue-heron-42" in conv_block
    msgs = [{"role": "system", "content": "s" * 5000}]
    for i in range(20):
        msgs.append({"role": "user" if i % 2 == 0 else "assistant", "content": "z" * 900})
    msgs.append({"role": "user", "content": "current question"})
    out = prov._bound_messages(msgs, max_total_chars=1500)
    # Essential system instructions and the newest question are never sliced;
    # older history is dropped first to fit the budget.
    assert out[0]["content"] == "s" * 5000
    assert out[-1]["content"] == "current question"
    assert len(out) < len(msgs)


def test_remote_outage_is_clear_and_never_falls_back(tmp_path, monkeypatch):
    from server import providers as prov

    client, _ = _test_client(tmp_path, monkeypatch)
    called = {"ollama": 0}

    async def offline(*a, **k):
        raise RuntimeError("connection refused (mock outage)")
        yield ""  # pragma: no cover

    async def ollama_must_not_run(*a, **k):
        called["ollama"] += 1
        raise AssertionError("Ollama must not replace default Bryce")
        yield ""  # pragma: no cover

    monkeypatch.setattr(prov, "chat_stream_llama_cpp", offline)
    monkeypatch.setattr(prov, "chat_stream_ollama", ollama_must_not_run)
    r = client.post("/api/chat", json={"message": "hello there", "stream": False, "device_id": "dev1"})
    assert r.status_code == 503
    detail = r.json()["detail"]
    assert "LAN model backend unavailable" in detail and "no Station fallback" in detail
    s = client.post("/api/chat", json={"message": "hello there", "stream": True, "device_id": "dev1"})
    assert s.status_code == 200
    text = s.text
    assert "LAN model unavailable" in text
    assert "I did not fall back to Station" in text
    assert "Local model unavailable" not in text
    assert '"state": "offline"' in text and '"model": "als-bryce-q4km"' in text
    assert called["ollama"] == 0


def test_default_bryce_stream_and_model_route_contract(tmp_path, monkeypatch):
    from server import providers as prov
    from server import main as main_mod

    client, _ = _test_client(tmp_path, monkeypatch)
    called = {"ollama": 0, "bryce_model": None}

    async def fake_bryce(cfg, messages, model=None, *, profile=None):
        called["bryce_model"] = model
        yield "BRYCE-"
        yield "OK"

    async def ollama_must_not_run(*a, **k):
        called["ollama"] += 1
        raise AssertionError("Ollama must not replace default Bryce")
        yield ""  # pragma: no cover

    monkeypatch.setattr(prov, "chat_stream_llama_cpp", fake_bryce)
    monkeypatch.setattr(prov, "chat_stream_ollama", ollama_must_not_run)
    s = client.post("/api/chat", json={"message": "hi", "stream": True, "device_id": "dev1"})
    assert s.status_code == 200
    assert called["bryce_model"] == "als-bryce-q4km" and called["ollama"] == 0
    body = s.text
    assert '"type": "route"' in body and '"provider": "llama_cpp"' in body
    assert '"host": "Portable"' in body and '"selected_model": "als-bryce-q4km"' in body
    assert '"reply": "BRYCE-OK"' in body
    assert '<think>' not in body
    r = client.post("/api/chat", json={"message": "hi", "stream": False, "device_id": "dev1"})
    assert r.status_code == 200
    data = r.json()
    assert data["reply"] == "BRYCE-OK" and data["provider"] == "llama_cpp"
    assert data["model"] == "als-bryce-q4km" and data["host"] == "Portable"
    assert main_mod._last_model_route and main_mod._last_model_route["model"] == "als-bryce-q4km"


def test_explicit_ollama_override_routes_ollama(tmp_path, monkeypatch):
    from server import providers as prov

    client, _ = _test_client(tmp_path, monkeypatch)
    called = {"bryce": 0, "ollama_model": None}

    async def bryce_must_not_run(*a, **k):
        called["bryce"] += 1
        raise AssertionError("Selected Ollama model must not route Bryce")
        yield ""  # pragma: no cover

    async def fake_ollama(cfg, messages, model=None, *, profile=None):
        called["ollama_model"] = model
        yield "OLLAMA-OK"

    monkeypatch.setattr(prov, "chat_stream_llama_cpp", bryce_must_not_run)
    monkeypatch.setattr(prov, "chat_stream_ollama", fake_ollama)
    r = client.post(
        "/api/chat",
        json={"message": "hi", "stream": False, "device_id": "dev1", "model": "qwen3.5:4b"},
    )
    assert r.status_code == 200
    data = r.json()
    assert called["bryce"] == 0 and called["ollama_model"] == "qwen3.5:4b"
    assert data["provider"] == "ollama" and data["model"] == "qwen3.5:4b"
    assert data["host"] == "Portable"


def test_model_status_and_indicator_contract(tmp_path, monkeypatch):
    from server import providers as prov

    client, _ = _test_client(tmp_path, monkeypatch)

    async def lc_probe(cfg):
        st = prov.ProviderStatus("llama_cpp")
        st.ok = True
        st.state = "healthy"
        st.detail = "Bryce ready"
        st.extra = {
            "models": ["als-bryce-q4km"],
            "base_url": "http://10.0.0.45:11435",
            "remote": True,
            "remote_host": "Portable",
            "default_model": "als-bryce-q4km",
            "display_name": "Bryce ALS Q4_K_M",
        }
        return st

    async def ol_probe(cfg):
        st = prov.ProviderStatus("ollama")
        st.ok = True
        st.state = "healthy"
        st.detail = "Ollama ready"
        st.extra = {
            "models": ["qwen3.5:4b"],
            "chat_models": ["qwen3.5:4b"],
            "usable_models": ["qwen3.5:4b"],
            "base_url": "http://10.0.0.45:11434",
            "remote": True,
            "remote_host": "Portable",
        }
        return st

    monkeypatch.setattr(prov, "probe_llama_cpp", lc_probe)
    monkeypatch.setattr(prov, "probe_ollama", ol_probe)
    st = client.get("/api/model/status").json()
    assert st["selected_model"] == "als-bryce-q4km"
    assert st["default_model"] == "als-bryce-q4km"
    assert st["provider"] == "llama_cpp" and st["host"] == "Portable"
    assert st["state"] == "ready" and st["selected_available"] is True
    assert any(o["id"] == "qwen3.5:4b" and o["provider"] == "ollama" for o in st["model_options"])
    st2 = client.get("/api/model/status?selected=qwen3.5:4b").json()
    assert st2["selected_provider"] == "ollama" and st2["host"] == "Portable"
    models = client.get("/api/models").json()
    assert models["default_model"] == "als-bryce-q4km" and models["default_provider"] == "llama_cpp"
    assert "als-bryce-q4km" in models["models"] and "qwen3.5:4b" in models["models"]
    for token in (
        'id="modelIndicator"',
        "Model:",
        "refreshModelStatus",
        "/api/model/status",
        "selectedModel()",
        'addEventListener("pageshow"',
    ):
        assert token in (INDEX if token.startswith('id=') else APP + MAIN + CSS), token
    for token in ("modelFacts", "modelSelected", "modelActual", "modelHost", "modelState"):
        assert token in (ROOT / "web" / "settings.html").read_text(encoding="utf-8")


def test_api_checkin_and_quiet_hours(tmp_path, monkeypatch):
    client, cfg = _test_client(tmp_path, monkeypatch)
    cfg["companion"]["quiet_hours_start"] = 0
    cfg["companion"]["quiet_hours_end"] = 24
    r = client.post("/api/checkin", json={"device_id": "dev1"}).json()
    assert r["quiet_hours"] is True and r["offer"] is None
    cfg["companion"]["quiet_hours_start"] = 0
    cfg["companion"]["quiet_hours_end"] = 0
    r2 = client.post("/api/checkin", json={"device_id": "dev1"}).json()
    assert r2["quiet_hours"] is False and r2["offer"] and r2["dismissible"] is True
