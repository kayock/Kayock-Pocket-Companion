"""Pocket Arcade local mini-games contracts."""
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCADE = (ROOT / "web" / "js" / "arcade.js").read_text(encoding="utf-8")
ULTRA = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "css" / "app.css").read_text(encoding="utf-8")


def test_arcade_logic_runtime():
    node = shutil.which("node")
    assert node, "node is required for arcade logic test"
    proc = subprocess.run(
        [node, str(ROOT / "tests" / "js_arcade.test.js")],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_arcade_wiring_and_offline():
    assert 'src="/js/arcade.js?v=2.0.0-arcade3"' in INDEX
    assert "Pocket Arcade" in ULTRA
    games = (
        ("Eye Jump", "jump"),
        ("Glow Pong", "pong"),
        ("Echo Lights", "echo"),
        ("Invisible Champ", "champ"),
        ("Beat the Blink", "blink"),
        ("Pocket Codebreaker", "codebreaker"),
        ("Gravity Well", "gravity"),
        ("Lights Out", "lightsout"),
    )
    for name, game in games:
        assert name in ULTRA
        assert f'openArcade("{game}")' in ULTRA
        assert f'"{game}"' in ARCADE
    assert "window.KPCArcade.open(id)" in ULTRA
    # Invisible Champ is the featured first arcade button.
    heading = ULTRA.index("Pocket Arcade — Featured: Invisible Champ")
    champ_btn = ULTRA.index('class: "featured", text: "Invisible Champ"', heading)
    jump_btn = ULTRA.index('text: "Eye Jump"', heading)
    assert champ_btn < jump_btn, "Invisible Champ must be the first featured game"
    assert ".ultra-row button.featured" in CSS
    for cls in ("class JumpGame", "class PongGame", "class EchoGame", "class ChampGame", "class BlinkGame", "class CodebreakerGame", "class GravityWellGame", "class LightsOutGame"):
        assert cls in ARCADE, cls
    # Pure browser games: no network or chat calls.
    assert "fetch(" not in ARCADE
    assert "/api/chat" not in ARCADE
    assert "/api/" not in ARCADE
    assert "XMLHttpRequest" not in ARCADE and "sendBeacon" not in ARCADE and "WebSocket" not in ARCADE
    assert "setTimeout" not in ARCADE and "setInterval" not in ARCADE
    assert "visibilitychange" in ARCADE
    assert "removeEventListener(\"pointerdown\"" in ARCADE
    assert "removeEventListener(\"keydown\"" in ARCADE
    assert ".arcade-canvas" in CSS and ".arcade-card" in CSS and ".arcade-pose" in CSS
    assert "No camera or network is used" in ARCADE
    assert "No network is used" in ARCADE
    # Invisible Champ contracts.
    for cue in ("Whoa!", "Duck!", "Comeback!"):
        assert cue in ARCADE
    assert "Heavyweight Champion" in ARCADE
    assert "practice" in ARCADE and "rematch" in ARCADE
    assert "firstWindow" in ARCADE and "rematchWindow" in ARCADE
    assert "getUserMedia" in ARCADE and "audio: false" in ARCADE
    assert "getTracks().forEach((t) => t.stop())" in ARCADE
    assert "stopChampCamera()" in ARCADE
    assert "toDataURL" not in ARCADE and "captureStream" not in ARCADE and "MediaRecorder" not in ARCADE
    # All games save scores under kpc.arcade.best.*; Lights Out also unlocks 5x5.
    for key in ("jump", "pong", "echo", "invisiblechamp", "blink", "codebreaker", "gravity", "lightsout."):
        assert key in ARCADE
    assert "kpc.arcade.flag." in ARCADE
    # Games stop background polls while the overlay is open.
    assert 'dataset.arcade === "1"' in ULTRA
    assert 'dataset.arcade === "1"' in APP
    # Existing games remain available.
    for existing in ("Trivia", "Riddle", "20 Questions", "Wave game (camera)"):
        assert existing in ULTRA
