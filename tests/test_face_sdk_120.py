"""v1.2 Face SDK / Connected Intelligence Edition contracts."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SDK = (ROOT / "web" / "js" / "face-sdk.js").read_text(encoding="utf-8")
THEMES = (ROOT / "web" / "js" / "face-themes.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")


def test_version_120():
    from server import __version__

    assert __version__ == "1.3.0"


def test_six_themes_registered():
    for tid in (
        "classic",
        "little_robot",
        "lens_core",
        "federation",
        "holographic",
        "pixel_bot",
    ):
        assert f'"{tid}"' in SDK or f'"{tid}"' in THEMES


def test_face_host_api_preserved():
    for meth in (
        "setEmotion",
        "setState",
        "setAudioLevel",
        "setGaze",
        "setBrightness",
        "setQuality",
        "setPalette",
        "poke",
        "setTheme",
        "snapshot",
    ):
        assert meth in SDK


def test_app_wires_theme_without_touching_stt():
    assert "applyFaceAppearance" in APP
    assert "faceTheme" in APP
    assert "preferPcmWavCapture" in VOICE
    assert "PcmWavRecorder" in VOICE
    assert "kayock_local" in APP


def test_settings_gallery():
    assert "faceGallery" in SETTINGS
    assert "face-sdk.js" in SETTINGS
    assert "face-themes.js" in SETTINGS


def test_index_loads_sdk():
    assert "face-sdk.js?v=1.3.0" in INDEX
    assert "face-themes.js?v=1.3.0" in INDEX
    assert 'CACHE = "kpc-shell-v1.3.0"' in SW


def test_pixel_bot_cardputer_flag():
    assert "cardputer: true" in THEMES
