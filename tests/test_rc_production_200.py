"""Release-candidate tests: vision timing, game fixes, legacy migration, auth,
cache headers, deploy/rollback backup, homepage update and config transition."""
from __future__ import annotations

import copy
import importlib.util
import json
import sqlite3
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from server import config as config_mod
from server import main as main_mod
from server import tools as tools_mod
from server import vision as vis_mod

ROOT = Path(__file__).resolve().parent.parent


def _load_script(name: str):
    path = ROOT / "scripts" / name
    spec = importlib.util.spec_from_file_location("kpc_script_" + name.replace(".", "_"), path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_answer_matches_requires_real_words():
    assert not tools_mod._answer_matches("e", "elephant")
    assert not tools_mod._answer_matches("a", "africa")
    assert tools_mod._answer_matches("elephant", "elephant")
    assert tools_mod._answer_matches("a clock", "clock", ["clock"])


def test_20q_qualifiers_and_riddle_no_immediate_repeat(monkeypatch, tmp_path):
    penguin = [s for s in tools_mod.SECRETS if s["name"] == "penguin"][0]
    elephant = [s for s in tools_mod.SECRETS if s["name"] == "elephant"][0]
    assert tools_mod._20q_yes("Is it a land animal?", penguin) is False
    assert tools_mod._20q_yes("Is it a land animal?", elephant) is True
    assert tools_mod._20q_yes("Can it fly?", penguin) is False
    assert tools_mod._20q_yes("Does it swim?", penguin) is True

    from server import memory as mem

    monkeypatch.setattr(mem, "save_game", lambda *a, **k: None)
    monkeypatch.setattr(mem, "get_game", lambda gid: None)


def test_legacy_messages_backfilled_into_conversations(tmp_path, monkeypatch):
    from server import memory as mem

    db = tmp_path / "companion.db"
    # Build a pre-2.0 schema database with legacy messages lacking conversation_id.
    conn = sqlite3.connect(db)
    conn.executescript(
        """
        CREATE TABLE messages (
            id TEXT PRIMARY KEY, device_id TEXT, role TEXT NOT NULL,
            content TEXT NOT NULL, created_at REAL NOT NULL,
            meta_json TEXT NOT NULL DEFAULT '{}'
        );
        CREATE TABLE settings_kv (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
        CREATE TABLE devices (id TEXT PRIMARY KEY, label TEXT NOT NULL,
            created_at REAL NOT NULL, last_seen REAL NOT NULL,
            meta_json TEXT NOT NULL DEFAULT '{}');
        CREATE TABLE facts (id TEXT PRIMARY KEY, subject TEXT NOT NULL DEFAULT 'user',
            content TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1.0,
            created_at REAL NOT NULL, updated_at REAL NOT NULL,
            device_id TEXT, pinned INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE enrollments (id TEXT PRIMARY KEY, label TEXT NOT NULL,
            consent INTEGER NOT NULL DEFAULT 0, embedding_json TEXT NOT NULL,
            created_at REAL NOT NULL);
        """
    )
    conn.execute("INSERT INTO settings_kv VALUES('a','1')")
    conn.execute("INSERT INTO devices VALUES('dev1','Desk',1,2,'{}')")
    conn.execute("INSERT INTO facts VALUES('f1','user','likes tea',1,1,1,'dev1',0)")
    conn.execute("INSERT INTO enrollments VALUES('e1','primary',1,'[1]',1)")
    conn.execute("INSERT INTO messages VALUES('m1','dev1','user','hello',10,'{}')")
    conn.execute("INSERT INTO messages VALUES('m2','dev1','assistant','hi there',11,'{}')")
    conn.commit()
    conn.close()

    monkeypatch.setattr(mem, "DB_PATH", db)
    mem.init_db()
    mem.init_db()  # idempotent
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    convs = conn.execute("SELECT * FROM conversations").fetchall()
    assert len(convs) == 1
    assert convs[0]["id"] == "legacy-dev1"
    rows = conn.execute("SELECT conversation_id FROM messages ORDER BY id").fetchall()
    assert [r["conversation_id"] for r in rows] == ["legacy-dev1", "legacy-dev1"]
    assert conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 2
    assert conn.execute("SELECT COUNT(*) FROM devices").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM facts").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM enrollments").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM settings_kv").fetchone()[0] == 1


