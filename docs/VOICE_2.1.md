# Voice and audio improvements (Phase 2.1)

Scope: additive, safe voice improvements on `feature/v2.1`. The working
v2.0.1 path is preserved: push-to-talk, hands-free streaming, spoken/visible
Stop and barge-in, quiet/text modes, existing WakeGate ("Hey Samwise") and the
existing `/api/speak`, `/api/stt` endpoints. No paid services, no external
model downloads, no server changes.

Files:
- `web/js/voice.js` — bounded TTS lookahead (prefetch) + configurable
  post-TTS echo-mute window + hands-free mic constraint fallback/bounds.
- `web/js/voice-enhance.js` — `MicDeviceRecovery`, `EchoCalibration`,
  `StreamSttScheduler`, `WakeWordScout` and mic acquisition helpers.
- `tests/js_voice_enhance.test.js` — behavioral Node tests (no browser needed).
- `scripts/benchmark_voice_2_1.mjs` — synthetic timing comparison (clearly
  labelled synthetic; not real hardware latency).

## 1. Bounded TTS prefetch (enabled automatically in SpeechQueue)

While the current sentence is playing, `SpeechQueue` fetches and decodes only
the **next** queued sentence (lookahead = 1) and stores it on that queue item.
It never plays ahead and never overlaps current playback.

- Bounds: 1 in-flight prefetch, one buffered sentence, max 2 MiB per item
  (`_maxPrefetchBytes`); no unbounded cache.
- Cancellation: `clear()`, `freeMic()`, `cancelSamwise()` abort the prefetch
  `AbortController` and drop buffered data; a late response is discarded by
  generation and queue-membership checks.
- Reuse: `_speakOne` consumes the prefetched bytes/decoded buffer once; the
  reply cache (`_lastReplyAudio` / repeat-last-reply) is unchanged.
- Timing events added: `tts_prefetch_ready`, `tts_prefetch_hit`.
- Opt-out: set `speech._prefetchLimit = 0`. Stats: `speech.getPrefetchStats()`.
- Fallback: if prefetch fails, the normal on-demand fetch runs and existing
  browser fallback behavior is unchanged.

Integration hook: none required; `voice.js` is already loaded.

## 2. Microphone device recovery

`MicDeviceRecovery` watches `navigator.mediaDevices` `devicechange`, stores the
preferred device id in `localStorage["kpc.voice.micDevice"]`, and re-acquires
with fallback order: exact device -> enhanced default constraints
(echoCancellation/noiseSuppression/autoGainControl) -> bare `audio: true`.
It is bounded (one recovery at a time, max 3 retries with backoff), reports
statuses (`mic_ok`, `mic_fallback`, `mic_lost`, `mic_devices_changed`,
`mic_recovery_failed`, `mic_stopped`), and `stop()` releases tracks and removes
the listener.

`HandsFreeSession` now accepts `deviceId`, `onDeviceLost`, `maxUtteranceSec`
(default 20 s) and `partialIntervalMs` (default 1400 ms), and its `start()`
falls back to the default mic when a saved device id is stale/unplugged.

Integration hook for `app.js` (do not add a second capture owner):

```js
const micRecovery = new KPCVoiceEnhance.MicDeviceRecovery({
  onStatus: (s, d) => setStatus(s === "mic_lost" ? "Microphone changed — recovering…" : ""),
  onChange: async () => {
    if (hf && hf.running) { await hf.stop(); await hf.start(); }
  },
});
// pass deviceId: micRecovery.deviceId (or localStorage kpc.voice.micDevice) to HandsFreeSession
// call micRecovery.stop() whenever capture is stopped by the user.
```

## 3. Echo calibration (explicit)

`EchoCalibration` measures ambient RMS samples and computes safe thresholds
(`vadThreshold`, `bargeThreshold`, `bargeMs`, `echoMuteMs`), persisted per
device under `kpc.voice.echoCal.<device>`. Quiet rooms keep (or raise) the safe
v2.0.1 defaults; noisy rooms raise thresholds within hard bounds so a short
"stop" still barges in. Corrupt/missing storage falls back to defaults.
`applyToSession(hf, speech)` sets the session thresholds and `speech.echoMuteMs`.
`measureAmbient({ctx, analyser, durationMs})` samples for 0.3–5 s (bounded to
500 samples). `reset()` removes calibration.

