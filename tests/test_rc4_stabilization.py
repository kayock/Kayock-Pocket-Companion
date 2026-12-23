"""Pocket Companion 2.3.0-rc4 — stabilization contracts and API tests.

Covers check-in backoff/quiet hours/per-device settings, favicon + public LAN CA
serving, multi-page recipe scan partial/error behavior, touch/layout contracts,
gesture arbitration, orientation refresh and per-device client state.
Synthetic tests only (temp SQLite DB, mocked vision worker).
"""

from __future__ import annotations

import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
INDEX = (WEB / "index.html").read_text(encoding="utf-8")
SETUP = (WEB / "setup.html").read_text(encoding="utf-8")
SW = (WEB / "sw.js").read_text(encoding="utf-8")
APP = (WEB / "js" / "app.js").read_text(encoding="utf-8")
SILK = (WEB / "js" / "silk.js").read_text(encoding="utf-8")
ULTRA = (WEB / "js" / "ultra.js").read_text(encoding="utf-8")
KITCHEN = (WEB / "js" / "modes" / "kitchen.js").read_text(encoding="utf-8")
SILK_CSS = (WEB / "css" / "silk.css").read_text(encoding="utf-8")
KITCHEN_CSS = (WEB / "css" / "modes" / "kitchen.css").read_text(encoding="utf-8")


def _cfg(monkeypatch):
    from server import main as main_mod

    cfg = {
        "tools": {"internet_enabled": True, "weather_location": "Pueblo, Colorado", "weather_units": "imperial"},
        "vision": {"enabled": True, "max_image_bytes": 8 * 1024 * 1024},
        "companion": {"spontaneous_greetings": True, "spontaneous_minutes": 8},
    }
    monkeypatch.setattr(main_mod, "cfg", lambda: cfg)
    return cfg


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from server import main as main_mod
    from server import memory as mem
    from server import life_modes

    monkeypatch.setattr(mem, "DB_PATH", tmp_path / "api.db")
    mem.init_db()
    monkeypatch.setattr(life_modes, "DB_PATH", tmp_path / "life.db")
    life_modes._initialized.clear()
    life_modes.init_db()
    _cfg(monkeypatch)
    yield TestClient(main_mod.app)
    life_modes._initialized.clear()


def _local_ts(y, mo, d, h, mi=0):
    return time.mktime((y, mo, d, h, mi, 0, 0, 0, -1))