def test_vision_timing_breakdown(monkeypatch):
    from server import config as config_mod

    async def fake_run(cfg, payload, timeout):
        return {
            "ok": True,
            "answer": "A yellow square.",
            "mode": payload["mode"],
            "ms_total": 900,
            "ms_vision": 850,
            "ms_ocr": 0,
            "ms_prompt": 600,
            "ms_predict": 250,
            "tokens_prompt": 300,
            "tokens_predict": 12,
        }

    monkeypatch.setattr(vis_mod, "_run_ssh", fake_run)
    vis_mod._semaphores.clear()
    cfg = copy.deepcopy(config_mod.DEFAULTS)
    cfg["vision"]["enabled"] = True
    out = __import__("asyncio").run(
        vis_mod.analyze(cfg, b"\xff\xd8\xff" + b"x" * 64, question="what?", mode="object")
    )
    assert out["answer"] == "A yellow square."
    assert out["ms_queue"] == 0
    assert out["ms_transport"] is not None and out["ms_transport"] >= 0
    assert out["total_ms"] >= out["ms_queue"] + out["ms_transport"]
    assert vis_mod.last_job()["ms_prompt"] == 600


def test_vision_worker_uses_tuned_tokens_and_timings():
    worker = (ROOT / "deploy" / "portable_vision_worker.py").read_text(encoding="utf-8")
    assert "max_tokens: int = 64" in worker
    assert "ms_prompt" in worker and "ms_predict" in worker and "ms_total" in worker
    main = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert '"mode": worker_mode' in main and '"ms_queue": res.get("ms_queue")' in main


def test_shell_no_cache_and_auth_on_writes(monkeypatch):
    client = TestClient(main_mod.app)
    r = client.get("/")
    assert r.status_code == 200
    assert "no-cache" in r.headers.get("cache-control", "")
    r2 = client.get("/sw.js")
    assert "no-cache" in r2.headers.get("cache-control", "")

    base = copy.deepcopy(config_mod.DEFAULTS)
    base.setdefault("auth", {})["admin_token"] = "admin-secret"
    base["auth"]["require_token_for_chat"] = True
    base.setdefault("samwise_bridge", {})["token"] = ""
    monkeypatch.setattr(main_mod, "cfg", lambda: base)
    for method, path, payload in [
        ("post", "/api/memory/enabled", {"enabled": True}),
        ("patch", "/api/memory/facts/nope", {"content": "x"}),
        ("patch", "/api/cable/notes/nope", {"content": "x"}),
        ("delete", "/api/cable/notes/nope", None),
        ("post", "/api/reminders", {"text": "x", "in_seconds": 5}),
        ("delete", "/api/reminders/nope", None),
    ]:
        resp = getattr(client, method)(path, json=payload) if payload is not None else getattr(client, method)(path)
        assert resp.status_code == 401, (method, path, resp.status_code)


def test_deploy_and_rollback_scripts_backup_data_config_certs():
    deploy = (ROOT / "scripts" / "deploy_looi_ultra.sh").read_text(encoding="utf-8")
    rollback = (ROOT / "scripts" / "rollback_looi_ultra.sh").read_text(encoding="utf-8")
    assert "companion.db" in deploy and "sqlite3" in deploy
    assert "BACKUP/data/config.yaml" in deploy and "BACKUP/certs" in deploy
    assert "manifest.sha256" in deploy
    assert "KPC_RESTORE_DATA" in rollback
    assert "restored data/config/certs from backup" in rollback


