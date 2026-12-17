"""v1.4 Voice Personality contracts."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
PERS = (ROOT / "server" / "personality.py").read_text(encoding="utf-8")
MAIN = (ROOT / "server" / "main.py").read_text(encoding="utf-8")


def test_version_140():
    from server import __version__
    assert __version__ >= "1.4.0"


def test_face_voice_defaults():
    from server.personality import FACE_VOICE_DEFAULTS
    assert FACE_VOICE_DEFAULTS["classic"] == "onyx"
    assert FACE_VOICE_DEFAULTS["lens_core"] == "lens_core"
    assert FACE_VOICE_DEFAULTS["federation"] == "federation_computer"
    assert FACE_VOICE_DEFAULTS["little_robot"] == "af_sky"
    assert FACE_VOICE_DEFAULTS["holographic"] == "fenrir"
    assert FACE_VOICE_DEFAULTS["pixel_bot"] == "data"


def test_personality_profiles():
    from server.personality import PERSONALITY_PROFILES, resolve_personality
    for pid in ("classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot"):
        assert pid in PERSONALITY_PROFILES
    assert resolve_personality({}, "none") is None
    assert resolve_personality({}, "lens_core")["id"] == "lens_core"


def test_ui_voice_gallery():
    assert "voiceGallery" in SETTINGS
    assert "Voice Gallery" in SETTINGS
    assert "personalityProfile" in SETTINGS
    assert "voiceByFace" in APP
    assert "/api/voices" in MAIN
    assert "voices/preview" in MAIN


def test_security_style_disclaimer():
    assert "never overrides" in PERS.lower() or "Never" in PERS
