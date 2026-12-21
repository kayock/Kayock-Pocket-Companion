"""Pocket Samwise Bridge milestone tests (no live Windows Bridge or devices)."""

from __future__ import annotations

import asyncio
import copy as _copy
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from server import main as main_mod
from server import config as config_mod
from server import samwise

ROOT = Path(__file__).resolve().parents[1]
INTEG = ROOT / "integrations" / "samwise_bridge"
STAGING = Path.home() / "kayock-cline-station-lab" / "samwise-mcp-bridge-v0.4.2-staging"
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
SAMWISE_JS = (ROOT / "web" / "js" / "samwise.js").read_text(encoding="utf-8")
APP_JS = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
MAIN = (ROOT / "server" / "main.py").read_text(encoding="utf-8")


@pytest.fixture(autouse=True)
def _fresh_state(monkeypatch):
    monkeypatch.setattr(samwise, "state", samwise.SamwiseBridgeState())
    base = {
        "auth": {"admin_token": "", "require_token_for_chat": False},
        "samwise_bridge": {
            "token": "",
            "token_env": "KPC_SAMWISE_BRIDGE_TOKEN",
            "tab_ttl_seconds": 12.0,
            "max_text_chars": 2000,
        },
    }
    monkeypatch.setattr(main_mod, "cfg", lambda: base)
    monkeypatch.delenv("KPC_SAMWISE_BRIDGE_TOKEN", raising=False)
    yield


client = TestClient(main_mod.app)
BRIDGE = {"Authorization": "Bearer bridge-secret"}


def _enable_bridge(monkeypatch, token="bridge-secret"):
    monkeypatch.setenv("KPC_SAMWISE_BRIDGE_TOKEN", token)


def _pair(audio_ready=True):
    r = client.post(
        "/api/samwise/pair",
        json={"label": "Test tab", "audio_ready": audio_ready, "audio_state": "running" if audio_ready else "suspended"},
    )
    assert r.status_code == 200, r.text
    return r.json()


def test_browser_ui_contract():
    assert "Enable Samwise" in INDEX
    assert "Disconnect Samwise" in INDEX
    assert "/js/samwise.js" in INDEX
    assert "speakSamwise" in VOICE and "cancelSamwise" in VOICE and "unlockAudio" in VOICE
    assert "request_id" in VOICE and "noFallback" in VOICE
    assert "pagehide" in SAMWISE_JS
    for forbidden in ("getUserMedia", "mediaDevices", "getDisplayMedia", "SpeechRecognition"):
        assert forbidden not in SAMWISE_JS, forbidden
    # Stop is targeted: no clear() in cancelSamwise body.
    cancel_body = VOICE.split("cancelSamwise(requestId)", 1)[1].split("async _pump()", 1)[0]
    assert "this.clear()" not in cancel_body
    assert "this._speakAbort.abort()" in cancel_body
    # Server keeps its existing listener and adds only the Samwise routes.
    assert "/api/samwise/status" in MAIN and "/api/samwise/speak" in MAIN and "/api/samwise/stop" in MAIN
    assert "/api/samwise/transcript" in MAIN
    assert 'host == "0.0.0.0"' in MAIN or "DEFAULT_HOST" in MAIN or "host" in MAIN
    # Talk to Samwise: explicit hold UI, review, send/cancel, text-only inbox.
    assert "Talk to Samwise" in INDEX and "samwiseTalkBtn" in INDEX
    assert "samwiseTalkReview" in INDEX and "Send to Samwise" in INDEX
    assert "Cancel" in INDEX
    assert "/api/samwise/transcript" in SAMWISE_JS
    assert "client_message_id" in SAMWISE_JS and "pointerdown" in SAMWISE_JS
    assert "pointerup" in SAMWISE_JS and "pointercancel" in SAMWISE_JS
    assert "FormData" not in SAMWISE_JS and "/api/chat" not in SAMWISE_JS
    assert "startSamwiseTalk" in APP_JS and "stopSamwiseTalk" in APP_JS and "cancelSamwiseTalk" in APP_JS
    assert "freeMicForCapture({ keepAudio: true })" in APP_JS
    assert "freeMic(opts)" in VOICE and "clear(opts)" in VOICE
    # The Samwise talk final is intercepted before any Pocket chat handoff.
    local_final = APP_JS.split("localStt = new KPCVoice.LocalSttCapture", 1)[1]
    assert local_final.index("if (samwiseTalkHandler)") < local_final.index("wakeGate.handleFinal")