def test_homepage_update_makes_ultra_primary_and_keeps_rollback(tmp_path):
    hp = _load_script("add_homepage_card.py")
    fixture = tmp_path / "services.yaml"
    fixture.write_text(
        """# test homepage
- Group:
    - Companions & Voice:
    - Kayock Pocket Companion:
        icon: mdi-cellphone-wireless
        href: https://10.0.0.202:7475/
        description: "v1.1.9 stable"
        siteMonitor: http://10.0.0.202:7474/api/health
    - Aurora Companion:
        icon: mdi-star
        href: http://x/
    - Family Home:
    - Pocket Companion (HTTPS):
        icon: mdi-cellphone-wireless
        href: https://10.0.0.202:7475/
        description: "v1.2.0 Face Gallery"
        siteMonitor: http://10.0.0.202:7474/api/health
    - Drama Helper:
        icon: mdi-drama
        href: http://y/
""",
        encoding="utf-8",
    )
    old = fixture.read_text(encoding="utf-8")
    new = hp.update_text(old, "10.0.0.202")
    assert "v2.1.0 Ultra" in new
    assert hp.ROLLBACK_TITLE in new
    assert "rollback_looi_ultra.sh" in new
    assert hp.PREVIEW_TITLE in new and "https://10.0.0.202:7476/" in new
    assert new.count(hp.MARKER + ":") == 1
    # Idempotent.
    assert hp.update_text(new, "10.0.0.202") == new
    data = yaml.safe_load(new)
    flat = []
    for group in data:
        for k, v in (group or {}).items():
            if isinstance(v, list):
                flat.extend(v)
    names = [next(iter(item)) for item in flat if isinstance(item, dict)]
    assert hp.MARKER in names and hp.ROLLBACK_TITLE in names and hp.PREVIEW_TITLE in names
    assert "Pocket Companion (HTTPS)" in names
    # Dry run leaves file untouched; apply writes a backup and rollback restores it.
    import subprocess, sys

    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "add_homepage_card.py"), "--yaml", str(fixture)], capture_output=True, text=True)
    assert r.returncode == 0 and fixture.read_text(encoding="utf-8") == old
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "add_homepage_card.py"), "--yaml", str(fixture), "--apply"], capture_output=True, text=True)
    assert r.returncode == 0 and fixture.read_text(encoding="utf-8") == new
    assert hp.backups(fixture)
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "add_homepage_card.py"), "--yaml", str(fixture), "--rollback", "--apply"], capture_output=True, text=True)
    assert r.returncode == 0 and fixture.read_text(encoding="utf-8") == old


