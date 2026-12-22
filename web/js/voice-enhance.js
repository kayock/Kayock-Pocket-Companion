/* Pocket Companion Ultra 2.2 — safe voice/audio enhancements.
 *
 * Additive module: the existing PTT, hands-free streaming, Stop, quiet/text
 * modes and WakeGate in voice.js stay the source of truth. This module adds:
 *   - MicDeviceRecovery: devicechange handling + bounded fallback re-acquire
 *   - EchoCalibration: explicit ambient-noise calibration, persisted per device
 *   - StreamSttScheduler: bounded one-in-flight partial STT scheduler
 *   - WakeWordScout: explicitly opt-in, clearly labelled experimental local
 *     browser speech scout (no server upload; releases mic on stop)
 * No paid services and no external model downloads are used.
 */
(function (global) {
  "use strict";

  const ECHO_STORE_PREFIX = "kpc.voice.echoCal.";
  const MIC_STORE_KEY = "kpc.voice.micDevice";

  function clamp(n, lo, hi) {
    const v = Number(n);
    if (!Number.isFinite(v)) return lo;
    return Math.max(lo, Math.min(hi, v));
  }

  function storageGet(storage, key) {
    try {
      return storage && typeof storage.getItem === "function" ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function storageSet(storage, key, val) {
    try {
      if (storage && typeof storage.setItem === "function") storage.setItem(key, val);
      return true;
    } catch {
      return false;
    }
  }

  function storageRemove(storage, key) {
    try {
      if (storage && typeof storage.removeItem === "function") storage.removeItem(key);
    } catch {}
  }

  /** Same base constraints as hands-free capture. Never relaxes echo cancellation. */
  const BASE_AUDIO_CONSTRAINTS = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  function preferredConstraints(deviceId) {
    if (!deviceId) return { audio: { ...BASE_AUDIO_CONSTRAINTS }, video: false };
    return {
      audio: { ...BASE_AUDIO_CONSTRAINTS, deviceId: { exact: deviceId } },
      video: false,
    };
  }

  /** Try exact device -> default enhanced constraints -> bare audio:true. */
  async function acquireMicWithFallback(mediaDevices, deviceId) {
    const md = mediaDevices || (typeof navigator !== "undefined" && navigator.mediaDevices);
    if (!md || typeof md.getUserMedia !== "function") {
      throw new Error("Microphone API unavailable");
    }
    const attempts = [];
    if (deviceId) attempts.push({ kind: "exact", constraints: preferredConstraints(deviceId) });
    attempts.push({ kind: "default", constraints: { audio: { ...BASE_AUDIO_CONSTRAINTS }, video: false } });
    attempts.push({ kind: "basic", constraints: { audio: true, video: false } });
    let lastError = null;
    for (const a of attempts) {
      try {
        const stream = await md.getUserMedia(a.constraints);
        return { stream, kind: a.kind, usedDeviceId: a.kind === "exact" ? deviceId : null, attempts: attempts.indexOf(a) + 1 };
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError || new Error("Microphone unavailable");
  }

  function stopStream(stream) {
    try {
      if (stream && typeof stream.getTracks === "function") {
        for (const t of stream.getTracks()) {
          try { t.stop(); } catch {}
        }
      }
    } catch {}
  }

  /* ------------------------------------------------------------------ *
   * Microphone device recovery
   * ------------------------------------------------------------------ */
  class MicDeviceRecovery {
    constructor({
      mediaDevices,
      navigatorRef,
      storage,
      storageKey,
      onChange,
      onStatus,
      retryDelayMs,
      maxRetries,
      acquire,
    } = {}) {
      this.mediaDevices = mediaDevices || (typeof navigator !== "undefined" ? navigator.mediaDevices : null);
      this.navigatorRef = navigatorRef || (typeof navigator !== "undefined" ? navigator : null);
      this.storage = storage !== undefined ? storage : typeof localStorage !== "undefined" ? localStorage : null;
      this.storageKey = storageKey || MIC_STORE_KEY;
      this.onChange = onChange || (() => {});
      this.onStatus = onStatus || (() => {});
      this.retryDelayMs = retryDelayMs != null ? Math.max(50, retryDelayMs) : 400;
      this.maxRetries = maxRetries != null ? Math.max(1, Math.min(10, maxRetries)) : 3;
      this._acquire = acquire || ((deviceId) => acquireMicWithFallback(this.mediaDevices, deviceId));
      this.deviceId = storageGet(this.storage, this.storageKey) || null;
      this.stream = null;
      this.active = false;
      this.listenersBound = false;
      this._recovering = false;
      this._retries = 0;
      this._retryTimer = null;
      this._onDeviceChange = () => { this.handleDeviceChange(); };
    }

    _bind() {
      if (this.listenersBound) return;
      this.listenersBound = true;
      try {
        if (this.mediaDevices && typeof this.mediaDevices.addEventListener === "function") {
          this.mediaDevices.addEventListener("devicechange", this._onDeviceChange);
        }
      } catch {}
    }

    _unbind() {
      if (!this.listenersBound) return;
      this.listenersBound = false;
      try {
        if (this.mediaDevices && typeof this.mediaDevices.removeEventListener === "function") {
          this.mediaDevices.removeEventListener("devicechange", this._onDeviceChange);
        }
      } catch {}
    }

    setDevice(deviceId) {
      this.deviceId = deviceId || null;
      if (this.deviceId) storageSet(this.storage, this.storageKey, this.deviceId);
      else storageRemove(this.storage, this.storageKey);
    }

    async start() {
      this._bind();
      if (this.stream) return this.stream;
      this.active = true;
      await this._open();
      return this.stream;
    }

    async _open() {
      if (this._recovering) return false;
      this._recovering = true;
      try {
        const res = await this._acquire(this.deviceId);
        this.stream = res.stream;
        this.active = true;
        this._retries = 0;
        this._installTrackHandlers(this.stream);
        if (res.kind === "exact") {
          this.onStatus("mic_ok", { deviceId: this.deviceId, attempt: res.attempts });
        } else {
          // Stale/unavailable saved device: forget it so the next start is clean.
          if (this.deviceId) {
            this.deviceId = null;
            storageRemove(this.storage, this.storageKey);
          }
          this.onStatus("mic_fallback", { attempt: res.attempts, kind: res.kind });
        }
        this.onChange(this.stream, { recovered: true, kind: res.kind });
        return true;
      } catch (e) {
        this.stream = null;
        this.onStatus("mic_failed", { error: String(e && e.message ? e.message : e) });
        return false;
      } finally {
        this._recovering = false;
      }
    }

    _installTrackHandlers(stream) {
      try {
        for (const t of stream.getTracks ? stream.getTracks() : []) {
          t.onended = () => this._trackEnded(stream, t);
        }
      } catch {}
    }

    _trackEnded(stream, track) {
      if (!this.active || this.stream !== stream) return;
      this.onStatus("mic_lost", { label: track && track.label ? track.label : "" });
      this.localOnLost = true;
      this.handleDeviceChange();
    }

    trackLost() {
      // Called by tests/callers when a device disappears without a track 'ended' event.
      if (!this.active) return;
      this.handleDeviceChange();
    }

    async handleDeviceChange() {
      if (!this.active || this._recovering) return false;
      const stream = this.stream;
      let lost = false;
      try {
        const tracks = stream && stream.getTracks ? stream.getTracks() : [];
        lost = !tracks.length || tracks.some((t) => t.readyState !== "live");
      } catch {
        lost = true;
      }
      if (!lost && this.localOnLost) lost = true;
      this.localOnLost = false;
      if (!lost) {
        this.onStatus("mic_devices_changed", { deviceId: this.deviceId });
        return false;
      }
      stopStream(stream);
      this.stream = null;
      // Small debounce so a burst of devicechange events triggers one recovery.
      return await this._retryOpen();
    }

    async _retryOpen() {
      if (!this.active) return false;
      if (this._retryTimer) return false;
      const attempt = async () => {
        this._retryTimer = null;
        if (!this.active) return;
        const ok = await this._open();
        if (!ok && this.active) {
          this._retries += 1;
          if (this._retries < this.maxRetries) {
            this._retryTimer = setTimeout(() => { this._retryTimer = null; attempt(); }, this.retryDelayMs * this._retries);
          } else {
            this.onStatus("mic_recovery_failed", { retries: this._retries });
          }
        }
      };
      const delay = this._retries > 0 ? 0 : 0;
      if (delay) {
        this._retryTimer = setTimeout(() => { this._retryTimer = null; attempt(); }, delay);
        return true;
      }
      return await attempt().then(() => !!this.stream);
    }

    stop() {
      this.active = false;
      this._unbind();
      if (this._retryTimer) {
        clearTimeout(this._retryTimer);
        this._retryTimer = null;
      }
      const s = this.stream;
      this.stream = null;
      try {
        if (s && s.getTracks) {
          for (const t of s.getTracks()) {
            try { t._kpcReleased = true; } catch {}
          }
        }
      } catch {}
      stopStream(s);
      this.onStatus("mic_stopped", {});
    }
  }

  /* ------------------------------------------------------------------ *
   * Echo calibration
   * ------------------------------------------------------------------ */
  const DEFAULT_CALIBRATION = Object.freeze({
    vadThreshold: 0.022,
    bargeThreshold: 0.045,
    bargeMs: 140,
    echoMuteMs: 450,
    bargePrerollMs: 420,
  });

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(((sorted.length - 1) * p) / 100)));
    return sorted[idx];
  }

  class EchoCalibration {
    constructor({ storage, deviceId, storePrefix } = {}) {
      this.storage = storage !== undefined ? storage : typeof localStorage !== "undefined" ? localStorage : null;
      this.deviceId = deviceId || "default";
      this.storePrefix = storePrefix || ECHO_STORE_PREFIX;
    }

    get key() {
      const safe = String(this.deviceId || "default").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 64);
      return this.storePrefix + safe;
    }

    /** Pure, deterministic calibration from RMS samples in [0,1]. */
    static compute(samples, existing) {
      if (!Array.isArray(samples) || samples.length < 8) {
        throw new Error("Need at least 8 samples to calibrate");
      }
      const clean = samples
        .slice(0, 500)
        .map((v) => clamp(v, 0, 1))
        .filter((v) => Number.isFinite(v))
        .sort((a, b) => a - b);
      if (clean.length < 8) throw new Error("Need at least 8 valid samples to calibrate");
      const floor = percentile(clean, 50);
      const p90 = percentile(clean, 90);
      const peak = percentile(clean, 100);
      // Conservative: never lower the calibrated VAD below the safe default floor
      // when the room is very quiet; raise it in noisy rooms.
      const vadThreshold = clamp(Math.max(DEFAULT_CALIBRATION.vadThreshold, p90 * 3.0), 0.018, 0.09);
      // Barge-in must stay sensitive enough for a short "stop" while TTS plays.
      const bargeThreshold = clamp(
        Math.max(DEFAULT_CALIBRATION.bargeThreshold, Math.max(p90, floor) * 3.5 + 0.015),
        0.04,
        0.2
      );
      const bargeMs = clamp(Math.round(140 + (peak > 0.2 ? 0 : 20)), 120, 220);
      const echoMuteMs = clamp(Math.round(450 + Math.max(0, floor) * 1200), 450, 900);
      return {
        calibrated: true,
        calibratedAt: Date.now(),
        sampleCount: clean.length,
        noiseFloor: Number(floor.toFixed(5)),
        p90: Number(p90.toFixed(5)),
        peak: Number(peak.toFixed(5)),
        vadThreshold: Number(vadThreshold.toFixed(5)),
        bargeThreshold: Number(bargeThreshold.toFixed(5)),
        bargeMs,
        bargePrerollMs: existing && existing.bargePrerollMs ? existing.bargePrerollMs : DEFAULT_CALIBRATION.bargePrerollMs,
        echoMuteMs,
      };
    }

    calibrate(samples) {
      const cal = EchoCalibration.compute(samples, this.load());
      this.save(cal);
      return cal;
    }

    load() {
      const raw = storageGet(this.storage, this.key);
      if (!raw) return { ...DEFAULT_CALIBRATION, calibrated: false };
      try {
        const o = JSON.parse(raw);
        if (!o || typeof o !== "object") throw new Error("bad");
        return {
          calibrated: !!o.calibrated,
          calibratedAt: Number(o.calibratedAt) || 0,
          sampleCount: Number(o.sampleCount) || 0,
          noiseFloor: Number(o.noiseFloor) || 0,
          p90: Number(o.p90) || 0,
          peak: Number(o.peak) || 0,
          vadThreshold: clamp(o.vadThreshold, 0.015, 0.1) || DEFAULT_CALIBRATION.vadThreshold,
          bargeThreshold: clamp(o.bargeThreshold, 0.035, 0.22) || DEFAULT_CALIBRATION.bargeThreshold,
          bargeMs: clamp(o.bargeMs, 110, 240) || DEFAULT_CALIBRATION.bargeMs,
          bargePrerollMs: clamp(o.bargePrerollMs, 250, 600) || DEFAULT_CALIBRATION.bargePrerollMs,
          echoMuteMs: clamp(o.echoMuteMs, 300, 1000) || DEFAULT_CALIBRATION.echoMuteMs,
        };
      } catch {
        return { ...DEFAULT_CALIBRATION, calibrated: false };
      }
    }

    save(cal) {
      const ok = storageSet(this.storage, this.key, JSON.stringify(cal));
      return ok;
    }

    reset() {
      storageRemove(this.storage, this.key);
      return this.load();
    }

    /** Apply calibration to a HandsFreeSession and SpeechQueue without breaking Stop. */
    applyToSession(session, speech) {
      const cal = this.load();
      if (cal.calibrated && session) {
        session.vadThreshold = cal.vadThreshold;
        session.bargeThreshold = cal.bargeThreshold;
        session.bargeMs = cal.bargeMs;
      }
      if (cal.calibrated && speech) {
        speech.echoMuteMs = cal.echoMuteMs;
      }
      return cal;
    }

    /** Browser helper: sample ambient RMS from an analyser for a bounded time. */
    async measureAmbient({ ctx, analyser, durationMs = 1500, intervalMs = 50, getData } = {}) {
      if (!analyser || typeof (getData || analyser.getByteTimeDomainData) !== "function") {
        throw new Error("Analyser unavailable");
      }
      const dur = clamp(durationMs, 300, 5000);
      const step = clamp(intervalMs, 25, 500);
      const data = new Uint8Array(analyser.frequencyBinCount || 128);
      const reader = getData || ((arr) => analyser.getByteTimeDomainData(arr));
      const samples = [];
      const started = Date.now();
      while (Date.now() - started < dur && samples.length < 500) {
        reader(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        samples.push(Math.sqrt(sum / data.length));
        await new Promise((r) => setTimeout(r, step));
      }
      return samples;
    }
  }

  /* ------------------------------------------------------------------ *
   * Bounded streaming STT scheduler
   * ------------------------------------------------------------------ */
  class StreamSttScheduler {
    constructor({ minIntervalMs = 600, maxInFlight = 1, onError } = {}) {
      this.minIntervalMs = Math.max(0, minIntervalMs);
      this.maxInFlight = Math.max(1, Math.min(2, maxInFlight));
      this.onError = onError || (() => {});
      this.inFlight = 0;
      this.lastStartedAt = 0;
      this.pending = null;
      this.dropped = 0;
      this.completed = 0;
      this.aborted = false;
      this._epoch = 0;
    }

    get busy() {
      return this.inFlight >= this.maxInFlight;
    }

    /** Queue work; keeps at most one pending slot (newest wins). Returns accepted bool. */
    schedule(fn, { now = Date.now() } = {}) {
      if (this.aborted || typeof fn !== "function") return false;
      if (this.busy || now - this.lastStartedAt < this.minIntervalMs) {
        if (this.pending) this.dropped += 1;
        this.pending = fn;
        return false;
      }
      this._run(fn, now);
      return true;
    }

    async _run(fn, now) {
      const epoch = this._epoch;
      this.inFlight += 1;
      this.lastStartedAt = now != null ? now : Date.now();
      try {
        await fn();
        if (epoch === this._epoch) this.completed += 1;
      } catch (e) {
        if (epoch === this._epoch) this.onError(e);
      } finally {
        this.inFlight = Math.max(0, this.inFlight - 1);
        if (epoch === this._epoch && !this.aborted && this.pending) {
          const next = this.pending;
          this.pending = null;
          if (Date.now() - this.lastStartedAt >= this.minIntervalMs) this._run(next, Date.now());
          else {
            const wait = this.minIntervalMs - (Date.now() - this.lastStartedAt);
            setTimeout(() => {
              if (this.aborted || this._epoch !== epoch) return;
              if (this.pending) return;
              this._run(next, Date.now());
            }, wait);
          }
        }
      }
    }

    /** Cancel pending work and ignore any in-flight completion. */
    stop() {
      this.aborted = true;
      this.pending = null;
      this._epoch += 1;
      this.inFlight = 0;
    }

    reset() {
      this.aborted = false;
      this.pending = null;
      this._epoch += 1;
      this.inFlight = 0;
      this.lastStartedAt = 0;
    }
  }

  /* ------------------------------------------------------------------ *
   * Opt-in experimental wake-word scout
   * ------------------------------------------------------------------ */
  class WakeWordScout {
    constructor({
      optIn = false,
      patterns,
      SpeechRecognitionCtor,
      language,
      canStart,
      onWake,
      onBlocked,
      onStatus,
      onError,
      cooldownMs = 1500,
      maxRestarts = 5,
    } = {}) {
      // Explicit opt-in is required twice: optIn flag AND setEnabled(true).
      this.optIn = optIn === true;
      const Ctor =
        SpeechRecognitionCtor ||
        (typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition)) ||
        null;
      this._Ctor = Ctor;
      // Defaults match voice.js WAKE_PATTERNS (explicit "Hey Samwise/Pocket").
      this.patterns = Array.isArray(patterns) && patterns.length ? patterns : [
        /\bhey\s+samwise\b[\s,.:;!?-]*/i,
        /\bhey\s+sam\s*wise\b[\s,.:;!?-]*/i,
        /\bhey\s+sam\s*ways\b[\s,.:;!?-]*/i,
        /\bhey\s+pocket\b[\s,.:;!?-]*/i,
      ];
      this.language = language || "en";
      this.canStart = canStart || (() => true);
      this.onWake = onWake || (() => {});
      this.onBlocked = onBlocked || (() => {});
      this.onStatus = onStatus || (() => {});
      this.onError = onError || (() => {});
      this.cooldownMs = cooldownMs;
      this.maxRestarts = maxRestarts;
      this.enabled = false;
      this.running = false;
      this.available = !!this._Ctor;
      this._rec = null;
      this._restarts = 0;
      this._lastWakeAt = 0;
      this._restartTimer = null;
      this._listening = false;
    }

    setOptIn(on) {
      this.optIn = on === true;
      if (!this.optIn) this.setEnabled(false);
    }

    setEnabled(on) {
      if (!on) {
        this.stop();
        return true;
      }
      if (!this.optIn) {
        this.onStatus("wake_disabled_needs_opt_in", { experimental: true });
        return false;
      }
      if (!this._Ctor) {
        this.onStatus("wake_unsupported", { experimental: true });
        return false;
      }
      if (this.enabled && this.running) return true;
      this.enabled = true;
      this._restarts = 0;
      return this._start();
    }

    _start() {
      if (!this.enabled) return false;
      if (!this.canStart()) {
        this.onStatus("wake_deferred", { experimental: true });
        return false;
      }
      try {
        const rec = new this._Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = this.language;
        rec.onresult = (ev) => this._onResult(ev);
        rec.onerror = (ev) => {
          const err = ev && ev.error ? String(ev.error) : "recognition_error";
          this.onError(err);
          if (err === "not-allowed" || err === "service-not-allowed" || err === "audio-capture") {
            this.enabled = false;
          }
        };
        rec.onend = () => {
          this.running = false;
          this._listening = false;
          this._rec = null;
          if (!this.enabled) {
            this.onStatus("wake_stopped", { experimental: true });
            return;
          }
          if (this._restarts >= this.maxRestarts) {
            this.enabled = false;
            this.onStatus("wake_backoff", { experimental: true });
            return;
          }
          this._restarts += 1;
          this._restartTimer = setTimeout(() => {
            this._restartTimer = null;
            if (!this.enabled) return;
            this._start();
          }, Math.min(4000, 250 * this._restarts));
        };
        rec.start();
        this._rec = rec;
        this.running = true;
        this._listening = true;
        this.onStatus("wake_scout_listening", { experimental: true });
        return true;
      } catch (e) {
        this._rec = null;
        this.running = false;
        this.onError(String(e && e.message ? e.message : e));
        this.onStatus("wake_error", { experimental: true });
        return false;
      }
    }

    _onResult(ev) {
      let text = "";
      try {
        const res = ev.results || [];
        for (let i = 0; i < res.length; i++) {
          const alt = res[i] && res[i][0];
          if (alt && alt.transcript) text += " " + alt.transcript;
        }
      } catch {}
      this.handleText(text.trim());
    }

    /** Pure local phrase check; never triggers network by itself. */
    handleText(text) {
      const t = String(text || "").trim();
      if (!t) return false;
      if (Date.now() - this._lastWakeAt < this.cooldownMs) return false;
      for (const re of this.patterns) {
        const m = re.exec(t);
        if (m) {
          this._lastWakeAt = Date.now();
          this._restarts = 0;
          const remainder = t.slice(m.index + m[0].length).trim();
          this.onWake(remainder, { matched: m[0].trim(), experimental: true });
          return true;
        }
      }
      return false;
    }

    stop() {
      this.enabled = false;
      this.running = false;
      this._listening = false;
      if (this._restartTimer) {
        clearTimeout(this._restartTimer);
        this._restartTimer = null;
      }
      const rec = this._rec;
      this._rec = null;
      if (rec) {
        try {
          if (typeof rec.abort === "function") rec.abort();
          else if (typeof rec.stop === "function") rec.stop();
        } catch {}
      }
      this.onStatus("wake_stopped", { experimental: true });
    }
  }

  const enhance = {
    BASE_AUDIO_CONSTRAINTS,
    DEFAULT_CALIBRATION,
    ECHO_STORE_PREFIX,
    MIC_STORE_KEY,
    preferredConstraints,
    acquireMicWithFallback,
    stopStream,
    MicDeviceRecovery,
    EchoCalibration,
    StreamSttScheduler,
    WakeWordScout,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = enhance;
  global.KPCVoiceEnhance = enhance;
  if (typeof window !== "undefined") window.KPCVoiceEnhance = enhance;
})(typeof window !== "undefined" ? window : globalThis);
