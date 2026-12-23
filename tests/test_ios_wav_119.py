"""v1.1.9 iOS Local STT PCM/WAV capture contracts."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")


def test_version_119():
    from server import __version__

    assert __version__ >= "1.1.9"


def test_pcm_wav_path_present():
    assert "class PcmWavRecorder" in VOICE
    assert "preferPcmWavCapture" in VOICE
    assert 'captureMode = "pcm_wav"' in VOICE or "captureMode: \"pcm_wav\"" in VOICE or 'this.captureMode = "pcm_wav"' in VOICE
    assert "encodeWavMono16" in VOICE
    assert "audio/wav" in VOICE


def test_windows_mediarecorder_preserved():
    assert "captureMode = \"mediarecorder\"" in VOICE or 'this.captureMode = "mediarecorder"' in VOICE
    assert "new MediaRecorder" in VOICE
    assert "stopMediaRecorderToBlob" in VOICE


def test_probe_uses_pcm_on_ios():
    assert "preferPcmWavCapture()" in VOICE
    assert "local-stt-probe." in VOICE
    assert "self-test.wav" in VOICE


def test_sw_and_cache_119():
    assert 'CACHE = "kpc-shell-v2.3.0-rc4"' in SW
    assert 'version: "2.3.0-rc4"' in APP
    assert "sw.js?v=2.3.0-rc4" in APP
    assert "voice.js?v=2.3.0-rc4" in INDEX
    assert "preferPcmWavCapture" in VOICE
    assert "return true;" in VOICE  # Local STT PCM default (v1.4.1)


def test_sw_still_bypasses_api_posts():
    # Regression: fake offline must not return for POST /api/stt
    assert 'method !== "GET"' in SW
    assert 'url.pathname.startsWith("/api/")' in SW
    assert "never intercept API mutations" in SW
