import pytest
from fastapi.testclient import TestClient

from server.main import app
from server import memory as mem
from server.config import DATA_DIR


@pytest.fixture(autouse=True)
def _db(tmp_path, monkeypatch):
    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "api.db")
    mem.init_db()
    yield


client = TestClient(app)


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_config_public():
    r = client.get("/api/config")
    assert r.status_code == 200
    body = r.json()
    assert "version" in body
    assert "admin_token" not in body.get("auth", {})


def test_device_and_history():
    r = client.post(
        "/api/devices/register",
        json={"device_id": "t1", "label": "test"},
    )
    assert r.status_code == 200
    client.post(
        "/api/memory/facts",
        json={"content": "test fact", "device_id": "t1"},
    )
    facts = client.get("/api/memory/facts").json()["facts"]
    assert any(f["content"] == "test fact" for f in facts)


def test_remember_shortcut():
    r = client.post(
        "/api/chat",
        json={
            "message": "remember that the plant is named Fern",
            "device_id": "t2",
            "stream": False,
        },
    )
    assert r.status_code == 200
    assert "remember" in r.json()["reply"].lower() or "Fern" in r.json()["reply"]


def test_index_and_manifest():
    assert client.get("/").status_code == 200
    assert client.get("/manifest.webmanifest").status_code == 200
    assert client.get("/sw.js").status_code == 200
    assert "CompanionFace" in client.get("/js/face.js").text


def test_enrollment_requires_consent():
    r = client.post(
        "/api/privacy/enroll",
        json={"label": "x", "consent": False, "embedding": [0.1]},
    )
    assert r.status_code == 400
