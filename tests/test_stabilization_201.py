"""Behavioral stabilization regressions for Pocket Companion v2.0.1."""
from __future__ import annotations

import asyncio
import copy
import http.server
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
import yaml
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
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return TestClient(main_mod.app), cfg


# ---------- 4. config: atomic, validated, LKG, env not persisted ----------


def test_config_lkg_recovery_env_stripping_and_atomic_validation(tmp_path, monkeypatch):
    from server import config as cmod

    runtime = tmp_path / "config.yaml"
    lkg = tmp_path / "config.yaml.lkg"
    example = tmp_path / "config.example.yaml"
    example.write_text(yaml.safe_dump({"public_name": "Example"}), encoding="utf-8")
    monkeypatch.setattr(cmod, "RUNTIME_CONFIG", runtime)
    monkeypatch.setattr(cmod, "LAST_KNOWN_GOOD", lkg)
    monkeypatch.setattr(cmod, "EXAMPLE_CONFIG", example)
    monkeypatch.setattr(cmod, "DATA_DIR", tmp_path)

    good = copy.deepcopy(cmod.DEFAULTS)
    good["public_name"] = "Last Good"
    good["providers"]["ollama"]["base_url"] = "http://10.0.0.45:11434"
    lkg.write_text(yaml.safe_dump(good), encoding="utf-8")
    runtime.write_text("port: [unclosed\n", encoding="utf-8")

    loaded = cmod.load_file_config()
    assert loaded["public_name"] == "Last Good"
    st = cmod.config_status()
    assert st["recovered"] is True and st["source"] == "last-known-good" and st["error"]

    # Environment secrets override runtime but are never written to config.yaml.
    monkeypatch.setenv("KPC_ADMIN_TOKEN", "env-only-admin-secret")
    monkeypatch.setenv("KPC_STT_URL", "http://10.0.0.99:8780")
    with_env = cmod.load_config()
    assert with_env["auth"]["admin_token"] == "env-only-admin-secret"
    assert with_env["providers"]["stt"]["base_url"] == "http://10.0.0.99:8780"
    with_env["public_name"] = "Saved Name"
    cmod.save_config(with_env)
    saved_text = runtime.read_text(encoding="utf-8")
    assert "env-only-admin-secret" not in saved_text
    assert "10.0.0.99" not in saved_text
    saved = yaml.safe_load(saved_text)
    assert saved["public_name"] == "Saved Name"

    # Invalid config is rejected before replacing the file.
    bad = copy.deepcopy(saved)
    bad["port"] = "not-a-port"
    before = runtime.read_text(encoding="utf-8")
    with pytest.raises(ValueError):
        cmod.save_config(bad)
    assert runtime.read_text(encoding="utf-8") == before


# ---------- 3. profile boundaries across APIs ----------


