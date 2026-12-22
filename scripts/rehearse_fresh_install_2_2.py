#!/usr/bin/env python3
"""Rehearse a fresh Pocket Companion 2.2 install in a disposable directory.

Uses only synthetic localhost fixtures. Does not call paid services, does not
touch production :7475, and does not install systemd units.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIVE_VENV = ROOT.parent / "Kayock-Pocket-Companion" / ".venv"
PYTHON = str(LIVE_VENV / "bin" / "python") if (LIVE_VENV / "bin" / "python").exists() else sys.executable

import httpx  # noqa: E402
import yaml  # noqa: E402


class FixtureHandler(BaseHTTPRequestHandler):
    kind = "ollama"

    def log_message(self, *a):
        return

    def _send(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/tags" and self.kind == "ollama":
            self._send(200, json.dumps({"models": [{"name": "tinyllama:fake", "model": "tinyllama:fake", "size": 638000000,
                "details": {"family": "llama", "parameter_size": "1.1B", "quantization_level": "Q4_K_M"}}]}).encode())
            return
        if path == "/api/version" and self.kind == "ollama":
            self._send(200, b'{"version":"0.0-test"}')
            return
        if path == "/api/ps" and self.kind == "ollama":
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
        n = int(self.headers.get("Content-Length") or 0)
        if n:
            self.rfile.read(n)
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
            self._send(200, b"RIFF" + b"\x00" * 40, "audio/wav")
            return
        self._send(404, b'{"error":"not found"}')


def start_fixture(kind: str) -> tuple[ThreadingHTTPServer, str]:
    handler = type("H", (FixtureHandler,), {"kind": kind})
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wait_url(url: str, *, verify: object = True, timeout: float = 15.0) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with httpx.Client(timeout=1.0, verify=verify) as c:
                if c.get(url).status_code == 200:
                    return True
        except Exception:
            time.sleep(0.25)
    return False


def copy_project(dest: Path) -> None:
    for sub in ("server", "web", "deploy", "scripts"):
        shutil.copytree(ROOT / sub, dest / sub, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    for name in ("config.example.yaml", "config.portable.example.yaml", "config.lab.example.yaml", "requirements.txt", "run.py", "run_tls.py"):
        shutil.copy2(ROOT / name, dest / name)
    os.chmod(dest / "deploy" / "install.sh", 0o755)
    venv = dest / ".venv"
    if LIVE_VENV.exists():
        os.symlink(LIVE_VENV, venv)
    else:
        os.symlink(Path(PYTHON).resolve().parents[1], venv)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", action="store_true", help="Keep the temporary install directory")
    ap.add_argument("--report", default="", help="Write JSON report to this path")
    args = ap.parse_args()

    base = Path(tempfile.mkdtemp(prefix="kpc-rehearsal-2.2-"))
    results: list[dict] = []

    def record(step: str, ok: bool, detail: str = ""):
        results.append({"step": step, "ok": bool(ok), "detail": detail})
        print(f"[{'PASS' if ok else 'FAIL'}] {step}: {detail}")

    def scenario(name: str, fn):
        try:
            detail = fn()
            record(name, True, detail or "")
        except Exception as exc:
            record(name, False, f"{type(exc).__name__}: {exc}")
            traceback.print_exc()

    fixtures = []
    procs = []
    try:
        root = base / "install"
        root.mkdir(parents=True)
        copy_project(root)
        http_port, tls_port = free_port(), free_port()

        # ---------- 1. fresh installer ----------
        def step_install():
            env = os.environ.copy()
            env.update({
                "KPC_SKIP_PIP": "1",
                "KPC_INSTALL_SYSTEMD": "0",
                "KPC_PORT": str(http_port),
                "KPC_TLS_PORT": str(tls_port),
                "KPC_LAN_IP": "127.0.0.1",
                "KPC_PYTHON": PYTHON,
            })
            r = subprocess.run(["bash", "deploy/install.sh"], cwd=str(root), env=env, capture_output=True, text=True, timeout=90)
            if r.returncode != 0:
                raise RuntimeError(f"installer exit {r.returncode}: {r.stdout[-500:]} {r.stderr[-500:]}")
            cfg = (root / "data" / "config.yaml").read_text(encoding="utf-8")
            for bad in ("10.0.0.45", "10.0.0.202", "als-bryce", "Bryce"):
                assert bad not in cfg, f"lab value {bad} in fresh config"
            assert (root / "data" / "config.yaml").is_file()
            assert (root / "certs" / "server.crt").is_file() and (root / "certs" / "server.key").is_file()
            mode = (root / "certs" / "server.key").stat().st_mode & 0o777
            assert mode == 0o600, f"key mode {oct(mode)}"
            r2 = subprocess.run(["openssl", "x509", "-in", str(root / "certs" / "server.crt"), "-noout", "-text"], capture_output=True, text=True)
            assert r2.returncode == 0 and "IP Address:127.0.0.1" in r2.stdout
            return "generic config, verified cert with SAN, key mode 0600, no lab values"

        scenario("fresh installer on disposable environment", step_install)

        # ---------- start temporary server + fixtures ----------
        env_app = os.environ.copy()
        env_app.update({
            "KPC_DATA_DIR": str(root / "data"),
            "KPC_CERT_DIR": str(root / "certs"),
            "KPC_SAMWISE_BRIDGE_TOKEN": "",
        })

        def start_app():
            p = subprocess.Popen(
                [PYTHON, "-m", "uvicorn", "server.main:app", "--host", "127.0.0.1", "--port", str(http_port)],
                cwd=str(root), env=env_app, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            )
            procs.append(p)
            assert wait_url(f"http://127.0.0.1:{http_port}/api/health"), "HTTP app did not start"
            t = subprocess.Popen([PYTHON, "run_tls.py"], cwd=str(root), env=env_app, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            procs.append(t)
            assert wait_url(f"https://127.0.0.1:{tls_port}/api/health", verify=str(root / "certs" / "server.crt")), "TLS proxy did not start"
            return p, t

        app_proc, tls_proc = start_app()
        base_url = f"http://127.0.0.1:{http_port}"
        client = httpx.Client(base_url=base_url, timeout=30.0)

        def scenario_fresh_status():
            h = client.get("/api/health").json()
            assert h["version"] == "2.2.0-rc1"
            assert h["inference_mode"] == "local-allowed"
            st = client.get("/api/setup/status").json()
            assert st["setup"]["completed"] is False
            assert st["deployment"]["mode"] == "standalone"
            caps = st["capabilities"]
            assert caps["chat"]["state"] == "not_configured"
            assert caps["voice_output"]["state"] == "not_configured"
            assert caps["speech_input"]["state"] == "not_configured"
            assert caps["vision"]["state"] == "not_configured"
            assert caps["internet"]["state"] == "intentionally_disabled"
            assert caps["offline_tools"]["state"] == "ready"
            assert client.get("/setup").status_code == 200
            return "fresh status, capability labels, offline tools ready, /setup served"

        scenario("fresh install status and text-only capability labels", scenario_fresh_status)

        # ---------- fixtures ----------
        ollama_srv, ollama_url = start_fixture("ollama")
        llama_srv, llama_url = start_fixture("llama_cpp")
        tts_srv, tts_url = start_fixture("tts")
        stt_srv, stt_url = start_fixture("stt")
        fixtures = [ollama_srv, llama_srv, tts_srv, stt_srv]

        def scenario_discover():
            disc = client.post("/api/setup/discover", json={"mode": "standalone", "endpoints": [ollama_url, llama_url]}).json()
            by = {e["url"]: e for e in disc["endpoints"]}
            assert by[ollama_url]["ok"] and by[ollama_url]["kind"] == "ollama"
            assert by[llama_url]["ok"] and by[llama_url]["kind"] == "llama_cpp"
            assert any(m["id"] == "tinyllama:fake" for m in by[ollama_url]["models"])
            assert by[llama_url]["models"][0]["id"] == "fake-llama"
            disc_lan = client.post("/api/setup/discover", json={"mode": "lan", "endpoints": [ollama_url]}).json()
            lan = {e["url"]: e for e in disc_lan["endpoints"]}[ollama_url]
            assert lan["ok"] and not lan["usable"]
            return "Ollama and llama.cpp catalogs discovered; LAN mode marks local endpoint unusable"

        scenario("model discovery (synthetic Ollama + llama.cpp)", scenario_discover)

        def scenario_ollama_only():
            r = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "ollama", "base_url": ollama_url, "model": "tinyllama:fake",
                "voice": {"enabled": False, "base_url": ""}, "stt": {"enabled": False, "base_url": ""},
                "vision": {"enabled": False}, "tools": {"internet_enabled": False},
            })
            assert r.status_code == 200, r.text
            body = r.json()
            assert body["setup"]["completed"] is True and body["backup_file"]
            assert body["capabilities"]["chat"]["state"] == "ready"
            chat = client.post("/api/chat", json={"message": "hello", "device_id": "r1", "stream": False})
            assert chat.status_code == 200, chat.text
            assert "from fake ollama" in chat.json()["reply"]
            sp = client.post("/api/speak", json={"text": "hi"})
            assert sp.status_code == 503 and "Text chat works" in sp.json()["detail"]
            return "Ollama-only chat works; text-only mode has clear optional TTS message"

        scenario("Ollama-only + text-only mode", scenario_ollama_only)

        def scenario_llama_only():
            r = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "llama_cpp", "base_url": llama_url, "model": "fake-llama",
                "voice": {"enabled": False}, "stt": {"enabled": False}, "vision": {"enabled": False},
            })
            assert r.status_code == 200, r.text
            ms = client.get("/api/model/status").json()
            assert ms["selected_provider"] == "llama_cpp" and ms["selected"] == "fake-llama" and ms["state"] == "ready"
            chat = client.post("/api/chat", json={"message": "hello", "device_id": "r1", "stream": False})
            assert chat.status_code == 200, chat.text
            assert "from fake llama" in chat.json()["reply"]
            return "llama.cpp-only chat works and model status reports selected/actual"

        scenario("llama.cpp-only", scenario_llama_only)

        def scenario_partial():
            r = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "ollama", "base_url": ollama_url, "model": "tinyllama:fake",
                "voice": {"enabled": True, "base_url": tts_url, "default_voice": "fake"},
                "stt": {"enabled": True, "base_url": stt_url},
                "vision": {"enabled": False}, "tools": {"internet_enabled": True, "weather_location": "Test City"},
            })
            assert r.status_code == 200, r.text
            caps = r.json()["capabilities"]
            assert caps["chat"]["state"] == "ready" and caps["voice_output"]["state"] == "ready"
            assert caps["speech_input"]["state"] == "ready" and caps["vision"]["state"] == "not_configured"
            assert caps["internet"]["state"] == "ready"
            sp = client.post("/api/speak", json={"text": "hello"})
            assert sp.status_code == 200 and sp.content.startswith(b"RIFF")
            return "partial services: chat+voice+STT enabled, vision not configured, internet enabled"

        scenario("partial services (voice + STT, no vision)", scenario_partial)

        def scenario_missing():
            r = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "ollama", "base_url": "http://127.0.0.1:9", "model": "tinyllama:fake",
                "voice": {"enabled": False}, "stt": {"enabled": False}, "vision": {"enabled": False},
            })
            assert r.status_code == 200
            caps = r.json()["capabilities"]
            assert caps["chat"]["state"] == "unavailable", caps["chat"]
            assert caps["offline_tools"]["state"] == "ready"
            chat = client.post("/api/chat", json={"message": "hi", "device_id": "r1", "stream": False})
            assert chat.status_code == 503 and "Open Setup" in chat.json()["detail"]
            assert client.post("/api/games/start", json={"game": "trivia", "device_id": "r1"}).status_code == 200
            assert client.get("/api/tools/config").json()["core_works_offline"] is True
            assert client.get("/api/memory/facts").status_code == 200
            return "missing model is unavailable and actionable; offline tools/games/memory still ready"

        scenario("missing services and offline tools", scenario_missing)

        def scenario_offline_use():
            # Restore a working model then stop its fixture to simulate outage.
            r = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "ollama", "base_url": ollama_url, "model": "tinyllama:fake",
                "voice": {"enabled": False}, "stt": {"enabled": False}, "vision": {"enabled": False},
                "tools": {"internet_enabled": False},
            })
            assert r.status_code == 200
            # Simulate outage with an unreachable port while offline tools are used.
            r2 = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "ollama", "base_url": "http://127.0.0.1:9", "model": "tinyllama:fake",
                "voice": {"enabled": False}, "stt": {"enabled": False}, "vision": {"enabled": False},
                "tools": {"internet_enabled": False},
            })
            assert r2.status_code == 200
            st = client.get("/api/setup/status").json()
            assert st["capabilities"]["offline_tools"]["state"] == "ready"
            assert st["capabilities"]["memory"]["state"] == "ready"
            assert st["capabilities"]["internet"]["state"] == "intentionally_disabled"
            # Offline operations that need no network.
            g = client.post("/api/games/start", json={"game": "trivia", "device_id": "r1"})
            assert g.status_code == 200
            fact = client.post("/api/memory/facts", json={"content": "rehearsal offline fact", "device_id": "r1"})
            assert fact.status_code == 200
            return "model outage keeps offline tools, memory and games working; internet off is intentional"

        scenario("offline use during model outage", scenario_offline_use)

        def scenario_tls():
            # Invalid/untrusted TLS must fail, never bypass.
            try:
                httpx.get(f"https://127.0.0.1:{tls_port}/api/health", verify=True, timeout=5.0)
                raise AssertionError("untrusted self-signed TLS unexpectedly accepted")
            except (httpx.ConnectError, ssl.SSLError, httpx.ConnectTimeout) as exc:
                if isinstance(exc, AssertionError):
                    raise
                err = exc
            # Trusted CA (the installer cert) succeeds on IP SAN.
            good = httpx.get(f"https://127.0.0.1:{tls_port}/api/health", verify=str(root / "certs" / "server.crt"), timeout=5.0)
            assert good.status_code == 200 and good.json()["version"] == "2.2.0-rc1"
            # Plain HTTP to TLS port fails, no downgrade.
            try:
                httpx.get(f"http://127.0.0.1:{tls_port}/api/health", timeout=5.0)
                raise AssertionError("HTTP request to TLS port succeeded")
            except Exception as exc:
                if isinstance(exc, AssertionError):
                    raise
            return "untrusted TLS rejected; trusted installer cert accepted for 127.0.0.1; no TLS bypass/downgrade"

        scenario("invalid/untrusted TLS and verified certificate", scenario_tls)

        def scenario_migration():
            # Use a copy of the real lab configuration if present (no secrets printed).
            src = ROOT.parent / "Kayock-Pocket-Companion" / "data" / "config.yaml"
            src_text = src.read_text(encoding="utf-8") if src.is_file() else (ROOT / "config.lab.example.yaml").read_text(encoding="utf-8")
            mig = base / "migration"
            mig.mkdir()
            (mig / "config.yaml").write_text(src_text, encoding="utf-8")
            code = r"""
