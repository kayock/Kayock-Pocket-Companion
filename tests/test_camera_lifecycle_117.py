"""v1.1.7 camera hardware release — static lifecycle contracts."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRESENCE = (ROOT / "web" / "js" / "presence.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")


def test_pause_stops_tracks_not_merely_mutes():
    # Must call t.stop() in releaseHardware; must not rely on enabled=false alone for pause
    assert "releaseHardware" in PRESENCE
    assert "t.stop()" in PRESENCE
    assert "readyState === \"live\"" in PRESENCE or "readyState === 'live'" in PRESENCE
    # Old mute-only pause pattern must be gone
    assert "_stopTracks" not in PRESENCE
    assert "t.enabled = false" not in PRESENCE


def test_camera_audio_false():
    assert "audio: false" in PRESENCE
    assert "getAudioTracks" in PRESENCE


def test_mic_paths_video_false():
    assert VOICE.count("video: false") >= 2
    assert "getUserMedia({ audio: true, video: false })" in VOICE


def test_app_frees_camera_for_mic_and_no_autoload():
    assert "freeCameraForMic" in APP
    assert "mic_priority" in APP
    assert "kpc.cam.migrated.117" in APP
    assert "never auto-start camera on load" in APP
    assert 'version: "1.1.' in APP  # 1.1.7+ camera lifecycle preserved through later stables
    assert "liveCapture" in APP
    assert "recordingToDisk" in APP


def test_version_117_or_later():
    from server import __version__

    assert __version__ >= "1.1.7"