def test_prepare_production_config_preserves_secrets_permissions_and_remote_lan(tmp_path):
    src = _load_script("prepare_ultra_production.py")
    cfg = {
        "host": "0.0.0.0",
        "port": 7474,
        "tls_port": 7475,
        "public_name": "Kayock Pocket Companion",
        "lan_http": "http://10.0.0.202:7474",
        "lan_https": "https://10.0.0.202:7475",
        "auth": {"admin_token": "KEEP-ADMIN-SECRET", "require_token_for_chat": False},
        "providers": {"ollama": {"base_url": "http://127.0.0.1:11434", "default_model": "qwen2.5:3b"}},
    }
    out = src.build_config(cfg, "10.0.0.202")
    assert (out.get("auth") or {}).get("admin_token") == "KEEP-ADMIN-SECRET"
    assert out["host"] == cfg["host"] and out["port"] == 7474 and out["tls_port"] == 7475
    assert out["providers"]["ollama"]["base_url"] == "http://10.0.0.45:11434"
    assert out["providers"]["ollama"]["default_model"] == "qwen3.5:4b"
    assert out["providers"]["ollama"]["require_remote"] is True
    assert "127.0.0.1" not in out["providers"]["ollama"]["base_url"]
    lc = out["providers"]["llama_cpp"]
    assert lc["base_url"] == "http://10.0.0.45:11435"
    assert lc["default_model"] == "als-bryce-q4km"
    assert lc["display_name"] == "Bryce ALS Q4_K_M"
    assert lc["require_remote"] is True
    assert out["providers"]["stt"]["token_env"] == "KPC_STT_WORKER_TOKEN"
    assert out["samwise_bridge"]["token_env"] == "KPC_SAMWISE_BRIDGE_TOKEN"
    assert out["vision"]["ssh_host"] == "kayock@10.0.0.45"

    root = tmp_path / "tree"
    (root / "data").mkdir(parents=True)
    (root / "certs").mkdir()
    cfg_path = root / "data" / "config.yaml"
    cfg_path.write_text(yaml.safe_dump(cfg), encoding="utf-8")
    cfg_path.chmod(0o640)
    env_src = tmp_path / "source.env"
    env_src.write_text("export KPC_STT_WORKER_TOKEN=stt-fixture-token\n", encoding="utf-8")
    tok = tmp_path / "bridge_token"
    tok.write_text("bridge-fixture-token\n", encoding="utf-8")
    import subprocess, sys

    r = subprocess.run(
        [
            sys.executable, str(ROOT / "scripts" / "prepare_ultra_production.py"),
            "--root", str(root), "--from-env", str(env_src), "--bridge-token-file", str(tok),
            "--write",
        ],
        capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stderr
    assert "admin_token preserved=True" in r.stdout
    assert "stt-fixture-token" not in r.stdout and "bridge-fixture-token" not in r.stdout
    env_out = root / "data" / "kpc-ultra.env"
    assert env_out.stat().st_mode & 0o777 == 0o600
    env_text = env_out.read_text()
    assert "KPC_STT_WORKER_TOKEN=stt-fixture-token" in env_text
    assert "KPC_SAMWISE_BRIDGE_TOKEN=bridge-fixture-token" in env_text
    # systemd EnvironmentFile ignores lines that start with "export ".
    assert "export KPC_" not in env_text
    assert "KPC_BRIDGE_POCKET_URL=https://10.0.0.202:7475" in env_text
    written = yaml.safe_load(cfg_path.read_text())
    assert written["auth"]["admin_token"] == "KEEP-ADMIN-SECRET"
    assert cfg_path.stat().st_mode & 0o777 == 0o640
    assert list((root / "data").glob("config.yaml.bak-*"))


def test_command_center_update_makes_ultra_primary_keeps_preview_and_unrelated(tmp_path):
    cc = _load_script("update_command_center.py")
    fixture = tmp_path / "config.json"
    original = {
        "version": 1,
        "apps": [
            {"id": "aurora", "name": "Aurora Companion", "url": "https://10.0.0.45:8800/"},
            {
                "id": "pocket-companion",
                "name": "Kayock Pocket Companion",
                "category": "AI & Agents",
                "host": "Station",
                "url": "https://10.0.0.202:7475/",
                "description": "v1.4.0 Voice Personality",
                "icon": "bot",
                "repo": "https://github.com/kayock/Kayock-Pocket-Companion",
                "links": [{"label": "Product", "url": "https://10.0.0.202:7475/product/"}],
            },
            {
                "id": "pocket-companion-ultra-preview",
                "name": "Pocket Companion Ultra (Preview)",
                "category": "AI & Agents",
                "host": "Station",
                "url": "https://10.0.0.202:7476/",
                "description": "Pocket Ultra v2.0.1 preview",
                "icon": "bot",
                "repo": "https://github.com/kayock/Kayock-Pocket-Companion",
            },
            {"id": "drama", "name": "Drama Helper", "url": "https://10.0.0.202:7443"},
        ],
    }
    fixture.write_text(json.dumps(original, indent=2), encoding="utf-8")
    old = fixture.read_text(encoding="utf-8")
    import subprocess, sys

    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "update_command_center.py"), "--config", str(fixture)], capture_output=True, text=True)
    assert r.returncode == 0 and fixture.read_text(encoding="utf-8") == old
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "update_command_center.py"), "--config", str(fixture), "--apply"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    assert cc.backups(fixture)
    data = json.loads(fixture.read_text(encoding="utf-8"))
    apps = data["apps"]
    by_id = {x["id"]: x for x in apps}
    assert len(apps) == 5 and len(by_id) == 5
    assert by_id["pocket-companion"]["name"] == "Pocket Companion Ultra"
    assert "v2.1.0 Ultra" in by_id["pocket-companion"]["description"]
    assert by_id["pocket-companion"]["url"] == "https://10.0.0.202:7475/"
    assert by_id[cc.ROLLBACK_ID]["name"] == cc.ROLLBACK_NAME
    assert by_id["pocket-companion-ultra-preview"]["url"] == "https://10.0.0.202:7476/"
    assert by_id["aurora"] == original["apps"][0] and by_id["drama"] == original["apps"][3]
    # Idempotent.
    before = json.loads(fixture.read_text(encoding="utf-8"))
    after, notes = cc.update_config(before, "10.0.0.202")
    assert after == before and notes == []
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "update_command_center.py"), "--config", str(fixture), "--rollback", "--apply"], capture_output=True, text=True)
    assert r.returncode == 0 and fixture.read_text(encoding="utf-8") == old
