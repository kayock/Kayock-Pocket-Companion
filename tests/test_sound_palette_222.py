"""Pocket Companion 2.3.0-rc3 — expressive robot palette default contracts."""
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
LIB = (ROOT / "web" / "js" / "sound-library.js").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")


def test_version_222():
    from server import __version__

    assert __version__ == "2.3.0-rc3"
    assert 'version: "2.3.0-rc3"' in APP
    assert 'CACHE = "kpc-shell-v2.3.0-rc3"' in SW
    assert 'src="/js/sound-library.js?v=2.3.0-rc3"' in INDEX
    assert 'src="/js/sound-library.js?v=2.3.0-rc3"' in SETTINGS


def test_js_sound_library_runtime_222():
    node = shutil.which("node")
    assert node, "node is required for the sound library runtime test"
    proc = subprocess.run(
        [node, str(ROOT / "tests" / "js_sound_library.test.js")],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_expressive_robot_is_default_palette():
    assert 'soundPalette: "expressive_robot"' in APP
    assert 'soundPalette: "expressive_robot"' in SETTINGS
    assert 'DEFAULT_PALETTE = "expressive_robot"' in LIB
    assert 'PALETTES = Object.freeze(["expressive_robot", "giggles_only", "off"])' in LIB
    # Missing/old saved settings fall back to the expressive robot palette.
    assert "PALETTES.includes(s.soundPalette) ? s.soundPalette : DEFAULT_PALETTE" in LIB
    # Settings exposes a user override and saves it.
    assert 'id="soundPalette"' in SETTINGS
    for val in ("expressive_robot", "giggles_only", "off"):
        assert f'<option value="{val}"' in SETTINGS
    assert 's.soundPalette = $("soundPalette").value || "expressive_robot"' in SETTINGS
    assert 's.soundPalette' in SETTINGS and "soundPalette" in SETTINGS


def test_all_nine_sounds_used_naturally_by_emotion_context_face():
    # The nine approved sounds remain in the manifest.
    for sound_file in (
        "giggle_soft.mp3",
        "giggle_cute.mp3",
        "giggle_chuckle.mp3",
        "robot_curious.mp3",
        "robot_happy.mp3",
        "robot_think.mp3",
        "startup_chirp.mp3",
        "startup_chirp_long.mp3",
        "disappointment.mp3",
    ):
        assert sound_file in LIB
        assert f'"/assets/sounds/{sound_file}"' in SW
    # App event hooks cover every sound naturally.
    assert 'playSoundEvent("thinking"' in APP
    assert 'playSoundEvent("curious", { event: "listening" })' in APP
    assert 'playSoundForEmotion("curiosity", { event: "presence_return" })' in APP
    assert 'schedulePostSpeechSound("happy", { event: "chat_success" })' in APP
    assert 'playSoundEvent("error", { event: "chat_error" })' in APP
    assert 'playSoundEvent("wake", { event: "return_from_hidden" })' in APP
    assert 'startStartupChirp' in APP
    assert 'playSoundEvent("curious"' in APP and APP.count('playSoundEvent("curious"') >= 2
    # Image/face reaction sync metadata and playback hook.
    for reaction in ("delighted_greeting", "celebrate", "disappointed", "thinking", "listening"):
        assert f'reaction: "{reaction}"' in LIB
    assert "expressions.trigger(sound.reaction)" in APP
    assert "face.setEmotion(sound.faceEmotion)" in APP
    assert "function playForEmotion(emotion, playOpts)" in LIB
    assert '"wake" || event === "startup_long"' in LIB
    # Post-speech happy sound waits for speech to finish (no overlap).
    assert "if (soundLibrary) soundLibrary.stopAll();" in APP
    assert "pendingPostSpeechSound" in APP
    assert "flushPostSpeechSound" in APP
    assert "if (pendingPostSpeechSound && speech && !speech.isSpeaking && !speech.isPaused)" in APP


def test_greeting_giggle_gallery_speech_guard_cooldown_preserved():
    # Real giggle after signature greeting, even with palette overrides/off.
    assert 'ADVANCED_GREETING = "Greetings and salutations, fellow human!"' in APP
    assert "ignorePalette: true" in APP
    assert "onDone: (ok) => {\n          if (ok) playDelightedGiggle({ event: \"greeting\" });" in APP
    assert "soundLibrary.playForEvent(" in APP
    assert "bypassSpeechCheck: true" in APP
    # Audition gallery and controls stay.
    assert 'id="soundGallery"' in SETTINGS
    assert "renderSoundGallery" in SETTINGS and "auditionSound" in SETTINGS
    assert 'id="soundMuted"' in SETTINGS and 'id="soundVolume"' in SETTINGS
    assert "data-sound-play" in SETTINGS
    # Overlap protection + cooldowns remain active.
    assert "reason: \"speech_active\"" in LIB
    assert "reason: \"cooldown\"" in LIB
    assert "cooldownMs = o.cooldownMs != null ? o.cooldownMs : sound.cooldownMs || 1200" in LIB
    assert "minGapMs" in LIB
    # No microphone access in sound library.
    for forbidden in ("getUserMedia", "mediaDevices", "SpeechRecognition"):
        assert forbidden not in LIB
    # Voice engine and other profiles remain.
    assert "speech.setVoice(effectiveVoice())" in APP
    assert "noFallback: true" in APP
    assert "class SpeechQueue" in VOICE
    pers = (ROOT / "server" / "personality.py").read_text(encoding="utf-8")
    for pid in ("classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot", "badgey", "advanced"):
        assert f'"{pid}"' in pers
