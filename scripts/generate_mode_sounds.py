#!/usr/bin/env python3
"""Generate original CC0 Life Modes sound effects for Pocket Companion 2.3.

All sounds are synthesized from scratch by this script (no samples or
third-party audio). Output: mono 44.1 kHz MP3 files in web/assets/sounds/.
Run from the repository root:

    python3 scripts/generate_mode_sounds.py

Requires Python 3 and ffmpeg (libmp3lame).
"""
from __future__ import annotations

import math
import random
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "assets" / "sounds"
RATE = 44100
random.seed(2301)


def silence(sec: float) -> list[float]:
    return [0.0] * int(RATE * sec)


def tone(freq_fn, dur: float, amp: float = 0.5, attack: float = 0.01, release: float = 0.12, harmonics=(1.0,)) -> list[float]:
    n = int(RATE * dur)
    out = []
    for i in range(n):
        t = i / RATE
        env = min(1.0, t / max(1e-4, attack)) * min(1.0, (dur - t) / max(1e-4, release))
        env = max(0.0, env)
        f = freq_fn(t / dur) if callable(freq_fn) else freq_fn
        ph = 2 * math.pi * f * t
        s = sum(h * math.sin(ph * (k + 1)) for k, h in enumerate(harmonics))
        out.append(amp * env * s / max(1.0, sum(harmonics)))
    return out


def noise(dur: float, amp: float = 0.4, decay: float = 20.0, lowpass: float = 0.35) -> list[float]:
    n = int(RATE * dur)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / RATE
        w = random.uniform(-1, 1)
        prev = prev + lowpass * (w - prev)
        out.append(amp * math.exp(-decay * t) * prev)
    return out


def mix(*parts: tuple[list[float], float]) -> list[float]:
    """Mix (samples, start_seconds) pairs."""
    end = max(int(s * RATE) + len(samples) for samples, s in parts)
    out = [0.0] * end
    for samples, start in parts:
        off = int(start * RATE)
        for i, v in enumerate(samples):
            out[off + i] += v
    return out


def save(name: str, samples: list[float], peak: float = 0.82) -> None:
    m = max(1e-9, max(abs(v) for v in samples))
    scale = peak / m
    fade = int(RATE * 0.012)
    cleaned = []
    for i, v in enumerate(samples):
        env = 1.0
        if i < fade:
            env = i / fade
        elif i > len(samples) - fade:
            env = max(0.0, (len(samples) - i) / fade)
        cleaned.append(max(-1.0, min(1.0, v * scale * env)))
    pcm = b"".join(struct.pack("<h", int(v * 32767)) for v in cleaned)
    wav_path = OUT / (name + ".wav")
    mp3_path = OUT / (name + ".mp3")
    with wave.open(str(wav_path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-codec:a", "libmp3lame", "-b:a", "96k", "-ac", "1", str(mp3_path)],
        check=True,
    )
    wav_path.unlink()
    print(f"wrote {mp3_path.name} ({mp3_path.stat().st_size} bytes)")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    # Eating crunch: four soft crunchy bursts.
    save("mode_eat_crunch", mix(
        (noise(0.11, 0.55, 32, 0.5), 0.0),
        (noise(0.09, 0.5, 36, 0.55), 0.22),
        (noise(0.1, 0.45, 34, 0.5), 0.46),
        (noise(0.09, 0.4, 40, 0.48), 0.7),
    ))
    # Sipping: short rising airy draw then a tiny gulp.
    save("mode_sip", mix(
        (tone(lambda p: 260 + 500 * p, 0.32, 0.22, 0.08, 0.1, (1.0, 0.25, 0.1)), 0.0),
        (noise(0.34, 0.3, 6, 0.7), 0.0),
        (tone(lambda p: 150 - 40 * p, 0.16, 0.35, 0.01, 0.12, (1.0, 0.3)), 0.35),
    ))
    # Cheers clink: two bright glass clinks.
    save("mode_cheers_clink", mix(
        (tone(2093, 0.5, 0.35, 0.002, 0.42, (1.0, 0.35, 0.15)), 0.0),
        (tone(3136, 0.45, 0.22, 0.002, 0.4, (1.0, 0.2)), 0.0),
        (tone(2349, 0.5, 0.3, 0.002, 0.42, (1.0, 0.3)), 0.14),
        (tone(3520, 0.42, 0.18, 0.002, 0.38, (1.0,)), 0.14),
    ))
    # Sleepy yawn: gentle descending glide with breath.
    save("mode_sleepy_yawn", mix(
        (tone(lambda p: 300 - 150 * p + 10 * math.sin(p * 14), 1.2, 0.34, 0.18, 0.5, (1.0, 0.25, 0.08)), 0.0),
        (noise(1.3, 0.16, 1.2, 0.18), 0.0),
    ), peak=0.7)
    # Focus pulse: soft warm concentration hum.
    save("mode_focus_pulse", mix(
        (tone(lambda p: 196 + 18 * math.sin(p * 6.28), 0.9, 0.3, 0.22, 0.4, (1.0, 0.3, 0.08)), 0.0),
        (tone(294, 0.9, 0.12, 0.25, 0.4, (1.0, 0.2)), 0.05),
    ), peak=0.62)
    # Appreciative "mmm": warm vowel-like hum.
    save("mode_appreciate_hum", mix(
        (tone(lambda p: 174 - 18 * p, 0.95, 0.42, 0.07, 0.35, (1.0, 0.5, 0.28, 0.12)), 0.0),
        (tone(lambda p: 348 - 36 * p, 0.95, 0.14, 0.1, 0.35, (1.0, 0.2)), 0.0),
    ), peak=0.74)
    # Excited pop: quick rising sparkle.
    save("mode_excited_pop", mix(
        (tone(lambda p: 420 + 900 * p, 0.28, 0.45, 0.005, 0.12, (1.0, 0.3, 0.12)), 0.0),
        (tone(1320, 0.18, 0.25, 0.002, 0.14, (1.0, 0.2)), 0.2),
        (tone(1760, 0.2, 0.2, 0.002, 0.16, (1.0,)), 0.28),
    ), peak=0.78)
    # Dice roll: decelerating clicks.
    parts = []
    t = 0.0
    for step in range(11):
        parts.append((noise(0.05, 0.55, 60, 0.8), t))
        t += 0.035 + step * 0.007
    save("mode_dice_roll", mix(*parts), peak=0.72)
    # Bell chime: soft single chime.
    save("mode_bell_chime", mix(
        (tone(880, 1.25, 0.45, 0.004, 1.1, (1.0, 0.4, 0.18, 0.07)), 0.0),
        (tone(1320, 1.1, 0.2, 0.004, 0.95, (1.0, 0.2)), 0.0),
    ), peak=0.68)
    # Timer done: three ascending soft notes.
    save("mode_timer_done", mix(
        (tone(659.25, 0.5, 0.38, 0.005, 0.42, (1.0, 0.35, 0.1)), 0.0),
        (tone(783.99, 0.5, 0.38, 0.005, 0.42, (1.0, 0.35, 0.1)), 0.26),
        (tone(987.77, 0.75, 0.4, 0.005, 0.62, (1.0, 0.35, 0.1)), 0.52),
    ), peak=0.74)
    return 0


if __name__ == "__main__":
    sys.exit(main())
