# Root causes and repairs — v1.0 → v1.1.9

| Version | Symptom | Root cause | Repair |
|---------|---------|------------|--------|
| 1.1.0 | Mic / Listen unreliable | Wake-word ON + dual SR by default | 1.1.1 defaults restored to Classic-first |
| 1.1.3 | iPhone mic regressions | Device-native ack / hybrid path blocked recognition | 1.1.4 restored 1.1.2 Classic core; hybrid optional |
| 1.1.4–1.1.5 | Slow / wrong names | No vocab prompt; long LLM history | Vocab + initial_prompt; history/ctx trim |
| 1.1.6 | Local STT “offline” on iPhone | SW intercepted `POST /api/stt` → fake offline JSON; HTTPS not restarted | SW bypass non-GET `/api/*`; restart both listeners |
| 1.1.7 | iOS “Camera Recording” while using mic | Camera tracks left live (`enabled` only) | Hardware `stop()` + release before mic/STT |
| 1.1.8 | Still diagnosing iPhone Local STT | Need payload evidence | corr_id traces + Local STT test button |
| **1.1.9** | Windows Local STT OK; iPhone Local STT fail on **same HTTPS** | Safari MediaRecorder `audio/mp4` short clips incomplete/corrupt | iOS PCM→WAV; Windows MediaRecorder unchanged |

## Key lesson

HTTP vs HTTPS was **not** the differentiator once both clients used `:7475`. The failure was **Safari capture/container**, fixed client-side without changing production STT infrastructure.
