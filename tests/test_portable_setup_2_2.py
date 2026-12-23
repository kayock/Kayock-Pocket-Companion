"""Pocket Companion 2.2 portable setup, capabilities, installer and Android tests.

Uses synthetic localhost fixtures only. No paid calls and no lab services.
"""
from __future__ import annotations

import copy
import json
import os
import stat
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
SETUP_HTML = (ROOT / "web" / "setup.html").read_text(encoding="utf-8")
SETUP_JS = (ROOT / "web" / "js" / "setup.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")


class _FakeHandler(BaseHTTPRequestHandler):
    kind = "ollama"

    def log_message(self, *args):  # noqa: D401 - silence test server
        return

    def _send(self, code: int, body: bytes, ctype: str = "application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/tags" and self.kind == "ollama":
            self._send(
                200,
                json.dumps(
                    {
                        "models": [
                            {
                                "name": "tinyllama:fake",
                                "model": "tinyllama:fake",
                                "size": 638000000,
                                "details": {
                                    "family": "llama",
                                    "parameter_size": "1.1B",
                                    "quantization_level": "Q4_K_M",
                                },
                            },
                            {"name": "nomic-embed-text:fake", "model": "nomic-embed-text:fake"},
                        ]
                    }
                ).encode(),
            )
            return
        if path == "/api/version":
            self._send(200, b'{"version":"0.0-test"}')
            return
        if path == "/api/ps":
            self._send(200, b'{"models":[]}')
            return
        if path == "/v1/models" and self.kind == "llama_cpp":
            self._send(200, b'{"data":[{"id":"fake-llama"}]}')
            return
        if path == "/health" and self.kind == "llama_cpp":
            self._send(200, b'{"status":"ok"}')
            return
        if path == "/v2/health" and self.kind == "tts":
            self._send(200, b'{"ok":true}')
            return
        if path == "/health" and self.kind == "stt":
            self._send(200, b'{"ok":true,"stt":{"ok":true,"detail":"fake stt ready"}}')
            return
        self._send(404, b'{"error":"not found"}')

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        path = self.path.split("?")[0]
        if path == "/api/chat" and self.kind == "ollama":
            lines = [
                json.dumps({"message": {"content": "Hello "}, "done": False}),
                json.dumps({"message": {"content": "from fake ollama."}, "done": False}),
                json.dumps({"message": {"content": ""}, "done": True}),
            ]
            self._send(200, ("\n".join(lines) + "\n").encode(), "application/x-ndjson")
            return
        if path == "/v1/chat/completions" and self.kind == "llama_cpp":
            chunks = [
                "data: " + json.dumps({"choices": [{"delta": {"content": "Hello "}}]}),
                "data: " + json.dumps({"choices": [{"delta": {"content": "from fake llama."}}]}),
                "data: " + json.dumps({"choices": [{"delta": {}, "finish_reason": "stop"}]}),
                "data: [DONE]",
            ]
            self._send(200, ("\n\n".join(chunks) + "\n\n").encode(), "text/event-stream")
            return
        if path == "/speak" and self.kind == "tts":
            wav = b"RIFF" + b"\x00" * 40
            self._send(200, wav, "audio/wav")
            return
        self._send(404, b'{"error":"not found"}')


@pytest.fixture
def fake_ollama():
    handler = type("H", (_FakeHandler,), {"kind": "ollama"})
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


@pytest.fixture
def fake_llama():
    handler = type("H", (_FakeHandler,), {"kind": "llama_cpp"})
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


@pytest.fixture
def fake_tts():
    handler = type("H", (_FakeHandler,), {"kind": "tts"})
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


@pytest.fixture
def fake_stt():
    handler = type("H", (_FakeHandler,), {"kind": "stt"})
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def _isolate(tmp_path, monkeypatch):
    from server import config as cfgmod
    from server import main as main_mod
    from server import memory as mem

    monkeypatch.setattr(cfgmod, "DATA_DIR", tmp_path)
    monkeypatch.setattr(cfgmod, "RUNTIME_CONFIG", tmp_path / "config.yaml")
    monkeypatch.setattr(cfgmod, "LAST_KNOWN_GOOD", tmp_path / "config.yaml.lkg")
    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "test.db")
    mem.init_db()
    monkeypatch.setattr(main_mod, "_cfg_cache", None)
    return cfgmod, main_mod, mem