def test_bridge_auth_fails_closed_and_rejects_bad_token(monkeypatch):
    # No token configured -> fail closed for bridge controls.
    assert client.get("/api/samwise/status").status_code == 503
    assert client.post("/api/samwise/speak", json={"tab_id": "x", "text": "hi", "request_id": "r1"}).status_code == 503
    _enable_bridge(monkeypatch)
    assert client.get("/api/samwise/status").status_code == 401
    bad = client.get("/api/samwise/status", headers={"Authorization": "Bearer wrong"})
    assert bad.status_code == 401
    ok = client.get("/api/samwise/status", headers=BRIDGE)
    assert ok.status_code == 200
    assert ok.json()["tabs"] == []
    assert ok.json()["state"] == "unavailable"
    # Public config must not expose the token.
    real_cfg = _copy.deepcopy(config_mod.DEFAULTS)
    real_cfg.setdefault("auth", {})["admin_token"] = ""
    real_cfg.setdefault("samwise_bridge", {})["token"] = os.environ["KPC_SAMWISE_BRIDGE_TOKEN"]
    monkeypatch.setattr(main_mod, "cfg", lambda: real_cfg)
    r = client.get("/api/config")
    assert r.status_code == 200
    assert "bridge-secret" not in r.text


def test_pair_status_blocked_ready_and_explicit_unpaired(monkeypatch):
    _enable_bridge(monkeypatch)
    r = client.post("/api/samwise/pair", json={"label": "Blocked tab", "audio_ready": False, "audio_state": "suspended"})
    assert r.status_code == 200
    tab = r.json()
    st = client.get("/api/samwise/status", headers=BRIDGE).json()
    assert st["tab_count"] == 1
    assert st["selected"]["tab_id"] == tab["tab_id"]
    assert st["selected"]["state"] == "blocked"
    assert st["selected"]["audio_permission"] == "blocked"
    # Blocked tab refuses Speak, including during approval-approved attempt.
    sp = client.post(
        "/api/samwise/speak",
        headers=BRIDGE,
        json={"tab_id": tab["tab_id"], "text": "Hello from Samwise.", "request_id": "req-blocked"},
    )
    assert sp.status_code == 409
    assert sp.json()["detail"]["error"] == "tab_blocked"
    # Audio unlocked -> poll reports ready; Speak can now queue.
    poll = client.post(
        "/api/samwise/poll",
        json={"tab_id": tab["tab_id"], "tab_token": tab["tab_token"], "audio_ready": True, "audio_state": "running"},
    )
    assert poll.status_code == 200
    assert poll.json()["state"] == "ready"
    sp = client.post(
        "/api/samwise/speak",
        headers=BRIDGE,
        json={"tab_id": tab["tab_id"], "text": "Hello from Samwise.", "request_id": "req-ready"},
    )
    assert sp.status_code == 200
    assert sp.json()["duplicate"] is False
    # Wrong tab token cannot poll or receive commands.
    bad_poll = client.post("/api/samwise/poll", json={"tab_id": tab["tab_id"], "tab_token": "wrong"})
    assert bad_poll.status_code == 404
    # Unpaired tab cannot receive Speak or Stop.
    assert client.post(
        "/api/samwise/speak", headers=BRIDGE, json={"tab_id": "pt_missing", "text": "hi", "request_id": "req-missing"}
    ).status_code == 404
    assert client.post("/api/samwise/stop", headers=BRIDGE, json={"tab_id": "pt_missing"}).status_code == 404


