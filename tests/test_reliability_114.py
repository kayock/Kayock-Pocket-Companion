"""v1.1.4+ reliability — API + static regression (not physical audio recognition)."""

from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def test_version_constant():
    from server import __version__

    # Continuity from 1.1.4 mic reliability; speech-intel ships as 1.1.5+
    assert tuple(int(x) for x in __version__.split(".")[:2]) >= (1, 1)
    assert __version__ >= "1.1.4"


def test_voice_js_restored_classic_and_local_stt():
    text = (WEB / "js" / "voice.js").read_text(encoding="utf-8")
    assert "ClassicRecognizer" in text
    assert "LocalSttCapture" in text
    assert "MicLock" in text
    assert "freeMic" in text
    assert "micSelfTest" in text


def test_app_js_no_send_ack_and_premium_default():
    text = (WEB / "js" / "app.js").read_text(encoding="utf-8")
    assert 'speech.ack("Okay.")' not in text
    assert 'voiceMode: "kayock_premium"' in text
    assert "freeMicForCapture" in text
    assert "setCameraEnabled" in text
    assert "runMicSelfTest" in text
    assert "ignoreResultsFor(120000)" not in text
    assert "ignoreResultsFor(30000)" in text


def test_presence_privacy_markers():
    text = (WEB / "js" / "presence.js").read_text(encoding="utf-8")
    assert "persistentStorageWrites" in text
    assert "requestAnimationFrame" not in text or "_sample" in text
    assert "toDataURL" not in text
    assert "toBlob" not in text
    assert "createObjectURL" not in text


def test_stt_proxy_wired():
    main = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert "/api/stt" in main
    prov = (ROOT / "server" / "providers.py").read_text(encoding="utf-8")
    assert "transcribe_wav" in prov


@pytest.mark.asyncio
async def test_health_live():
    """Live Station check — skips if service down."""
    import httpx

    try:
        async with httpx.AsyncClient(timeout=3.0) as c:
            r = await c.get("http://127.0.0.1:7474/api/health")
    except Exception:
        pytest.skip("pocket not running")
    assert r.status_code == 200
    ver = r.json().get("version") or ""
    assert ver >= "1.1.4"