def test_portable_templates_have_no_lab_specific_defaults():
    for name in ("config.example.yaml", "config.portable.example.yaml"):
        text = (ROOT / name).read_text(encoding="utf-8")
        for forbidden in ("10.0.0.45", "10.0.0.202", "kayock@", "Bryce", "als-bryce", "am_onyx", "KPC_SAMWISE_BRIDGE_TOKEN="):
            assert forbidden not in text, f"{name} contains {forbidden}"
        data = yaml.safe_load(text)
        assert data["deployment"]["mode"] == "standalone"
        assert data["deployment"]["allow_local_inference"] is True
        assert data["providers"]["ollama"]["base_url"] == ""
        assert data["providers"]["llama_cpp"]["base_url"] == ""
        assert data["vision"]["enabled"] is False
        assert data["tools"]["internet_enabled"] is False
        assert data["auth"]["admin_token"] == ""
    # Lab template keeps explicit remote-only policy.
    lab = yaml.safe_load((ROOT / "config.lab.example.yaml").read_text(encoding="utf-8"))
    assert lab["providers"]["llama_cpp"]["default_model"] == "als-bryce-q4km"
    assert lab["providers"]["llama_cpp"]["require_remote"] is True
    assert lab["providers"]["ollama"]["require_remote"] is True


def test_existing_lab_config_migration_preserves_values_and_policy(tmp_path, monkeypatch):
    cfgmod, main_mod, _ = _isolate(tmp_path, monkeypatch)
    lab = yaml.safe_load((ROOT / "config.lab.example.yaml").read_text(encoding="utf-8"))
    (tmp_path / "config.yaml").write_text(yaml.safe_dump(lab, sort_keys=False), encoding="utf-8")
    # Add explicit production policy settings and user data-like fields.
    loaded = cfgmod.load_config()
    assert loaded["providers"]["llama_cpp"]["base_url"] == "http://10.0.0.45:11435"
    assert loaded["providers"]["llama_cpp"]["default_model"] == "als-bryce-q4km"
    assert loaded["providers"]["ollama"]["require_remote"] is True
    assert loaded["vision"]["ssh_host"] == "kayock@10.0.0.45"
    assert cfgmod.local_inference_allowed(loaded) is False
    from server import setup as setup_mod

    status = setup_mod.setup_status(loaded)
    assert status["completed"] is True
    assert status["existing_configuration"] is True
    assert status["allow_local_inference"] is False
    assert main_mod._default_chat_provider(loaded) == "llama_cpp"
    # Local inference stays blocked for migrated lab config.
    from server import providers as prov

    with pytest.raises(prov.LocalInferenceBlocked):
        prov.assert_remote_inference_url("http://127.0.0.1:11434", loaded, "chat")
    # Explicit setup change writes a backup and leaves unrelated sections intact.
    loaded["companion"]["name"] = "My Pocket"
    loaded["auth"]["admin_token"] = "keep-me"
    loaded["privacy"]["retention_days"] = 17
    res = setup_mod.apply_setup(
        loaded,
        {
            "mode": "standalone",
            "provider": "ollama",
            "base_url": "http://127.0.0.1:11434",
            "model": "qwen2.5:3b",
        },
    )
    assert res["ok"] is True
    assert res["backup_file"].startswith("config.yaml.setup-")
    backups = list(tmp_path.glob("config.yaml.setup-*"))
    assert backups and backups[0].exists()
    saved = yaml.safe_load((tmp_path / "config.yaml").read_text(encoding="utf-8"))
    assert saved["companion"]["name"] == "My Pocket"
    assert saved["auth"]["admin_token"] == "keep-me"
    assert saved["privacy"]["retention_days"] == 17
    assert saved["deployment"]["allow_local_inference"] is True
    assert saved["providers"]["ollama"]["base_url"] == "http://127.0.0.1:11434"
    assert saved["providers"]["ollama"]["default_model"] == "qwen2.5:3b"
    # Legacy lab endpoint values remain persisted (not destroyed) unless explicitly changed.
    assert saved["providers"]["llama_cpp"]["base_url"] == "http://10.0.0.45:11435"