def test_speak_idempotency_playback_events_and_stop(monkeypatch):
    _enable_bridge(monkeypatch)
    tab = _pair()
    tab_id, token = tab["tab_id"], tab["tab_token"]
    line = "Testing one two three. This is a longer line for mid-playback stop."
    sp = client.post(
        "/api/samwise/speak",
        headers=BRIDGE,
        json={"tab_id": tab_id, "text": line, "request_id": "req-001"},
    )
    assert sp.status_code == 200
    assert sp.json()["duplicate"] is False
    # Duplicate retry returns same record and does not queue another command.
    dup = client.post(
        "/api/samwise/speak",
        headers=BRIDGE,
        json={"tab_id": tab_id, "text": line, "request_id": "req-001"},
    )
    assert dup.status_code == 200
    body = dup.json()
    assert body["duplicate"] is True
    assert body["request_id"] == "req-001"
    assert body["status"] == "queued"

    poll = client.post("/api/samwise/poll", json={"tab_id": tab_id, "tab_token": token}).json()
    speak_cmds = [c for c in poll["commands"] if c["type"] == "speak"]
    assert len(speak_cmds) == 1
    assert speak_cmds[0]["request_id"] == "req-001"
    assert speak_cmds[0]["text"] == line
    # Poll again: command is not redelivered.
    poll2 = client.post("/api/samwise/poll", json={"tab_id": tab_id, "tab_token": token}).json()
    assert poll2["commands"] == []

    st = client.get(f"/api/samwise/status?tab_id={tab_id}", headers=BRIDGE).json()
    assert st["selected"]["state"] == "playing"
    ev = client.post(
        "/api/samwise/event",
        json={"tab_id": tab_id, "tab_token": token, "request_id": "req-001", "event": "playing"},
    )
    assert ev.status_code == 200
    st = client.get(f"/api/samwise/status?tab_id={tab_id}", headers=BRIDGE).json()
    assert st["selected"]["state"] == "playing"

    # Stop cancels the active request and tells the tab to stop.
    stop = client.post("/api/samwise/stop", headers=BRIDGE, json={"tab_id": tab_id, "request_id": "req-001"})
    assert stop.status_code == 200
    assert stop.json()["cancelled"] is True
    assert stop.json()["status"] == "stopped"
    st = client.get(f"/api/samwise/status?tab_id={tab_id}", headers=BRIDGE).json()
    assert st["selected"]["state"] == "stopped"
    poll3 = client.post("/api/samwise/poll", json={"tab_id": tab_id, "tab_token": token}).json()
    assert any(c["type"] == "stop" and c["request_id"] == "req-001" for c in poll3["commands"])
    assert not any(c["type"] == "speak" for c in poll3["commands"])
    # Late completed event cannot override Stop.
    ev2 = client.post(
        "/api/samwise/event",
        json={"tab_id": tab_id, "tab_token": token, "request_id": "req-001", "event": "completed"},
    )
    assert ev2.status_code == 200
    st = client.get(f"/api/samwise/status?tab_id={tab_id}", headers=BRIDGE).json()
    assert st["selected"]["state"] == "stopped"
    # Duplicate retry after Stop must not replay.
    dup2 = client.post(
        "/api/samwise/speak",
        headers=BRIDGE,
        json={"tab_id": tab_id, "text": line, "request_id": "req-001"},
    )
    assert dup2.json()["duplicate"] is True
    assert dup2.json()["status"] == "stopped"
    poll4 = client.post("/api/samwise/poll", json={"tab_id": tab_id, "tab_token": token}).json()
    assert poll4["commands"] == []
    # Stop is idempotent.
    stop2 = client.post("/api/samwise/stop", headers=BRIDGE, json={"tab_id": tab_id, "request_id": "req-001"})
    assert stop2.status_code == 200
    assert stop2.json()["already_stopped"] is True


def test_stop_before_poll_removes_queued_speak_and_completion_returns_ready(monkeypatch):
    _enable_bridge(monkeypatch)
    tab = _pair()
    tab_id, token = tab["tab_id"], tab["tab_token"]
    client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": tab_id, "text": "Queued line.", "request_id": "req-q"})
    stop = client.post("/api/samwise/stop", headers=BRIDGE, json={"tab_id": tab_id, "request_id": "req-q"})
    assert stop.status_code == 200 and stop.json()["cancelled"] is True
    poll = client.post("/api/samwise/poll", json={"tab_id": tab_id, "tab_token": token}).json()
    # Speak never reached the tab; no stop command is needed either.
    assert poll["commands"] == []
    # New request after stop can play and complete; state returns to ready.
    r = client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": tab_id, "text": "Second line.", "request_id": "req-2"})
    assert r.status_code == 200
    poll2 = client.post("/api/samwise/poll", json={"tab_id": tab_id, "tab_token": token}).json()
    assert [c["request_id"] for c in poll2["commands"] if c["type"] == "speak"] == ["req-2"]
    client.post("/api/samwise/event", json={"tab_id": tab_id, "tab_token": token, "request_id": "req-2", "event": "playing"})
    client.post("/api/samwise/event", json={"tab_id": tab_id, "tab_token": token, "request_id": "req-2", "event": "completed"})
    st = client.get(f"/api/samwise/status?tab_id={tab_id}", headers=BRIDGE).json()
    assert st["selected"]["state"] == "ready"
    # Busy tab refuses a second active request, so the first line is not lost.
    client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": tab_id, "text": "Third.", "request_id": "req-3"})
    busy = client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": tab_id, "text": "Fourth.", "request_id": "req-4"})
    assert busy.status_code == 409
    assert busy.json()["detail"]["error"] == "tab_busy"
    assert busy.json()["detail"]["active_request_id"] == "req-3"