import copy, json, yaml
from pathlib import Path
from server.config import load_config, local_inference_allowed, RUNTIME_CONFIG
from server import setup as setup_mod, providers as prov
from server.main import _default_chat_provider
before = yaml.safe_load(RUNTIME_CONFIG.read_text(encoding="utf-8"))
cfg = load_config()
st = setup_mod.setup_status(cfg)
out = {
  "allow_local": local_inference_allowed(cfg),
  "existing": st["existing_configuration"],
  "completed": st["completed"],
  "default_provider": _default_chat_provider(cfg),
  "ollama_base": cfg["providers"]["ollama"].get("base_url"),
  "llama_base": cfg["providers"]["llama_cpp"].get("base_url"),
  "llama_model": cfg["providers"]["llama_cpp"].get("default_model"),
  "ollama_require_remote": cfg["providers"]["ollama"].get("require_remote"),
  "vision_enabled": cfg.get("vision", {}).get("enabled"),
  "vision_ssh": cfg.get("vision", {}).get("ssh_host"),
  "companion_name": (cfg.get("companion") or {}).get("name"),
  "auth_preserved": (cfg.get("auth") or {}),
}
# Local inference must stay blocked for the migrated lab policy.
blocked = False
try:
    prov.assert_remote_inference_url("http://127.0.0.1:11434", cfg, "chat")
