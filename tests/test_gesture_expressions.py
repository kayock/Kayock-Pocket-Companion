"""Static/privacy/wiring contracts for gestures, expressions, attention and Fenrir fallback."""
from __future__ import annotations

import asyncio
import copy
import json
from pathlib import Path

from server.config import DEFAULTS

ROOT = Path(__file__).resolve().parent.parent


def _read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def test_new_modules_exist_and_are_wired_in_cache_busted_pages():
    index = _read("web/index.html")
    settings = _read("web/settings.html")
    for src in ("expression-engine.js", "gesture-engine.js"):
        assert (ROOT / "web" / "js" / src).exists()
        assert f'src="/js/{src}?v=2.0.1-gestures4"' in index
    assert index.index("expression-engine.js") < index.index("app.js")
    assert index.index("gesture-engine.js") < index.index("app.js")
    assert 'src="/js/expression-engine.js?v=2.0.1-gestures4"' in settings
    # Service-worker cache prefix contract stays intact for existing tests.
    assert 'CACHE = "kpc-shell-v2.0.1-gestures4"' in _read("web/sw.js")


def test_gesture_actions_and_privacy_contracts():
    src = _read("web/js/gesture-engine.js")
    for gesture, action in {
        "wave": "wave_back",
        "thumbs_up": "celebrate",
        "thumbs_down": "disappointed",
        "victory": "wink",
        "raised_finger": "pause_speech",
        "ok": "snapshot_focus",
    }.items():
        assert f"{gesture}: \"{action}\"" in src
    # Local-only, no new cloud/network calls, no frame retention/identity/motors.
    for forbidden in (
        "fetch(",
        "XMLHttpRequest",
        "WebSocket",
        "getUserMedia",
        "localStorage",
        "indexedDB",
        "MediaPipe",
        "recognizeFace",
        "faceEmbedding",
        "motorControl: true",
    ):
        assert forbidden not in src
    assert "motorControl: false" in src
    # OK falls back to landmarks when pixel contour cannot classify it.
    assert "landmark_fallback" in src
    assert "classifyLandmarks" in src
    assert "extractLandmarksFromMask" in src
    assert "retainedFrames: 0" in src and "storedFrames: 0" in src
    assert "uploads: 0" in src and "cloudCalls: 0" in src
    assert "identityRecognition: false" in src and "motorControl: false" in src
    # Ephemeral sample canvas is cleared after analysis.
    assert "getImageData" in src and "this._clearCanvas()" in src


def test_expression_engine_channels_presets_gallery_and_attribution():
    expr = _read("web/js/expression-engine.js")
    for channel in ("eyeOpen", "eyeShape", "gazeX", "gazeY", "blinkRate", "breathRate", "breathAmp", "brightness", "asymmetry", "tilt", "squash", "stretch", "timing"):
        assert channel in expr
    for preset in ('id: "off"', 'id: "subtle"', 'id: "normal"', 'id: "lively"'):
        assert preset in expr
    for reaction in (
        "listening", "thinking", "speaking", "confusion", "success", "interruption",
        "silence", "returning_to_view", "game_focus", "playful_idle",
        "wave_back", "celebrate", "disappointed", "wink", "pause_speech", "ok_focus",
    ):
        assert f'reaction("{reaction}"' in expr
    # Orbit MIT attribution is retained in code and docs; no Orbit/LOOI art assets.
    assert "Orbit" in expr and "MIT" in expr
    notices = _read("docs/THIRD_PARTY_NOTICES.md")
    assert "dinosaurmike" in notices and "MIT License" in notices and "LOOI" in notices
    assert "no Orbit artwork" in notices.lower() or "No Orbit artwork" in notices
    # No random looping GIF/video assets are introduced.
    for ext in ("*.gif", "*.mp4", "*.webm"):
        assert not list((ROOT / "web").rglob(ext))