def test_checkin_backoff_context_variation_snooze_and_quiet_hours(client, monkeypatch):
    from server import main as main_mod

    fake = {"now": _local_ts(2026, 12, 23, 10, 15)}
    monkeypatch.setattr(main_mod, "time", SimpleNamespace(time=lambda: fake["now"], localtime=time.localtime))
    body = {
        "device_id": "tb-rc4-backoff",
        "spontaneous_minutes": 2,
        "quiet_hours_start": 0,
        "quiet_hours_end": 0,
        "context": {"lifeMode": "kitchen", "mode": "bedside"},
    }
    r1 = client.post("/api/checkin", json=body).json()
    assert r1["offer"], r1
    assert r1["unanswered_count"] == 1
    assert r1["backoff_minutes"] == 2
    assert r1["next_in_seconds"] == 120
    assert r1["context"]["life_mode"] == "kitchen"
    assert r1["context"]["part_of_day"] == "morning"
    assert r1["dismissible"] is True
    assert r1["spontaneous_minutes"] == 2

    # Repeated polls inside the interval must not repeat or add prompts.
    r_blocked = client.post("/api/checkin", json=body).json()
    assert r_blocked["offer"] is None
    assert r_blocked["reason"] == "backoff"
    assert 1 <= r_blocked["next_in_seconds"] <= 120

    # Advance past each interval: offers vary and backoff grows 2 -> 4 -> 8 -> 16.
    seen = [r1["offer"]]
    backoffs = [r1["backoff_minutes"]]
    for step in range(3):
        fake["now"] += (backoffs[-1] * 60) + 1
        r = client.post("/api/checkin", json=body).json()
        assert r["offer"], (step, r)
        assert r["offer"] not in seen, "consecutive unanswered prompts must vary"
        assert r["backoff_minutes"] == backoffs[-1] * 2
        assert r["unanswered_count"] == len(backoffs) + 1
        seen.append(r["offer"])
        backoffs.append(r["backoff_minutes"])
    assert backoffs == [2, 4, 8, 16]

    # Dismiss snoozes for one hour; question repeated during snooze is suppressed.
    fake["now"] += (backoffs[-1] * 60) + 1
    r_offer = client.post("/api/checkin", json=body).json()
    assert r_offer["offer"]
    fake["now"] += 10
    r_dismiss = client.post("/api/checkin", json={**body, "action": "dismissed"}).json()
    assert r_dismiss["snoozed"] is True
    assert r_dismiss["next_in_seconds"] == 3600
    r_snoozed = client.post("/api/checkin", json=body).json()
    assert r_snoozed["offer"] is None and r_snoozed["reason"] == "snoozed"
    assert 3500 <= r_snoozed["next_in_seconds"] <= 3600
    fake["now"] += 3601
    assert client.post("/api/checkin", json=body).json()["offer"]

    # Explicit response resets the unanswered streak and honors chattiness.
    r_reset = client.post("/api/checkin", json={"device_id": "tb-rc4-backoff", "action": "responded"}).json()
    assert r_reset["responded"] is True and r_reset["unanswered_count"] == 0
    r_after = client.post("/api/checkin", json={**body, "spontaneous_minutes": 17}).json()
    assert r_after["offer"] and r_after["unanswered_count"] == 1
    assert r_after["spontaneous_minutes"] == 17 and r_after["backoff_minutes"] == 17

    # Quiet hours suppress offers (including wrap-around midnight hours).
    fake["now"] = _local_ts(2026, 12, 23, 23, 30)
    quiet = client.post("/api/checkin", json={**body, "device_id": "tb-rc4-quiet", "quiet_hours_start": 22, "quiet_hours_end": 7}).json()
    assert quiet["offer"] is None and quiet["quiet_hours"] is True
    assert "quiet hours" in quiet["reason"]
    awake = client.post("/api/checkin", json={**body, "device_id": "tb-rc4-quiet", "quiet_hours_start": 0, "quiet_hours_end": 0}).json()
    assert awake["offer"] and awake["quiet_hours"] is False

    # Disabled check-ins stay off even outside quiet hours.
    off = client.post("/api/checkin", json={**body, "device_id": "tb-rc4-off", "spontaneous_enabled": False}).json()
    assert off["offer"] is None and "disabled" in off["reason"]


def test_checkin_per_device_settings_and_state(client, monkeypatch):
    from server import main as main_mod

    fake = {"now": _local_ts(2026, 12, 23, 15, 0)}
    monkeypatch.setattr(main_mod, "time", SimpleNamespace(time=lambda: fake["now"], localtime=time.localtime))

    # Settings are stored per device and used when the client only sends device_id.
    r = client.put("/api/client-settings/tab-a", json={"settings": {"spontaneousEnabled": True, "spontaneousMinutes": 5, "quietHoursStart": 0, "quietHoursEnd": 0}})
    assert r.status_code == 200
    r = client.put("/api/client-settings/tab-b", json={"settings": {"spontaneousEnabled": True, "spontaneousMinutes": 42, "quietHoursStart": 0, "quietHoursEnd": 0}})
    assert r.status_code == 200

    a = client.post("/api/checkin", json={"device_id": "tab-a"}).json()
    b = client.post("/api/checkin", json={"device_id": "tab-b"}).json()
    assert a["spontaneous_minutes"] == 5 and a["backoff_minutes"] == 5
    assert b["spontaneous_minutes"] == 42 and b["backoff_minutes"] == 42
    # Device state is separate: answering on A does not reset B's streak.
    client.post("/api/checkin", json={"device_id": "tab-a", "action": "responded"})
    fake["now"] += (42 * 60) + 1
    b2 = client.post("/api/checkin", json={"device_id": "tab-b"}).json()
    assert b2["unanswered_count"] == 2 and b2["backoff_minutes"] == 84
    a2 = client.post("/api/checkin", json={"device_id": "tab-a"}).json()
    assert a2["unanswered_count"] == 1 and a2["backoff_minutes"] == 5

    # Backoff is capped at four hours for a patient base interval.
    client.put("/api/client-settings/tab-cap", json={"settings": {"spontaneousEnabled": True, "spontaneousMinutes": 60, "quietHoursStart": 0, "quietHoursEnd": 0}})
    fake["now"] = _local_ts(2026, 12, 23, 9, 0)
    caps = []
    for _ in range(4):
        res = client.post("/api/checkin", json={"device_id": "tab-cap"}).json()
        caps.append(res["backoff_minutes"])
        fake["now"] += res["next_in_seconds"] + 1
    assert caps == [60, 120, 240, 240]