Integration hook for Settings/Life (explicit user button, not automatic):

```js
const cal = new KPCVoiceEnhance.EchoCalibration({ deviceId: micRecovery.deviceId || "default" });
const { stream } = await KPCVoiceEnhance.acquireMicWithFallback(navigator.mediaDevices);
const ctx = new AudioContext(); const src = ctx.createMediaStreamSource(stream);
const analyser = ctx.createAnalyser(); src.connect(analyser);
const samples = await cal.measureAmbient({ ctx, analyser, durationMs: 1500 });
const result = cal.calibrate(samples); // show noise floor + thresholds to user
cal.applyToSession(hf, speech);
KPCVoiceEnhance.stopStream(stream); await ctx.close();
```

## 4. Streaming STT improvements

- Partials remain bounded to the recent ~6 s window, one in-flight, and are
  suppressed while TTS speaks; utterance retention is bounded (default 20 s,
  configurable 5–30 s) and the final upload is serialized with `pendingFinal`.
- `Stop`/`stop()` aborts the session-wide `AbortController`, closes the
  context, stops tracks and clears chunks/flags, so late partials/finals are
  ignored by session id.
- `StreamSttScheduler` provides the same bounded policy (max 1 in-flight, one
  pending slot newest-wins, minimum interval, `stop()` epoch invalidation) for
  other capture surfaces if needed.

## 5. Opt-in experimental wake-word scout

`WakeWordScout` uses the existing browser `SpeechRecognition` capability (no
new model, no network calls from the scout) and is **off by default**. It
requires both `optIn: true` and `setEnabled(true)`. It matches the same
"Hey Samwise / Hey Pocket" patterns as `WakeGate` locally on interim/final
results, passes only the remainder to `onWake`, respects a cooldown, defers
when `canStart()` says another capture owner is active, labels every status
`experimental: true`, auto-stops on permission/capture errors with bounded
restarts (max 5), and `stop()` aborts recognition (releasing the mic).

The existing `WakeGate` path remains the default and is unchanged. On browsers
without `SpeechRecognition` the scout reports `wake_unsupported` honestly.

Integration hook: add an explicitly labelled experimental checkbox in Settings
(default off) that calls `scout.setOptIn(true); scout.setEnabled(true)` and
sets `canStart: () => !classic.running && !localStt.active && !(hf && hf.running)`
so only one capture owner runs. Call `scout.stop()` on Stop, mode change, or
tab hide. `onWake(remainder)` should feed the existing chat/voice-control path.

## Tests and measurements

```
node tests/js_voice_enhance.test.js    # prefetch+Stop, mic unplug recovery,
                                       # calibration, scheduler cleanup, wake opt-in
node tests/js_voice_controls.test.js   # existing v2.0.1 voice suite (still passes)
node scripts/benchmark_voice_2_1.mjs   # synthetic timing
```

Synthetic benchmark (mocked 90 ms TTS fetch+decode per sentence, 120 ms
playback per sentence, 4 sentences):

| Path | Total | First audible | Max gap between sentences | TTS requests | Prefetch hits |
|---|---|---|---|---|---|
| v2.0.1 serial (no prefetch) | 844 ms | 93 ms | 90 ms | 4 | 0 |
| 2.1 lookahead=1 | 573 ms | 90 ms | 0 ms | 4 | 3 |

Total saved: 271 ms (32%) in this synthetic setup; zero extra TTS requests.
Echo calibration compute: ~0.15 ms per 300-sample pass. Scheduler: 100 rapid
schedules -> 1 started immediately, extras bounded (one pending, newest wins).

## What is NOT claimed / limits

- No real device audio latency, echo-loop, barge-in accuracy or wake-word
  false-accept measurement was possible here. Numbers above are synthetic Node
  timings only.
- WakeWordScout depends on browser SpeechRecognition availability and quality
  (often cloud-backed by the browser); it is experimental, opt-in, labelled,
  and never enabled by default. Server/PTT/HandsFree/WakeGate behavior is
  unchanged.
- Echo calibration needs a physical speaker/mic loop test before relying on
  tuned thresholds; defaults stay safe until the user explicitly calibrates.
- `app.js`/`index.html` wiring for device recovery, calibration UI and the
  opt-in wake toggle is intentionally left to the integrator (hooks above);
  this workstream did not edit those files.