def test_ui_wiring_for_look_gallery_attention_and_snapshot_arming():
    app = _read("web/js/app.js")
    ultra = _read("web/js/ultra.js")
    settings = _read("web/settings.html")
    arcade = _read("web/js/arcade.js")
    # App creates and wires the engines.
    assert "new window.KPCExpressions.ExpressionEngine" in app
    assert "face.setExpressionEngine(expressions)" in app
    assert "new window.KPCGestures.GestureController" in app
    assert "gestureController.start()" in app and 'gestureController.stop("camera_off")' in app
    assert 'gestureController.pause("tab_hidden")' in app
    assert "expressions.setAttention" in app and "expressions.clearHandAttention()" in app
    assert "speech.pauseSpeech()" in app
    assert "setContext(\"success\"" in app and "setContext(\"confusion\"" in app
    assert "setContext(\"interruption\"" in app and "setContext(\"returning_to_view\"" in app
    assert "setContext(\"silence\"" in app and 'setExpressionContext("games"' in arcade
    # Gesture engine only starts after an explicit camera start resolves.
    assert "presence.start().then" in app and "gestureController.start()" in app
    # Old cover/wave heuristic watcher is retired (no accidental snapshots).
    assert "look closer — taking a snapshot" not in ultra
    assert "hold your hand close" not in ultra
    assert "snapshotArmed" in ultra and "snapshotContinuous" in ultra
    assert "Arm one-shot OK snapshot" in ultra and "Continuous OK snapshots" in ultra
    assert "Resume speech" in ultra
    assert "handVisible" in ultra and "position only, no identity" in ultra
    # OK is armed in one-shot or continuous mode with visible feedback states.
    for token in (
        "armedForSnapshot",
        "freezeCameraFrame",
        "blobPromise",
        "playShutterCue",
        "kpc-gesture-shutter",
        "CAPTURED — frame frozen in memory",
        "WAITING FOR PORTABLE",
        "ANALYZING — Portable vision",
        "COMPLETED — description ready",
        "FAILED — snapshot could not be analyzed",
        "Retake snapshot",
        "Retry sending captured frame",
        "Save capture",
        "Discard capture",
        "gestureSnapshotBanner",
        "setSnapshotMode",
        "endGestureSnapshotModes",
    ):
        assert token in ultra, token
    # The capture happens at the gesture event, not after an async runLook.
    assert "runLook(\"object\", { holdCamera: true, gestureSnapshot: true })" not in ultra
    assert "submitGestureCapture(frozen" in ultra
    assert "KPCUltra" in ultra and "snapshotArmed: () => snapshotArmed" in ultra
    assert "KPCUltra.endSnapshotModes" in app
    # Settings preset controls + reaction gallery + cameraGestures toggle.
    for option in ('value="off"', 'value="subtle"', 'value="normal"', 'value="lively"'):
        assert option in settings
    assert 'id="reactionGallery"' in settings and "buildReactionGallery" in settings
    assert 'id="expressionPreset"' in settings and "expressionPreset" in settings
    assert 'id="cameraGestures"' in settings
    assert "KPCExpressions.listReactions()" in settings
    assert "face.setExpressionEngine(eng)" in settings
    # Existing seven faces are still registered.
    themes = _read("web/js/face-sdk.js") + _read("web/js/face-themes.js")
    for tid in ("classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot", "eyes_only"):
        assert f'"{tid}"' in themes
    # Games set the games context through KPC.
    assert 'setExpressionContext("games"' in arcade
    # No physical motor control added anywhere in the new modules/UI wiring.
    for text in (app, ultra, settings, arcade):
        assert "servo" not in text.lower()


def test_voice_pause_and_clear_contract():
    voice = _read("web/js/voice.js")
    assert "async pauseSpeech()" in voice and "async resumeSpeech()" in voice
    assert "get isPaused()" in voice and "_pausedByGesture" in voice
    assert "this.audioCtx.suspend()" in voice and "this.audioCtx.resume()" in voice
    # Clear resets paused state and resumes a suspended context before closing.
    clear_block = voice.split("clear(opts) {", 1)[1].split("freeMic(opts)", 1)[0]
    assert "_pausedByGesture = false" in clear_block


