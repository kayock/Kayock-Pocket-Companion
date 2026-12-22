"""v1.4.1 speech recognition repair contracts + live STT transcription."""

from __future__ import annotations

import io
import json
import struct
import wave
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]
VOICE = (ROOT / "web" / "js" / "voice.js").read_text(encoding="utf-8")
APP = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")


def test_version_141():
    from server import __version__

    assert __version__ == "2.2.0-rc1"


def test_local_stt_defaults_to_pcm_wav():
    assert "function preferPcmWavCapture" in VOICE
    assert "return true;" in VOICE
    assert "kpc_force_mediarecorder" in VOICE
    assert 'this.captureMode = "pcm_wav"' in VOICE
    assert "class PcmWavRecorder" in VOICE
    assert "encodeWavMono16" in VOICE


def test_mediarecorder_path_preserved_for_debug():
    assert 'this.captureMode = "mediarecorder"' in VOICE
    assert "new MediaRecorder" in VOICE
    assert "stopMediaRecorderToBlob" in VOICE
    assert "this.recorder.start();" in VOICE  # no timeslice by default


def test_ptt_not_dropped_for_echo_mute():
    assert "Push-to-talk is an explicit user gesture" in APP
    assert "Local STT PTT / continuous finals must not be swallowed" in APP
    assert "const isPtt = !!(meta && meta.ptt);" in APP


def test_auto_prefers_classic_when_available():
    assert "Prefer Classic when available" in APP
    assert 'if (classic.available()) return "classic";' in APP


def test_sw_cache_141_and_api_bypass():
    assert 'CACHE = "kpc-shell-v2.2.0-rc1"' in SW
    assert 'version: "2.2.0-rc1"' in APP
    assert "voice.js?v=2.2.0-rc1" in INDEX
    assert 'method !== "GET"' in SW
    assert "never intercept API mutations" in SW


def test_faces_voices_preserved():
    themes = (ROOT / "web" / "js" / "face-themes.js").read_text(encoding="utf-8")
    sdk = (ROOT / "web" / "js" / "face-sdk.js").read_text(encoding="utf-8")
    for key in ("little_robot", "lens_core", "federation", "holographic", "pixel_bot"):
        assert key in themes
    assert "classic" in sdk or "Classic Samwise" in themes or "samwise" in sdk.lower()
    settings = (ROOT / "web" / "settings.html").read_text(encoding="utf-8")
    assert "voice" in settings.lower()


def _speak_wav(text: str = "Hello Samwise speech recognition verification.") -> bytes:
    r = httpx.post(
        "http://127.0.0.1:8776/speak",
        json={"text": text, "voice": "onyx"},
        timeout=60.0,
    )
    r.raise_for_status()
    return r.content


def _to_pcm16_wav(audio: bytes, rate: int = 16000) -> bytes:
    """Best-effort: if already wav, re-encode via wave; else wrap raw if possible."""
    if audio[:4] == b"RIFF":
        # Re-open and rewrite mono 16k if needed using stdlib only when already PCM wav
        with wave.open(io.BytesIO(audio), "rb") as src:
            nch, sw, fr, nframes = src.getnchannels(), src.getsampwidth(), src.getframerate(), src.getnframes()
            frames = src.readframes(nframes)
        if nch == 1 and sw == 2 and fr == rate:
            return audio
        # Downmix/resample lightly for test — prefer ffmpeg when available
        import subprocess
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".bin", delete=False) as f:
            f.write(audio)
            inp = f.name
        out = inp + ".wav"
        subprocess.check_call(
            ["ffmpeg", "-y", "-i", inp, "-ar", str(rate), "-ac", "1", out],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        data = Path(out).read_bytes()
        Path(inp).unlink(missing_ok=True)
        Path(out).unlink(missing_ok=True)
        return data
    raise RuntimeError("TTS did not return WAV")


@pytest.mark.integration
def test_live_stt_transcription_via_pocket_api():
    """Actual transcription — not merely health. Requires Station Voice SDK + Portable Craft STT."""
    try:
        audio = _speak_wav()
        wav = _to_pcm16_wav(audio)
    except Exception as exc:
        pytest.skip(f"TTS unavailable for live STT: {exc}")

    # Direct Pocket Companion HTTP
    try:
        r = httpx.post(
            "http://127.0.0.1:7474/api/stt",
            params={"language": "en"},
            files={"file": ("probe.wav", wav, "audio/wav")},
            timeout=120.0,
        )
    except Exception as exc:
        pytest.skip(f"Pocket Companion /api/stt unreachable: {exc}")

    assert r.status_code == 200, r.text[:500]
    body = r.json()
    text = (body.get("text") or "").strip().lower()
    assert text, f"empty transcript: {body}"
    assert "samwise" in text or "speech" in text or "recognition" in text or "hello" in text, text
    assert body.get("corr_id") or body.get("worker")


@pytest.mark.integration
def test_live_stt_rejects_are_not_offline_shaped():
    """Corrupt webm must not look like a generic offline success."""
    bogus = b"not-a-real-webm-file" + b"\x00" * 200
    try:
        r = httpx.post(
            "http://127.0.0.1:7474/api/stt",
            params={"language": "en"},
            files={"file": ("pocket-ptt.webm", bogus, "audio/webm")},
            timeout=60.0,
        )
    except Exception as exc:
        pytest.skip(f"Pocket Companion unreachable: {exc}")
    assert r.status_code >= 400
    detail = (r.text or "").lower()
    assert "offline" not in detail or "ffmpeg" in detail or "convert" in detail or "stt" in detail