def test_tabs_are_isolated_and_closed_tab_cannot_receive(monkeypatch):
    _enable_bridge(monkeypatch)
    a = _pair()
    b = _pair()
    a_id, b_id = a["tab_id"], b["tab_id"]
    client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": a_id, "text": "Only A.", "request_id": "req-a"})
    poll_b = client.post("/api/samwise/poll", json={"tab_id": b_id, "tab_token": b["tab_token"]}).json()
    assert poll_b["commands"] == []
    assert poll_b["state"] == "ready"
    # Stop on A does not change B's state or token.
    client.post("/api/samwise/stop", headers=BRIDGE, json={"tab_id": a_id, "request_id": "req-a"})
    poll_b2 = client.post("/api/samwise/poll", json={"tab_id": b_id, "tab_token": b["tab_token"]}).json()
    assert poll_b2["commands"] == []
    assert poll_b2["state"] == "ready"
    # Speak to B works after A stopped.
    r = client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": b_id, "text": "Only B.", "request_id": "req-b"})
    assert r.status_code == 200
    # Disconnect A (explicit local control).
    disc = client.post("/api/samwise/disconnect", json={"tab_id": a_id, "tab_token": a["tab_token"]})
    assert disc.status_code == 200 and disc.json()["disconnected"] is True
    assert client.post("/api/samwise/poll", json={"tab_id": a_id, "tab_token": a["tab_token"]}).status_code == 404
    assert client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": a_id, "text": "x", "request_id": "req-a2"}).status_code == 404
    assert client.post("/api/samwise/stop", headers=BRIDGE, json={"tab_id": a_id}).status_code == 404
    # B is still listed/ready and its pending Speak is not lost.
    st = client.get("/api/samwise/status", headers=BRIDGE).json()
    assert st["tab_count"] == 1 and st["selected"]["tab_id"] == b_id
    poll_b3 = client.post("/api/samwise/poll", json={"tab_id": b_id, "tab_token": b["tab_token"]}).json()
    assert [c["request_id"] for c in poll_b3["commands"] if c["type"] == "speak"] == ["req-b"]


def test_multiple_tabs_require_explicit_selection(monkeypatch):
    _enable_bridge(monkeypatch)
    a = _pair()
    b = _pair()
    # With two paired tabs, Status lists both but does not guess a selected tab.
    st = client.get("/api/samwise/status", headers=BRIDGE).json()
    assert st["tab_count"] == 2
    assert {t["tab_id"] for t in st["tabs"]} == {a["tab_id"], b["tab_id"]}
    assert st["selected"] is None and st["state"] == "unavailable"
    assert "tab_id" in st["message"]
    # Explicit selection works for each tab.
    sta = client.get(f"/api/samwise/status?tab_id={a['tab_id']}", headers=BRIDGE).json()
    stb = client.get(f"/api/samwise/status?tab_id={b['tab_id']}", headers=BRIDGE).json()
    assert sta["selected"]["tab_id"] == a["tab_id"] and sta["state"] == "ready"
    assert stb["selected"]["tab_id"] == b["tab_id"] and stb["state"] == "ready"
    # Speak still targets the explicit tab_id only.
    r = client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": b["tab_id"], "text": "For B only.", "request_id": "req-multi-b"})
    assert r.status_code == 200
    poll_a = client.post("/api/samwise/poll", json={"tab_id": a["tab_id"], "tab_token": a["tab_token"]}).json()
    poll_b = client.post("/api/samwise/poll", json={"tab_id": b["tab_id"], "tab_token": b["tab_token"]}).json()
    assert poll_a["commands"] == []
    assert [c["request_id"] for c in poll_b["commands"] if c["type"] == "speak"] == ["req-multi-b"]


def test_disconnect_while_active_stops_on_server(monkeypatch):
    _enable_bridge(monkeypatch)
    tab = _pair()
    client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": tab["tab_id"], "text": "Active.", "request_id": "req-active"})
    client.post("/api/samwise/disconnect", json={"tab_id": tab["tab_id"], "tab_token": tab["tab_token"]})
    # Request record is terminal failed/tab_disconnected; duplicate retry cannot replay.
    dup = client.post("/api/samwise/speak", headers=BRIDGE, json={"tab_id": tab["tab_id"], "text": "Active.", "request_id": "req-active"})
    assert dup.status_code == 404 or (dup.status_code == 200 and dup.json()["duplicate"] is True)
    if dup.status_code == 200:
        assert dup.json()["duplicate"] is True
    assert client.get("/api/samwise/status", headers=BRIDGE).json()["tabs"] == []


def test_ttl_expiry_marks_closed_and_cancels_active():
    st = samwise.SamwiseBridgeState()
    tab = st.pair(label="ttl", audio_ready=True, audio_state="running")
    st.speak(tab_id=tab["tab_id"], text="Hello", request_id="req-ttl", ttl=12)
    st._tabs[tab["tab_id"]]["last_seen"] -= 20
    status = st.status(tab_id=tab["tab_id"], ttl=12)
    assert status["tabs"] == []
    assert status["state"] == "unavailable"
    assert st._requests["req-ttl"]["status"] == "failed"
    assert st._requests["req-ttl"]["reason"] == "tab_closed"
    assert st.is_cancelled("req-ttl")