except prov.LocalInferenceBlocked:
    blocked = True
out["local_blocked"] = blocked
# Explicit setup change must back up config and keep unrelated sections.
keep = copy.deepcopy(cfg)
keep["providers"]["ollama"]["base_url"] = "http://127.0.0.1:11434"
keep["providers"]["ollama"]["default_model"] = "test:model"
res = setup_mod.apply_setup(keep, {"mode": "standalone", "provider": "ollama", "base_url": "http://127.0.0.1:11434", "model": "test:model"})
after = yaml.safe_load(RUNTIME_CONFIG.read_text(encoding="utf-8"))
out["backup_made"] = bool(res.get("backup_file"))
out["after_allow_local"] = after["deployment"]["allow_local_inference"]
out["after_privacy"] = after.get("privacy")
out["after_companion_name"] = (after.get("companion") or {}).get("name")
out["after_auth"] = after.get("auth")
print(json.dumps(out))
"""
            env = os.environ.copy()
            env["KPC_DATA_DIR"] = str(mig)
            r = subprocess.run([PYTHON, "-c", code], cwd=str(root), env=env, capture_output=True, text=True, timeout=60)
            assert r.returncode == 0, r.stderr
            out = json.loads(r.stdout.strip().splitlines()[-1])
            assert out["allow_local"] is False and out["existing"] is True and out["completed"] is True
            assert out["local_blocked"] is True
            assert out["default_provider"] == "llama_cpp"
            assert out["llama_model"] == "als-bryce-q4km"
            assert out["ollama_require_remote"] is True
            assert out["vision_enabled"] is True and out["vision_ssh"] == "kayock@10.0.0.45"
            assert out["backup_made"] is True and out["after_allow_local"] is True
            before_privacy = yaml.safe_load(src_text).get("privacy") or {}
            after_privacy = out["after_privacy"] or {}
            for k, v in before_privacy.items():
                assert after_privacy.get(k) == v, f"privacy.{k} changed"
            assert out["after_companion_name"] == out["companion_name"]
            # Also verify migration of the current preview config if visible.
            return "legacy lab config values/policy preserved; explicit change backed up and kept unrelated sections"

        scenario("migration of current lab configuration", scenario_migration)

        def scenario_restart():
            # Configure working Ollama + save a fact, restart both processes, verify persistence.
            r = client.post("/api/setup/apply", json={
                "mode": "standalone", "provider": "ollama", "base_url": ollama_url, "model": "tinyllama:fake",
                "voice": {"enabled": False}, "stt": {"enabled": False}, "vision": {"enabled": False},
            })
            assert r.status_code == 200
            fact = client.post("/api/memory/facts", json={"content": "restart persistence fact", "device_id": "r1"})
            assert fact.status_code == 200
            client.close()
            for p in (tls_proc, app_proc):
                if p.poll() is None:
                    p.terminate()
                    try:
                        p.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        p.kill()
            procs.clear()
            new_app, new_tls = start_app()
            c2 = httpx.Client(base_url=base_url, timeout=30.0)
            try:
                h = c2.get("/api/health").json()
                assert h["version"] == "2.2.0-rc1" and h["setup_completed"] is True
                st = c2.get("/api/setup/status").json()
                assert st["setup"]["completed"] is True
                assert st["capabilities"]["chat"]["state"] == "ready"
                facts = c2.get("/api/memory/facts").json()
                assert "restart persistence fact" in json.dumps(facts)
                chat = c2.post("/api/chat", json={"message": "after restart", "device_id": "r1", "stream": False})
                assert chat.status_code == 200 and "from fake ollama" in chat.json()["reply"]
                good = httpx.get(f"https://127.0.0.1:{tls_port}/api/health", verify=str(root / "certs" / "server.crt"), timeout=5.0)
                assert good.status_code == 200
            finally:
                c2.close()
            return "server restart preserves setup, model selection, memory facts, chat and HTTPS"

        scenario("recovery after restart", scenario_restart)

    finally:
        for p in procs:
            try:
                if p.poll() is None:
                    p.terminate()
                    p.wait(timeout=5)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass
        for srv in fixtures:
            try:
                srv.shutdown()
                srv.server_close()
            except Exception:
                pass
        if not args.keep:
            shutil.rmtree(base, ignore_errors=True)

    ok_count = sum(1 for r in results if r["ok"])
    failed = [r for r in results if not r["ok"]]
    summary = {"ok": not failed, "passed": ok_count, "failed": len(failed), "results": results, "temp_kept": str(base) if args.keep else ""}
    if args.report:
        Path(args.report).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"\nRehearsal: {ok_count}/{len(results)} scenarios passed.")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
