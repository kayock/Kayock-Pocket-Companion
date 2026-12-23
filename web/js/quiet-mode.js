/**
 * Pocket Companion 2.3.0-rc4 — Quiet Desk / Meeting mode + optional local call hint.
 *
 * Quiet mode suppresses unsolicited speech, automatic palette sounds and
 * interruptions, lowers voice volume, and shows information visually. It
 * snapshots the user's previous preferences and restores them on exit.
 *
 * Optional local call hint uses only microphone RMS level over time (never
 * audio content, speech recognition, or storage). It is opt-in, clearly
 * labeled a hint, and released when turned off or when quiet mode ends.
 */
(function (global) {
  "use strict";
  const VERSION = "2.3.0-rc4";

  function classifyCallHint(samples, now) {
    // samples: [{t, rms}], rms normalized 0..1. Speech-like sustained level
    // with stops between phrases over a window. No words/content are analyzed.
    const windowMs = 20000;
    const t = now != null ? now : (samples.length ? samples[samples.length - 1].t : 0);
    const recent = (samples || []).filter((s) => s && t - s.t <= windowMs);
    if (recent.length < 8) return { hint: false, confidence: 0, reason: "not_enough_samples" };
    const active = recent.filter((s) => s.rms >= 0.015 && s.rms <= 0.22);
    const loud = recent.filter((s) => s.rms > 0.22);
    const ratio = active.length / recent.length;
    const loudRatio = loud.length / recent.length;
    const values = active.map((s) => s.rms);
    const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    const variance = values.length ? values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length : 0;
    const varied = Math.sqrt(variance) >= 0.004;
    const hint = ratio >= 0.32 && loudRatio <= 0.35 && varied;
    return {
      hint,
      confidence: Math.round(Math.min(1, ratio * 1.6 + (varied ? 0.2 : 0)) * 100) / 100,
      reason: hint ? "sustained_speech_like_level" : "no_clear_call_pattern",
      speechLikeRatio: Math.round(ratio * 100) / 100,
    };
  }

  class LocalCallDetector {
    constructor(opts) {
      opts = opts || {};
      this.onHint = typeof opts.onHint === "function" ? opts.onHint : () => {};
      this.onStatus = typeof opts.onStatus === "function" ? opts.onStatus : () => {};
      this.intervalMs = Math.max(100, Number(opts.intervalMs) || 250);
      this.samples = [];
      this.stream = null;
      this.ac = null;
      this.analyser = null;
      this.timer = null;
      this.running = false;
      this.hint = false;
      this.lastRms = 0;
      this.lastReason = "idle";
      this._buf = null;
    }

    supported() {
      return !!(global.navigator && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function" && (global.AudioContext || global.webkitAudioContext));
    }

    async start() {
      if (this.running) return { ok: true, running: true };
      if (!this.supported()) {
        this.lastReason = "unsupported_browser";
        this.onStatus({ ok: false, reason: "This browser cannot read microphone level for the call hint." });
        return { ok: false, reason: "unsupported_browser" };
      }
      const AC = global.AudioContext || global.webkitAudioContext;
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e) {
        this.lastReason = "mic_denied";
        this.onStatus({ ok: false, reason: "Microphone permission was not granted." });
        return { ok: false, reason: "mic_denied" };
      }
      try {
        this.ac = new AC();
        const src = this.ac.createMediaStreamSource(this.stream);
        this.analyser = this.ac.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.4;
        src.connect(this.analyser);
        this._buf = new Uint8Array(this.analyser.fftSize);
        this.running = true;
        this.samples = [];
        this.hint = false;
        this.lastReason = "listening_for_level_hint";
        this.timer = global.setInterval(() => this._tick(), this.intervalMs);
        this.onStatus({ ok: true, running: true, reason: "Call hint is on. Only microphone level is checked; no words or audio are saved." });
        return { ok: true, running: true };
      } catch (e) {
        this.stop();
        this.lastReason = "audio_error";
        this.onStatus({ ok: false, reason: "Could not start local level meter." });
        return { ok: false, reason: "audio_error" };
      }
    }

    _tick() {
      if (!this.running || !this.analyser) return;
      try {
        this.analyser.getByteTimeDomainData(this._buf);
        let sum = 0;
        for (let i = 0; i < this._buf.length; i++) {
          const v = (this._buf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / Math.max(1, this._buf.length));
        const now = Date.now();
        this.lastRms = rms;
        this.samples.push({ t: now, rms });
        // Keep only the last 35 s of numeric levels in memory.
        this.samples = this.samples.filter((s) => now - s.t <= 35000);
        const res = classifyCallHint(this.samples, now);
        const next = !!res.hint;
        this.lastReason = res.reason;
        if (next !== this.hint) {
          this.hint = next;
          this.onHint(next, res);
        }
      } catch {}
    }

    stop() {
      this.running = false;
      if (this.timer) {
        try { global.clearInterval(this.timer); } catch {}
        this.timer = null;
      }
      if (this.stream) {
        try { this.stream.getTracks().forEach((t) => t.stop()); } catch {}
        this.stream = null;
      }
      if (this.ac) {
        try { this.ac.close(); } catch {}
        this.ac = null;
      }
      this.analyser = null;
      this.samples = [];
      if (this.hint) {
        this.hint = false;
        this.onHint(false, { hint: false, reason: "stopped" });
      }
      this.lastReason = "stopped";
    }

    status() {
      return { running: this.running, hint: this.hint, reason: this.lastReason, rms: this.lastRms, samples: this.samples.length };
    }
  }

  function createController(opts) {
    const getK = typeof opts.getKPC === "function" ? opts.getKPC : () => global.KPC || null;
    let active = false;
    let meeting = false;
    let callHint = false;
    let manualCall = false;
    let snapshot = null;
    let detector = null;
    let hintEnabled = false;
    const listeners = new Set();
    function emit() {
      const st = getState();
      for (const fn of listeners) { try { fn(st); } catch {} }
      try {
        global.dispatchEvent(new CustomEvent("kpc-quiet-change", { detail: st }));
      } catch {}
    }
    function settings() {
      const k = getK();
      return k && k.settings ? k.settings : {};
    }
    function save() {
      const k = getK();
      if (k && typeof k.saveSettings === "function") { try { k.saveSettings(k.settings); } catch {} }
    }
    function applyAudio() {
      const k = getK();
      if (!k) return;
      const s = settings();
      const call = active && (meeting || manualCall || callHint);
      const sp = k.speech;
      if (sp) {
        try {
          if (typeof sp.setSpeechSuppressed === "function") sp.setSpeechSuppressed(call);
          if (typeof sp.setVolume === "function") {
            if (call) sp.setVolume(0.25);
            else if (active) sp.setVolume(Math.min(0.45, Number(snapshot && snapshot.voiceVolume != null ? snapshot.voiceVolume : 1)));
          }
        } catch {}
      }
      if (active && k.sound && typeof k.sound.stopAll === "function") {
        try { k.sound.stopAll(); } catch {}
      }
      document.body.classList.toggle("quiet-mode", !!active);
      document.body.classList.toggle("meeting-mode", !!(active && (meeting || manualCall || callHint)));
      const btn = document.getElementById("quietBtn");
      if (btn) {
        btn.setAttribute("aria-pressed", active ? "true" : "false");
        btn.classList.toggle("active", !!active);
        btn.textContent = !active ? "Quiet" : (meeting || manualCall || callHint) ? "Quiet · call" : "Quiet on";
        btn.title = !active ? "Quiet Desk / Meeting mode: fewer sounds and no interruptions" : "Quiet mode is on — tap to restore normal audio";
      }
    }
    function snapshotPrefs() {
      const s = settings();
      return {
        voiceVolume: s.voiceVolume != null ? s.voiceVolume : 1,
        soundEnabled: s.soundEnabled,
        soundMuted: s.soundMuted,
        soundVolume: s.soundVolume,
        spontaneousEnabled: s.spontaneousEnabled,
        awarenessSpeech: s.awarenessSpeech,
        quietHoursStart: s.quietHoursStart,
        quietHoursEnd: s.quietHoursEnd,
      };
    }
    function restoreSnapshot() {
      if (!snapshot) return;
      const s = settings();
      s.voiceVolume = snapshot.voiceVolume;
      if (snapshot.soundEnabled !== undefined) s.soundEnabled = snapshot.soundEnabled;
      if (snapshot.soundMuted !== undefined) s.soundMuted = snapshot.soundMuted;
      if (snapshot.soundVolume !== undefined) s.soundVolume = snapshot.soundVolume;
      if (snapshot.spontaneousEnabled !== undefined) s.spontaneousEnabled = snapshot.spontaneousEnabled;
      if (snapshot.awarenessSpeech !== undefined) s.awarenessSpeech = snapshot.awarenessSpeech;
      const k = getK();
      if (k && k.speech && typeof k.speech.setVolume === "function") {
        try { k.speech.setVolume(s.voiceVolume != null ? s.voiceVolume : 1); } catch {}
      }
      snapshot = null;
    }
    function applyPrefsForQuiet() {
      const k = getK();
      const s = settings();
      s.quietMode = !!active;
      s.meetingMode = !!(active && meeting);
      s.callHint = !!(callHint || manualCall);
      // Suppress unsolicited speech and automatic sounds during quiet mode.
      s.spontaneousEnabled = snapshot ? false : s.spontaneousEnabled;
      s.awarenessSpeech = false;
      save();
      if (k && k.speech && k.speech.setSpeed) {
        try { /* keep voice speed; only volume/suppression change */ } catch {}
      }
      applyAudio();
    }
    function setQuiet(on, o) {
      o = o || {};
      on = !!on;
      if (on && !active) {
        snapshot = snapshotPrefs();
        active = true;
      }
      if (on) {
        if (o.meeting !== undefined) meeting = !!o.meeting;
        if (o.manualCall !== undefined) manualCall = !!o.manualCall;
        if (o.callHint !== undefined) callHint = !!o.callHint;
        if (o.hintEnabled !== undefined) setCallHintEnabled(!!o.hintEnabled, true);
      }
      if (!on) {
        active = false;
        meeting = false;
        manualCall = false;
        callHint = false;
        if (detector) { detector.stop(); detector = null; }
        hintEnabled = false;
        restoreSnapshot();
        settings().quietMode = false;
        settings().meetingMode = false;
        settings().callHint = false;
        const k = getK();
        if (k && k.speech && typeof k.speech.setSpeechSuppressed === "function") spSet(k.speech, false);
        save();
        applyAudio();
      } else {
        applyPrefsForQuiet();
      }
      emit();
      return getState();
    }
    function spSet(sp, on) { try { sp.setSpeechSuppressed(on); } catch {} }
    function setMeeting(on) { return setQuiet(true, { meeting: !!on, manualCall: false }); }
    function setManualCall(on) {
      if (!active) setQuiet(true, { meeting: false });
      manualCall = !!on;
      applyPrefsForQuiet();
      emit();
      return getState();
    }
    function setVolume(v) {
      const k = getK();
      const n = Math.max(0.25, Math.min(1.3, Number(v) || 1));
      const s = settings();
      s.voiceVolume = Math.round(n * 100) / 100;
      if (k && k.speech && typeof k.speech.setVolume === "function") {
        try { k.speech.setVolume(active ? Math.min(s.voiceVolume, 0.45) : s.voiceVolume); } catch {}
      }
      save();
      emit();
      return s.voiceVolume;
    }
    function setCallHintEnabled(on, quietStart) {
      on = !!on;
      hintEnabled = on;
      if (on) {
        if (!detector) {
          detector = new LocalCallDetector({
            onHint: (hint) => {
              callHint = !!hint;
              if (active) applyPrefsForQuiet();
              emit();
            },
            onStatus: (st) => { try { global.dispatchEvent(new CustomEvent("kpc-call-hint-status", { detail: st })); } catch {} },
          });
        }
        const p = detector.start();
        if (p && p.catch) p.catch(() => {});
      } else if (detector) {
        detector.stop();
        detector = null;
        callHint = false;
        if (active) applyPrefsForQuiet();
        emit();
      }
      if (quietStart) {
        // preference applied before emit; no-op marker for callers
      }
      return { enabled: hintEnabled, running: !!(detector && detector.running) };
    }
    function setCallHint(hint) {
      callHint = !!hint;
      if (active) { applyPrefsForQuiet(); emit(); }
      return getState();
    }
    function shouldSuppressSpeech(unsolicited) {
      if (!active) return false;
      if (!unsolicited) return false;
      return true;
    }
    function shouldSuppressCallAudio() {
      return !!(active && (meeting || manualCall || callHint));
    }
    function shouldSuppressSound() {
      return !!active;
    }
    function getState() {
      return {
        version: VERSION,
        active: !!active,
        meeting: !!(active && meeting),
        callHint: !!(active && callHint),
        manualCall: !!(active && manualCall),
        inCall: !!(active && (meeting || manualCall || callHint)),
        hintEnabled: !!hintEnabled,
        hintRunning: !!(detector && detector.running),
        speechSuppressed: !!(active && (meeting || manualCall || callHint)),
        snapshot: snapshot ? { ...snapshot } : null,
        detector: detector ? detector.status() : null,
      };
    }
    function onChange(fn) {
      if (typeof fn === "function") listeners.add(fn);
      return () => listeners.delete(fn);
    }
    function destroy() {
      if (detector) { detector.stop(); detector = null; }
      if (active) setQuiet(false);
      listeners.clear();
    }
    return {
      version: VERSION,
      setQuiet,
      setMeeting,
      setManualCall,
      setVolume,
      setCallHintEnabled,
      setCallHint,
      shouldSuppressSpeech,
      shouldSuppressCallAudio,
      shouldSuppressSound,
      getState,
      onChange,
      destroy,
      _detector: () => detector,
    };
  }

  global.KPCQuiet = { VERSION, classifyCallHint, LocalCallDetector, createController, create: createController };
})(typeof window !== "undefined" ? window : globalThis);