def test_endpoint_validation_and_policy():
    from server import config as cfgmod
    from server import setup as setup_mod

    base = copy.deepcopy(cfgmod.DEFAULTS)
    assert cfgmod.local_inference_allowed(base) is False
    # LAN mode rejects localhost and credentials.
    assert setup_mod.validate_endpoint_url("http://127.0.0.1:11434", allow_local=False)[1]
    assert setup_mod.validate_endpoint_url("http://localhost:11434", allow_local=False)[1]
    assert setup_mod.validate_endpoint_url("http://user:pass@host:11434", allow_local=True)[1]
    assert setup_mod.validate_endpoint_url("ftp://host", allow_local=True)[1]
    assert setup_mod.validate_endpoint_url("http://192.168.1.20:11434", allow_local=False)[0] == "http://192.168.1.20:11434"
    assert setup_mod.validate_endpoint_url("http://127.0.0.1:11434", allow_local=True)[0] == "http://127.0.0.1:11434"
    # Applying a local endpoint in LAN mode is rejected with a clear error.
    with pytest.raises(ValueError, match="single-computer"):
        setup_mod.apply_setup(
            base,
            {"mode": "lan", "provider": "ollama", "base_url": "http://127.0.0.1:11434", "model": "x"},
        )


def test_http_vision_worker_status_analyze_and_lan_policy(monkeypatch):
    import asyncio

    from server import config as cfgmod
    from server import vision as vision_mod

    class VisionHandler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            return

        def _json(self, code, data):
            body = json.dumps(data).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/health":
                self._json(200, {"ok": True, "model": "fake-vl", "ocr": True})
            else:
                self._json(404, {"ok": False})

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            job = json.loads(self.rfile.read(n) or b"{}")
            if self.path == "/analyze":
                self._json(200, {"ok": True, "answer": "A red square with the word STOP.", "ocr_text": "STOP", "model": "fake-vl", "ms_total": 5, "received_mode": job.get("mode")})
            else:
                self._json(404, {"ok": False})

    srv = ThreadingHTTPServer(("127.0.0.1", 0), VisionHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{srv.server_address[1]}"
        vision_mod._state["status"] = None
        vision_mod._state["status_at"] = 0.0
        vision_mod._semaphores.clear()
        vision_mod._result_cache.clear()
        cfg = copy.deepcopy(cfgmod.DEFAULTS)
        cfg["deployment"] = {"mode": "standalone", "allow_local_inference": True, "profile": "standalone"}
        cfg["vision"].update({"enabled": True, "transport": "http", "base_url": url, "cache_ttl_sec": 0})
        st = asyncio.run(vision_mod.status(cfg))
        assert st["state"] == "healthy" and st["ok"] is True
        out = asyncio.run(vision_mod.analyze(cfg, b"\xff\xd8\xff" + b"x" * 64, question="what is written?", mode="label"))
        assert out["ok"] is True and "red square" in out["answer"] and out["ocr_text"] == "STOP"
        assert out["received_mode"] == "label"
        # Same localhost URL is blocked in distributed LAN/remote-only mode.
        lan = copy.deepcopy(cfg)
        lan["deployment"] = {"mode": "lan", "allow_local_inference": False, "profile": "lan"}
        vision_mod._state["status"] = None
        vision_mod._state["status_at"] = 0.0
        st2 = asyncio.run(vision_mod.status(lan))
        assert st2["state"] == "disabled" and st2["ok"] is False
        with pytest.raises(vision_mod.VisionUnavailable, match="LAN/remote-only"):
            asyncio.run(vision_mod.analyze(lan, b"\xff\xd8\xff" + b"x" * 64, question="what?"))
    finally:
        srv.shutdown()
        srv.server_close()


def test_fresh_setup_discovery_apply_and_capabilities(tmp_path, monkeypatch, fake_ollama, fake_llama):
    cfgmod, main_mod, _ = _isolate(tmp_path, monkeypatch)
    client = TestClient(main_mod.app)
    # Fresh install uses portable defaults; no machine-specific lab URL.
    st = client.get("/api/setup/status").json()
    assert st["setup"]["completed"] is False
    assert st["setup"]["existing_configuration"] is False
    assert st["deployment"]["mode"] == "standalone"
    assert st["deployment"]["allow_local_inference"] is True
    caps = st["capabilities"]
    assert caps["chat"]["state"] == "not_configured"
    assert caps["voice_output"]["state"] == "not_configured"
    assert caps["speech_input"]["state"] == "not_configured"
    assert caps["vision"]["state"] == "not_configured"
    assert caps["internet"]["state"] == "intentionally_disabled"
    assert caps["offline_tools"]["state"] == "ready"
    assert "intentional" in caps["internet"]["detail"].lower()

    # Discovery finds Ollama and llama.cpp catalogs from explicit endpoints.
    disc = client.post("/api/setup/discover", json={"mode": "standalone", "endpoints": [fake_ollama, fake_llama]}).json()
    by_url = {e["url"]: e for e in disc["endpoints"]}
    assert by_url[fake_ollama]["ok"] and by_url[fake_ollama]["kind"] == "ollama"
    assert any(m["id"] == "tinyllama:fake" for m in by_url[fake_ollama]["models"])
    assert any(m["embedding_only"] for m in by_url[fake_ollama]["models"])
    assert by_url[fake_llama]["ok"] and by_url[fake_llama]["kind"] == "llama_cpp"
    assert by_url[fake_llama]["models"][0]["id"] == "fake-llama"
    assert by_url[fake_ollama]["usable"] and by_url[fake_llama]["usable"]

    # LAN mode does not allow local endpoints.
    disc_lan = client.post("/api/setup/discover", json={"mode": "lan", "endpoints": [fake_ollama]}).json()
    lan_ep = {e["url"]: e for e in disc_lan["endpoints"]}[fake_ollama]
    assert lan_ep["ok"] is True and lan_ep["usable"] is False

    # Connection test passes for a listed model and fails for a missing one.
    ok = client.post(
        "/api/setup/test",
        json={"mode": "standalone", "provider": "ollama", "base_url": fake_ollama, "model": "tinyllama:fake"},
    ).json()
    assert ok["ok"] is True and ok["detected_kind"] == "ollama"
    bad = client.post(
        "/api/setup/test",
        json={"mode": "standalone", "provider": "ollama", "base_url": fake_ollama, "model": "missing:model"},
    ).json()
    assert bad["ok"] is False

    # Apply Ollama-only + text-only mode.
    applied = client.post(
        "/api/setup/apply",
        json={
            "mode": "standalone",
            "provider": "ollama",
            "base_url": fake_ollama,
            "model": "tinyllama:fake",
            "voice": {"enabled": False, "base_url": ""},
            "stt": {"enabled": False, "base_url": ""},
            "vision": {"enabled": False},
            "tools": {"internet_enabled": False},
        },
    )
    assert applied.status_code == 200, applied.text
    body = applied.json()
    assert body["ok"] and body["setup"]["completed"] is True
    assert body["backup_file"]
    assert "config" not in body
    caps2 = body["capabilities"]
    assert caps2["chat"]["state"] == "ready"
    assert caps2["voice_output"]["state"] == "not_configured"
    assert caps2["vision"]["state"] == "not_configured"

    # Text-only chat works through the synthetic Ollama server.
    r = client.post("/api/chat", json={"message": "hello", "device_id": "t1", "stream": False})
    assert r.status_code == 200, r.text
    assert "from fake ollama" in r.json()["reply"]
    # TTS endpoint clearly reports optional feature missing (not a crash).
    sp = client.post("/api/speak", json={"text": "hi"})
    assert sp.status_code == 503 and "Text chat works" in sp.json()["detail"]
    # Offline tools still work without voice/vision/internet.
    assert client.get("/api/tools/config").json()["core_works_offline"] is True
    assert client.post("/api/games/start", json={"game": "trivia", "device_id": "t1"}).status_code == 200

    # Switch to llama.cpp-only and verify text chat.
    applied2 = client.post(
        "/api/setup/apply",
        json={"mode": "standalone", "provider": "llama_cpp", "base_url": fake_llama, "model": "fake-llama"},
    )
    assert applied2.status_code == 200, applied2.text
    r2 = client.post("/api/chat", json={"message": "hello again", "device_id": "t1", "stream": False})
    assert r2.status_code == 200, r2.text
    assert "from fake llama" in r2.json()["reply"]
    status = client.get("/api/model/status").json()
    assert status["selected_provider"] == "llama_cpp" and status["selected"] == "fake-llama"
    assert status["state"] == "ready"


def test_partial_services_and_missing_services_behaviour(tmp_path, monkeypatch, fake_ollama, fake_tts, fake_stt):
    cfgmod, main_mod, _ = _isolate(tmp_path, monkeypatch)
    client = TestClient(main_mod.app)
    # Enable only voice output and Ollama.
    res = client.post(
        "/api/setup/apply",
        json={
            "mode": "standalone",
            "provider": "ollama",
            "base_url": fake_ollama,
            "model": "tinyllama:fake",
            "voice": {"enabled": True, "base_url": fake_tts, "default_voice": "fake"},
            "stt": {"enabled": True, "base_url": fake_stt},
            "vision": {"enabled": False},
            "tools": {"internet_enabled": True, "weather_location": "Test City"},
        },
    )
    assert res.status_code == 200, res.text
    caps = res.json()["capabilities"]
    assert caps["chat"]["state"] == "ready"
    assert caps["voice_output"]["state"] == "ready"
    assert caps["speech_input"]["state"] == "ready"
    assert caps["vision"]["state"] == "not_configured"
    assert caps["internet"]["state"] == "ready"
    sp = client.post("/api/speak", json={"text": "hello"})
    assert sp.status_code == 200 and sp.content.startswith(b"RIFF")

    # Missing configured service is unavailable, not silently replaced.
    res2 = client.post(
        "/api/setup/apply",
        json={
            "mode": "standalone",
            "provider": "ollama",
            "base_url": "http://127.0.0.1:9",
            "model": "tinyllama:fake",
            "voice": {"enabled": False},
            "stt": {"enabled": False},
            "vision": {"enabled": False},
        },
    )
    assert res2.status_code == 200
    caps2 = res2.json()["capabilities"]
    assert caps2["chat"]["state"] == "unavailable"
    assert caps2["offline_tools"]["state"] == "ready"
    r = client.post("/api/chat", json={"message": "hi", "device_id": "t1", "stream": False})
    assert r.status_code == 503 and "Open Setup" in r.json()["detail"]
    # Other features still work offline.
    assert client.post("/api/games/start", json={"game": "trivia", "device_id": "t1"}).status_code == 200
    assert client.get("/api/memory/facts").status_code == 200


def test_config_endpoint_disallows_remote_only_local_model_in_lan(tmp_path, monkeypatch):
    cfgmod, main_mod, _ = _isolate(tmp_path, monkeypatch)
    client = TestClient(main_mod.app)
    bad = client.post(
        "/api/setup/apply",
        json={"mode": "lan", "provider": "ollama", "base_url": "http://127.0.0.1:11434", "model": "x"},
    )
    assert bad.status_code == 400 and "single-computer" in bad.json()["detail"]
    # Config file was not changed by the rejected request.
    saved = yaml.safe_load((tmp_path / "config.yaml").read_text(encoding="utf-8"))
    assert saved["setup"]["completed"] is False


def test_admin_token_required_for_setup_writes_when_configured(tmp_path, monkeypatch):
    cfgmod, main_mod, _ = _isolate(tmp_path, monkeypatch)
    (tmp_path / "config.yaml").write_text(
        yaml.safe_dump({"auth": {"admin_token": "secret-token"}, "deployment": {"allow_local_inference": True}}),
        encoding="utf-8",
    )
    monkeypatch.setattr(main_mod, "_cfg_cache", None)
    main_mod.reload_cfg()
    client = TestClient(main_mod.app)
    r = client.post("/api/setup/apply", json={"mode": "standalone", "provider": "none"})
    assert r.status_code == 401
    r2 = client.post(
        "/api/setup/apply",
        headers={"X-KPC-Token": "secret-token"},
        json={"mode": "standalone", "provider": "none"},
    )
    assert r2.status_code == 200


def test_wizard_dashboard_ui_wiring_and_mobile():
    for token in (
        "setupWizard",
        "dashboard",
        "capabilitiesGrid",
        "modeStandalone",
        "modeLan",
        "scanBtn",
        "endpointList",
        "modelSelect",
        "voiceEnabled",
        "sttEnabled",
        "visionEnabled",
        "internetEnabled",
        "applyBtn",
        "testBtn",
        "Offline internet mode is intentional",
        "works as text-only chat",
        "Kayock Voice",
    ):
        assert token in SETUP_HTML, token
    # No external scripts/CDNs in the setup page.
    assert "http://" not in SETUP_HTML.split("<body", 1)[0]
    assert "<script src=\"http" not in SETUP_HTML
    # Capability states are styled; JS renders the server state dynamically.
    assert "cap-state" in SETUP_JS and "replace(/_/g" in SETUP_JS
    for state in ("ready", "not_configured", "unavailable", "intentionally_disabled"):
        assert state in (ROOT / "web" / "css" / "setup.css").read_text(encoding="utf-8")
    # Mobile layout rules and 44px touch targets exist.
    css = (ROOT / "web" / "css" / "setup.css").read_text(encoding="utf-8")
    assert "@media (max-width: 640px)" in css and "min-height: 44px" in css
    # Main shell links to setup and shows a banner when no model is connected.
    assert 'id="setupBtn"' in INDEX and 'id="setupBanner"' in INDEX
    assert 'location.href = "/setup"' in APP and "/api/capabilities" in APP
    assert 'href="/setup"' in SETTINGS and "/api/capabilities" in SETTINGS
    # Service worker caches setup shell.
    assert '"/setup"' in SW and '"/js/setup.js"' in SW and '"/css/setup.css"' in SW
    assert 'kpc-shell-v2.3.0-rc4' in SW
    # JS syntax check with Node.
    node = subprocess.run(["node", "--check", str(ROOT / "web" / "js" / "setup.js")], capture_output=True, text=True)
    assert node.returncode == 0, node.stderr


def test_android_android_first_run_errors_and_tls_rules():
    strings = (ROOT / "android/app/src/main/res/values/strings.xml").read_text(encoding="utf-8")
    for key in ("test_tls_untrusted", "test_host_not_found", "test_timeout", "test_connect_failed", "status_first_run"):
        assert f'name="{key}"' in strings, key
    for token in ("never bypassed", "TLS certificate is not trusted", "same Wi-Fi/LAN"):
        assert token.lower() in strings.lower(), token
    settings_java = (ROOT / "android/app/src/main/java/com/kayock/pocketcompanion/SettingsActivity.java").read_text(encoding="utf-8")
    assert "describeFailure" in settings_java and "SSLException" in settings_java
    assert "proceed()" not in settings_java
    main_java = (ROOT / "android/app/src/main/java/com/kayock/pocketcompanion/MainActivity.java").read_text(encoding="utf-8")
    assert "needsInitialSetup" in main_java and "first_run" in main_java
    config_java = (ROOT / "android/app/src/main/java/com/kayock/pocketcompanion/PocketConfig.java").read_text(encoding="utf-8")
    assert "10.0.0.202" not in config_java and "pocket.local" in config_java
    proc = subprocess.run([sys.executable, str(ROOT / "android" / "scripts" / "static_check.py")], capture_output=True, text=True)
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_installer_docs_and_scripts_present_and_syntax_ok():
    install = ROOT / "deploy" / "install.sh"
    mode = install.stat().st_mode
    assert mode & stat.S_IXUSR
    chk = subprocess.run(["bash", "-n", str(install)], capture_output=True, text=True)
    assert chk.returncode == 0, chk.stderr
    help_out = subprocess.run(["bash", str(install), "--help"], capture_output=True, text=True)
    assert help_out.returncode == 0 and "--no-systemd" in help_out.stdout
    for rel in (
        "deploy/install_windows.ps1",
        "deploy/Dockerfile",
        "deploy/docker-compose.yml",
        "scripts/diagnose.py",
        "docs/GETTING_STARTED_2.2.md",
        "docs/SETUP_2.2.md",
        "docs/COMPATIBILITY_MATRIX_2.2.md",
        "docs/TROUBLESHOOTING_2.2.md",
        "docs/TIM_PROMPT_2.2.md",
        "docs/INSTALL_LINUX_2.2.md",
        "docs/WINDOWS_2.2.md",
        "docs/DOCKER_2.2.md",
        "docs/VERIFICATION_2.2.md",
        "docs/RELEASE_NOTES_2.2.0.md",
        "docs/ROLLBACK_2.2.md",
        "docs/assets/setup-flow-2.2.svg",
    ):
        assert (ROOT / rel).is_file(), f"missing {rel}"
    # Installer must not embed lab-specific defaults.
    text = install.read_text(encoding="utf-8")
    for forbidden in ("10.0.0.45", "10.0.0.202", "Bryce"):
        assert forbidden not in text
    # Diagnostics script compiles.
    py = subprocess.run([sys.executable, "-m", "py_compile", str(ROOT / "scripts" / "diagnose.py")], capture_output=True, text=True)
    assert py.returncode == 0, py.stderr
