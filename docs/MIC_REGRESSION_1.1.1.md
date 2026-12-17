# Microphone regression repair — v1.1.1

## Root causes (v1.0 → v1.1.0)

| Issue | Effect on iPhone |
|-------|------------------|
| Second `SpeechRecognition` created for PTT while continuous `WakeListen` held another | iOS allows **one** session — PTT `start()` failed silently |
| Wake-word **enabled by default** | Listen mode discarded all speech without “Hey Samwise” |
| Echo suppression used sticky `isSpeaking` including queue | Results could be ignored longer than playback |
| Service worker cached `app.js` / `voice.js` | Devices kept broken scripts after deploy |

## Repair

1. **ClassicRecognizer** — single shared session (v1.0 path): `continuous: false`, restart for Listen.
2. **PTT always bypasses wake gate**; stops any session then restarts in the same user gesture.
3. **Echo mute is time-bounded** (~500 ms after each TTS sentence), with Reset clearing it.
4. **Default `micMode: "classic"`**, `wakeWord: false`.
5. **Mic diagnostic panel** — permission, level, interim/final, wake, echo, errors, Reset.
6. **SW network-first for `/js` `/css`**, cache name `kpc-shell-v1.1.1`, query `?v=1.1.1`.

## Verification

| Kind | Status |
|------|--------|
| Automated acceptance / unit | Run on Station (see TEST_RESULTS) |
| Desktop browser mic | Not a substitute for iPhone |
| **Physical iPhone HTTPS PTT** | **Owner must re-validate** |

## Rollback

```bash
./scripts/rollback_to_v1.0.sh
# or restore backups/v1.1.0-runtime-web-server.tar.gz then redeploy
```
