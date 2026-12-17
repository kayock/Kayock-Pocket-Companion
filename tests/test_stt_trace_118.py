"""v1.1.8 Local STT correlation / probe wiring."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_version_118_or_later():
    from server import __version__

    assert __version__ >= "1.1.8"


def test_trace_endpoints_wired():
    main = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert "/api/stt/traces" in main
    assert "X-KPC-Stt-Id" in main
    assert "trace_client" in main
    assert "stt_client_trace" in main


def test_frontend_probe_wired():
    voice = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
    assert "localSttProbe" in voice
    assert "formatSttProbeReport" in voice
    assert "X-KPC-Stt-Id" in voice
    app = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert "runLocalSttProbe" in app
    assert "local-stt-test" in (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert "diagSttTrace" in (ROOT / "web" / "index.html").read_text(encoding="utf-8")


def test_sw_still_bypasses_api_posts():
    sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
    assert 'method !== "GET"' in sw
    assert "kpc-shell-v1.1." in sw