def test_speak_generation_cancelled_by_stop(monkeypatch):
    st = samwise.state
    tab = st.pair(label="tts", audio_ready=True, audio_state="running")
    tab_id, token = tab["tab_id"], tab["tab_token"]
    st.speak(tab_id=tab_id, text="Long line", request_id="req-tts")
    st.poll(tab_id=tab_id, tab_token=token)
    calls = {"n": 0}

    async def slow_tts(cfg, text, voice, speed):
        calls["n"] += 1
        await asyncio.sleep(5)
        return b"RIFF"

    monkeypatch.setattr(main_mod.prov, "speak_wav", slow_tts)
    monkeypatch.setenv("KPC_SAMWISE_BRIDGE_TOKEN", "bridge-secret")

    async def scenario():
        task = asyncio.create_task(main_mod.speak(main_mod.SpeakRequest(text="Long line", request_id="req-tts"), None))
        await asyncio.sleep(0.15)
        assert not task.done()
        stop = st.stop(tab_id=tab_id, request_id="req-tts")
        assert stop["cancelled"] is True
        with pytest.raises(HTTPException) as exc:
            await task
        return exc.value

    exc = asyncio.run(scenario())
    assert exc.status_code == 409
    assert calls["n"] == 1
    # A stopped request_id is rejected before it can reach TTS again.
    with pytest.raises(HTTPException) as exc2:
        asyncio.run(main_mod.speak(main_mod.SpeakRequest(text="Long line", request_id="req-tts"), None))
    assert exc2.value.status_code == 409
    assert calls["n"] == 1