def test_public_ca_route_serves_public_cert_only(client, tmp_path, monkeypatch):
    from server import main as main_mod

    # Public CA route must serve the certificate, not a private key, and never bypass TLS.
    monkeypatch.setattr(main_mod, "CERT_DIR", tmp_path)
    (tmp_path / "father-fox-lan-ca.crt").write_text("-----BEGIN CERTIFICATE-----\nPUBLIC-TEST-CA\n-----END CERTIFICATE-----\n", encoding="utf-8")
    r = client.get("/pocket-ca.crt")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/x-x509-ca-cert")
    assert "father-fox-lan-ca.crt" in r.headers.get("content-disposition", "")
    assert "no-store" in r.headers.get("cache-control", "")
    assert "BEGIN CERTIFICATE" in r.text and "PRIVATE KEY" not in r.text
    assert "/pocket-ca.crt" in SETUP and "TLS validation is never bypassed" in SETUP


def test_favicon_and_service_worker_rc4_assets(client):
    ico = WEB / "icons" / "favicon.ico"
    assert ico.is_file() and ico.read_bytes()[:4] == b"\x00\x00\x01\x00"
    r = client.get("/favicon.ico")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("image/x-icon")
    assert r.content[:4] == b"\x00\x00\x01\x00" and len(r.content) > 500
    assert 'rel="icon"' in INDEX and "/favicon.ico" in INDEX
    assert "/favicon.ico" in SW and "/icons/favicon.ico" in SW
    assert "kpc-shell-v2.3.0-rc4" in SW
    assert "favicon.ico" in SW and "manifest.webmanifest" in SW


def test_layout_touch_targets_and_responsive_contracts():
    # Footer owns edge controls; responsive overrides keep targets >=44px and avoid overlap.
    footer_start = INDEX.index('id="controls"')
    footer_end = INDEX.index("</footer>", footer_start)
    footer_html = INDEX[footer_start:footer_end]
    for token in ('id="transcriptToggle"', 'id="micDiagToggle"', 'id="modesBtn"', 'id="ptt"', 'id="quietBtn"', 'id="interruptBtn"'):
        assert token in footer_html, f"{token} must live inside the footer controls"
    assert 'id="autoHideDock"' in INDEX
    for fn in ("syncChromeLayout", "--controls-space", "ResizeObserver", "visualViewport", "orientationchange"):
        assert fn in APP
    for token in ("--controls-space", "min-height: 44px", "min-width: 44px", "grid-template-columns", "controls-hidden", "safe-area-inset-bottom"):
        assert token in SILK_CSS
    # Kitchen servings, step dots, import/scan controls and checkboxes are 44px+.
    assert "min-height: 44px" in KITCHEN_CSS and "min-width: 44px" in KITCHEN_CSS
    assert "84px" in KITCHEN_CSS


def test_gesture_arbitration_and_orientation_refresh_contracts():
    for token in ("SWIPE_BLOCK_SELECTOR", "canStartFaceSwipe", "touchstart", "touchmove", "touchend", "touchcancel", "kpc-user-activity"):
        assert token in APP
    assert "canStartFaceSwipe" in APP and "stage" in APP
    # Rotations refresh environment and auto-hide without a reload.
    for token in ("refresh", "orientationchange", "resize", "visualViewport", "screen.orientation", "setHidden"):
        assert token in SILK
    assert "let env" in SILK or "let env =" in SILK
    assert "env =" in SILK


