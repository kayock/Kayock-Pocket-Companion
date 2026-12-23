"""Pocket Companion 2.3.0-rc2 — expressive CC0 sound library contracts."""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
LIB = (ROOT / "web" / "js" / "sound-library.js").read_text(encoding="utf-8")
SETTINGS = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "css" / "app.css").read_text(encoding="utf-8")
SOUND_DIR = ROOT / "web" / "assets" / "sounds"


def test_version_221():
    from server import __version__

    assert __version__ == "2.3.0-rc2"
    voice = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
    assert "speech" in voice  # existing voice engine preserved
    assert 'ADVANCED_GREETING = "Greetings and salutations, fellow human!"' in APP
    assert 'version: "2.3.0-rc2"' in APP


def test_js_sound_library_runtime():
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


def test_cc0_sources_verified_and_credited():
    credits = json.loads((SOUND_DIR / "CREDITS.json").read_text(encoding="utf-8"))
    ids = {s["id"] for s in credits["sources"]}
    assert ids == {"252218", "19260", "459455", "401934", "266166", "538150"}
    for s in credits["sources"]:
        assert s["license"] == "CC0 1.0"
        assert s["license_url"] == "https://creativecommons.org/publicdomain/zero/1.0/"
        assert "freesound.org" in s["url"]
        assert s["author"]
    for name in ("CREDITS.md",):
        text = (SOUND_DIR / name).read_text(encoding="utf-8")
        for sid in ids:
            assert sid in text
    # Docs and notices also retain credits.
    sound_doc = (ROOT / "docs" / "SOUND_LIBRARY.md").read_text(encoding="utf-8")
    notices = (ROOT / "docs" / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    for sid in ids:
        assert sid in sound_doc
        assert sid in notices


def test_bundled_assets_trimmed_normalized_local_and_offline():
    credits = json.loads((SOUND_DIR / "CREDITS.json").read_text(encoding="utf-8"))
    files = credits["bundled_files"]
    assert len(files) >= 9
    for item in files:
        p = SOUND_DIR / item["file"]
        assert p.is_file() and p.stat().st_size > 4000, item["file"]
        assert p.read_bytes()[:3] == b"ID3" or p.read_bytes()[0] == 0xFF, item["file"]
    # No runtime remote audio URLs in the shipped library.
    assert "http://" not in LIB and "https://cdn.freesound.org" not in LIB
    assert "fetchImpl(BASE_URL + sound.file" in LIB
    # Service worker caches the library and every bundled sound for offline use.
    assert '"/js/sound-library.js"' in SW
    assert 'CACHE = "kpc-shell-v2.3.0-rc2"' in SW
    for item in files:
        assert f'"/assets/sounds/{item["file"]}"' in SW
    # ffprobe confirms durations are short and mono/44.1k where available.
    ffprobe = shutil.which("ffprobe")
    if ffprobe:
        for item in files:
            p = SOUND_DIR / item["file"]
            out = subprocess.run(
                [ffprobe, "-v", "error", "-show_entries", "format=duration:stream=channels,sample_rate", "-of", "json", str(p)],
                capture_output=True,
                text=True,
                check=True,
            )
            info = json.loads(out.stdout)
            duration = float(info["format"]["duration"])
            assert 0.25 <= duration <= 2.5, (item["file"], duration)
            st = info["streams"][0]
            assert int(st["channels"]) == 1
            assert int(st["sample_rate"]) == 44100


def test_sound_library_synced_to_expressions_events_cooldowns_volume_mute():
    # Greeting uses the human giggle library, not the old synthesized chime.
    assert "playDelightedGiggle" in APP
    assert "soundLibrary.playForEvent(" in APP
    assert "bypassSpeechCheck: true" in APP
    assert "notes = [" not in APP  # old triangle-note bubble giggle removed
    for hook in ("getSettings: () => settings", "isSpeechActive:", "faceEmotion", "cooldownMs", "soundMuted", "soundVolume", "soundEnabled"):
        assert hook in APP or hook in LIB, hook
    # Events sync with existing facial expressions and emotional events.
    for token in ('playSoundEvent("thinking"', 'schedulePostSpeechSound("happy"', 'playSoundEvent("error"'):
        assert token in APP, token
    assert 'g.gesture === "thumbs_down"' in APP and '"disappointed"' in APP
    # Sounds never open the microphone and never overlap speech.
    for forbidden in ("getUserMedia", "mediaDevices", "SpeechRecognition"):
        assert forbidden not in LIB
    assert "reason: \"speech_active\"" in LIB
    assert "bypassSpeechCheck" in LIB
    # Startup chirp once per session.
    assert "kpc.sound.startup.session" in APP
    assert "startStartupChirp" in APP


def test_signature_greeting_and_voice_engine_preserved():
    assert "speech.setVoice(effectiveVoice())" in APP
    assert "noFallback: true" in APP
    assert "sessionStorage.setItem(ADVANCED_GREETING_KEY, \"1\")" in APP
    assert 'expressions.trigger("delighted_greeting")' in APP
    assert 'reaction("delighted_greeting"' in (ROOT / "web" / "js" / "expression-engine.js").read_text(encoding="utf-8")
    assert "onDone" in VOICE and "item.onDone" in VOICE
    # Other personalities remain.
    pers = (ROOT / "server" / "personality.py").read_text(encoding="utf-8")
    for pid in ("classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot", "badgey", "advanced"):
        assert f'"{pid}"' in pers


def test_settings_audition_gallery_and_controls():
    assert 'id="soundGallery"' in SETTINGS
    assert 'aria-label="Sound audition gallery"' in SETTINGS
    assert 'id="soundEnabled"' in SETTINGS
    assert 'id="soundMuted"' in SETTINGS
    assert 'id="soundVolume"' in SETTINGS
    assert 'id="soundStopBtn"' in SETTINGS
    assert 'src="/js/sound-library.js?v=2.3.0-rc2"' in SETTINGS
    assert "renderSoundGallery" in SETTINGS and "auditionSound" in SETTINGS
    assert "data-sound-play" in SETTINGS
    assert "soundEnabled" in SETTINGS and "soundVolume" in SETTINGS
    assert "/js/sound-library.js?v=2.3.0-rc2" in INDEX
    assert ".sound-gallery" in CSS
    assert "Sound Library" in SETTINGS
