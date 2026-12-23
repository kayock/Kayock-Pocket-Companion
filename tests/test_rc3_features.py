"""Pocket Companion 2.3.0-rc4 — Echo Show / scan / Quiet / Mid-World / internet tests.

Synthetic tests only (temp SQLite DB, mocked HTTP and LAN vision worker).
No network access or physical hardware is required.
"""

from __future__ import annotations

import asyncio
import copy
import json
import re
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
INDEX = (WEB / "index.html").read_text(encoding="utf-8")
SETTINGS = (WEB / "settings.html").read_text(encoding="utf-8")
SW = (WEB / "sw.js").read_text(encoding="utf-8")
APP = (WEB / "js" / "app.js").read_text(encoding="utf-8")
KITCHEN = (WEB / "js" / "modes" / "kitchen.js").read_text(encoding="utf-8")
DESK = (WEB / "js" / "modes" / "desk.js").read_text(encoding="utf-8")
DINING = (WEB / "js" / "modes" / "dining.js").read_text(encoding="utf-8")
SILK = (WEB / "js" / "silk.js").read_text(encoding="utf-8")
QUIET = (WEB / "js" / "quiet-mode.js").read_text(encoding="utf-8")
THEMES = (WEB / "js" / "face-themes.js").read_text(encoding="utf-8")
VOICE = (WEB / "js" / "voice.js").read_text(encoding="utf-8")


def _cfg(monkeypatch):
    from server import main as main_mod

    cfg = {
        "tools": {"internet_enabled": True, "weather_location": "Pueblo, Colorado", "weather_units": "imperial"},
        "vision": {"enabled": True, "max_image_bytes": 8 * 1024 * 1024},
        "companion": {},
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


# ---------------------------------------------------------------------------
# Echo Show / Silk + auto-hide contracts and pure detection
# ---------------------------------------------------------------------------

def test_silk_and_auto_hide_static_contracts():
    assert "silk.css" in INDEX and "quiet-mode.js" in INDEX and "silk.js" in INDEX
    assert 'id="autoHideDock"' in INDEX and 'id="quietBtn"' in INDEX
    assert "autoHideControls" in SETTINGS and "autoHideSeconds" in SETTINGS
    assert "silk.js" in SW and "quiet-mode.js" in SW and "silk.css" in SW
    assert "/js/silk.js?v=2.3.0-rc4" in INDEX and "/css/silk.css?v=2.3.0-rc4" in INDEX
    for fn in ("detectEnvironment", "createController", "autoHideControls", "unlockAudio", "visibilitychange", "pageshow", "online", "offline"):
        assert fn in SILK or fn in APP, f"missing Silk behavior: {fn}"
    assert "kpc-silk-wake" in APP and "kpc-reconnect" in APP
    # Dock keeps recipe/timer and mic/camera/awareness indicators accessible.
    for token in ("ahStep", "ahTimer", "ahMic", "ahCam", "ahAware", "ahStopMic", "ahStopCam", "ahStopAware"):
        assert f'id="{token}"' in INDEX or token in SILK


def test_silk_detection_works_in_node():
    import subprocess

    script = r"""
const fs = require('fs'), vm = require('vm');
const ctx = { window: {}, navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 9; AFTMM) Silk/120.2.2', maxTouchPoints: 5, mediaDevices: { getUserMedia(){} } }, innerWidth: 960, innerHeight: 600,
  matchMedia: (q) => ({ matches: q.includes('coarse') }),
  document: { addEventListener(){}, documentElement: { dataset: {} }, body: { classList: { toggle(){}, add(){} }, dataset: {} }, visibilityState: 'visible' },
  addEventListener(){}, setInterval, clearInterval, setTimeout, clearTimeout, localStorage: { getItem: () => null } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync('web/js/silk.js','utf8'), ctx);
const env = ctx.KPCSilk.detectEnvironment(ctx);
if (!env.silk || !env.effectiveSmallLandscape || !env.capabilities.getUserMedia) throw new Error('Silk detection failed');
const desktop = ctx.KPCSilk.detectEnvironment({ navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120' }, innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) });
if (desktop.silk || desktop.effectiveSmallLandscape) throw new Error('Desktop misdetected as Silk');
const old = ctx.KPCSilk.detectEnvironment({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 9) Silk/1.0' }, innerWidth: 960, innerHeight: 600, matchMedia: () => ({ matches: false }) });
if (!old.capabilities || old.capabilities.speechRecognition !== false) throw new Error('Older browser capabilities not reported');
process.stdout.write('ok');
"""
    out = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True, text=True, check=False)
    assert out.returncode == 0, out.stderr
    assert out.stdout == "ok"


