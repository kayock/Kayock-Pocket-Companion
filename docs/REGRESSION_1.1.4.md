# Pocket Companion v1.1.4 — Reliability Edition

## Root cause (v1.1.3 mic regression)

Hybrid voice integration called device-native `speech.ack("Okay.")` on every send and relied on
`ignoreResultsFor(120000)` while TTS was “speaking”. On iPhone, hung/failed `speechSynthesis`
could leave recognition ignoring finals while Hold mic / Listen still looked active.

## Fixes

1. Restored ClassicRecognizer / SpeechQueue core from known-good **v1.1.2**.
2. Removed send-path native ack; default TTS output = **kayock_premium**.
3. Speaking ignore capped + 30s TTS safety free-mic; idle always clears sticky ignore.
4. `freeMicForCapture()` before every PTT/Listen — independent of TTS provider.
5. Exclusive mic lock: Classic XOR Kayock Local STT (never concurrent).
6. Camera: opt-in, adaptive sampling, pause when hidden, Bedside forces off, zero persistent frames.

## Recognition × TTS matrix (automated + manual)

| Recognition | TTS output | Automated | Physical iPhone |
|-------------|------------|-----------|-----------------|
| classic | kayock_premium | API/speak + health | **acceptance gate** |
| classic | hybrid | code-path only | required |
| classic | device_native | code-path only | required |
| kayock_local | kayock_premium | `/api/stt` proxy + SDK3 | required |
| auto | kayock_premium | resolver unit logic | required |

Simulated browser events ≠ actual audio recognition. Marked accordingly in tests.

## Camera privacy audit

| Question | Finding |
|----------|---------|
| Continuous video recording? | **No** — live preview stream only when enabled |
| Persistent image/video storage? | **No** by default (`persistentStorageWrites=0`) |
| Network frame upload? | **No** |
| Enrollment? | Numeric embeddings with consent only — settings UI uses synthetic vectors, not camera bitmaps |
| Sampling | 1 Hz presence / ~5 Hz gaze; Portable power-save slower; paused when tab hidden |

## Rollback

```bash
# Restore pre-repair tree
cp -a ~/Kayock-Pocket-Companion/backups/v1.1.3-pre-mic-repair/voice.js ~/Kayock-Pocket-Companion/web/js/
# Or reinstall v1.1.2 package
tar -xzf ~/Kayock-Pocket-Companion/releases/Kayock-Pocket-Companion-v1.1.2.tar.gz -C /tmp
# then copy web/ + server/ as needed
systemctl --user restart kayock-pocket-companion.service kayock-pocket-companion-tls.service
```

Production Voice `:8766` / SDK `:8776` are not replaced by this release.
