"""Pocket Companion 2.3.0-rc3 — reliable HTTPS / service-worker migration contracts."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
SETUP = (ROOT / "web" / "setup.html").read_text(encoding="utf-8")
TROUBLE = (ROOT / "docs" / "TROUBLESHOOTING_2.2.md").read_text(encoding="utf-8")


def test_version_223():
    from server import __version__

    assert __version__ == "2.3.0-rc3"
    assert 'version: "2.3.0-rc3"' in APP
    assert 'CACHE = "kpc-shell-v2.3.0-rc3"' in SW
    assert 'navigator.serviceWorker.register("/sw.js?v=2.3.0-rc3")' in APP


def test_asset_cache_busters_223():
    assert '/css/app.css?v=2.3.0-rc3' in INDEX
    assert '/js/app.js?v=2.3.0-rc3' in INDEX
    assert '/js/sound-library.js?v=2.3.0-rc3' in INDEX
    assert '/js/sound-library.js?v=2.3.0-rc3' in SETTINGS
    assert '/css/app.css?v=2.3.0-rc3' in SETTINGS
    assert '/js/setup.js?v=2.3.0-rc3' in SETUP


def test_sw_does_not_mask_network_or_tls_errors_with_stale_shell():
    assert "self.navigator.onLine === false" in SW
    assert "if (!offline) throw err;" in SW
    # Offline fallback still exists for real offline PWA use.
    assert 'caches.match(event.request, { ignoreSearch: true })' in SW
    assert 'caches.match("/")' in SW
    # Old caches are still removed on activation and API POSTs still bypass SW.
    assert 'keys.filter((k) => k !== CACHE)' in SW
    assert 'method !== "GET"' in SW


def test_startup_watchdog_prevents_stuck_starting():
    assert "Boot watchdog" in INDEX
    assert "Could not start — reload this page." in INDEX
    assert 'status.setAttribute("role", "alert")' in INDEX
    assert "window.KPC" in INDEX


def test_firefox_ca_trust_documented():
    assert "Firefox does not use" in TROUBLE
    assert "~/.pki/nssdb" in TROUBLE
    assert "certutil -A" in TROUBLE
    assert "Father Fox LAN CA" in TROUBLE
    assert "No cache clearing is needed" in TROUBLE
    assert "navigator.onLine === false" in TROUBLE


def test_sound_palette_default_preserved_223():
    assert 'soundPalette: "expressive_robot"' in APP
    assert "ADVANCED_GREETING" in APP
    assert "ignorePalette: true" in APP
    assert "bypassSpeechCheck: true" in APP
    assert "if (soundLibrary) soundLibrary.stopAll();" in APP
    assert "pendingPostSpeechSound" in APP
    assert 'id="soundGallery"' in SETTINGS
    assert 'id="soundPalette"' in SETTINGS