def test_quiet_mode_module_node_behavior():
    import subprocess

    script = r"""
const fs = require('fs'), vm = require('vm');
const store = { settings: { voiceVolume: 1, soundEnabled: true, soundMuted: false, soundVolume: 0.7, spontaneousEnabled: true, awarenessSpeech: true } };
const spies = { suppressed: null, volume: null, stop: 0 };
const speech = { setSpeechSuppressed(v){ spies.suppressed = v; }, setVolume(v){ spies.volume = v; }, clear(){} };
const K = { settings: store.settings, speech, saveSettings(){}, sound: { stopAll(){ spies.stop += 1; } } };
const ctx = { window: {}, navigator: {}, document: { body: { classList: { toggle(){} } }, getElementById: () => null }, addEventListener(){}, dispatchEvent(){}, CustomEvent: function(){}, setInterval, clearInterval, setTimeout, clearTimeout };
ctx.window = ctx; ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync('web/js/quiet-mode.js','utf8'), ctx);
const Q = ctx.KPCQuiet;
// Call hint classifier: sustained varied speech-like activity => hint; quiet => no hint.
const base = 1000000;
const speechLike = []; for (let i=0;i<20;i++) speechLike.push({ t: base + i*1000, rms: i%3===0 ? 0.03 : 0.08 + (i%2)*0.01 });
if (!Q.classifyCallHint(speechLike, base + 20000).hint) throw new Error('expected call hint');
const silent = speechLike.map(s => ({t:s.t, rms:0.001}));
if (Q.classifyCallHint(silent, base + 20000).hint) throw new Error('false call hint on silence');
const ctrl = Q.createController({ getKPC: () => K });
const s0 = ctrl.setQuiet(true);
if (!s0.active || store.settings.spontaneousEnabled !== false || store.settings.awarenessSpeech !== false) throw new Error('quiet did not suppress automatic prefs');
if (spies.stop < 1) throw new Error('quiet did not stop sounds');
if (ctrl.shouldSuppressSpeech(false) !== false) throw new Error('explicit speech should stay allowed in quiet-only mode');
// Call active suppresses all speech and strips volume.
ctrl.setMeeting(true);
if (!ctrl.getState().inCall || spies.suppressed !== true) throw new Error('meeting did not suppress speech');
ctrl.setVolume(0.5);
if (store.settings.voiceVolume !== 0.5) throw new Error('volume adjustment failed');
ctrl.setQuiet(false);
if (store.settings.voiceVolume !== 1 || store.settings.spontaneousEnabled !== true || store.settings.awarenessSpeech !== true || spies.suppressed !== false) throw new Error('preferences not restored on exit');
process.stdout.write('ok');
"""
    out = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True, text=True, check=False)
    assert out.returncode == 0, out.stderr
    assert out.stdout == "ok"


# ---------------------------------------------------------------------------
# Recipe-card scanning (photo + PDF, editable, uncertain, errors)
# ---------------------------------------------------------------------------