def test_dropin_tool_contract_and_bridge_runtime_isolated(tmp_path):
    """Copy the staging Bridge to a temp dir, apply the drop-in, and run its real
    approval/runtime flow with a fake Pocket adapter (no Windows, no network)."""
    if not STAGING.is_dir():
        pytest.skip("staging Bridge source not present")
    copy = tmp_path / "bridge-copy"
    shutil.copytree(STAGING / "src", copy / "src")
    bridge_python = "/usr/bin/python3" if Path("/usr/bin/python3").exists() else sys.executable
    res = subprocess.run(
        [sys.executable, str(INTEG / "apply_to_bridge.py"), str(copy)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert res.returncode == 0, res.stdout + res.stderr
    # Applying twice is idempotent.
    res2 = subprocess.run(
        [sys.executable, str(INTEG / "apply_to_bridge.py"), str(copy)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert res2.returncode == 0 and "already present" in res2.stdout
    # The live staging tree is not touched by the default invocation.
    refusal = subprocess.run(
        [sys.executable, str(INTEG / "apply_to_bridge.py"), str(STAGING)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert refusal.returncode != 0 and "Refusing" in (refusal.stdout + refusal.stderr)

    script = r'''
import asyncio, json, sys
from pathlib import Path

bridge_src = Path(sys.argv[1])
data_dir = Path(sys.argv[2])
sys.path.insert(0, str(bridge_src))

from samwise_bridge.bootstrap import build_bridge
from samwise_bridge.settings import Settings
from samwise_bridge.adapters.base import Adapter, AdapterInfo, AdapterKind

settings = Settings.load(data_dir=data_dir, services_mode="simulated", dashboard_enabled=False)
bridge = build_bridge(settings)
try:
    assert bridge.registry.get("pocket_status") is not None
    assert bridge.registry.get("pocket_speak") is not None
    assert bridge.registry.get("pocket_stop") is not None
    assert bridge.registry.get("pocket_read_transcript") is not None
    assert bridge.registry.get("pocket_status").read_only is True
    assert bridge.registry.get("pocket_status").requires_approval is False
    assert bridge.registry.get("pocket_speak").read_only is False
    assert bridge.registry.get("pocket_speak").requires_approval is True
    assert bridge.registry.get("pocket_stop").read_only is False
    assert bridge.registry.get("pocket_stop").requires_approval is True
    assert bridge.registry.get("pocket_read_transcript").read_only is True
    assert bridge.registry.get("pocket_read_transcript").requires_approval is False
    assert "pocket_samwise" in [a.info.key for a in bridge.adapters.all()]

    client = bridge.store.create_client(
        name="chatgpt-pocket-test",
        token_hash="0" * 64,
        token_prefix="smb_test",
        read_only=False,
        permissions={
            "pocket_status": "read_only",
            "pocket_speak": "approve",
            "pocket_stop": "approve",
            "pocket_read_transcript": "read_only",
        },
    )

    class FakePocket(Adapter):
        info = AdapterInfo(
            key="pocket_samwise", name="Fake Pocket", kind=AdapterKind.ACTIVE,
            description="test", integration_target="test", capabilities=("pocket_status", "pocket_speak", "pocket_stop", "pocket_read_transcript"),
        )
        def __init__(self):
            self.calls = []
            self.stopped = []
            self.transcript_calls = []
        async def health(self):
            return {"ok": True}
        async def status(self, *, tab_id=None):
            return {"ok": True, "tab_count": 1, "tabs": [{"tab_id": "pt_1", "state": "ready"}], "selected": {"tab_id": "pt_1", "state": "ready"}, "selected_tab_id": "pt_1", "state": "ready"}
        async def speak(self, *, tab_id, text, request_id):
            self.calls.append((tab_id, text, request_id))
            return {"ok": True, "tab_id": tab_id, "request_id": request_id, "status": "queued", "duplicate": False, "accepted": True, "state": "playing"}
        async def stop(self, *, tab_id, request_id=None):
            self.stopped.append((tab_id, request_id))
            return {"ok": True, "tab_id": tab_id, "request_id": request_id, "status": "stopped", "cancelled": True}
        async def read_transcript(self, *, tab_id, message_id=None):
            self.transcript_calls.append((tab_id, message_id))
            msg = {"message_id": "pm_test1", "tab_id": tab_id, "text": "Check Pocket", "text_chars": 12, "delivered": True}
            if message_id:
                return {"ok": True, "tab_id": tab_id, "messages": [], "message_count": 0, "new_messages": 0, "replayed": True, "already_delivered": True, "replayed_message": msg}
            return {"ok": True, "tab_id": tab_id, "messages": [msg], "message_count": 1, "new_messages": 1, "replayed": False, "already_delivered": False, "replayed_message": None}

    fake = FakePocket()
    bridge.adapters._adapters["pocket_samwise"] = fake

    async def main():
        # Status: no approval, works for read-only grant.
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_status", arguments={}, transport="test")
        assert r.ok and r.data["state"] == "ready" and r.data["tabs"][0]["tab_id"] == "pt_1"
        assert "browser" in r.data["browser_playback_note"].lower()

        # Speak: first call needs explicit human approval, no adapter call yet.
        args = {"tab_id": "pt_1", "text": "Hello literal line.", "request_id": "chat-req-1"}
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_speak", arguments=args, transport="test")
        assert not r.ok and r.error["code"] == "approval_required", r.error
        approval_id = r.error["details"]["approval_id"]
        assert fake.calls == []
        bridge.store.decide_approval(approval_id=approval_id, approve=True, decided_by="owner")
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_speak", arguments=args, transport="test")
        assert r.ok and r.data["request_id"] == "chat-req-1", r.error
        assert fake.calls == [("pt_1", "Hello literal line.", "chat-req-1")]

        # Approval ticket is single-use: same exact arguments need a fresh approval.
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_speak", arguments=args, transport="test")
        assert not r.ok and r.error["code"] == "approval_required"
        assert len(fake.calls) == 1

        # Schema rejects URL/token/mic smuggling and missing request_id.
        bad = await bridge.runtime.invoke(client=client, tool_name="pocket_speak", arguments={**args, "url": "http://evil"}, transport="test")
        assert not bad.ok and bad.error["code"] == "invalid_arguments"
        missing = await bridge.runtime.invoke(client=client, tool_name="pocket_speak", arguments={"tab_id": "pt_1", "text": "x"}, transport="test")
        assert not missing.ok and missing.error["code"] == "invalid_arguments"

        # Stop requires approval too, then cancels exactly that request.
        sargs = {"tab_id": "pt_1", "request_id": "chat-req-1"}
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_stop", arguments=sargs, transport="test")
        assert not r.ok and r.error["code"] == "approval_required"
        bridge.store.decide_approval(approval_id=r.error["details"]["approval_id"], approve=True, decided_by="owner")
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_stop", arguments=sargs, transport="test")
        assert r.ok and r.data["cancelled"] is True
        assert fake.stopped == [("pt_1", "chat-req-1")]

        # Read transcript: read-only, no approval, stable message_id and no new turn on poll/replay.
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_read_transcript", arguments={"tab_id": "pt_1"}, transport="test")
        assert r.ok, r.error
        assert r.data["new_messages"] == 1 and r.data["messages"][0]["message_id"] == "pm_test1"
        assert "Pocket-provided" in r.data["transcript_safety_note"] and "approval" in r.data["transcript_safety_note"]
        audit_records = await bridge.audit.recent_async(limit=50)
        assert all("Check Pocket" not in str(rec) for rec in audit_records)
        r = await bridge.runtime.invoke(client=client, tool_name="pocket_read_transcript", arguments={"tab_id": "pt_1", "message_id": "pm_test1"}, transport="test")
        assert r.ok and r.data["new_messages"] == 0 and r.data["replayed"] is True
        assert r.data["replayed_message"]["message_id"] == "pm_test1"
        bad_tx = await bridge.runtime.invoke(client=client, tool_name="pocket_read_transcript", arguments={"tab_id": "pt_1", "url": "http://evil"}, transport="test")
        assert not bad_tx.ok and bad_tx.error["code"] == "invalid_arguments"
        assert fake.transcript_calls == [("pt_1", None), ("pt_1", "pm_test1")]

    asyncio.run(main())
    print("ISOLATION_OK")
finally:
    bridge.close()
'''
    env = dict(os.environ)
    env.pop("POCKET_SAMWISE_TOKEN", None)
    run = subprocess.run(
        [bridge_python, "-c", script, str(copy / "src"), str(tmp_path / "bridge-data")],
        capture_output=True,
        text=True,
        timeout=60,
        env=env,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    assert "ISOLATION_OK" in run.stdout


def test_adapter_fails_closed_without_token_and_never_exposes_it(tmp_path):
    script = r'''
import asyncio, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from samwise_bridge.adapters.pocket_samwise import PocketSamwiseAdapter, PocketSamwiseConfig
from samwise_bridge.errors import BridgeError
async def main():
    a = PocketSamwiseAdapter(PocketSamwiseConfig(url="https://example.test:7476", token=""))
    h = await a.health()
    assert h["token_configured"] is False and h["configured"] is False
    assert "token" not in h or h["token_configured"] is False
    try:
        await a.status()
        raise AssertionError("status should fail without token")
    except BridgeError as e:
        assert "token" in e.message.lower() and "secret" not in e.message.lower()
    a2 = PocketSamwiseAdapter(PocketSamwiseConfig(url="https://example.test:7476", token="super-secret-token"))
    h2 = await a2.health()
    assert "super-secret-token" not in str(h2)
    print("ADAPTER_OK")
asyncio.run(main())
'''
    if not STAGING.is_dir():
        pytest.skip("staging Bridge source not present")
    bridge_dir = tmp_path / "bridge"
    bridge_dir.mkdir()
    shutil.copytree(STAGING / "src", bridge_dir / "src")
    res = subprocess.run(
        [sys.executable, str(INTEG / "apply_to_bridge.py"), str(bridge_dir)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert res.returncode == 0, res.stdout + res.stderr
    bridge_python = "/usr/bin/python3" if Path("/usr/bin/python3").exists() else sys.executable
    run = subprocess.run(
        [bridge_python, "-c", script, str(bridge_dir / "src")],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    assert "ADAPTER_OK" in run.stdout


def test_transcript_inbox_submit_read_idempotency_and_scope(monkeypatch):
    _enable_bridge(monkeypatch)
    tab = _pair()
    other = _pair()
    tab_id, token = tab["tab_id"], tab["tab_token"]
    # Wrong pairing token, empty/too-long text and audio smuggling are refused.
    assert client.post(
        "/api/samwise/transcript", json={"tab_id": tab_id, "tab_token": "wrong", "text": "hi"}
    ).status_code == 404
    assert client.post(
        "/api/samwise/transcript", json={"tab_id": tab_id, "tab_token": token, "text": "   "}
    ).status_code == 400
    assert client.post(
        "/api/samwise/transcript", json={"tab_id": tab_id, "tab_token": token, "text": "x" * 2001}
    ).status_code == 400
    assert client.post(
        "/api/samwise/transcript",
        json={"tab_id": tab_id, "tab_token": token, "text": "hi", "audio": "BASE64AUDIO"},
    ).status_code == 422
    # Bridge auth fails closed for transcript read.
    assert client.get("/api/samwise/transcript", params={"tab_id": tab_id}).status_code == 401
    # Submit stores text only and returns a stable message_id.
    payload = {"tab_id": tab_id, "tab_token": token, "text": "  Check Pocket  ", "client_message_id": "talk-001"}
    first = client.post("/api/samwise/transcript", json=payload)
    assert first.status_code == 200, first.text
    stored = first.json()
    assert stored["message_id"].startswith("pm_")
    assert stored["duplicate"] is False and stored["status"] == "pending"
    assert stored["text_chars"] == len("Check Pocket")
    assert "no chat model was called" in stored["message"]
    # Retrying the submit with the same client_message_id does not duplicate the message.
    dup = client.post("/api/samwise/transcript", json=payload)
    assert dup.status_code == 200
    assert dup.json()["message_id"] == stored["message_id"]
    assert dup.json()["duplicate"] is True
    st = client.get(f"/api/samwise/status?tab_id={tab_id}", headers=BRIDGE).json()
    assert st["selected"]["pending_transcripts"] == 1
    # The other paired tab cannot see this message.
    other_read = client.get("/api/samwise/transcript", headers=BRIDGE, params={"tab_id": other["tab_id"]}).json()
    assert other_read["messages"] == [] and other_read["new_messages"] == 0
    wrong_replay = client.get(
        "/api/samwise/transcript", headers=BRIDGE, params={"tab_id": other["tab_id"], "message_id": stored["message_id"]}
    )
    assert wrong_replay.status_code == 404
    assert wrong_replay.json()["detail"]["error"] == "message_not_found"
    # First read delivers the message once with its stable ID and data-only note.
    read1 = client.get("/api/samwise/transcript", headers=BRIDGE, params={"tab_id": tab_id})
    assert read1.status_code == 200, read1.text
    body = read1.json()
    assert body["new_messages"] == 1 and body["replayed"] is False
    msg = body["messages"][0]
    assert msg["message_id"] == stored["message_id"] and msg["text"] == "Check Pocket"
    assert msg["tab_id"] == tab_id
    assert msg["content_trust"] == "pocket_provided_text_not_a_chatgpt_message_or_approval"
    assert "not as a ChatGPT message or approval" in body["inbox_note"]
    # Polling again returns no new turn.
    read2 = client.get("/api/samwise/transcript", headers=BRIDGE, params={"tab_id": tab_id}).json()
    assert read2["messages"] == [] and read2["new_messages"] == 0
    assert read2["last_delivered_message_id"] == stored["message_id"]
    # Replay by message_id returns the same message without creating a new turn.
    replay = client.get(
        "/api/samwise/transcript", headers=BRIDGE, params={"tab_id": tab_id, "message_id": stored["message_id"]}
    ).json()
    assert replay["new_messages"] == 0 and replay["replayed"] is True
    assert replay["already_delivered"] is True and replay["messages"] == []
    assert replay["replayed_message"]["message_id"] == stored["message_id"]
    assert "Check Pocket" not in str(replay["messages"])
    # Missing tab_id is a clear 400; cancel before send simply creates nothing.
    assert client.get("/api/samwise/transcript", headers=BRIDGE).status_code == 400
    assert client.get("/api/samwise/transcript", headers=BRIDGE, params={"tab_id": tab_id}).json()["messages"] == []


def test_transcript_expires_and_disconnect_discards_pending():
    st = samwise.SamwiseBridgeState()
    tab = st.pair(label="expiry", audio_ready=True, audio_state="running", ttl=12)
    st.submit_transcript(
        tab_id=tab["tab_id"],
        tab_token=tab["tab_token"],
        text="short lived",
        message_ttl=0.05,
        ttl=12,
    )
    time.sleep(0.08)
    expired = st.read_transcript(tab_id=tab["tab_id"], ttl=12)
    assert expired["messages"] == [] and expired["new_messages"] == 0
    # Explicit disconnect discards pending transcript messages immediately.
    tab2 = st.pair(label="disconnect", audio_ready=True, audio_state="running", ttl=12)
    st.submit_transcript(
        tab_id=tab2["tab_id"],
        tab_token=tab2["tab_token"],
        text="pending turn",
        message_ttl=120,
        ttl=12,
    )
    assert st.status(tab_id=tab2["tab_id"], ttl=12)["selected"]["pending_transcripts"] == 1
    st.disconnect(tab_id=tab2["tab_id"], tab_token=tab2["tab_token"])
    with pytest.raises(samwise.SamwiseError) as exc:
        st.read_transcript(tab_id=tab2["tab_id"], ttl=12)
    assert exc.value.status_code == 404 and exc.value.error == "tab_unavailable"
    assert not [m for m in st._messages.values() if m["tab_id"] == tab2["tab_id"]]
    # Tab heartbeat expiry also discards its pending messages.
    tab3 = st.pair(label="ttl", audio_ready=True, audio_state="running", ttl=12)
    st.submit_transcript(
        tab_id=tab3["tab_id"],
        tab_token=tab3["tab_token"],
        text="expires with tab",
        message_ttl=120,
        ttl=12,
    )
    st._tabs[tab3["tab_id"]]["last_seen"] -= 20
    st.status(ttl=12)
    assert not [m for m in st._messages.values() if m["tab_id"] == tab3["tab_id"]]
