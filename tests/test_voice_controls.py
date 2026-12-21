import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
ULTRA = (ROOT / "web" / "js" / "ultra.js").read_text(encoding="utf-8")


def test_voice_controls_runtime():
    node = shutil.which("node")
    assert node, "node is required for the JS regression test"
    proc = subprocess.run(
        [node, str(ROOT / "tests" / "js_voice_controls.test.js")],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=40,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_voice_controls_contract():
    # Whole-command matcher lives in voice.js so only complete commands match.
    assert "function matchVoiceControl" in VOICE
    assert "repeat\\s+that|louder|quieter|faster|slower" in VOICE
    assert "matchVoiceControl," in VOICE
    # Browser-side handler runs before chat handoff in both voice paths.
    assert "function runVoiceControl(text)" in APP
    assert "if (runVoiceControl(text)) return;" in APP
    assert APP.count("if (runVoiceControl(text)) return;") == 2
    assert APP.index("if (runVoiceControl(text)) return;") < APP.index("wakeGate.handleFinal(text, { ptt: true });")
    assert "if (runVoiceControl(text)) return;" in APP.split("localStt = new KPCVoice.LocalSttCapture", 1)[1]
    # Hands-free checks instant controls before sendMessage.
    hf_fn = ULTRA.split("onFinal: (t) => {", 1)[1].split("onState:", 1)[0]
    assert "K.runVoiceControl" in hf_fn
    assert hf_fn.index("K.runVoiceControl") < hf_fn.index("K.sendMessage(t)")
    assert "Nothing to repeat yet" in APP
    assert "return \"empty\";" in VOICE
    assert "repeatLastReply()" in VOICE
    assert "_lastReplyAudio" in VOICE
    # Chat replies are tagged so only assistant reply audio is cached for repeat.
    assert "speech.enqueue(flushed.text, { reply: true })" in APP
    assert "speech.enqueue(rest, { reply: true })" in APP
    assert "speech.beginReply()" in APP
    # Existing speed/voice settings are reused, and volume is persisted separately.
    assert "voiceVolume: 1," in APP
    assert "settings.voiceSpeed = next" in APP
    assert "settings.voiceVolume = next" in APP
    assert "setSpeed(sp)" in VOICE and "speech.setSpeed" in APP
    assert "setVolume(vol)" in VOICE and "speech.setVolume" in APP
    # Spoken stop behavior and barge defaults stay intact; no calibration flow added.
    assert "bargeThreshold != null ? bargeThreshold : 0.045" in VOICE
    assert "bargeMs != null ? bargeMs : 140" in VOICE
    assert "calibrat" not in VOICE.lower()
    assert "calibrat" not in ULTRA.lower()
    # No Station model fallback / new provider code was added.
    assert "/api/chat" not in VOICE
