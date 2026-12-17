# Local STT iOS PCM/WAV capture — v1.1.9

## Control evidence

Windows Kayock Local STT works on the **same** HTTPS origin as iPhone:

`https://<STATION_LAN>:7475/`

HTTP vs HTTPS is **not** the differentiator. Focus is Safari capture vs Chromium MediaRecorder payloads.

## Hypothesis (iOS-specific)

Safari `MediaRecorder` typically emits `audio/mp4` (AAC). Short PTT clips often yield:

- empty or truncated blobs (final `dataavailable` after naive `onstop`)
- incomplete MP4/AAC containers that ffmpeg/Whisper reject or decode as silence

Windows Chrome uses `audio/webm;codecs=opus` and remains unchanged.

## Fix (client only)

On Apple mobile / mobile Safari, Local STT / probe / self-test use **ScriptProcessor PCM → 16 kHz mono WAV**.

Windows / desktop Chrome keeps **MediaRecorder** (prefer webm/opus).

MediaRecorder stop path now waits for the final `dataavailable` (Windows safety net; not the iPhone primary path).

No SDK / Portable Craft / worker changes required unless a physical iPhone WAV upload still fails server-side.

## Physical iPhone acceptance

1. Open **https://<STATION_LAN>:7475**, hard-refresh / re-add PWA until Mic diag shows **Version: 1.1.9** and SW `kpc-shell-v1.1.9`.
2. Set recognition to **Kayock Local**.
3. Confirm diag: **Local capture mode: pcm_wav**.
4. Tap **Local STT test**, speak clearly ~3s.
5. Expect `ok: true`, non-empty `response.text`, `capture.mime: audio/wav`, `capture.mode: pcm_wav`.
6. Hold mic PTT and confirm transcript without falling back to Classic.

Do **not** declare success until step 5–6 pass on the physical iPhone without Classic fallback.