def test_recipe_scan_multipage_contracts_and_ui_states(client, monkeypatch):
    from server import main as main_mod
    from server import vision as vis

    assert "Scan captured pages" in KITCHEN and "page_errors" in KITCHEN and "scanErrorText" in KITCHEN
    assert 'fd.append("files"' in KITCHEN
    assert "up to 6 pages" in KITCHEN

    calls = []

    async def fake_analyze(c, raw, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            answer = "Grandma Chili\nServes 4\nPrep time: 15 minutes\nIngredients\n2 tbsp olive oil\n1 onion, diced\nSteps\n1. Heat oil and cook onion."
            ocr = "Grandma Chili\nServes 4\nIngredients\n2 tbsp olive oil\n1 onion, diced\nSteps\n1. Heat oil and cook onion."
        else:
            answer = "Serves 4\nCook time: 30 minutes\nIngredients\n1 [unclear] bell pepper\nSteps\n2. Simmer 30 minutes and serve."
            ocr = "Serves 4\nIngredients\n1 [unclear] bell pepper\nSteps\n2. Simmer 30 minutes and serve."
        return {
            "answer": answer,
            "text": answer,
            "ocr_text": ocr,
            "ocr_meta": {"layout": "columns", "rotation": 0, "psm": "columns", "score": 100},
            "mode": "document",
            "source": "local",
            "truncated": False,
        }

    monkeypatch.setattr(vis, "analyze", fake_analyze)
    jpeg = b"\xff\xd8\xff\xe0" + b"0" * 64
    r = client.post(
        "/api/life/recipes/scan",
        data={"profile_id": "rc4-test", "attribution": "Test card"},
        files=[
            ("files", ("front.jpg", jpeg, "image/jpeg")),
            ("files", ("back.jpg", jpeg, "image/jpeg")),
            ("files", ("notes.txt", b"plain text not a card", "text/plain")),
        ],
    )
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["ok"] is True
    assert d["saved"] is False and d["frame_retained"] is False and d["station_inference"] is False
    assert len(calls) == 2
    assert all(call.get("mode") == "document" and call.get("max_tokens") == 512 for call in calls)
    assert len(d["worker"]["page_details"]) == 2
    assert d["sources"]["vision"] is True and d["sources"]["ocr"] is True
    assert any(pe.get("page") == 3 and pe.get("error") == "unsupported_file" for pe in d["page_errors"])
    draft = d["draft"]
    assert draft["title"] and "Chili" in draft["title"]
    assert draft["servings"] == 4
    assert len(draft["ingredients"]) >= 2 and len(draft["steps"]) >= 2
    assert any("unclear" in str(x).lower() for x in d["uncertain"]) or any(
        i.get("uncertain") for i in draft["ingredients"]
    )
    assert "frames" not in KITCHEN.lower() or "Nothing was saved yet" in KITCHEN

    # Too many pages gives a useful error, not a silent partial.
    over = [("files", (f"p{i}.jpg", jpeg, "image/jpeg")) for i in range(7)]
    r_over = client.post("/api/life/recipes/scan", files=over)
    assert r_over.status_code == 400
    assert "too_many_pages" in r_over.text


def test_client_checkin_per_device_state_contracts():
    for token in (
        "kpc.checkin.v2.",
        "spontaneousMinutes",
        "quietHoursStart",
        "quietHoursEnd",
        "nextEligibleAt",
        "snoozeUntil",
        "backoffMinutes",
        "unansweredCount",
        "checkinSignal",
        "kpc-user-activity",
        "Not now (1h)",
        "I'm here",
        "checkinState",
        "pollCheckin",
    ):
        assert token in ULTRA
    # Client default chattiness and quiet hours remain available in settings.
    settings_html = (WEB / "settings.html").read_text(encoding="utf-8")
    for token in ('id="spontaneousMinutes"', 'id="spontaneousEnabled"', 'id="quietHoursStart"', 'id="quietHoursEnd"'):
        assert token in settings_html
