#!/usr/bin/env python3
"""Disposable lifecycle rehearsal for Pocket Companion 2.2.0.

Verifies:
  1. Fresh install with installer-generated systemd unit files (no systemctl),
     real server start, setup/text-only save, memory fact, restart persistence,
     then uninstall that removes only unit files and keeps user data/config/certs.
  2. Upgrade from tag v2.1.0 to current 2.2.0 using the manifest deploy script,
     preserving an existing lab config (remote-only policy, Bryce default,
     voices, STT, vision, embeddings, Bridge token env), certificates, env file
     and SQLite memory fact.
  3. Manifest rollback restores v2.1.0, removes added 2.2 files, and keeps all
     user data/config/certs unchanged.

All work happens in a temporary directory. systemctl is never called.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
PYTHON = sys.executable
LIVE_VENV = Path("/home/kayock/Kayock-Pocket-Companion/.venv")


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def wait_health(url: str, timeout: float = 15.0) -> dict:
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            r = httpx.get(url, timeout=1.5)
            if r.status_code == 200:
                return r.json()
        except Exception as exc:  # noqa: BLE001
            last = exc
        time.sleep(0.25)
    raise RuntimeError(f"server did not become healthy at {url}: {last}")


def copy_runtime(dest: Path) -> None:
    for sub in ("server", "web", "deploy", "scripts"):
        shutil.copytree(ROOT / sub, dest / sub, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    for name in (
        "config.example.yaml",
        "config.portable.example.yaml",
        "config.lab.example.yaml",
        "requirements.txt",
        "run.py",
        "run_tls.py",
    ):
        shutil.copy2(ROOT / name, dest / name)
    os.chmod(dest / "deploy" / "install.sh", 0o755)
    os.chmod(dest / "deploy" / "uninstall.sh", 0o755)
    os.chmod(dest / "deploy" / "docker-entrypoint.sh", 0o755)
    if LIVE_VENV.exists():
        os.symlink(LIVE_VENV, dest / ".venv")
    else:
        os.symlink(Path(PYTHON).resolve().parents[1], dest / ".venv")


def start_uvicorn(root: Path, port: int, log_path: Path) -> subprocess.Popen:
    env = os.environ.copy()
    env.update(
        {
            "KPC_DATA_DIR": str(root / "data"),
            "KPC_CERT_DIR": str(root / "certs"),
            "KPC_SAMWISE_BRIDGE_TOKEN": "",
        }
    )
    log = open(log_path, "w", encoding="utf-8")
    p = subprocess.Popen(
        [PYTHON, "-m", "uvicorn", "server.main:app", "--host", "127.0.0.1", "--port", str(port)],
        cwd=str(root),
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
        text=True,
    )
    p._log_handle = log  # type: ignore[attr-defined]
    return p


def stop_proc(p: subprocess.Popen | None) -> None:
    if p is None:
        return
    if p.poll() is None:
        p.terminate()
        try:
            p.wait(timeout=8)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait(timeout=5)
    handle = getattr(p, "_log_handle", None)
    if handle:
        handle.close()


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--report", default="")
    args = ap.parse_args()

    base = Path(tempfile.mkdtemp(prefix="kpc-lifecycle-2.2-"))
    results: list[dict] = []

    def record(step: str, ok: bool, detail: str = ""):
        results.append({"step": step, "ok": bool(ok), "detail": detail})
        print(f"[{'PASS' if ok else 'FAIL'}] {step}: {detail}")

    def scenario(name: str, fn):
        try:
            detail = fn()
            record(name, True, detail or "")
        except Exception as exc:  # noqa: BLE001
            record(name, False, f"{type(exc).__name__}: {exc}")
            import traceback

            traceback.print_exc()

    proc: subprocess.Popen | None = None
    try:
        # ------------------------------------------------------------------
        # 1-4. Fresh install -> setup/text-only + memory -> restart -> uninstall
        # ------------------------------------------------------------------
        fresh = base / "fresh"
        fresh.mkdir()
        copy_runtime(fresh)
        units = fresh / "units"
        http_port, tls_port = free_port(), free_port()

        def step_fresh_install():
            env = os.environ.copy()
            env.update(
                {
                    "KPC_SKIP_PIP": "1",
                    "KPC_INSTALL_SYSTEMD": "1",
                    "KPC_SKIP_SYSTEMCTL": "1",
                    "KPC_UNIT_DIR": str(units),
                    "KPC_PORT": str(http_port),
                    "KPC_TLS_PORT": str(tls_port),
                    "KPC_LAN_IP": "127.0.0.1",
                    "KPC_PYTHON": PYTHON,
                }
            )
            r = subprocess.run(
                ["bash", "deploy/install.sh"], cwd=str(fresh), env=env, capture_output=True, text=True, timeout=90
            )
            if r.returncode != 0:
                raise RuntimeError(f"installer exit {r.returncode}: {r.stdout[-500:]} {r.stderr[-500:]}")
            cfg_text = (fresh / "data" / "config.yaml").read_text(encoding="utf-8")
            for bad in ("10.0.0.45", "10.0.0.202", "als-bryce", "Bryce"):
                assert bad not in cfg_text, f"lab value {bad} in fresh config"
            assert (fresh / "certs" / "server.crt").is_file() and (fresh / "certs" / "server.key").is_file()
            assert (fresh / "certs" / "server.key").stat().st_mode & 0o777 == 0o600
            unit_files = list(units.glob("kayock-pocket-companion*.service"))
            if unit_files:
                assert str(fresh) in (units / "kayock-pocket-companion.service").read_text(encoding="utf-8")
                units_note = f"{len(unit_files)} unit files generated for temp path"
            else:
                units_note = "systemd user session unavailable; standalone install verified"
            return f"fresh 2.2.0 install, generic config, verified cert, {units_note}"

        scenario("fresh install (disposable tree, no live systemd changes)", step_fresh_install)

        fresh_state: dict = {}

        def step_fresh_setup_and_fact():
            nonlocal proc
            proc = start_uvicorn(fresh, http_port, base / "fresh-1.log")
            h = wait_health(f"http://127.0.0.1:{http_port}/api/health")
            assert h["version"] == "2.2.0"
            c = httpx.Client(base_url=f"http://127.0.0.1:{http_port}", timeout=30)
            r = c.post(
                "/api/setup/apply",
                json={
                    "mode": "standalone",
                    "provider": "none",
                    "voice": {"enabled": False, "base_url": ""},
                    "stt": {"enabled": False, "base_url": ""},
                    "vision": {"enabled": False},
                    "tools": {"internet_enabled": False},
                },
            )
            assert r.status_code == 200, r.text
            assert r.json()["setup"]["completed"] is True and r.json().get("backup_file")
            fact = c.post("/api/memory/facts", json={"content": "fresh lifecycle fact", "device_id": "lifecycle"})
            assert fact.status_code == 200
            st = c.get("/api/setup/status").json()
            assert st["capabilities"]["chat"]["state"] == "not_configured"
            assert st["capabilities"]["offline_tools"]["state"] == "ready"
            assert st["capabilities"]["internet"]["state"] == "intentionally_disabled"
            c.close()
            fresh_state.update(
                config=sha(fresh / "data" / "config.yaml"),
                cert=sha(fresh / "certs" / "server.crt"),
                key=sha(fresh / "certs" / "server.key"),
                db=sha(fresh / "data" / "companion.db"),
            )
            return "text-only setup saved with config backup; memory fact stored; offline tools ready"

        scenario("fresh install setup (text-only, no optional services)", step_fresh_setup_and_fact)

        def step_restart():
            nonlocal proc
            stop_proc(proc)
            proc = None
            proc = start_uvicorn(fresh, http_port, base / "fresh-2.log")
            h = wait_health(f"http://127.0.0.1:{http_port}/api/health")
            assert h["version"] == "2.2.0" and h["setup_completed"] is True
            c = httpx.Client(base_url=f"http://127.0.0.1:{http_port}", timeout=30)
            st = c.get("/api/setup/status").json()
            assert st["setup"]["completed"] is True
            facts = c.get("/api/memory/facts").json()
            assert "fresh lifecycle fact" in json.dumps(facts)
            sp = c.post("/api/speak", json={"text": "hi"})
            assert sp.status_code == 503
            c.close()
            for k, path in (
                ("config", fresh / "data" / "config.yaml"),
                ("cert", fresh / "certs" / "server.crt"),
                ("key", fresh / "certs" / "server.key"),
            ):
                assert sha(path) == fresh_state[k], f"{k} changed across restart"
            stop_proc(proc)
            proc = None
            return "restart preserved setup, text-only state, memory fact, config and TLS files"

        scenario("restart recovery without data loss", step_restart)

        def step_uninstall():
            # Create drop-in dir to verify cleanup too.
            dropin = units / "kayock-pocket-companion.service.d"
            dropin.mkdir(parents=True, exist_ok=True)
            (dropin / "override.conf").write_text("# test\n", encoding="utf-8")
            env = os.environ.copy()
            env.update({"KPC_UNIT_DIR": str(units), "KPC_REHEARSAL": "1"})
            r = subprocess.run(
                ["bash", "deploy/uninstall.sh"], cwd=str(fresh), env=env, capture_output=True, text=True, timeout=30
            )
            assert r.returncode == 0, r.stderr
            assert not list(units.glob("kayock-pocket-companion*.service"))
            assert not dropin.exists()
            assert (fresh / "data" / "config.yaml").is_file()
            assert (fresh / "data" / "companion.db").is_file()
            assert (fresh / "certs" / "server.crt").is_file() and (fresh / "certs" / "server.key").is_file()
            assert sha(fresh / "data" / "config.yaml") == fresh_state["config"]
            assert sha(fresh / "data" / "companion.db") == fresh_state["db"]
            conn = sqlite3.connect(f"file:{fresh / 'data' / 'companion.db'}?mode=ro", uri=True)
            assert conn.execute("select count(*) from facts where content='fresh lifecycle fact'").fetchone()[0] == 1
            conn.close()
            return "unit files/drop-in removed; config, certs, DB and memory fact kept intact"

        scenario("uninstall removes services only, preserves user data", step_uninstall)

        # ------------------------------------------------------------------
        # 5-7. Upgrade v2.1.0 -> v2.2.0, preserve lab config/data, rollback
        # ------------------------------------------------------------------
        upgrade = base / "upgrade"
        upgrade.mkdir()
        fake_home = base / "fake-home"
        fake_home.mkdir()

        def step_prepare_v210():
            arch = base / "v210.tar"
            with open(arch, "wb") as fh:
                r = subprocess.run(["git", "-C", str(ROOT), "archive", "v2.1.0"], stdout=fh, stderr=subprocess.PIPE)
            assert r.returncode == 0, r.stderr.decode()
            with tarfile.open(arch, "r:") as tf:
                tf.extractall(upgrade)
            assert (upgrade / "server" / "main.py").is_file()
            ver = subprocess.run(
                [PYTHON, "-c", "import server; print(server.__version__)"],
                cwd=str(upgrade),
                capture_output=True,
                text=True,
                env={**os.environ, "PYTHONPATH": str(upgrade)},
            )
            assert ver.stdout.strip() == "2.1.0", ver.stdout + ver.stderr
            # Install-style data: legacy lab config (no deployment/setup section),
            # certs, env file with synthetic Bridge/STT tokens, and a memory fact.
            (upgrade / "data").mkdir(parents=True, exist_ok=True)
            (upgrade / "certs").mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / "config.lab.example.yaml", upgrade / "data" / "config.yaml")
            subprocess.run(
                [
                    "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                    "-keyout", str(upgrade / "certs" / "server.key"),
                    "-out", str(upgrade / "certs" / "server.crt"),
                    "-days", "2", "-subj", "/CN=Pocket-Lifecycle-Test",
                    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                ],
                check=True, capture_output=True, text=True,
            )
            os.chmod(upgrade / "certs" / "server.key", 0o600)
            (upgrade / "data" / "kpc-ultra.env").write_text(
                "KPC_SAMWISE_BRIDGE_TOKEN=lifecycle-test-bridge\nKPC_STT_WORKER_TOKEN=lifecycle-test-stt\n",
                encoding="utf-8",
            )
            os.chmod(upgrade / "data" / "kpc-ultra.env", 0o600)
            env = {**os.environ, "KPC_DATA_DIR": str(upgrade / "data"), "PYTHONPATH": str(upgrade)}
            seed = subprocess.run(
                [
                    PYTHON, "-c",
                    "from server import memory as m; m.init_db(); m.add_fact('legacy lab fact preserved', device_id='lifecycle')",
                ],
                cwd=str(upgrade), env=env, capture_output=True, text=True,
            )
            assert seed.returncode == 0, seed.stdout + seed.stderr
            return "v2.1.0 tree from tag, legacy lab config, certs, env file and memory fact prepared"

        scenario("prepare v2.1.0 installation with lab-like user data", step_prepare_v210)

        upgrade_state: dict = {}
        backup_dir = base / "upgrade-backup"

        def step_upgrade():
            for key, rel in (
                ("config", "data/config.yaml"),
                ("cert", "certs/server.crt"),
                ("key", "certs/server.key"),
                ("env", "data/kpc-ultra.env"),
                ("db", "data/companion.db"),
            ):
                upgrade_state[key] = sha(upgrade / rel)
            env = os.environ.copy()
            env.update(
                {
                    "KPC_ROOT": str(upgrade),
                    "KPC_BACKUP_DIR": str(backup_dir),
                    "KPC_REHEARSAL": "1",
                    "HOME": str(fake_home),
                }
            )
            r = subprocess.run(
                ["bash", str(ROOT / "scripts" / "deploy_looi_ultra.sh"), str(ROOT)],
                cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=180,
            )
            if r.returncode != 0:
                raise RuntimeError(f"deploy exit {r.returncode}: {r.stdout[-800:]} {r.stderr[-800:]}")
            ver = subprocess.run(
                [PYTHON, "-c", "import server; print(server.__version__)"],
                cwd=str(upgrade), capture_output=True, text=True,
                env={**os.environ, "PYTHONPATH": str(upgrade)},
            )
            assert ver.stdout.strip() == "2.2.0", ver.stdout + ver.stderr
            assert (upgrade / "server" / "setup.py").is_file()
            for key, rel in (
                ("config", "data/config.yaml"),
                ("cert", "certs/server.crt"),
                ("key", "certs/server.key"),
                ("env", "data/kpc-ultra.env"),
            ):
                assert sha(upgrade / rel) == upgrade_state[key], f"{key} changed during upgrade"
            assert sha(upgrade / "data" / "companion.db") == upgrade_state["db"], "DB changed during code-only upgrade"
            # Load the migrated 2.2 config and verify Station policy/values.
            checker = r'''
import json, yaml
from pathlib import Path
from server import config as c
raw = yaml.safe_load(Path("data/config.yaml").read_text())
cfg = c.load_config()
pub = c.public_config(cfg)
conn = __import__("sqlite3").connect("file:data/companion.db?mode=ro", uri=True)
fact = conn.execute("select count(*) from facts where content='legacy lab fact preserved'").fetchone()[0]
conn.close()
assert c.local_inference_allowed(cfg) is False
assert pub["deployment"]["mode"] == "lan"
assert pub["deployment"]["allow_local_inference"] is False
assert cfg["providers"]["llama_cpp"]["default_model"] == "als-bryce-q4km"
assert cfg["providers"]["llama_cpp"]["require_remote"] is True
assert cfg["providers"]["kayock_voice"]["base_url"] == raw["providers"]["kayock_voice"]["base_url"]
assert cfg["providers"]["stt"]["base_url"] == raw["providers"]["stt"]["base_url"]
assert cfg["vision"]["enabled"] is True and cfg["vision"]["ssh_host"] == raw["vision"]["ssh_host"]
assert cfg["samwise_bridge"]["token_env"] == "KPC_SAMWISE_BRIDGE_TOKEN"
assert cfg["providers"]["embeddings"]["enabled"] == bool(
    (raw.get("providers", {}).get("embeddings") or {}).get("enabled", False)
)
assert fact == 1
print("policy remote-only, Bryce default, voice/STT/vision, Bridge token_env, memory fact preserved")
'''
            check_env = os.environ.copy()
            check_env.update({"KPC_DATA_DIR": str(upgrade / "data"), "PYTHONPATH": str(upgrade)})
            chk = subprocess.run([PYTHON, "-c", checker], cwd=str(upgrade), env=check_env, capture_output=True, text=True)
            assert chk.returncode == 0, chk.stdout + chk.stderr
            return chk.stdout.strip() + "; config/certs/env/DB hashes unchanged"

        scenario("upgrade v2.1.0 -> v2.2.0 preserves lab policy and user data", step_upgrade)

        def step_rollback():
            env = os.environ.copy()
            env.update({"KPC_ROOT": str(upgrade), "KPC_REHEARSAL": "1", "HOME": str(fake_home)})
            r = subprocess.run(
                ["bash", str(ROOT / "scripts" / "rollback_looi_ultra.sh"), str(backup_dir)],
                cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=120,
            )
            if r.returncode != 0:
                raise RuntimeError(f"rollback exit {r.returncode}: {r.stdout[-800:]} {r.stderr[-800:]}")
            assert "rolled back version: 2.1.0" in r.stdout, r.stdout + r.stderr
            assert not (upgrade / "server" / "setup.py").exists(), "added 2.2 file not removed"
            assert not (upgrade / ".deploy-inprogress").exists()
            for key, rel in (
                ("config", "data/config.yaml"),
                ("cert", "certs/server.crt"),
                ("key", "certs/server.key"),
                ("env", "data/kpc-ultra.env"),
                ("db", "data/companion.db"),
            ):
                assert sha(upgrade / rel) == upgrade_state[key], f"{key} changed during rollback"
            conn = sqlite3.connect(f"file:{upgrade / 'data' / 'companion.db'}?mode=ro", uri=True)
            assert conn.execute("select count(*) from facts where content='legacy lab fact preserved'").fetchone()[0] == 1
            conn.close()
            return "rollback restored v2.1.0, removed added 2.2 files, kept config/certs/env/DB/fact unchanged"

        scenario("rollback v2.2.0 -> v2.1.0 without user data loss", step_rollback)

    finally:
        stop_proc(proc)
        if not args.keep:
            shutil.rmtree(base, ignore_errors=True)

    ok_count = sum(1 for r in results if r["ok"])
    failed = [r for r in results if not r["ok"]]
    summary = {"ok": not failed, "passed": ok_count, "failed": len(failed), "results": results}
    if args.report:
        Path(args.report).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"\nLifecycle rehearsal: {ok_count}/{len(results)} scenarios passed.")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
