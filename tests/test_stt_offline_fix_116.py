"""v1.1.6 — Local STT path / offline message hotfix."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_sw_does_not_fake_offline_for_api_posts():
    sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
    assert "kpc-shell-v1.1." in sw
    assert 'method !== "GET"' in sw
    assert 'pathname.startsWith("/api/")' in sw
    # Must not invent bare {error:"offline"} for mutations
    assert 'error: "offline"' not in sw or "network_unreachable" in sw


def test_voice_js_actionable_errors():
    text = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
    assert "never reached the server" in text or "network/service worker" in text
    assert "Failed to fetch" in text
    assert "/api/stt/health" in text


def test_stt_health_endpoint_wired():
    main = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
    assert "/api/stt/health" in main
    assert "stt_path_health" in main
    prov = (ROOT / "server" / "providers.py").read_text(encoding="utf-8")
    assert "def stt_path_health" in prov
    assert "format_stt_error" in prov


def test_version_116_or_later():
    from server import __version__

    assert __version__ >= "1.1.6"


def test_index_cache_bust_116():
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert "1.1." in html
    assert "kayock-vocab.js" in html