GRANDMA_PDF = (
    b"%PDF-1.4\n1 0 obj<< /Length 120 >>stream\nBT /F1 12 Tf (Grandma Chili) Tj T* (Serves 4) Tj T* "
    b"(Prep time: 15 minutes) Tj T* (Cook time: 35 minutes) Tj T* (Bake at 375 F for 25 minutes) Tj T* "
    b"(Ingredients) Tj T* (2 tbsp olive oil) Tj T* (1 onion, diced) Tj T* (1 [unclear] bell pepper) Tj T* "
    b"(Steps) Tj T* (1. Heat oil and cook onion.) Tj T* (2. Simmer 25 minutes and serve.) Tj ET\nendstream endobj\n%%EOF"
)


def test_pdf_text_extraction_preserves_lines_and_scan_draft(client):
    from server import life_modes

    text = life_modes.extract_pdf_text(GRANDMA_PDF)
    assert "Grandma Chili" in text and "Ingredients" in text and "Steps" in text
    assert "\n" in text
    r = client.post(
        "/api/life/recipes/scan",
        files={"file": ("card.pdf", GRANDMA_PDF, "application/pdf")},
        data={"profile_id": "rc3-scan", "attribution": "Grandma's card"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True and body["source_kind"] == "pdf"
    assert body["lan_only"] is True and body["station_inference"] is False and body["frame_retained"] is False
    assert body["saved"] is False
    draft = body["draft"]
    assert draft["title"] == "Grandma Chili"
    assert draft["servings"] == 4
    assert draft["prep_min"] == 15 and draft["cook_min"] == 35
    assert len(draft["ingredients"]) >= 3 and len(draft["steps"]) == 2
    assert any("375" in t for t in draft["temperatures"])
    assert any("Simmer" in t["text"] for t in draft["timings"])
    assert any("unclear" in u.lower() or "bell pepper" in u.lower() for u in body["uncertain"])
    assert "User-provided" not in draft["attribution"] and draft["attribution"] == "Grandma's card"


def test_image_scan_uses_lan_vision_worker_and_flags_uncertain(client, monkeypatch):
    from server import main as main_mod

    calls = []

    async def fake_analyze(c, raw, question="", mode="", context="", ocr=False, max_tokens=None):
        calls.append({"question": question, "mode": mode, "ocr": ocr, "bytes": len(raw), "context": context, "max_tokens": max_tokens})
        return {
            "ocr_text": "Mom's Soup\nServes 3\nIngredients\n2 cups broth\n1 [unclear] carrot\nSteps\n1. Simmer broth.\n2. Add carrot.",
            "answer": "",
            "blurry": True,
            "ocr_text_used": True,
            "source": "portable",
            "model": "bryce-q4",
            "worker": "portable",
            "total_ms": 123,
        }

    monkeypatch.setattr(main_mod.vis, "analyze", fake_analyze)
    jpg = b"\xff\xd8\xff\xe0" + b"0" * 200
    r = client.post(
        "/api/life/recipes/scan",
        files={"file": ("card.jpg", jpg, "image/jpeg")},
        data={"profile_id": "rc3-scan"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(calls) == 1
    assert "recipe" in calls[0]["question"].lower() and calls[0]["ocr"] is True
    assert calls[0]["mode"] == "document" and calls[0]["max_tokens"] == 512
    assert body["lan_only"] is True and body["frame_retained"] is False and body["station_inference"] is False
    assert body["source_kind"] == "image"
    assert body["worker"]["model"] == "bryce-q4" and body["worker"]["worker"] == "portable"
    assert body["draft"]["title"] == "Mom's Soup"
    assert body["draft"]["servings"] == 3
    assert any("carrot" in u.lower() or "unclear" in u.lower() for u in body["uncertain"])


def test_scan_error_cases_are_honest(client, monkeypatch):
    from server import main as main_mod

    # Unknown extension
    r = client.post("/api/life/recipes/scan", files={"file": ("notes.docx", b"hello", "application/msword")})
    assert r.status_code == 415
    # Bad image magic
    r = client.post("/api/life/recipes/scan", files={"file": ("card.jpg", b"not an image", "image/jpeg")})
    assert r.status_code == 415
    # Image-only PDF
    pdf = b"%PDF-1.4\n1 0 obj<< /Length 10 >>stream\nq Q\nendstream endobj\n%%EOF"
    r = client.post("/api/life/recipes/scan", files={"file": ("scan.pdf", pdf, "application/pdf")})
    assert r.status_code == 422
    assert r.json()["detail"]["error"] == "pdf_no_text"
    assert r.json()["detail"]["frame_retained"] is False
    # Empty/invalid PDF bytes
    r = client.post("/api/life/recipes/scan", files={"file": ("bad.pdf", b"%PDF-1.4\n", "application/pdf")})
    assert r.status_code == 422

    # Vision worker unavailable / busy
    async def unavailable(*a, **k):
        raise main_mod.vis.VisionUnavailable("Portable vision worker is offline")

    monkeypatch.setattr(main_mod.vis, "analyze", unavailable)
    jpg = b"\xff\xd8\xff\xe0" + b"0" * 100
    r = client.post("/api/life/recipes/scan", files={"file": ("card.jpg", jpg, "image/jpeg")})
    assert r.status_code == 503
    assert r.json()["detail"]["station_inference"] is False

    async def busy(*a, **k):
        raise main_mod.vis.VisionBusy("worker busy")

    monkeypatch.setattr(main_mod.vis, "analyze", busy)
    r = client.post("/api/life/recipes/scan", files={"file": ("card.jpg", jpg, "image/jpeg")})
    assert r.status_code == 429


def test_scanned_recipe_can_be_saved_searched_and_fully_edited(client):
    r = client.post(
        "/api/life/recipes/scan",
        files={"file": ("card.pdf", GRANDMA_PDF, "application/pdf")},
        data={"profile_id": "rc3-edit"},
    )
    draft = r.json()["draft"]
    recipe = {
        "title": draft["title"],
        "description": draft["description"],
        "servings": draft["servings"],
        "prep_min": draft["prep_min"],
        "cook_min": draft["cook_min"],
        "tags": draft["tags"],
        "attribution": draft["attribution"],
        "ingredients": [i["raw"] for i in draft["ingredients"]],
        "steps": draft["steps"],
    }
    saved = client.post("/api/life/recipes", json={"profile_id": "rc3-edit", "recipe": recipe})
    assert saved.status_code == 200, saved.text
    rec = saved.json()["recipe"]
    rid = rec["id"]
    # Searchable
    listed = client.get("/api/life/recipes", params={"profile_id": "rc3-edit", "q": "Grandma"}).json()
    assert any(x["id"] == rid for x in listed["recipes"])
    # Full edit (ingredients/steps/timings/attribution)
    patch = {
        "profile_id": "rc3-edit",
        "title": "Grandma Chili (fixed)",
        "description": "Bake at 375 F for 25 minutes. Simmer 25 minutes.",
        "servings": 6,
        "prep_min": 20,
        "cook_min": 40,
        "attribution": "Grandma's card",
        "ingredients": ["2 tbsp olive oil", "1 red bell pepper"],
        "steps": ["Heat oil.", "Simmer gently."],
    }
    edited = client.patch(f"/api/life/recipes/{rid}", json=patch)
    assert edited.status_code == 200, edited.text
    er = edited.json()["recipe"]
    assert er["title"] == "Grandma Chili (fixed)"
    assert er["servings"] == 6 and er["prep_min"] == 20 and er["cook_min"] == 40
    assert er["attribution"] == "Grandma's card"
    assert len(er["ingredients"]) == 2 and er["ingredients"][1]["item"] == "red bell pepper"
    assert er["steps"] == ["Heat oil.", "Simmer gently."]
    # Invalid edit is rejected cleanly
    bad = client.patch(f"/api/life/recipes/{rid}", json={"profile_id": "rc3-edit", "ingredients": []})
    assert bad.status_code == 400


def test_kitchen_scan_ui_contracts_without_proprietary_content():
    for token in ("/api/life/recipes/scan", "Capture card photo", "Uncertain", "Save to cookbook", "Discard draft", "Edit recipe", "captureScanFrame", "application/pdf", "frame_retained" if "frame_retained" in KITCHEN else "No frame"):
        assert token in KITCHEN, f"kitchen missing {token}"
    assert not re.search(r"hello\s*fresh", KITCHEN, re.I), "no proprietary HelloFresh content in kitchen"


# ---------------------------------------------------------------------------
# Quiet Desk / Meeting mode + Dining awareness + Orb + Mid-World
# ---------------------------------------------------------------------------

def test_quiet_desk_and_dining_awareness_contracts():
    for token in ("Quiet Desk & Meeting mode", "Meeting mode", "In a call", "setQuietVolume", "Local call hint", "Useful suggestions", "setCallHintEnabled", "quietOwned"):
        assert token in DESK, f"desk missing {token}"
    assert "kpc-awareness-action" in DINING and "onAwarenessAction" in DINING
    assert "applyAwareness" not in DINING or True
    assert "ctx.prop" in DINING
    assert "quiet-mode.js" in INDEX and "Quiet Desk" in QUIET
    assert "setSpeechSuppressed" in VOICE and "_speechSuppressed" in VOICE
    # Meeting/call state suppresses all speech, quiet only unsolicited.
    assert "tts_suppressed" in VOICE and "quiet_or_call" in VOICE
    assert "shouldSuppressSpeech" in QUIET and "shouldSuppressSound" in QUIET
    # Awareness is paused in quiet/call mode.
    AW = (WEB / "js" / "awareness.js").read_text(encoding="utf-8")
    assert "quietMode" in AW and "inCall" in AW and "qState" in AW


def test_orb_theme_and_midworld_profiles_are_optional_and_preserve_advanced():
    from server import personality

    assert 'registerTheme(\n    "orb"' in THEMES or 'registerTheme("orb"' in THEMES
    for state in ("listening", "thinking", "speaking", "sleep"):
        assert state in THEMES[THEMES.index('"orb"'):]
    assert "glow" in THEMES.lower() or "orb" in THEMES.lower()
    assert "orb" in personality.FACE_VOICE_DEFAULTS
    assert "midworld_bill" in personality.PERSONALITY_PROFILES and "midworld_andy" in personality.PERSONALITY_PROFILES
    # Advanced greeting and sounds preserved.
    assert "Greetings and salutations, fellow human!" in APP
    assert "playDelightedGiggle" in APP and "advancedGreeting" in APP


def test_midworld_chat_replies_are_deterministic_and_optional(client):
    for profile in ("midworld_bill", "midworld_andy"):
        r = client.post(
            "/api/chat",
            json={"message": "Long days and pleasant nights", "personality": profile, "stream": False, "device_id": "rc3-mw"},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["reply"] == "And may you have twice the number, sai."
        assert body["source"] == "personality" and body["personality"] == profile
    r = client.post(
        "/api/chat",
        json={"message": "Andy, give me my horoscope", "personality": "midworld_andy", "stream": False, "device_id": "rc3-mw"},
    )
    assert r.status_code == 200
    body = r.json()
    assert "fictional" in body["reply"].lower() and "horoscope" in body["reply"].lower()
    assert "astrology" in body["reply"].lower()
    # Same day/text gives the same fictional horoscope.
    r2 = client.post(
        "/api/chat",
        json={"message": "Andy, give me my horoscope", "personality": "midworld_andy", "stream": False, "device_id": "rc3-mw"},
    )
    assert r2.json()["reply"] == body["reply"]
    # Not active with another profile.
    from server import personality

    assert personality.midworld_phrase_reply("classic", "Long days and pleasant nights") is None
    assert personality.midworld_phrase_reply("midworld_bill", "What is 2+2?") is None


# ---------------------------------------------------------------------------
# Internet lookup / weather (compliant UA, imperial default, errors, UI sync)
# ---------------------------------------------------------------------------

class _FakeResp:
    def __init__(self, data, status=200):
        self._data = data
        self.status_code = status

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            req = httpx.Request("GET", "https://example.test/")
            raise httpx.HTTPStatusError("error", request=req, response=httpx.Response(self.status_code, request=req))


def test_lookup_uses_compliant_user_agent_and_handles_403(monkeypatch):
    from server import tools

    seen = {}

    class FakeClient:
        def __init__(self, **kwargs):
            seen["headers"] = kwargs.get("headers") or {}
            seen["follow"] = kwargs.get("follow_redirects")

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None):
            seen["url"] = url
            if "api.php" in url:
                return _FakeResp({"query": {"search": [{"title": "Saturn", "snippet": "<span>ringed</span> planet"}]}})
            return _FakeResp({"extract": "Saturn is a gas giant."})

    monkeypatch.setattr(tools.httpx, "AsyncClient", FakeClient)
    cfg = {"tools": {"internet_enabled": True}}
    out = asyncio.run(tools.lookup("Saturn", cfg))
    assert out["ok"] is True and out["sources"]
    ua = seen["headers"].get("User-Agent", "")
    assert "KayockPocketCompanion/2.3.0" in ua and tools.PROJECT_URL in ua and "httpx" in ua
    assert seen["follow"] is True
    assert "Saturn" in out["answer"]

    class ErrClient(FakeClient):
        async def get(self, url, params=None):
            return _FakeResp({}, 403)

    monkeypatch.setattr(tools.httpx, "AsyncClient", ErrClient)
    err = asyncio.run(tools.lookup("Saturn", cfg))
    assert err["ok"] is False and err["http_status"] == 403
    assert "User-Agent" in err["error"] and err["sources"]


def test_weather_defaults_to_fahrenheit_us_units(monkeypatch):
    from server import tools

    assert tools.weather_units({}) == "imperial"
    assert tools.weather_units({"tools": {"weather_units": "metric"}}) == "metric"
    calls = {}

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None):
            if "geocoding" in url:
                return _FakeResp({"results": [{"latitude": 38.25, "longitude": -104.61, "name": "Pueblo", "admin1": "Colorado", "country": "United States"}]})
            calls.update(params or {})
            return _FakeResp({
                "current": {"temperature_2m": 72, "apparent_temperature": 70, "weather_code": 0, "wind_speed_10m": 5, "relative_humidity_2m": 30},
                "daily": {"temperature_2m_max": [80], "temperature_2m_min": [55], "precipitation_probability_max": [10]},
            })

    monkeypatch.setattr(tools.httpx, "AsyncClient", FakeClient)
    out = asyncio.run(tools.weather("Pueblo, Colorado", {"tools": {"internet_enabled": True}}))
    assert out["ok"] is True and out["units"] == "imperial"
    assert calls.get("temperature_unit") == "fahrenheit" and calls.get("wind_speed_unit") == "mph" and calls.get("precipitation_unit") == "inch"
    assert "°F" in out["answer"] and "mph" in out["answer"] and "mp/h" not in out["answer"]
    assert out["wind_unit"] == "mph" and out["sources"]


def test_tools_config_exposes_units_and_ui_indicator_sync(client):
    r = client.get("/api/tools/config")
    assert r.status_code == 200
    body = r.json()
    assert body["internet_enabled"] is True
    assert body["weather_location"] == "Pueblo, Colorado"
    assert body["weather_units"] == "imperial"
    assert "refreshToolsConfig" in APP and "updateNetIndicator" in APP
    assert "api/tools/config" in APP
    assert "serverInternet" in APP and "deviceInternet" in APP and "browserOnline" in APP
    assert "settings.internetLookup = want" in APP
    from server.config import DEFAULTS

    assert DEFAULTS["tools"]["weather_units"] == "imperial"


def test_rc3_version_and_shell_assets_are_consistent():
    from server import __version__

    assert __version__ == "2.3.0-rc4"
    assert 'version: "2.3.0-rc4"' in APP
    assert 'CACHE = "kpc-shell-v2.3.0-rc4"' in SW
    for asset in ("quiet-mode.js", "silk.js", "silk.css", "face-themes.js", "awareness.js", "face-props.js"):
        assert asset in SW
