"""Advanced Eyes Only face + Advanced Companion personality contracts."""
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
THEMES = (ROOT / "web" / "js" / "face-themes.js").read_text(encoding="utf-8")
SDK = (ROOT / "web" / "js" / "face-sdk.js").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
PERS = (ROOT / "server" / "personality.py").read_text(encoding="utf-8")


def test_eyes_only_theme_runtime():
    node = shutil.which("node")
    assert node, "node is required for the face runtime smoke test"
    proc = subprocess.run(
        [node, str(ROOT / "tests" / "js_face_eyes_only.test.js")],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_eyes_only_is_pure_eyes():
    assert '"eyes_only"' in THEMES
    assert "Eyes Only" in THEMES
    assert "function drawEyesOnlyEye" in THEMES
    section = THEMES.split("// ----- Eyes Only", 1)[1].split("function emptyGrid", 1)[0]
    assert "drawMouth" not in section and "upper lip" not in section
    assert "LOOI-style" in section
    # Registered via the same SDK host; still available in galleries.
    assert "registerTheme" in SDK and "listThemes" in SDK
    assert '["eyes_only", "Eyes Only"]' in SETTINGS
    assert 'eyes_only: "af_sky"' in SETTINGS
    assert 'eyes_only: "af_sky"' in APP


def test_advanced_personality_profile():
    from server.personality import FACE_VOICE_DEFAULTS, PERSONALITY_PROFILES, resolve_personality, style_block

    assert "advanced" in PERSONALITY_PROFILES
    p = PERSONALITY_PROFILES["advanced"]
    assert p["label"] == "Advanced Companion"
    assert "emotionally intelligent" in p["style"] and "adaptive" in p["style"]
    resolved = resolve_personality({}, "advanced")
    assert resolved and resolved["id"] == "advanced"
    block = style_block(resolved)
    assert "never overrides" in block.lower()
    assert FACE_VOICE_DEFAULTS["eyes_only"] == "af_sky"
    assert '<option value="advanced">' in SETTINGS
    assert "Advanced Companion" in SETTINGS
    # Existing profiles are untouched.
    for pid in ("classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot"):
        assert pid in PERSONALITY_PROFILES
        assert pid in FACE_VOICE_DEFAULTS