class _Resp:
    def __init__(self, status: int, body):
        self.status_code = status
        self._body = body
        self.text = body if isinstance(body, str) else json.dumps(body)
        self.content = b"RIFF-test-wav" if status == 200 else b""

    def json(self):
        return self._body if isinstance(self._body, dict) else json.loads(self._body)

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}: {self.text}")


def _voice_cfg():
    cfg = copy.deepcopy(DEFAULTS)
    cfg["lan_https"] = "https://10.0.0.202:7476"
    vc = cfg["providers"]["kayock_voice"]
    vc["base_url"] = "https://10.0.0.45:8766"
    vc["fallback_base_url"] = ""
    vc["portable_speak_url"] = "https://10.0.0.45:8766/speak"
    vc["speak_path"] = "/speak"
    return cfg


def test_fenrir_preview_voice_alias_fallback_without_live_changes(monkeypatch):
    """A profile name rejected with 404 Unknown voice resolves via /voices and retries once."""
    from server import providers as prov

    calls: list[tuple[str, str, dict | None]] = []

    class FakeAsyncClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            calls.append(("GET", url, None))
            if url.endswith("/voices"):
                return _Resp(200, {"profiles": {"fenrir": {"voice": "am_fenrir", "special": False}}})
            return _Resp(404, {"detail": "no"})

        async def post(self, url, json=None):
            calls.append(("POST", url, json))
            voice = (json or {}).get("voice")
            if voice == "am_fenrir":
                return _Resp(200, {"ok": True})
            return _Resp(404, {"detail": f"Unknown voice: {voice}"})

    monkeypatch.setattr(prov.httpx, "AsyncClient", FakeAsyncClient)
    out = asyncio.run(prov.speak_wav(_voice_cfg(), "Hello there", voice="fenrir"))
    assert out == b"RIFF-test-wav"
    posts = [c for c in calls if c[0] == "POST"]
    assert [p[2]["voice"] for p in posts] == ["fenrir", "am_fenrir"]
    assert all(p[1] == "https://10.0.0.45:8766/speak" for p in posts)
    assert any(c[0] == "GET" and c[1].startswith("https://10.0.0.45:8766/voices") for c in calls)


def test_live_voice_route_that_accepts_fenrir_is_not_changed(monkeypatch):
    """If the voice route already accepts fenrir (live), no alias lookup/retry happens."""
    from server import providers as prov

    calls: list[tuple[str, str, dict | None]] = []

    class FakeAsyncClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            calls.append(("GET", url, None))
            return _Resp(200, {"profiles": {"fenrir": {"voice": "am_fenrir"}}})

        async def post(self, url, json=None):
            calls.append(("POST", url, json))
            assert (json or {}).get("voice") == "fenrir"
            return _Resp(200, {"ok": True})

    monkeypatch.setattr(prov.httpx, "AsyncClient", FakeAsyncClient)
    out = asyncio.run(prov.speak_wav(_voice_cfg(), "Hello", voice="fenrir"))
    assert out == b"RIFF-test-wav"
    assert [c[0] for c in calls] == ["POST"], "live accepting route must stay single-request"


def test_voice_alias_fallback_bounded_on_unknown_voice(monkeypatch):
    from server import providers as prov

    calls: list[tuple[str, str, dict | None]] = []

    class FakeAsyncClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            calls.append(("GET", url, None))
            return _Resp(200, {"profiles": {"fenrir": {"voice": "am_fenrir"}}})

        async def post(self, url, json=None):
            calls.append(("POST", url, json))
            return _Resp(404, {"detail": "Unknown voice: totally_unknown"})

    monkeypatch.setattr(prov.httpx, "AsyncClient", FakeAsyncClient)
    try:
        asyncio.run(prov.speak_wav(_voice_cfg(), "Hello", voice="totally_unknown"))
        assert False, "expected RuntimeError"
    except RuntimeError as e:
        assert "Remote TTS failed" in str(e)
    # No infinite loop: initial POST + one alias POST only (no alias found for unknown).
    assert len([c for c in calls if c[0] == "POST"]) == 1