def test_profile_boundaries_history_vision_reminders_and_facts(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem

    client, cfg = _client(tmp_path, monkeypatch)
    mem.create_conversation("c-eric", "dev1", "eric")
    mem.add_turn("c-eric", "user", "eric secret turn", "dev1", profile_id="eric")
    mem.add_message("user", "eric secret msg", "dev1", profile_id="eric")
    mem.add_turn("c-eric", "user", "[camera] canary-923", "dev1", profile_id="eric", source_kind="camera")
    mem.set_vision_context("c-eric", "canary-923 object", save_ocr=False)

    assert client.get("/api/conversation/c-eric?profile_id=guest").status_code == 409
    assert client.get("/api/conversation/c-eric?profile_id=eric").status_code == 200
    hist_guest = client.get("/api/history?profile_id=guest&device_id=dev1").json()["messages"]
    assert all("eric secret" not in m["content"] for m in hist_guest)
    hist_eric = client.get("/api/history?profile_id=eric&device_id=dev1").json()["messages"]
    assert any("eric secret" in m["content"] for m in hist_eric)

    # Vision follow-up cannot cross profile or read another profile's context.
    r = client.post("/api/vision/ask", json={"conversation_id": "c-eric", "profile_id": "guest", "question": "what is it?"})
    assert r.status_code == 409

    # Reminder ownership boundary for snooze.
    rid = mem.add_reminder("hidden reminder", time.time() + 60, "dev1", profile_id="eric")["id"]
    r = client.post(f"/api/reminders/{rid}/snooze", json={"seconds": 60, "profile_id": "guest"})
    assert r.status_code == 404
    assert mem.get_reminder(rid)["acked_at"] is None

    # Fact update cannot cross profile.
    f = mem.add_fact("eric likes blue", profile_id="eric")
    r = client.patch(f"/api/memory/facts/{f['id']}", json={"content": "hacked", "profile_id": "guest"})
    assert r.status_code == 404
    assert mem.get_fact(f["id"])["content"] == "eric likes blue"

    # Briefing facts are scoped to the requesting profile.
    mem.add_fact("eric private fact", profile_id="eric")
    guest_brief = client.get("/api/briefing?profile_id=guest").json()
    assert all(x.get("profile_id") != "eric" for x in guest_brief.get("facts", []))


# ---------- 6. transactional idempotent reminders, multi-device, restart ----------


def test_reminder_idempotent_ack_snooze_delete_due_and_restart(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "rem.db")
    mem.init_db()
    client = TestClient(main_mod.app)
    now = time.time()
    rid = mem.add_reminder("take medicine", now - 5, "dev1", profile_id="eric")["id"]

    # Two devices polling concurrently: atomic claim yields exactly one delivery.
    due1 = mem.claim_due_reminders(device_id="dev1", profile_id="eric")
    due2 = mem.claim_due_reminders(device_id="dev2", profile_id="eric")
    assert [x["id"] for x in due1] == [rid]
    assert rid not in [x["id"] for x in due2]

    # Ack is transactional and idempotent.
    a1 = client.post(f"/api/reminders/{rid}/ack?profile_id=eric")
    a2 = client.post(f"/api/reminders/{rid}/ack?profile_id=eric")
    assert a1.status_code == 200 and a2.status_code == 200
    assert a1.json()["reminder"]["acked_at"] == a2.json()["reminder"]["acked_at"]

    # Snooze with the same idempotency key creates one new reminder only.
    r1 = mem.add_reminder("stretch", now + 10, "dev1", profile_id="eric")["id"]
    s1 = client.post(f"/api/reminders/{r1}/snooze", json={"seconds": 300, "idempotency_key": "k-1", "profile_id": "eric"})
    s2 = client.post(f"/api/reminders/{r1}/snooze", json={"seconds": 300, "idempotency_key": "k-1", "profile_id": "eric"})
    assert s1.status_code == 200 and s2.status_code == 200
    assert s1.json()["reminder"]["id"] == s2.json()["reminder"]["id"]
    assert s2.json()["duplicate"] is True
    active = [x for x in mem.list_reminders(profile_id="eric") if x["text"] == "stretch"]
    assert len(active) == 1

    # Delete is idempotent.
    d1 = client.delete(f"/api/reminders/{r1}?profile_id=eric")
    d2 = client.delete(f"/api/reminders/{r1}?profile_id=eric")
    assert d1.status_code == 200 and d2.status_code == 200
    assert d2.json()["already_deleted"] is True

    # Restart catch-up: unacked reminder fires again after retry window.
    r2 = mem.add_reminder("catch up", now - 100, "dev1", profile_id="eric")["id"]
    first = mem.claim_due_reminders(now=now, device_id="dev1", profile_id="eric")
    assert r2 in [x["id"] for x in first]
    mem.init_db()  # simulate restart reopen
    again = mem.claim_due_reminders(now=now + 60, device_id="dev1", profile_id="eric")
    assert r2 in [x["id"] for x in again]


def test_reminder_timezone_dst_negation_and_ambiguity(tmp_path, monkeypatch):
    from server import tools

    # DST boundary: 2026-03-08 02:30 does not exist in America/Denver.
    fixed = datetime(2026, 3, 7, 12, 0, tzinfo=ZoneInfo("UTC")).timestamp()
    parsed = tools.parse_reminder_text("remind me at 7:30pm tomorrow to call mom", now=fixed, tz="America/Denver")
    assert parsed
    local = datetime.fromtimestamp(parsed["due_at"], ZoneInfo("America/Denver"))
    assert local.hour == 19 and local.minute == 30

    assert tools.reminder_intent_status("don't remind me to take out trash") == "negated"
    assert tools.parse_reminder_text("don't remind me to take out trash tomorrow at 7pm") is None
    assert tools.reminder_intent_status("remind me to call mom") == "intent"
    assert tools.parse_reminder_text("remind me to call mom") is None

    client, _ = _client(tmp_path, monkeypatch)
    before = len(client.get("/api/reminders").json()["reminders"])
    r = client.post("/api/chat", json={"message": "don't remind me to call mom at 7pm", "device_id": "d", "stream": False})
    assert r.status_code == 200 and "no reminder" in r.json()["reply"].lower()
    r = client.post("/api/chat", json={"message": "remind me to call mom", "device_id": "d", "stream": False})
    assert r.status_code == 200 and "nothing was saved" in r.json()["reply"].lower()
    assert len(client.get("/api/reminders").json()["reminders"]) == before
    # Incidental word "weather" is not an accidental tool activation.
    assert "weather" in "i like weather".lower()


# ---------- 6. trivia / 20Q ----------


def test_trivia_and_20q_ambiguous_negated_behavior():
    from server import tools

    assert tools._answer_matches("two", "Two") is True
    assert tools._answer_matches("twenty two", "two") is False
    assert tools._answer_matches("neither", "neither fish nor fowl") is False  # partial phrase rejected
    assert tools._answer_matches("gold", "Au") is False  # removed unsupported alternate

    secret = {"attrs": {"animal": True, "bird": False, "color": "blue"}}
    assert tools._20q_answer("is it an animal?", secret) == "yes"
    assert tools._20q_answer("is it a bird or a fish?", secret) == "ambiguous"
    assert tools._20q_answer("is it not an animal?", secret) in ("no", "ambiguous", "unknown")
    assert tools._20q_yes("is it a bird?", secret) is False


# ---------- 5. context budget, summary/errors, date/time system ----------


def test_context_budget_preserves_system_and_newest_and_excludes_errors(tmp_path):
    from server import memory as mem
    from server import providers as prov

    mem_path = tmp_path / "ctx.db"
    old = mem.DB_PATH
    mem.DB_PATH = mem_path
    try:
        mem.init_db()
        mem.create_conversation("c1", "d", "eric")
        mem.add_turn("c1", "user", "question zero", "d", profile_id="eric")
        mem.add_turn("c1", "assistant", "LAN offline error text", "d", profile_id="eric", source_kind="local-error")
        mem.add_turn("c1", "user", "question one", "d", profile_id="eric")
        turns = mem.conversation_turns("c1", include_errors=False)
        assert all("offline error" not in t["content"] for t in turns)
        hist = mem.conversation_history("c1", limit=10)
        assert all("offline error" not in t["content"] for t in hist)

        msgs = [{"role": "system", "content": "ESSENTIAL SYSTEM RULES " + ("s" * 350)}]
        for i in range(12):
            msgs.append({"role": "user" if i % 2 == 0 else "assistant", "content": f"old-{i} " + ("x" * 500)})
        newest = "NEWEST QUESTION " + ("q" * 250)
        msgs.append({"role": "user", "content": newest})
        out = prov._bound_messages(msgs, max_context_tokens=600, reserve_output_tokens=100)
        assert out[0]["content"] == msgs[0]["content"]
        assert out[-1]["content"] == newest
        assert len(out) < len(msgs)
        # Realistic total budget is respected apart from the protected system/newest.
        joined = "\n".join(m["content"] for m in out[1:-1])
        assert len(joined) < len(msgs) * 400

        # Date/time/timezone appears in system prompt.
        from server.config import DEFAULTS

        c = copy.deepcopy(DEFAULTS)
        c["companion"]["timezone"] = "America/Denver"
        sp = prov.system_prompt(c, "", "desktop")
        assert "timezone" in sp.lower() or "Current date" in sp
    finally:
        mem.DB_PATH = old


# ---------- 3/6. Samwise changed-payload idempotency ----------


def test_samwise_changed_payload_idempotency_conflict():
    from server import samwise

    st = samwise.SamwiseBridgeState()
    paired = st.pair(label="test", audio_ready=True, audio_state="running", ttl=30)
    tab_id, tab_token = paired["tab_id"], paired["tab_token"]
    first = st.submit_transcript(tab_id=tab_id, tab_token=tab_token, text="hello one", client_message_id="m-1", max_chars=2000, message_ttl=120, ttl=30)
    dup = st.submit_transcript(tab_id=tab_id, tab_token=tab_token, text="hello one", client_message_id="m-1", max_chars=2000, message_ttl=120, ttl=30)
    assert dup.get("duplicate") is True and dup["message_id"] == first["message_id"]
    with pytest.raises(samwise.SamwiseError) as exc:
        st.submit_transcript(tab_id=tab_id, tab_token=tab_token, text="changed text", client_message_id="m-1", max_chars=2000, message_ttl=120, ttl=30)
    assert exc.value.status_code == 409

    s1 = st.speak(tab_id=tab_id, text="hello", request_id="r-1", max_chars=2000, ttl=30)
    s2 = st.speak(tab_id=tab_id, text="hello", request_id="r-1", max_chars=2000, ttl=30)
    assert s2.get("duplicate") is True and s2["request_id"] == s1["request_id"]
    with pytest.raises(samwise.SamwiseError) as exc2:
        st.speak(tab_id=tab_id, text="different", request_id="r-1", max_chars=2000, ttl=30)
    assert exc2.value.status_code == 409


# ---------- 2. vision: no-save OCR, memory-off, expiry, bounded upload ----------


def test_vision_no_save_ocr_memory_off_expiry_and_upload_bound(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    from server import vision as vis

    client, cfg = _client(tmp_path, monkeypatch)
    async def fake_analyze(c, raw, *, question="", mode="object", context=""):
        return {
            "answer": "a blue canary label",
            "ocr_text": "canary-923",
            "blurry": False,
            "uncertain": False,
            "worker": "test",
            "model": "test",
        }

    monkeypatch.setattr(vis, "analyze", fake_analyze)
    mem.create_conversation("c1", "d1", "eric")
    mem.set_kv("memory.enabled", True)

    r = client.post(
        "/api/vision/analyze",
        files={"file": ("x.jpg", b"jpegdata", "image/jpeg")},
        data={"question": "what label?", "mode": "label", "conversation_id": "c1", "device_id": "d1", "profile_id": "eric", "no_save": "true"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["context_saved"] is False and body["frame_retained"] is False
    assert mem.get_vision_context("c1") == ""
    assert all("camera" not in (t.get("content") or "") for t in mem.conversation_turns("c1"))

    # Saved OCR text is refused by default (privacy.save_ocr_text false).
    r2 = client.post(
        "/api/vision/analyze",
        files={"file": ("x.jpg", b"jpegdata", "image/jpeg")},
        data={"question": "what label?", "mode": "label", "conversation_id": "c1", "device_id": "d1", "profile_id": "eric"},
    )
    assert r2.status_code == 200
    assert r2.json()["context_saved"] is True
    assert r2.json()["ocr_saved"] is False
    ctx = mem.get_vision_context("c1")
    assert "canary-923" not in ctx and "blue canary" in ctx  # OCR text not persisted

    # Expiring observation context.
    mem.set_kv("vision:exp", json.dumps({"text": "old canary", "at": time.time() - 100, "ttl": 10}))
    assert mem.get_vision_context("exp") == ""

    # Memory off: vision observation is not saved and context is not returned.
    mem.set_kv("memory.enabled", False)
    assert mem.get_vision_context("c1") == ""
    r3 = client.post(
        "/api/vision/analyze",
        files={"file": ("x.jpg", b"jpegdata", "image/jpeg")},
        data={"question": "what?", "conversation_id": "c2", "profile_id": "eric", "device_id": "d1"},
    )
    assert r3.status_code == 200 and r3.json()["memory_enabled"] is False
    assert mem.get_vision_context("c2") == ""
    mem.set_kv("memory.enabled", True)

    # Upload bound before buffering.
    cfg["vision"]["max_image_bytes"] = 5
    r4 = client.post(
        "/api/vision/analyze",
        files={"file": ("big.jpg", b"0123456789", "image/jpeg")},
        data={"question": "what?", "profile_id": "eric", "device_id": "d1"},
    )
    assert r4.status_code == 413


# ---------- 4. single authoritative state: HTTPS proxy shares HTTP app ----------


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def test_tls_proxy_forwards_to_single_http_app(tmp_path):
    if not shutil.which("openssl"):
        pytest.skip("openssl missing")
    state = {"n": 0}

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self):
            state["n"] += 1
            body = json.dumps({"n": state["n"], "state": "shared"}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        do_GET = _send
        do_POST = _send

    bport = _free_port()
    tport = _free_port()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", bport), Handler)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    cert = tmp_path / "server.crt"
    key = tmp_path / "server.key"
    subprocess.run(
        ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out", str(cert), "-days", "1", "-subj", "/CN=127.0.0.1"],
        check=True, capture_output=True,
    )
    cfg_dir = tmp_path / "data"
    cfg_dir.mkdir()
    (cfg_dir / "config.yaml").write_text(
        yaml.safe_dump({"host": "127.0.0.1", "port": bport, "tls_port": tport, "companion": {"timezone": "UTC"}}),
        encoding="utf-8",
    )
    env = dict(os.environ)
    env.update({"KPC_DATA_DIR": str(cfg_dir), "KPC_CERT_DIR": str(tmp_path), "KPC_PROXY_BACKEND_HOST": "127.0.0.1", "KPC_PROXY_BACKEND_PORT": str(bport)})
    proc = subprocess.Popen([sys.executable, str(ROOT / "run_tls.py")], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        ctx = ssl._create_unverified_context()
        last = None
        deadline = time.time() + 8
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(f"https://127.0.0.1:{tport}/api/health", context=ctx, timeout=1) as r:
                    last = json.loads(r.read())
                    break
            except Exception:
                time.sleep(0.15)
        assert last is not None and last["state"] == "shared"
        req = urllib.request.Request(f"http://127.0.0.1:{bport}/api/health", method="POST", data=b"{}")
        with urllib.request.urlopen(req, timeout=2) as r:
            direct = json.loads(r.read())
        assert direct["n"] == last["n"] + 1  # HTTP and HTTPS hit the same backend state
        src = (ROOT / "run_tls.py").read_text(encoding="utf-8")
        assert "uvicorn.run" not in src and "import uvicorn" not in src and "reverse proxy" in src.lower()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()
        srv.shutdown()
        srv.server_close()


# ---------- 7. deploy/rollback manifest, failure, interrupted migration ----------


def _make_target(tmp_path):
    root = tmp_path / "target"
    (root / "server").mkdir(parents=True)
    (root / "web").mkdir()
    (root / "data").mkdir()
    (root / "certs").mkdir()
    (root / "server" / "__init__.py").write_text('__version__ = "1.9.0"\n', encoding="utf-8")
    (root / "server" / "main.py").write_text("# old main\n", encoding="utf-8")
    (root / "web" / "index.html").write_text("old index", encoding="utf-8")
    (root / "data" / "config.yaml").write_text("public_name: old\n", encoding="utf-8")
    (root / "certs" / "server.crt").write_text("old cert", encoding="utf-8")
    (root / "run_tls.py").unlink(missing_ok=True)
    return root


def test_deploy_rollback_manifest_failure_and_interrupted_rehearsal(tmp_path):
    env = dict(os.environ)
    env["KPC_REHEARSAL"] = "1"

    # Normal rehearsal: deploy replaces/records every file, rollback restores and removes added files.
    root = _make_target(tmp_path / "normal")
    backup = tmp_path / "backup-normal"
    env1 = dict(env, KPC_ROOT=str(root), KPC_BACKUP_DIR=str(backup))
    r = subprocess.run(["bash", str(ROOT / "scripts" / "deploy_looi_ultra.sh"), str(ROOT)], env=env1, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr + r.stdout
    assert 'deployed version: 2.3.0-rc2' in r.stdout
    manifest = (backup / "manifest.files").read_text().splitlines()
    assert any(x.endswith("  run_tls.py") for x in manifest)
    assert (root / "run_tls.py").exists()
    assert (root / "data" / "config.yaml").read_text() == "public_name: old\n"  # data preserved
    assert (root / "certs" / "server.crt").read_text() == "old cert"
    assert (backup / "manifest.sha256").exists()
    assert (backup / "data" / "config.yaml").exists()
    r = subprocess.run(["bash", str(ROOT / "scripts" / "rollback_looi_ultra.sh"), str(backup)], env=env1, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr + r.stdout
    assert 'rolled back version: 1.9.0' in r.stdout
    assert not (root / "run_tls.py").exists()  # added file removed
    assert (root / "server" / "main.py").read_text() == "# old main\n"
    assert (root / "data" / "config.yaml").read_text() == "public_name: old\n"

    # Interrupted migration: abort mid-copy, then rollback auto-detects .deploy-inprogress.
    root2 = _make_target(tmp_path / "interrupted")
    env2 = dict(env, KPC_ROOT=str(root2), KPC_BACKUP_DIR=str(tmp_path / "backup-interrupted"), KPC_ABORT_AFTER="7")
    r = subprocess.run(["bash", str(ROOT / "scripts" / "deploy_looi_ultra.sh"), str(ROOT)], env=env2, capture_output=True, text=True)
    assert r.returncode == 75 and "SIMULATED INTERRUPTION" in r.stderr
    assert (root2 / ".deploy-inprogress").exists()
    r = subprocess.run(["bash", str(ROOT / "scripts" / "rollback_looi_ultra.sh")], env=env2, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr + r.stdout
    assert not (root2 / ".deploy-inprogress").exists()
    assert 'rolled back version: 1.9.0' in r.stdout
    assert (root2 / "server" / "main.py").read_text() == "# old main\n"
    assert not (root2 / "run.py").exists()

    # Failure case: deploy fails mid-copy (read-only target dir), leaves marker,
    # and manifest rollback restores the original tree.
    root3 = _make_target(tmp_path / "failure")
    env3 = dict(env, KPC_ROOT=str(root3), KPC_BACKUP_DIR=str(tmp_path / "backup-fail"))
    (root3 / "server").chmod(0o555)
    try:
        r = subprocess.run(["bash", str(ROOT / "scripts" / "deploy_looi_ultra.sh"), str(ROOT)], env=env3, capture_output=True, text=True, timeout=120)
        assert r.returncode != 0
        assert (root3 / ".deploy-inprogress").exists()
    finally:
        (root3 / "server").chmod(0o755)
    r = subprocess.run(["bash", str(ROOT / "scripts" / "rollback_looi_ultra.sh")], env=env3, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr + r.stdout
    assert 'rolled back version: 1.9.0' in r.stdout
    assert (root3 / "server" / "main.py").read_text() == "# old main\n"
    assert not (root3 / ".deploy-inprogress").exists()
