/**
 * Voice pipeline v1.1.9 — iOS Local STT capture (PCM/WAV) + diagnostics
 *
 * Restored classic single-session Web Speech from known-good v1.1.2.
 * TTS providers must never permanently block recognition.
 * Local STT: Windows keeps MediaRecorder; iPhone uses PCM→WAV (Safari MP4 MediaRecorder is unreliable).
 * Shared KayockVocab corrections preserve original_text for diagnostics.
 */
(function (global) {
  function pttTraceEnabled() {
    try {
      if (global.KPC_PTT_TRACE) return true;
      if (typeof localStorage !== "undefined" && localStorage.getItem("kpc.ptt.trace") === "1") return true;
      if (typeof location !== "undefined" && /(?:^|[?&])pttTrace=1(?:&|$)/.test(location.search || "")) return true;
    } catch (e) {}
    return false;
  }
  function pttTrace(entry) {
    if (!pttTraceEnabled()) return;
    const log = (global.KPC_PTT_TRACE_LOG = global.KPC_PTT_TRACE_LOG || []);
    log.push({
      t: Date.now(),
      kind: entry.kind || "",
      event: entry.event || "",
      session: entry.session || 0,
      engine: entry.engine || "",
    });
    if (log.length > 300) log.shift();
  }
  global.KPC_PTT_TRACE_FN = pttTrace;

  const WAKE_PATTERNS = [
    /hey\s*samwise/i,
    /hey\s*sam\s*wise/i,
    /hey\s*sam\s*ways/i,
    /hey\s*pocket/i,
  ];

  function applyVocab(text) {
    if (global.KayockVocab && typeof global.KayockVocab.correctTranscript === "function") {
      return global.KayockVocab.correctTranscript(text);
    }
    return { original_text: text || "", text: (text || "").trim(), corrected: false, corrections: [] };
  }

  function isAppleMobile() {
    const ua = navigator.userAgent || "";
    const iOS = /iPad|iPhone|iPod/.test(ua);
    const iPadOS = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    return iOS || iPadOS;
  }

  function isSafariLike() {
    const ua = navigator.userAgent || "";
    return /Safari/i.test(ua) && !/Chrome|Chromium|Edg|Firefox|CriOS|FxiOS/i.test(ua);
  }

  /**
   * Prefer PCM→16 kHz mono WAV for Local STT on every platform.
   *
   * Evidence (v1.4.0 physical Windows): MediaRecorder webm/opus uploads reached
   * Craft STT then failed with ffmpeg EBML header parse errors (corrupt/incomplete
   * containers). The same PCM→WAV path that fixed iPhone in v1.1.9 produces
   * containers Craft STT already accepts. MediaRecorder remains available when
   * settings.forceMediaRecorderLocalStt is true (debug only).
   */
  function preferPcmWavCapture(opts) {
    if (opts && opts.forceMediaRecorder) return false;
    try {
      if (global.localStorage && localStorage.getItem("kpc_force_mediarecorder") === "1") {
        return false;
      }
    } catch {}
    return true;
  }

  function encodeWavMono16(float32Arrays, inputSampleRate, outSampleRate) {
    // Concatenate
    let total = 0;
    for (const a of float32Arrays) total += a.length;
    const merged = new Float32Array(total);
    let off = 0;
    for (const a of float32Arrays) {
      merged.set(a, off);
      off += a.length;
    }
    // Resample if needed (simple linear)
    let samples = merged;
    if (inputSampleRate !== outSampleRate && inputSampleRate > 0) {
      const ratio = inputSampleRate / outSampleRate;
      const n = Math.max(1, Math.floor(merged.length / ratio));
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const src = i * ratio;
        const i0 = Math.floor(src);
        const i1 = Math.min(merged.length - 1, i0 + 1);
        const f = src - i0;
        out[i] = merged[i0] * (1 - f) + merged[i1] * f;
      }
      samples = out;
    }
    const numSamples = samples.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    const writeStr = (o, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, outSampleRate, true);
    view.setUint32(28, outSampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);
    let o = 44;
    for (let i = 0; i < numSamples; i++) {
      let s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  /**
   * iOS-safe capture: ScriptProcessor/AudioWorklet → 16 kHz mono WAV.
   * Avoids Safari MediaRecorder audio/mp4 incomplete/corrupt containers.
   */
  class PcmWavRecorder {
    constructor() {
      this.stream = null;
      this.ctx = null;
      this.node = null;
      this.source = null;
      this.chunks = [];
      this.inputRate = 48000;
      this.running = false;
      this.peak = 0;
      this.mode = "none";
      this.startedAt = 0;
    }

    async start(stream) {
      this.stream = stream;
      this.chunks = [];
      this.peak = 0;
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.inputRate = this.ctx.sampleRate || 48000;
      this.source = this.ctx.createMediaStreamSource(stream);
      if (this.ctx.state === "suspended") await this.ctx.resume();

      // Prefer ScriptProcessor for widest iOS Safari support (AudioWorklet module load is fragile offline)
      const bufferSize = 4096;
      const proc = this.ctx.createScriptProcessor(bufferSize, 1, 1);
      proc.onaudioprocess = (ev) => {
        if (!this.running) return;
        const input = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        this.chunks.push(copy);
        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / input.length);
        this.peak = Math.max(this.peak, Math.min(1, rms * 4));
      };
      // Must connect to destination (or silent gain) or Safari may not fire process events
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      this.source.connect(proc);
      proc.connect(mute);
      mute.connect(this.ctx.destination);
      this.node = proc;
      this.mode = "script_processor";
      this.running = true;
      this.startedAt = performance.now();
      return true;
    }

    async stop() {
      this.running = false;
      const duration_ms = Math.round(performance.now() - (this.startedAt || performance.now()));
      try {
        if (this.node) this.node.disconnect();
      } catch {}
      try {
        if (this.source) this.source.disconnect();
      } catch {}
      const blob = encodeWavMono16(this.chunks, this.inputRate, 16000);
      const peak = this.peak;
      const frames = this.chunks.reduce((n, a) => n + a.length, 0);
      if (this.ctx) {
        try {
          await this.ctx.close();
        } catch {}
      }
      this.ctx = null;
      this.node = null;
      this.source = null;
      this.chunks = [];
      return {
        blob,
        mime: "audio/wav",
        filename: "pocket-ptt.wav",
        bytes: blob.size,
        duration_ms,
        peak,
        frames,
        inputRate: this.inputRate,
        mode: this.mode,
      };
    }
  }

  /** MediaRecorder stop that waits for final dataavailable (Safari often fires after onstop). */
  function stopMediaRecorderToBlob(recorder, chunks, mime) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(new Blob(chunks, { type: mime || recorder.mimeType || "audio/webm" }));
      };
      // Replace handler — do not chain previous (avoids double-push into chunks)
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size) chunks.push(ev.data);
        if (recorder.state === "inactive") finish();
      };
      recorder.onstop = () => {
        setTimeout(finish, 120);
      };
      try {
        if (recorder.state === "recording") {
          try {
            recorder.requestData();
          } catch {}
          recorder.stop();
        } else {
          finish();
        }
      } catch {
        finish();
      }
      setTimeout(finish, 1500);
    });
  }

  function splitSentences(text) {
    const t = (text || "").replace(/\s+/g, " ").trim();
    if (!t) return [];
    const parts = t.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) || [t];
    return parts.map((s) => s.trim()).filter(Boolean);
  }

  function hasSpeechRecognition() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  /** Whole-utterance instant voice controls. Optional leading/trailing Pocket/please only. */
  const VOICE_CONTROL_RE = /^(?:(?:please|pocket)\s+)*(repeat\s+that|louder|quieter|faster|slower)(?:\s+(?:please|pocket))*$/;
  function matchVoiceControl(text) {
    const clean = String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const m = clean.match(VOICE_CONTROL_RE);
    return m ? m[1].replace(/\s+/g, " ") : null;
  }

  class SpeechQueue {
    constructor({ headers, voice, speed, volume, onState, onLevel, onSubtitle, onEchoMute, onTiming }) {
      this.headers = headers;
      this.voice = voice || "onyx";
      this.speed = speed != null ? speed : 1;
      this.volume = volume != null ? volume : 1;
      this.onState = onState || (() => {});
      this.onLevel = onLevel || (() => {});
      this.onSubtitle = onSubtitle || (() => {});
      this.onEchoMute = onEchoMute || (() => {});
      this.onTiming = onTiming || (() => {});
      this.queue = [];
      this.playing = false;
      this.audioCtx = null;
      this._gen = 0;
      /** Epoch ms — ignore mic results until this time (echo hangover). */
      this.echoMuteUntil = 0;
      /** Post-TTS mute window; a caller may tune this within safe bounds. */
      this.echoMuteMs = 450;
      this._firstAudibleMarked = false;
      this._currentSource = null;
      this._currentGain = null;
      this._currentResolve = null;
      this._speakAbort = null;
      this._fallbackResolve = null;
      this._fallbackTimer = null;
      /** Raw TTS audio bytes for the last spoken assistant reply (never regenerated). */
      this._pendingReply = [];
      this._lastReplyAudio = [];
      this._replayActive = false;
      /** Pocket Samwise playback/cancel hooks (set by samwise.js). */
      this.onSamwiseEvent = null;
      this._currentItem = null;
      this._samwiseStartedFor = null;
      this._audioUnlocked = false;
      /** Raised-finger gesture pauses current speech without discarding it. */
      this._pausedByGesture = false;
      /** Bounded one-sentence TTS lookahead (2.1). Never plays ahead of current item. */
      this._prefetchLimit = 1;
      this._prefetchAbort = null;
      this._prefetchBytes = 0;
      this._maxPrefetchBytes = 2 * 1024 * 1024;
      this._prefetchHits = 0;
      this._prefetchMisses = 0;
      this._prefetchInflight = 0;
    }

    /** Release any lookahead fetch/decode without touching current playback. */
    _clearPrefetch() {
      try {
        if (this._prefetchAbort) this._prefetchAbort.abort();
      } catch {}
      this._prefetchAbort = null;
      this._prefetchInflight = 0;
      this._prefetchBytes = 0;
      for (const item of this.queue) {
        if (item && typeof item === "object" && item._prefetched) item._prefetched = null;
      }
    }

    getPrefetchStats() {
      return {
        lookahead: this._prefetchLimit,
        hits: this._prefetchHits,
        misses: this._prefetchMisses,
        inflight: this._prefetchInflight,
        buffered_bytes: this._prefetchBytes,
        bounded_bytes: this._maxPrefetchBytes,
      };
    }

    _prefetchKey(item) {
      const text = item && typeof item === "object" ? item.text : String(item || "");
      return `${this.voice}|${this.speed}|${text}`;
    }

    /** Fetch+decode the next queued sentence while the current one plays. Bounded to 1 item. */
    _schedulePrefetch(gen) {
      if (this._prefetchLimit < 1) return;
      if (gen !== this._gen || this._replayActive) return;
      if (this._prefetchInflight >= this._prefetchLimit) return;
      const next = this.queue[0];
      if (!next || typeof next !== "object") return;
      if (next.bytes || next._prefetched) return;
      if (next.noFallback && !next.samwiseRequestId) return;
      if (!this.audioCtx) return;
      const key = this._prefetchKey(next);
      const ac = new AbortController();
      this._prefetchAbort = ac;
      this._prefetchInflight = 1;
      const payload = { text: next.text, voice: this.voice, speed: this.speed != null ? this.speed : 1 };
      if (next.samwiseRequestId) payload.request_id = next.samwiseRequestId;
      (async () => {
        try {
          const res = await fetch("/api/speak", {
            method: "POST",
            headers: this.headers(),
            signal: ac.signal,
            body: JSON.stringify(payload),
          });
          if (!res.ok) throw new Error("TTS " + res.status);
          const buf = await res.arrayBuffer();
          if (gen !== this._gen || ac.signal.aborted) return;
          if (buf.byteLength > this._maxPrefetchBytes) return;
          const audioBuf = await this.audioCtx.decodeAudioData(buf.slice(0));
          if (gen !== this._gen || ac.signal.aborted) return;
          const stillQueued = this.queue.includes(next);
          if (!stillQueued || next.bytes || next._prefetched) return;
          next._prefetched = { key, bytes: buf, audioBuf, at: Date.now() };
          this._prefetchBytes = buf.byteLength;
          this.onTiming("tts_prefetch_ready", { text: next.text, bytes: buf.byteLength });
        } catch {
          /* best effort: the normal _speakOne path fetches on demand */
        } finally {
          if (this._prefetchAbort === ac) this._prefetchAbort = null;
          if (this._prefetchInflight && gen === this._gen) this._prefetchInflight = 0;
        }
      })();
    }

    setVoice(v) {
      this.voice = v || "onyx";
    }

    setSpeed(sp) {
      const n = Number(sp);
      this.speed = Number.isFinite(n) ? Math.round(Math.min(1.4, Math.max(0.7, n)) * 100) / 100 : 1;
      return this.speed;
    }

    /** Quiet / Meeting mode: suppress automatic speech unless explicitly forced. */
    setSpeechSuppressed(on) {
      this._speechSuppressed = !!on;
      if (on) {
        try { this.clear(); } catch {}
      }
      return this._speechSuppressed;
    }

    setVolume(vol) {
      const n = Number(vol);
      this.volume = Number.isFinite(n) ? Math.round(Math.min(1.3, Math.max(0.25, n)) * 100) / 100 : 1;
      if (this._currentGain) {
        try {
          this._currentGain.gain.value = this.volume;
        } catch {}
      }
      return this.volume;
    }

    /** Explicit user-gesture audio unlock for remote (Samwise) speech. */
    async unlockAudio() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return "unsupported";
      if (!this.audioCtx) this.audioCtx = new AC();
      this._audioUnlocked = true;
      try {
        if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
      } catch {}
      try {
        const silent = this.audioCtx.createBuffer(1, 1, 22050);
        const src = this.audioCtx.createBufferSource();
        src.buffer = silent;
        src.connect(this.audioCtx.destination);
        src.start(0);
      } catch {}
      return this.audioCtx.state || "unknown";
    }

    audioState() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return "unsupported";
      if (!this.audioCtx) return this._audioUnlocked ? "unlocked" : "closed";
      return this.audioCtx.state || "unknown";
    }

    isAudioReady() {
      return !!(this.audioCtx && this.audioCtx.state === "running");
    }

    _emitSamwise(event, requestId, detail) {
      try {
        if (typeof this.onSamwiseEvent === "function") {
          this.onSamwiseEvent(event, requestId, detail || {});
        }
      } catch {}
    }

    /** Start a new assistant reply cache. The previous reply stays repeatable until new audio arrives. */
    beginReply() {
      this._pendingReply = [];
    }

    /** Replay cached audio for the last spoken reply. Never calls chat or TTS. */
    repeatLastReply() {
      const cached = this._lastReplyAudio;
      if (!cached || !cached.length) return "empty";
      if (this._replayActive) return "already";
      // Replace active playback/queue so a repeat is not added as a duplicate behind it.
      if (this.playing || this.queue.length) this.clear();
      this._replayActive = true;
      this._firstAudibleMarked = false;
      for (const item of cached) {
        this.queue.push({ text: item.text, reply: false, bytes: item.bytes });
      }
      this._pump();
      return "started";
    }

    get isSpeaking() {
      return this.playing;
    }

    get isPaused() {
      return !!this._pausedByGesture;
    }

    /** Pause current speech in place (gesture: raised finger). Keeps queue/position. */
    async pauseSpeech() {
      if (!this.playing && !this.queue.length) return false;
      if (this._pausedByGesture) return "already";
      this._pausedByGesture = true;
      try {
        if (this.audioCtx && this.audioCtx.state === "running" && typeof this.audioCtx.suspend === "function") {
          await this.audioCtx.suspend();
        }
      } catch {}
      try {
        if (
          global.speechSynthesis &&
          global.speechSynthesis.speaking &&
          typeof global.speechSynthesis.pause === "function"
        ) {
          global.speechSynthesis.pause();
        }
      } catch {}
      return "paused";
    }

    /** Resume speech paused by the gesture; continues from the same sample. */
    async resumeSpeech() {
      if (!this._pausedByGesture) return false;
      this._pausedByGesture = false;
      try {
        if (this.audioCtx && this.audioCtx.state === "suspended" && typeof this.audioCtx.resume === "function") {
          await this.audioCtx.resume();
        }
      } catch {}
      try {
        if (global.speechSynthesis && global.speechSynthesis.paused && typeof global.speechSynthesis.resume === "function") {
          global.speechSynthesis.resume();
        }
      } catch {}
      return "resumed";
    }

    get echoMuted() {
      return Date.now() < this.echoMuteUntil;
    }

    /** Short post-TTS mute only — never permanent. */
    armEchoMute(ms) {
      const base = ms != null ? ms : this.echoMuteMs != null ? this.echoMuteMs : 450;
      const dur = Math.max(0, Math.min(1200, base));
      const until = Date.now() + dur;
      this.echoMuteUntil = Math.max(this.echoMuteUntil, until);
      this.onEchoMute(true, this.echoMuteUntil);
      clearTimeout(this._echoTimer);
      this._echoTimer = setTimeout(() => {
        if (!this.echoMuted) this.onEchoMute(false, 0);
      }, dur + 30);
    }

    clearEchoMute() {
      this.echoMuteUntil = 0;
      clearTimeout(this._echoTimer);
      this.onEchoMute(false, 0);
    }

    clear(opts) {
      const currentReq = this._currentItem && this._currentItem.samwiseRequestId;
      this._pausedByGesture = false;
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        try {
          if (typeof this.audioCtx.resume === "function") this.audioCtx.resume();
        } catch {}
      }
      this._gen++;
      this._clearPrefetch();
      this.queue = [];
      this.playing = false;
      this._currentItem = null;
      this._samwiseStartedFor = null;
      this._replayActive = false;
      this._firstAudibleMarked = false;
      this.clearEchoMute();
      this.onLevel(0);
      this.onSubtitle("");
      try {
        if (this._speakAbort) this._speakAbort.abort();
      } catch {}
      this._speakAbort = null;
      const src = this._currentSource;
      this._currentSource = null;
      this._currentGain = null;
      if (src) {
        try {
          src.stop();
        } catch {}
        try {
          src.disconnect();
        } catch {}
      }
      const done = this._currentResolve;
      this._currentResolve = null;
      if (done) {
        try {
          done();
        } catch {}
      }
      const fallbackDone = this._fallbackResolve;
      this._fallbackResolve = null;
      if (this._fallbackTimer) {
        clearTimeout(this._fallbackTimer);
        this._fallbackTimer = null;
      }
      if (fallbackDone) {
        try {
          fallbackDone();
        } catch {}
      }
      try {
        if (global.speechSynthesis) speechSynthesis.cancel();
      } catch {}
      if (this.audioCtx && !(opts && opts.keepAudio)) {
        try {
          this.audioCtx.close();
        } catch {}
        this.audioCtx = null;
      }
      if (currentReq) this._emitSamwise("stopped", currentReq, { reason: "local_stop" });
      // Always release speaking state so mic ignore cannot stick
      this.onState("idle");
    }

    /** Hard-stop playback for mic takeover (PTT / Listen / Local STT). */
    freeMic(opts) {
      this.clear(opts);
    }

    enqueue(text, opts) {
      const o = opts || {};
      if (this._speechSuppressed && !o.force) {
        try { this.onTiming("tts_suppressed", { text: String(text || "").slice(0, 80), reason: "quiet_or_call" }); } catch {}
        if (typeof o.onDone === "function") { try { o.onDone(); } catch {} }
        return false;
      }
      const parts = splitSentences(text);
      if (!parts.length) return;
      if (this._pausedByGesture) {
        this._pausedByGesture = false;
        try {
          if (this.audioCtx && this.audioCtx.state === "suspended" && typeof this.audioCtx.resume === "function") {
            this.audioCtx.resume();
          }
        } catch {}
      }
      const reply = !!o.reply;
      if (!this.queue.length && !this.playing) this._firstAudibleMarked = false;
      for (const s of parts) {
        this.queue.push({
          text: s,
          reply,
          samwiseRequestId: o.samwiseRequestId || null,
          noFallback: !!o.noFallback,
          onDone: typeof o.onDone === "function" ? o.onDone : null,
        });
      }
      this.onTiming("tts_enqueue", { text: parts[0], queued: this.queue.length });
      if (!this.playing) this._pump();
    }

    /** Pocket Samwise: literal text, current voice, existing Portable TTS route, no chat. */
    speakSamwise(requestId, text) {
      if (!requestId || !String(text || "").trim()) return false;
      const parts = splitSentences(String(text));
      if (!parts.length) return false;
      if (this._pausedByGesture) {
        this._pausedByGesture = false;
        try {
          if (this.audioCtx && this.audioCtx.state === "suspended" && typeof this.audioCtx.resume === "function") {
            this.audioCtx.resume();
          }
        } catch {}
      }
      if (!this.queue.length && !this.playing) this._firstAudibleMarked = false;
      for (const s of parts) {
        this.queue.push({ text: s, reply: false, samwiseRequestId: requestId, noFallback: true });
      }
      this.onTiming("tts_enqueue", { text: parts[0], queued: this.queue.length });
      if (!this.playing) this._pump();
      return true;
    }

    /** Pocket Samwise Stop: cancel only that request's queued/current/decoding audio. */
    cancelSamwise(requestId) {
      if (!requestId) return false;
      let cancelled = false;
      const before = this.queue.length;
      this.queue = this.queue.filter((x) => !(x && x.samwiseRequestId === requestId));
      if (this.queue.length !== before) cancelled = true;
      const cur = this._currentItem;
      if (cur && cur.samwiseRequestId === requestId) {
        cancelled = true;
        this._gen++;
        this._clearPrefetch();
        this._samwiseStartedFor = null;
        try {
          if (this._speakAbort) this._speakAbort.abort();
        } catch {}
        this._speakAbort = null;
        const src = this._currentSource;
        this._currentSource = null;
        this._currentGain = null;
        if (src) {
          try {
            src.stop();
          } catch {}
          try {
            src.disconnect();
          } catch {}
        }
        const done = this._currentResolve;
        this._currentResolve = null;
        if (done) {
          try {
            done();
          } catch {}
        }
        this.playing = false;
        this._currentItem = null;
        this.onLevel(0);
        this.onSubtitle("");
        this.onState("idle");
        this._emitSamwise("stopped", requestId, { reason: "stop_command" });
        if (this.queue.length) this._pump();
      } else if (cancelled) {
        this._emitSamwise("stopped", requestId, { reason: "stop_command" });
      }
      return cancelled;
    }

    async _pump() {
      if (this.playing) return;
      const gen = this._gen;
      while (this.queue.length && gen === this._gen) {
        const item = this.queue.shift();
        const sentence = typeof item === "string" ? item : item.text;
        const cached = item && item.bytes;
        this._currentItem = item;
        let failed = false;
        this.playing = true;
        this.onState("speaking");
        this.onSubtitle(sentence);
        this.onTiming(cached ? "tts_replay" : "tts_request", { text: sentence });
        try {
          if (cached) await this._playBytes(cached, gen);
          else await this._speakOne(sentence, gen, item);
        } catch (e) {
          if (gen === this._gen) {
            console.warn("TTS", e);
            // Samwise must use Portable TTS only; never silently switch to device speech.
            if (item && item.noFallback) failed = true;
            // Cached replay never regenerates audio; a failed buffer is skipped.
            else if (!cached) await this._browserFallback(sentence, gen);
          }
        }
        if (gen === this._gen && item && item.samwiseRequestId) {
          if (failed) {
            this._emitSamwise("failed", item.samwiseRequestId, { reason: "portable_tts_failed" });
            this.queue = this.queue.filter((x) => !(x && x.samwiseRequestId === item.samwiseRequestId));
          } else {
            const next = this.queue[0];
            if (!next || next.samwiseRequestId !== item.samwiseRequestId) {
              this._emitSamwise("completed", item.samwiseRequestId);
            }
          }
        }
        if (gen === this._gen && item && typeof item.onDone === "function") {
          try { item.onDone(!failed); } catch {}
        }
        if (this._currentItem === item) this._currentItem = null;
        // Brief mute so recognition does not ingest tail of playback
        if (gen === this._gen) this.armEchoMute(this.echoMuteMs != null ? this.echoMuteMs : 450);
      }
      if (gen === this._gen) {
        this.playing = false;
        this._currentItem = null;
        this._replayActive = false;
        this.onLevel(0);
        this.onSubtitle("");
        this.onState("idle");
      }
    }

    async _speakOne(text, gen, item) {
      const ac = new AbortController();
      this._speakAbort = ac;
      try {
        let buf = null;
        let audioBuf = null;
        const expectedKey = this._prefetchKey(item || { text });
        const pre = item && item._prefetched;
        if (pre && pre.key === expectedKey && gen === this._gen) {
          buf = pre.bytes;
          audioBuf = pre.audioBuf;
          item._prefetched = null;
          this._prefetchBytes = 0;
          this._prefetchHits += 1;
          this.onTiming("tts_prefetch_hit", { text, saved_ms: 0 });
        } else {
          if (!item || !item.bytes) this._prefetchMisses += 1;
          if (item) item._prefetched = null;
          const payload = {
            text,
            voice: this.voice,
            speed: this.speed != null ? this.speed : 1,
          };
          if (item && item.samwiseRequestId) payload.request_id = item.samwiseRequestId;
          const res = await fetch("/api/speak", {
            method: "POST",
            headers: this.headers(),
            signal: ac.signal,
            body: JSON.stringify(payload),
          });
          if (!res.ok) throw new Error("TTS " + res.status);
          buf = await res.arrayBuffer();
          this.onTiming("tts_audio_ready", { bytes: buf.byteLength });
        }
        if (gen !== this._gen || ac.signal.aborted) return;
        if (item && item.reply) {
          if (!this._pendingReply) this._pendingReply = [];
          this._pendingReply.push({ text, bytes: buf.slice(0) });
          this._lastReplyAudio = this._pendingReply;
        }
        if (!this.audioCtx) {
          this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        const pausedNow = !!this._pausedByGesture;
        if (!pausedNow && this.audioCtx.state === "suspended") await this.audioCtx.resume();
        if (!pausedNow && this.audioCtx.state !== "running") {
          throw new Error("Browser audio is blocked; click Enable Samwise in the tab");
        }
        if (!audioBuf) audioBuf = await this.audioCtx.decodeAudioData(buf.slice(0));
        if (gen !== this._gen || ac.signal.aborted) return;
        // Start bounded lookahead only when current audio is about to play,
        // so decoding the next sentence never delays the current one.
        this._schedulePrefetch(gen);
        await this._playBuffer(audioBuf, gen, false, item);
      } finally {
        if (this._speakAbort === ac) this._speakAbort = null;
      }
    }

    async _playBytes(bytes, gen) {
      if (gen !== this._gen) return;
      if (!this.audioCtx) {
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (!this._pausedByGesture && this.audioCtx.state === "suspended") await this.audioCtx.resume();
      const audioBuf = await this.audioCtx.decodeAudioData(bytes.slice(0));
      if (gen !== this._gen) return;
      await this._playBuffer(audioBuf, gen, true, null);
    }

    async _playBuffer(audioBuf, gen, isReplay, item) {
      await new Promise((resolve) => {
        if (gen !== this._gen || !this.audioCtx) return resolve();
        const ctx = this.audioCtx;
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = this.volume != null ? this.volume : 1;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.buffer = audioBuf;
        src.connect(gain);
        gain.connect(analyser);
        analyser.connect(ctx.destination);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let ended = false;
        const finish = () => {
          if (ended) return;
          ended = true;
          if (this._currentSource === src) this._currentSource = null;
          if (this._currentGain === gain) this._currentGain = null;
          if (this._currentResolve === finish) this._currentResolve = null;
          resolve();
        };
        this._currentSource = src;
        this._currentGain = gain;
        this._currentResolve = finish;
        src.onended = finish;
        // If the raised-finger gesture paused speech while audio was loading,
        // start the source in a suspended context so it waits for Resume speech.
        if (this._pausedByGesture && ctx.state === "running" && typeof ctx.suspend === "function") {
          ctx.suspend().catch(() => {});
        }
        if (item && item.samwiseRequestId && this._samwiseStartedFor !== item.samwiseRequestId) {
          this._samwiseStartedFor = item.samwiseRequestId;
          this._emitSamwise("playing", item.samwiseRequestId, { source: "browser_audio_buffer" });
        }
        src.start();
        if (!isReplay && !this._firstAudibleMarked) {
          this._firstAudibleMarked = true;
          this.onTiming("first_audible");
        }
        const tick = () => {
          if (ended || gen !== this._gen) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          this.onLevel(Math.min(1, Math.sqrt(sum / data.length) * 3));
          requestAnimationFrame(tick);
        };
        tick();
      });
    }

    _browserFallback(text, gen) {
      return new Promise((resolve) => {
        if (!("speechSynthesis" in window)) return resolve();
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          if (this._fallbackResolve === finish) this._fallbackResolve = null;
          if (this._fallbackTimer) {
            clearTimeout(this._fallbackTimer);
            this._fallbackTimer = null;
          }
          resolve();
        };
        this._fallbackResolve = finish;
        const u = new SpeechSynthesisUtterance(text);
        u.volume = Math.max(0, Math.min(1, this.volume != null ? this.volume : 1));
        u.onend = finish;
        u.onerror = finish;
        // Hard timeout — native TTS must never leave playing=true forever (iOS hang)
        this._fallbackTimer = setTimeout(finish, 8000);
        if (gen !== this._gen) return finish();
        try {
          speechSynthesis.speak(u);
        } catch {
          finish();
        }
      });
    }
  }

  /**
   * v1.0-compatible single SpeechRecognition owner.
   * PTT and continuous share one instance — required on iOS.
   */
  class ClassicRecognizer {
    constructor({ onListening, onPartial, onFinal, onError, onStatus, onDiag, onActivate }) {
      this.onListening = onListening || (() => {});
      this.onPartial = onPartial || (() => {});
      this.onFinal = onFinal || (() => {});
      this.onError = onError || (() => {});
      this.onStatus = onStatus || (() => {});
      this.onDiag = onDiag || (() => {});
      this.onActivate = onActivate || (() => {});
      this._rec = null;
      this.continuousListen = false;
      this.running = false;
      this.lastError = "";
      this.lastInterim = "";
      this.lastFinal = "";
      this._pttMode = false;
      this._pttStarting = false;
      this._shouldRun = false;
      this._restartTimer = null;
      this._ignoreResultsUntil = 0;
      this._captureSession = 0;
      this._pendingSession = 0;
      this._armedSession = 0;
      this._startIssuedSession = 0;
    }

    available() {
      return hasSpeechRecognition();
    }

    _beginCaptureSession() {
      this._captureSession += 1;
      this._pendingSession = this._captureSession;
      this._armedSession = 0;
      this._startIssuedSession = 0;
      return this._captureSession;
    }

    _diag(extra) {
      this.onDiag({
        engine: "classic",
        running: this.running,
        continuousListen: this.continuousListen,
        pttMode: this._pttMode,
        lastError: this.lastError,
        lastInterim: this.lastInterim,
        lastFinal: this.lastFinal,
        ...extra,
      });
    }

    _ensure() {
      if (this._rec) return this._rec;
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      const r = new SR();
      // Match v1.0: non-continuous sessions; restart manually for listen mode
      r.continuous = false;
      r.interimResults = true;
      r.lang = "en-US";
      r.maxAlternatives = 1;
      if (global.KayockVocab && global.KayockVocab.applyGrammarHints) {
        global.KayockVocab.applyGrammarHints(r);
      }

      r.onstart = () => {
        this.running = true;
        this.lastError = "";
        this._armedSession = this._pendingSession || this._captureSession;
        this.onListening(true);
        if (this.onActivate) this.onActivate({ ptt: this._pttMode });
        pttTrace({ kind: "start", engine: "classic", session: this._armedSession || this._captureSession || 0 });
        this._diag({ event: "start" });
      };

      r.onresult = (ev) => {
        // Keep the abort-gap drop, but do not require onstart. iOS can deliver
        // a final after start() and before/without the start event.
        const resultSession = this._armedSession || this._startIssuedSession;
        if (!resultSession) {
          this._diag({ event: "result_ignored_stale_session" });
          return;
        }
        if (Date.now() < this._ignoreResultsUntil && !this._pttMode) {
          this._diag({ event: "result_ignored_echo" });
          return;
        }
        let interim = "";
        let final = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0].transcript;
          if (ev.results[i].isFinal) final += t;
          else interim += t;
        }
        if (interim) {
          this.lastInterim = applyVocab(interim.trim()).text;
          this.onPartial(this.lastInterim);
        }
        if (final) {
          const corr = applyVocab(final.trim());
          this.lastOriginal = corr.original_text;
          this.lastFinal = corr.text;
          pttTrace({ kind: "browser_final", engine: "classic", session: resultSession });
          this.onFinal(this.lastFinal, {
            ptt: this._pttMode,
            session: resultSession,
            original_text: corr.original_text,
            corrected: corr.corrected,
            corrections: corr.corrections,
          });
        }
        this._diag({
          event: "result",
          original_text: this.lastOriginal || "",
          corrected: !!(this.lastOriginal && this.lastOriginal !== this.lastFinal),
        });
      };

      r.onerror = (e) => {
        this.lastError = e.error || String(e);
        this.onError(this.lastError);
        // Fatal on iOS if not-allowed
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          this._shouldRun = false;
          this.continuousListen = false;
        }
        if (e.error !== "aborted" && e.error !== "no-speech") {
          this.onStatus("Mic: " + e.error);
        }
        this._diag({ event: "error" });
      };

      r.onend = () => {
        this.running = false;
        this.onListening(false);
        pttTrace({ kind: "stop", engine: "classic", session: this._armedSession || this._captureSession || 0, event: "recognition_end" });
        this._diag({ event: "end" });
        const ptt = this._pttMode;
        if (!this._pttStarting) this._pttMode = false;
        // Restart continuous listen (v1.0 behavior) — not after one-shot PTT unless listen on
        if (this._shouldRun && this.continuousListen) {
          clearTimeout(this._restartTimer);
          this._restartTimer = setTimeout(() => this._safeStart(), 220);
        } else if (ptt && this.continuousListen && this._shouldRun) {
          clearTimeout(this._restartTimer);
          this._restartTimer = setTimeout(() => this._safeStart(), 220);
        } else if (!this.continuousListen) {
          MicLock.release("classic");
        }
      };

      this._rec = r;
      return r;
    }

    _safeStart() {
      if (!this._shouldRun && !this._pttMode) return;
      try {
        this._ensure().start();
        this._startIssuedSession = this._pendingSession || this._captureSession;
        this.onStatus(this._pttMode ? "Listening…" : "Listening (classic)…");
      } catch (err) {
        this.lastError = String(err && err.message ? err.message : err);
        this._diag({ event: "start_failed" });
        // Retry once after stop — common iOS InvalidStateError
        try {
          this._rec && this._rec.stop();
        } catch {}
        clearTimeout(this._restartTimer);
        this._restartTimer = setTimeout(() => {
          try {
            this._ensure().start();
            this._startIssuedSession = this._pendingSession || this._captureSession;
          } catch (e2) {
            this.lastError = String(e2 && e2.message ? e2.message : e2);
            this.onStatus("Mic start failed (iOS needs HTTPS + tap)");
            this._diag({ event: "start_failed_retry" });
          }
        }, 320);
      }
    }

    /** Hard stop recognition without disabling continuous preference. */
    stopSession() {
      pttTrace({ kind: "stop", engine: "classic", session: this._armedSession || this._captureSession || 0, event: "stop_session" });
      this._startIssuedSession = 0;
      clearTimeout(this._restartTimer);
      try {
        if (this._rec) this._rec.abort();
      } catch {
        try {
          this._rec && this._rec.stop();
        } catch {}
      }
      this.running = false;
      this.onListening(false);
    }

    ignoreResultsFor(ms) {
      this._ignoreResultsUntil = Date.now() + (ms || 500);
    }

    /**
     * Push-to-talk — always bypasses wake-word.
     * Must be called from a user gesture on iOS.
     */
    startPTT() {
      if (!this.available()) {
        this.onStatus("Speech recognition not available — type instead");
        return false;
      }
      pttTrace({ kind: "start", engine: "classic", session: this._captureSession || 0, event: "ptt_start" });
      MicLock.forceRelease();
      MicLock.take("classic");
      this.clearIgnore();
      this._beginCaptureSession();
      this._pttMode = true;
      this._shouldRun = true;
      this._pttStarting = true;
      this.stopSession();
      this._pttStarting = false;
      MicLock.take("classic");
      // Immediate start in same gesture tick after abort — delay slightly for iOS
      clearTimeout(this._restartTimer);
      this._restartTimer = setTimeout(() => this._safeStart(), 60);
      return true;
    }

    setContinuous(on) {
      this.continuousListen = !!on;
      this._shouldRun = !!on;
      if (on) {
        MicLock.forceRelease();
        MicLock.take("classic");
        this.clearIgnore();
        this._pttMode = false;
        if (!this.running) this._safeStart();
      } else {
        this.stopSession();
        MicLock.release("classic");
      }
      this._diag({ event: "continuous_set" });
    }

    reset() {
      this.lastError = "";
      this.lastInterim = "";
      this.lastFinal = "";
      this.clearIgnore();
      this.stopSession();
      if (this.continuousListen) {
        this._shouldRun = true;
        setTimeout(() => this._safeStart(), 100);
      }
      this.onStatus("Microphone reset");
      this._diag({ event: "reset" });
    }

    clearIgnore() {
      this._ignoreResultsUntil = 0;
    }
  }

  /**
   * Optional wake-word filter applied to finals from ClassicRecognizer.
   * Does not open a second SpeechRecognition.
   */
  class WakeGate {
    constructor({ enabled, onArmed, onPass, onBlocked }) {
      this.enabled = !!enabled;
      this.armed = !enabled;
      this.onArmed = onArmed || (() => {});
      this.onPass = onPass || (() => {});
      this.onBlocked = onBlocked || (() => {});
      this._armTimer = null;
    }

    setEnabled(on) {
      this.enabled = !!on;
      this.armed = !on;
    }

    /** PTT finals always pass. */
    handleFinal(text, { ptt, force } = {}) {
      const t = (text || "").trim();
      if (!t) return;
      if (ptt || force || !this.enabled) {
        this.onPass(t, { ptt: !!ptt, wake: false });
        return;
      }
      if (!this.armed) {
        for (const re of WAKE_PATTERNS) {
          if (re.test(t)) {
            this.armed = true;
            this.onArmed(true);
            const after = t.replace(re, "").trim();
            if (after) this.onPass(after, { ptt: false, wake: true });
            clearTimeout(this._armTimer);
            this._armTimer = setTimeout(() => {
              this.armed = false;
              this.onArmed(false);
            }, 12000);
            return;
          }
        }
        this.onBlocked(t);
        return;
      }
      this.onPass(t, { ptt: false, wake: true });
      clearTimeout(this._armTimer);
      this._armTimer = setTimeout(() => {
        this.armed = false;
        this.onArmed(false);
      }, 8000);
    }
  }

  /**
   * Mic level + waveform via getUserMedia.
   * Use in diagnostic overlay only while inspecting — do not start alongside
   * SpeechRecognition on iOS during normal PTT (reliability first).
   */
  class MicLevelMonitor {
    constructor({ onLevel, onError, onFrame }) {
      this.onLevel = onLevel || (() => {});
      this.onError = onError || (() => {});
      this.onFrame = onFrame || (() => {});
      this.stream = null;
      this.ctx = null;
      this._raf = 0;
      this.permission = "unknown";
      this._analyser = null;
      this._data = null;
    }

    async start() {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        this.permission = "granted";
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (this.ctx.state === "suspended") await this.ctx.resume();
        const src = this.ctx.createMediaStreamSource(this.stream);
        const analyser = this.ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.5;
        src.connect(analyser);
        this._analyser = analyser;
        this._data = new Uint8Array(analyser.fftSize);
        const loop = () => {
          analyser.getByteTimeDomainData(this._data);
          let sum = 0;
          for (let i = 0; i < this._data.length; i++) {
            const v = (this._data[i] - 128) / 128;
            sum += v * v;
          }
          const level = Math.min(1, Math.sqrt(sum / this._data.length) * 4);
          this.onLevel(level);
          this.onFrame(this._data, level);
          this._raf = requestAnimationFrame(loop);
        };
        loop();
        return true;
      } catch (e) {
        this.permission = "denied";
        this.onError(String(e));
        return false;
      }
    }

    stop() {
      cancelAnimationFrame(this._raf);
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      if (this.ctx) this.ctx.close().catch(() => {});
      this.stream = null;
      this.ctx = null;
      this._analyser = null;
      this._data = null;
      this.onLevel(0);
    }
  }

  /** Draw time-domain waveform into a canvas (diag overlay). */
  function drawWaveform(canvas, data, level) {
    if (!canvas || !data) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#0a1020";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = level > 0.08 ? "#ff7a9a" : "#5ec8ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    const step = Math.max(1, (data.length / w) | 0);
    for (let x = 0; x < w; x++) {
      const i = Math.min(data.length - 1, x * step);
      const v = (data[i] - 128) / 128;
      const y = h / 2 + v * (h * 0.42);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // Level bar
    ctx.fillStyle = "rgba(124,240,195,0.85)";
    ctx.fillRect(0, h - 6, Math.round(w * level), 6);
  }

  async function queryMicPermission() {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return "unknown";
      const st = await navigator.permissions.query({ name: "microphone" });
      return st.state; // granted | denied | prompt
    } catch {
      return "unknown";
    }
  }

  /**
   * Exclusive mic ownership — Classic Web Speech XOR Local STT MediaRecorder.
   * Prevents competing capture sessions (iOS reliability).
   */
  const MicLock = {
    owner: null, // 'classic' | 'local_stt' | 'self_test' | null
    take(who) {
      if (this.owner && this.owner !== who) {
        return false;
      }
      this.owner = who;
      return true;
    },
    release(who) {
      if (this.owner === who) this.owner = null;
    },
    forceRelease() {
      this.owner = null;
    },
  };

  /**
   * Kayock Local STT — capture → POST /api/stt (Station → SDK3 → Portable).
   * Windows: MediaRecorder (webm/opus). iPhone: PCM→WAV (Safari MediaRecorder/mp4 unreliable).
   * PTT-first: start on gesture, stop+upload on release.
   */
  class LocalSttCapture {
    constructor({
      headers,
      sttUrl,
      onListening,
      onPartial,
      onFinal,
      onError,
      onStatus,
      onDiag,
      onLevel,
      onActivate,
      vadRmsThreshold,
    }) {
      this.headers = headers;
      this.sttUrl = sttUrl || "/api/stt";
      this.onListening = onListening || (() => {});
      this.onPartial = onPartial || (() => {});
      this.onFinal = onFinal || (() => {});
      this.onError = onError || (() => {});
      this.onStatus = onStatus || (() => {});
      this.onDiag = onDiag || (() => {});
      this.onLevel = onLevel || (() => {});
      this.onActivate = onActivate || (() => {});
      this.vadRmsThreshold = vadRmsThreshold != null ? vadRmsThreshold : 0.02;
      this.stream = null;
      this.recorder = null;
      this.pcmRecorder = null;
      this.captureMode = "none"; // pcm_wav | mediarecorder
      this.chunks = [];
      this.running = false;
      this.continuousListen = false;
      this.lastError = "";
      this.lastInterim = "";
      this.lastFinal = "";
      this.lastBytes = 0;
      this.lastSttMs = null;
      this.lastResponse = null;
      this._ctx = null;
      this._raf = 0;
      this._mime = "";
      this._pttMode = false;
      this._shouldRun = false;
      this._restartTimer = null;
      this._peakLevel = 0;
      this._levelFromPcm = false;
      this._captureSession = 0;
      this._armedSession = 0;
      this._stopSession = 0;
      this._stopPromise = null;
      this._startPromise = null;
      this._cancelEpoch = 0;
      this._maxTimer = null;
      this._abort = null;
    }

    available() {
      const gum = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      if (!gum) return false;
      if (preferPcmWavCapture()) {
        return !!(window.AudioContext || window.webkitAudioContext);
      }
      return !!global.MediaRecorder;
    }

    _diag(extra) {
      this.onDiag({
        engine: "kayock_local_stt",
        running: this.running,
        continuousListen: this.continuousListen,
        pttMode: this._pttMode,
        lastError: this.lastError,
        lastInterim: this.lastInterim,
        lastFinal: this.lastFinal,
        lastBytes: this.lastBytes,
        lastSttMs: this.lastSttMs,
        mime: this._mime,
        captureMode: this.captureMode,
        peakLevel: this._peakLevel,
        micLock: MicLock.owner,
        ios_pcm: preferPcmWavCapture(),
        ...extra,
      });
    }

    _pickMime() {
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/mp4",
        "audio/aac",
      ];
      for (const m of candidates) {
        if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
      }
      return "";
    }

    async _openStream() {
      if (this.stream) return this.stream;
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      return this.stream;
    }

    _startLevelMeter(stream) {
      if (this._levelFromPcm) return; // PCM path reports levels from ScriptProcessor
      try {
        this._ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = this._ctx.createMediaStreamSource(stream);
        const analyser = this._ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const loop = () => {
          if (!this.running) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const level = Math.min(1, Math.sqrt(sum / data.length) * 4);
          this._peakLevel = Math.max(this._peakLevel, level);
          this.onLevel(level);
          this._raf = requestAnimationFrame(loop);
        };
        loop();
      } catch {}
    }

    _startPcmLevelPoll() {
      this._levelFromPcm = true;
      const tick = () => {
        if (!this.running || !this.pcmRecorder) return;
        const level = this.pcmRecorder.peak || 0;
        this._peakLevel = Math.max(this._peakLevel, level);
        this.onLevel(level);
        this._raf = requestAnimationFrame(tick);
      };
      tick();
    }

    _stopLevelMeter() {
      cancelAnimationFrame(this._raf);
      this._levelFromPcm = false;
      if (this._ctx) {
        this._ctx.close().catch(() => {});
        this._ctx = null;
      }
    }

    async startPTT() {
      if (!this.available()) {
        this.onStatus("Local STT unavailable — use Classic recognition");
        return false;
      }
      // Double-start / delayed-permission guard: one start in progress at a time.
      if (this._startPromise) return this._startPromise;
      const p = this._startPTTOnce();
      this._startPromise = p;
      try {
        return await p;
      } finally {
        if (this._startPromise === p) this._startPromise = null;
      }
    }

    async _startPTTOnce() {
      if (!MicLock.take("local_stt")) {
        MicLock.forceRelease();
        MicLock.take("local_stt");
      }
      this._captureSession += 1;
      const mySession = this._captureSession;
      this._armedSession = mySession;
      this._pttMode = true;
      this._shouldRun = true;
      this._peakLevel = 0;
      const epoch = this._cancelEpoch;
      pttTrace({ kind: "start", engine: "local", session: mySession || 0, event: "ptt_start" });
      this.chunks = [];
      this.lastBytes = 0;
      this.recorder = null;
      this.pcmRecorder = null;
      try {
        this._startPcmLevelPoll && 0;
      } catch {}
      try {
        const stream = await this._openStream();
        // Quick release / Stop / camera-off while permission dialog was open:
        // do not keep an orphaned capture after the user released.
        if (epoch !== this._cancelEpoch || !this._pttMode || this._stopSession === mySession) {
          try { stream.getTracks().forEach((t) => t.stop()); } catch {}
          if (this.stream === stream) this.stream = null;
          this.running = false;
          this._pttMode = false;
          MicLock.release("local_stt");
          this._diag({ event: "ptt_cancelled_before_start" });
          return false;
        }
        if (preferPcmWavCapture()) {
          // iPhone / mobile Safari: PCM → 16 kHz mono WAV (avoids incomplete audio/mp4)
          this.captureMode = "pcm_wav";
          this._mime = "audio/wav";
          this.pcmRecorder = new PcmWavRecorder();
          await this.pcmRecorder.start(stream);
          this.running = true;
          this.onListening(true);
          this.onActivate({ ptt: true, captureMode: "pcm_wav" });
          this._startPcmLevelPoll();
          this.onStatus("Listening… (Kayock Local STT / WAV)");
          this._diag({ event: "ptt_start", captureMode: "pcm_wav" });
          this._armMaxUtterance();
          return true;
        }
        // Debug-only MediaRecorder path (opt-in). Prefer a single final blob — no timeslice —
        // so the container is closed cleanly when stop() fires.
        this.captureMode = "mediarecorder";
        this._mime = this._pickMime();
        this.recorder = this._mime
          ? new MediaRecorder(stream, { mimeType: this._mime })
          : new MediaRecorder(stream);
        this._mime = this.recorder.mimeType || this._mime || "audio/webm";
        this.recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size) this.chunks.push(ev.data);
        };
        this.recorder.start(); // no timeslice — complete EBML/cluster on stop
        this.running = true;
        this.onListening(true);
        this.onActivate({ ptt: true, captureMode: "mediarecorder" });
        this._startLevelMeter(stream);
        this.onStatus("Listening… (Kayock Local STT / MediaRecorder)");
        this._diag({ event: "ptt_start", captureMode: "mediarecorder", mime: this._mime });
        this._armMaxUtterance();
        return true;
      } catch (e) {
        // Partial acquisition failure: release anything acquired.
        try {
          if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
        } catch {}
        this.stream = null;
        this.running = false;
        this._pttMode = false;
        this._stopLevelMeter();
        this.lastError = String(e && e.message ? e.message : e);
        MicLock.release("local_stt");
        this.onError(this.lastError);
        this.onStatus("Mic permission failed: " + this.lastError);
        this._diag({ event: "ptt_fail" });
        return false;
      }
    }

    _armMaxUtterance() {
      clearTimeout(this._maxTimer);
      // Bound long utterances: auto-release after 30s and transcribe what was captured.
      this._maxTimer = setTimeout(() => {
        if (this._pttMode) {
          try { this.stopPTTAndTranscribe(); } catch {}
        }
      }, 30000);
    }

    cancelCapture() {
      // Cancel active capture and any pending STT upload; keep configured Listen preference.
      this._cancelEpoch += 1;
      clearTimeout(this._maxTimer);
      this._maxTimer = null;
      try {
        if (this._abort) this._abort.abort();
      } catch {}
      this._abort = null;
      const wasContinuous = this.continuousListen;
      this._stopSession = this._armedSession;
      clearTimeout(this._restartTimer);
      this._shouldRun = false;
      this._pttMode = false;
      try {
        if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
      } catch {}
      if (this.pcmRecorder) {
        try {
          this.pcmRecorder.running = false;
          this.pcmRecorder.stop();
        } catch {}
        this.pcmRecorder = null;
      }
      this.running = false;
      this._stopLevelMeter();
      if (this.stream) {
        try { this.stream.getTracks().forEach((t) => t.stop()); } catch {}
        this.stream = null;
      }
      this.recorder = null;
      this.chunks = [];
      this.onListening(false);
      this.onLevel(0);
      MicLock.release("local_stt");
      this.continuousListen = wasContinuous;
    }

    async stopPTTAndTranscribe() {
      const session = this._armedSession;
      if (this._stopPromise && this._stopSession === session) {
        return this._stopPromise;
      }
      this._stopSession = session;
      this._stopPromise = this._stopPTTAndTranscribeOnce(session);
      try {
        return await this._stopPromise;
      } finally {
        if (this._stopSession === session) this._stopPromise = null;
      }
    }

    async _stopPTTAndTranscribeOnce(session) {
      pttTrace({ kind: "stop", engine: "local", session: session || this._armedSession || this._captureSession || 0, event: "ptt_stop" });
      const stopEpoch = this._cancelEpoch;
      const ptt = this._pttMode;
      clearTimeout(this._maxTimer);
      this._maxTimer = null;
      let blob = null;
      let filename = "pocket-ptt.webm";
      let captureExtra = {};

      if (this.captureMode === "pcm_wav" && this.pcmRecorder) {
        const result = await this.pcmRecorder.stop();
        if (stopEpoch !== this._cancelEpoch) return "";
        blob = result.blob;
        this._mime = result.mime;
        filename = result.filename;
        this._peakLevel = Math.max(this._peakLevel, result.peak || 0);
        captureExtra = {
          frames: result.frames,
          inputRate: result.inputRate,
          pcm_mode: result.mode,
          duration_ms: result.duration_ms,
        };
        this.pcmRecorder = null;
      } else if (this.recorder && this.recorder.state !== "inactive") {
        blob = await stopMediaRecorderToBlob(this.recorder, this.chunks, this._mime);
        if (stopEpoch !== this._cancelEpoch) return "";
        const mime = this._mime || blob.type || "";
        const ext = mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")
          ? "m4a"
          : mime.includes("ogg")
            ? "ogg"
            : mime.includes("wav")
              ? "wav"
              : "webm";
        filename = "pocket-ptt." + ext;
        captureExtra = { chunks: this.chunks.length };
      } else {
        this.running = false;
        this.onListening(false);
        MicLock.release("local_stt");
        return "";
      }

      this.running = false;
      this._pttMode = false;
      this._stopLevelMeter();
      this.onListening(false);
      this.onLevel(0);
      this.lastBytes = (blob && blob.size) || 0;
      this._diag({
        event: "ptt_stop",
        bytes: this.lastBytes,
        peak: this._peakLevel,
        captureMode: this.captureMode,
        ...captureExtra,
      });

      // VAD: skip empty/near-silent clips (WAV header alone is 44 bytes)
      const minBytes = this.captureMode === "pcm_wav" ? 1600 : 800;
      if (this.lastBytes < minBytes || this._peakLevel < this.vadRmsThreshold) {
        this.onStatus("No speech detected — try again");
        MicLock.release("local_stt");
        this._diag({ event: "vad_reject", bytes: this.lastBytes, peak: this._peakLevel });
        if (this.continuousListen && this._shouldRun) {
          clearTimeout(this._restartTimer);
          this._restartTimer = setTimeout(() => this._continuousSlice(), 400);
        }
        return "";
      }

      this.onStatus("Transcribing (Kayock Local STT)…");
      this.onPartial("…");
      const t0 = performance.now();
      const corr_id = newSttCorrId();
      this.lastCorrId = corr_id;
      try {
        const fd = new FormData();
        const mime = this._mime || blob.type || "";
        const uploadType =
          mime ||
          (filename.endsWith(".wav")
            ? "audio/wav"
            : filename.endsWith(".m4a")
              ? "audio/mp4"
              : filename.endsWith(".webm")
                ? "audio/webm"
                : "application/octet-stream");
        // Explicit Blob type helps Safari multipart Content-Type
        const uploadBlob =
          blob.type === uploadType ? blob : new Blob([blob], { type: uploadType });
        fd.append("file", uploadBlob, filename);
        fd.append(
          "trace_client",
          JSON.stringify({
            corr_id,
            mime,
            uploadType,
            filename,
            bytes: uploadBlob.size,
            captureMode: this.captureMode,
            peak: this._peakLevel,
            sw: swInterceptionStatus(),
            purpose: "local_stt_ptt",
            ...captureExtra,
          })
        );
        const h = this.headers();
        const hdrs = { "X-KPC-Stt-Id": corr_id };
        if (h["X-KPC-Token"]) hdrs["X-KPC-Token"] = h["X-KPC-Token"];
        pttTrace({ kind: "stt_request", engine: "local", session: this._armedSession || this._captureSession || 0 });
        this._abort = new AbortController();
        const res = await fetch(this.sttUrl + "?language=en", { method: "POST", headers: hdrs, body: fd, signal: this._abort.signal });
        const rawText = await res.text();
        if (stopEpoch !== this._cancelEpoch) return "";
        let body = {};
        try {
          body = JSON.parse(rawText);
        } catch {
          body = { parse_error: true, raw: rawText.slice(0, 400) };
        }
        this.lastSttMs = Math.round(performance.now() - t0);
        this.lastResponse = body;
        this.lastRawStatus = res.status;
        if (!res.ok) {
          const detailObj = body && typeof body.detail === "object" ? body.detail : null;
          const detail =
            (detailObj && (detailObj.detail || JSON.stringify(detailObj))) ||
            body.detail ||
            body.error ||
            body.message ||
            "";
          const detailStr = typeof detail === "string" ? detail : String(detail || "");
          if (detailStr.toLowerCase() === "offline" || body.offline) {
            throw new Error(
              "STT request never reached the server (network/service worker). " +
                "Use https://station:7475, hard-refresh the PWA, then retry. HTTP " +
                res.status +
                " corr_id=" +
                corr_id
            );
          }
          if (/audio convert failed|ebml|matroska|invalid data/i.test(detailStr)) {
            throw new Error(
              "Local STT could not decode the microphone recording (Craft ffmpeg). " +
                "Pocket Companion now prefers PCM→WAV; hard-refresh so voice.js updates, " +
                "or switch recognition to Classic. HTTP " +
                res.status +
                (mime ? " [mime=" + mime + "]" : "") +
                " corr_id=" +
                corr_id
            );
          }
          throw new Error(
            (detailStr || "STT HTTP " + res.status) +
              (mime ? " [mime=" + mime + "]" : "") +
              " corr_id=" +
              corr_id
          );
        }
        let original = (body.original_text != null ? body.original_text : body.text) || "";
        let text = (body.text || "").trim();
        let corrected = !!body.corrected;
        let corrections = body.corrections || [];
        if (!body.original_text) {
          const corr = applyVocab(text);
          original = corr.original_text;
          text = corr.text;
          corrected = corr.corrected;
          corrections = corr.corrections;
        }
        this.lastOriginal = original;
        this.lastFinal = text;
        this.lastInterim = text;
        this.onPartial(text);
        this._diag({
          event: "stt_ok",
          ms: this.lastSttMs,
          original_text: original,
          text,
          corrected,
          corrections,
          model: body.model,
          captureMode: this.captureMode,
        });
        MicLock.release("local_stt");
        if (text) this.onFinal(text, { ptt, session, original_text: original, corrected, corrections });
        else this.onStatus("Empty transcript");
        if (this.continuousListen && this._shouldRun) {
          clearTimeout(this._restartTimer);
          this._restartTimer = setTimeout(() => this._continuousSlice(), 350);
        }
        return text;
      } catch (e) {
        if (stopEpoch !== this._cancelEpoch || (e && e.name === "AbortError")) {
          MicLock.release("local_stt");
          return "";
        }
        let msg = String(e && e.message ? e.message : e);
        if (/failed to fetch|networkerror|load failed/i.test(msg)) {
          msg =
            "Network error reaching /api/stt (Failed to fetch). " +
            "Confirm Wi-Fi to Station, open the HTTPS companion URL (:7475), hard-refresh. " +
            "Classic recognition still works.";
        }
        this.lastError = msg;
        this.onError(this.lastError);
        this.onStatus("Local STT failed — not offline: " + this.lastError);
        this._diag({
          event: "stt_fail",
          error: msg,
          mime: this._mime,
          bytes: this.lastBytes,
          captureMode: this.captureMode,
        });
        MicLock.release("local_stt");
        if (this.continuousListen && this._shouldRun) {
          clearTimeout(this._restartTimer);
          this._restartTimer = setTimeout(() => this._continuousSlice(), 800);
        }
        return "";
      }
    }

    async _continuousSlice() {
      if (!this.continuousListen || !this._shouldRun) return;
      const ok = await this.startPTT();
      if (!ok) return;
      clearTimeout(this._restartTimer);
      this._restartTimer = setTimeout(() => this.stopPTTAndTranscribe(), 3500);
    }

    setContinuous(on) {
      this.continuousListen = !!on;
      this._shouldRun = !!on;
      clearTimeout(this._restartTimer);
      if (on) this._continuousSlice();
      else this.stopSession();
      this._diag({ event: "continuous_set" });
    }

    stopSession() {
      clearTimeout(this._restartTimer);
      clearTimeout(this._maxTimer);
      this._maxTimer = null;
      this._cancelEpoch += 1;
      try { if (this._abort) this._abort.abort(); } catch {}
      this._abort = null;
      this._shouldRun = false;
      try {
        if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
      } catch {}
      if (this.pcmRecorder) {
        try {
          this.pcmRecorder.running = false;
          this.pcmRecorder.stop();
        } catch {}
        this.pcmRecorder = null;
      }
      this.running = false;
      this._stopLevelMeter();
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      this.recorder = null;
      this.onListening(false);
      MicLock.release("local_stt");
    }

    reset() {
      this.lastError = "";
      this.lastInterim = "";
      this.lastFinal = "";
      this.stopSession();
      if (this.continuousListen) {
        this._shouldRun = true;
        setTimeout(() => this._continuousSlice(), 120);
      }
      this.onStatus("Local STT reset");
      this._diag({ event: "reset" });
    }

    ignoreResultsFor() {
      /* no-op — Local STT is request/response */
    }
    clearIgnore() {}
  }

  /**
   * Independent mic self-test: record → playback → STT.
   */
  async function micSelfTest({ headers, sttUrl, onProgress }) {
    const prog = onProgress || (() => {});
    const report = {
      permission: await queryMicPermission(),
      capture: false,
      bytes: 0,
      playback: false,
      stt: null,
      captureMode: preferPcmWavCapture() ? "pcm_wav" : "mediarecorder",
      error: null,
      ms: {},
    };
    const tAll = performance.now();
    try {
      MicLock.forceRelease();
      if (!MicLock.take("self_test")) throw new Error("mic lock busy");
      prog("Requesting microphone…");
      const t0 = performance.now();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      report.ms.permission_to_stream = Math.round(performance.now() - t0);
      report.capture = true;
      prog("Recording 2 seconds…");
      let blob;
      let uploadMime;
      let name;
      if (preferPcmWavCapture()) {
        const pcm = new PcmWavRecorder();
        await pcm.start(stream);
        await new Promise((r) => setTimeout(r, 2000));
        const result = await pcm.stop();
        blob = result.blob;
        uploadMime = "audio/wav";
        name = "self-test.wav";
        report.captureMode = "pcm_wav";
        report.pcm = { frames: result.frames, peak: result.peak, duration_ms: result.duration_ms };
      } else {
        const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : MediaRecorder.isTypeSupported("audio/mp4")
              ? "audio/mp4"
              : "";
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        const chunks = [];
        rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
        rec.start(100);
        await new Promise((r) => setTimeout(r, 2000));
        blob = await stopMediaRecorderToBlob(rec, chunks, rec.mimeType || mime || "audio/webm");
        uploadMime = rec.mimeType || mime || "audio/webm";
        name = uploadMime.includes("mp4") ? "self-test.m4a" : "self-test.webm";
        report.captureMode = "mediarecorder";
      }
      stream.getTracks().forEach((t) => t.stop());
      report.bytes = blob.size;
      report.ms.record = Math.round(performance.now() - t0);
      prog("Playing back…");
      const url = URL.createObjectURL(blob);
      try {
        const audio = new Audio(url);
        await audio.play();
        await new Promise((resolve) => {
          audio.onended = resolve;
          setTimeout(resolve, 3000);
        });
        report.playback = true;
      } finally {
        URL.revokeObjectURL(url);
      }
      prog("Checking STT health…");
      try {
        const hr = await fetch("/api/stt/health");
        report.health = await hr.json().catch(() => ({ ok: false, status: hr.status }));
      } catch (he) {
        report.health = { ok: false, error: String(he && he.message ? he.message : he) };
      }
      prog("Submitting to Kayock Local STT…");
      const t1 = performance.now();
      const fd = new FormData();
      fd.append("file", new Blob([blob], { type: uploadMime }), name);
      const h = headers ? headers() : {};
      const hdrs = {};
      if (h["X-KPC-Token"]) hdrs["X-KPC-Token"] = h["X-KPC-Token"];
      const res = await fetch((sttUrl || "/api/stt") + "?language=en", {
        method: "POST",
        headers: hdrs,
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      report.ms.stt = Math.round(performance.now() - t1);
      report.stt = { ok: res.ok, status: res.status, body, mime: uploadMime, captureMode: report.captureMode };
      if (!res.ok) {
        const d = body.detail || body.error || "";
        report.error =
          String(d).toLowerCase() === "offline" || body.offline
            ? "STT blocked by network/service worker (got fake offline). Hard-refresh PWA on https://station:7475."
            : d || "STT HTTP " + res.status;
      }
    } catch (e) {
      report.error = String(e && e.message ? e.message : e);
    } finally {
      MicLock.release("self_test");
      report.ms.total = Math.round(performance.now() - tAll);
    }
    return report;
  }

  function newSttCorrId() {
    if (crypto.randomUUID) return "stt_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    return "stt_" + Date.now().toString(16) + Math.random().toString(16).slice(2, 8);
  }

  function swInterceptionStatus() {
    const ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    return {
      controlled: !!ctrl,
      scriptURL: ctrl ? ctrl.scriptURL : null,
      apiPostsBypassed: true, // sw.js v1.1.7+ does not intercept non-GET /api/*
      note: "Non-GET /api/* must bypass SW; if STT fails with fake offline, hard-refresh PWA",
    };
  }

  /**
   * Production-path Local STT probe: real mic → POST /api/stt (no LLM / TTS).
   * Returns a full client+server trace object for the diagnostic overlay.
   */
  async function localSttProbe({ headers, sttUrl, onProgress, build }) {
    const prog = onProgress || (() => {});
    const corr_id = newSttCorrId();
    const usePcm = preferPcmWavCapture();
    const report = {
      corr_id,
      ok: false,
      build: build || {},
      sw: swInterceptionStatus(),
      secure_context: !!window.isSecureContext,
      ua: navigator.userAgent,
      capture: null,
      request: null,
      response: null,
      server_trace: null,
      error: null,
      ms: {},
    };
    const tAll = performance.now();
    try {
      MicLock.forceRelease();
      if (!MicLock.take("stt_probe")) throw new Error("mic lock busy");
      prog("Local STT test — releasing camera, opening mic…");
      const t0 = performance.now();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      report.ms.permission_to_stream = Math.round(performance.now() - t0);
      prog("Speak now — recording 3 seconds…");
      const recStart = performance.now();
      let blob;
      let uploadMime;
      let ext;
      let captureMeta = {};
      if (usePcm) {
        const pcm = new PcmWavRecorder();
        await pcm.start(stream);
        await new Promise((r) => setTimeout(r, 3000));
        const result = await pcm.stop();
        blob = result.blob;
        uploadMime = "audio/wav";
        ext = "wav";
        captureMeta = {
          mode: "pcm_wav",
          frames: result.frames,
          peak: result.peak,
          inputRate: result.inputRate,
          pcm_mode: result.mode,
        };
      } else {
        const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : MediaRecorder.isTypeSupported("audio/mp4")
              ? "audio/mp4"
              : "";
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        const chunks = [];
        rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
        rec.start(100);
        await new Promise((r) => setTimeout(r, 3000));
        blob = await stopMediaRecorderToBlob(rec, chunks, rec.mimeType || mime || "audio/webm");
        uploadMime = rec.mimeType || mime || blob.type || "application/octet-stream";
        ext = uploadMime.includes("mp4") || uploadMime.includes("m4a") || uploadMime.includes("aac")
          ? "m4a"
          : uploadMime.includes("ogg")
            ? "ogg"
            : uploadMime.includes("wav")
              ? "wav"
              : "webm";
        captureMeta = {
          mode: "mediarecorder",
          recorder_mime: rec.mimeType || mime || "",
          chunks: chunks.length,
        };
      }
      stream.getTracks().forEach((t) => t.stop());
      const duration_ms = Math.round(performance.now() - recStart);
      report.capture = {
        mime: uploadMime,
        filename: "local-stt-probe." + ext,
        bytes: blob.size,
        duration_ms,
        ...captureMeta,
      };
      report.ms.record = Math.round(performance.now() - t0);

      const clientMeta = {
        corr_id,
        build: report.build,
        sw: report.sw,
        mime: uploadMime,
        bytes: blob.size,
        duration_ms,
        captureMode: captureMeta.mode,
        secure_context: report.secure_context,
        ua: report.ua.slice(0, 180),
        purpose: "local_stt_probe",
        ...captureMeta,
      };

      try {
        await fetch("/api/stt/client-trace", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(headers && headers()["X-KPC-Token"] ? { "X-KPC-Token": headers()["X-KPC-Token"] } : {}),
          },
          body: JSON.stringify(clientMeta),
        });
      } catch {}

      prog("Submitting to /api/stt (corr " + corr_id + ")…");
      const fd = new FormData();
      fd.append("file", new Blob([blob], { type: uploadMime }), "local-stt-probe." + ext);
      fd.append("trace_client", JSON.stringify(clientMeta));
      const hdrs = { "X-KPC-Stt-Id": corr_id };
      const h = headers ? headers() : {};
      if (h["X-KPC-Token"]) hdrs["X-KPC-Token"] = h["X-KPC-Token"];
      const url = (sttUrl || "/api/stt") + "?language=en";
      report.request = {
        url,
        method: "POST",
        headers: { "X-KPC-Stt-Id": corr_id, "X-KPC-Token": h["X-KPC-Token"] ? "[redacted]" : null },
        multipart_fields: ["file", "trace_client"],
        captureMode: captureMeta.mode,
      };
      const t1 = performance.now();
      const res = await fetch(url, { method: "POST", headers: hdrs, body: fd });
      const rawText = await res.text();
      report.ms.upload = Math.round(performance.now() - t1);
      let body = {};
      try {
        body = JSON.parse(rawText);
      } catch {
        body = { parse_error: true, raw: rawText.slice(0, 500) };
      }
      const detailObj = body && typeof body.detail === "object" ? body.detail : null;
      const detailStr =
        detailObj && detailObj.detail
          ? detailObj.detail
          : typeof body.detail === "string"
            ? body.detail
            : body.error || "";
      report.response = {
        status: res.status,
        ok: res.ok,
        corr_id: body.corr_id || (detailObj && detailObj.corr_id) || corr_id,
        body_preview: rawText.slice(0, 800),
        text: body.text || null,
        original_text: body.original_text || null,
        detail: detailStr || (detailObj ? JSON.stringify(detailObj).slice(0, 400) : null),
        hops: body.hops || (detailObj && detailObj.hops) || (body.trace && body.trace.hops) || [],
      };
      report.ok = res.ok && !!(body.text || "").trim();
      if (!res.ok) {
        report.error = detailStr || "HTTP " + res.status;
      } else if (!(body.text || "").trim()) {
        report.error = "Empty transcript (HTTP 200)";
      }

      try {
        const tr = await fetch("/api/stt/traces/" + encodeURIComponent(corr_id));
        if (tr.ok) report.server_trace = await tr.json();
        else report.server_trace = { status: tr.status, detail: await tr.text() };
      } catch (te) {
        report.server_trace = { error: String(te && te.message ? te.message : te) };
      }
    } catch (e) {
      report.error = String(e && e.message ? e.message : e);
      if (/failed to fetch|networkerror|load failed/i.test(report.error)) {
        report.error =
          "Network/SW failure reaching /api/stt (Failed to fetch). " +
          "Hard-refresh https://station:7475. corr_id=" +
          corr_id;
      }
    } finally {
      MicLock.release("stt_probe");
      report.ms.total = Math.round(performance.now() - tAll);
    }
    return report;
  }

  function formatSttProbeReport(report) {
    if (!report) return "No Local STT probe yet.";
    const lines = [
      "=== LOCAL STT PROBE (no LLM/TTS) ===",
      "corr_id: " + report.corr_id,
      "ok: " + report.ok,
      "error: " + (report.error || "—"),
      "build: " + JSON.stringify(report.build || {}),
      "sw: " + JSON.stringify(report.sw || {}),
      "secure_context: " + report.secure_context,
      "capture: " + JSON.stringify(report.capture || {}),
      "request: " + JSON.stringify(report.request || {}),
      "response.status: " + (report.response && report.response.status),
      "response.detail: " + ((report.response && report.response.detail) || "—"),
      "response.text: " + ((report.response && report.response.text) || "—"),
      "response.hops: " + JSON.stringify((report.response && report.response.hops) || []),
      "server_trace: " + JSON.stringify(report.server_trace || {}).slice(0, 900),
      "ms: " + JSON.stringify(report.ms || {}),
      "ua: " + ((report.ua || "").slice(0, 120)),
    ];
    return lines.join("\n");
  }

  /**
   * Hands-free session (LOOI Ultra): continuous PCM capture with VAD,
   * streaming interim transcription, sentence replies and barge-in.
   * Uses the same 16 kHz mono WAV path and /api/stt endpoint as PTT.
   */
  class HandsFreeSession {
    constructor({
      headers,
      sttUrl,
      language,
      onPartial,
      onFinal,
      onState,
      onLevel,
      isSpeaking,
      onBargeIn,
      vadThreshold,
      bargeThreshold,
      bargeMs,
      bargePrerollMs,
      deviceId,
      onDeviceLost,
      maxUtteranceSec,
      partialIntervalMs,
    }) {
      this.headers = headers || (() => ({}));
      this.sttUrl = sttUrl || "/api/stt";
      this.language = language || "en";
      this.onPartial = onPartial || (() => {});
      this.onFinal = onFinal || (() => {});
      this.onState = onState || (() => {});
      this.onLevel = onLevel || (() => {});
      this.isSpeaking = isSpeaking || (() => false);
      this.onBargeIn = onBargeIn || (() => {});
      this.vadThreshold = vadThreshold != null ? vadThreshold : 0.022;
      // Use a lower bar and pre-roll so short stop words work while TTS plays.
      this.bargeThreshold = bargeThreshold != null ? bargeThreshold : 0.045;
      this.bargeMs = bargeMs != null ? bargeMs : 140;
      this.bargePrerollMs = bargePrerollMs != null ? bargePrerollMs : 420;
      this.deviceId = deviceId || null;
      this.onDeviceLost = onDeviceLost || (() => {});
      this.maxUtteranceSec = maxUtteranceSec != null ? Math.max(5, Math.min(30, maxUtteranceSec)) : 20;
      this.partialIntervalMs = partialIntervalMs != null ? Math.max(500, partialIntervalMs) : 1400;
      this.stream = null;
      this.ctx = null;
      this.node = null;
      this.source = null;
      this.running = false;
      this.inputRate = 48000;
      this.chunks = [];
      this.speaking = false;
      this.speechChunks = [];
      this.speechSamples = 0;
      this.silenceMs = 0;
      this.loudMs = 0;
      this.lastPartialAt = 0;
      this.partialInFlight = false;
      this.finalInFlight = false;
      this.session = 0;
      this._echoCooldownUntil = 0;
      this._speechWasActive = false;
    }

    async start() {
      if (this.running) return true;
      if (this._starting) return false;
      this._starting = true;
      this._startToken = (this._startToken || 0) + 1;
      const myToken = this._startToken;
      try {
        const baseAudio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
        const preferred = this.deviceId
          ? { audio: { ...baseAudio, deviceId: { exact: this.deviceId } }, video: false }
          : { audio: baseAudio, video: false };
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(preferred);
        } catch (e) {
          // Device unplugged/stale id/overconstrained: fall back to the default mic.
          if (!this.deviceId) throw e;
          stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudio, video: false });
          this.deviceId = null;
        }
        // Stop called while permission prompt was pending: release and abort.
        if (myToken !== this._startToken) {
          try { stream.getTracks().forEach((t) => t.stop()); } catch {}
          return false;
        }
        this.stream = stream;
        try {
          for (const t of stream.getTracks ? stream.getTracks() : []) {
            t.onended = () => {
              if (this.running && this.stream === stream) {
                try { this.onDeviceLost(t); } catch {}
              }
            };
          }
        } catch {}
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.inputRate = this.ctx.sampleRate || 48000;
        if (this.ctx.state === "suspended") await this.ctx.resume();
        this.source = this.ctx.createMediaStreamSource(this.stream);
        const bufferSize = 4096;
        const proc = this.ctx.createScriptProcessor(bufferSize, 1, 1);
        proc.onaudioprocess = (ev) => {
          if (!this.running) return;
          const input = ev.inputBuffer.getChannelData(0);
          this._onAudio(input);
        };
        const mute = this.ctx.createGain();
        mute.gain.value = 0;
        this.source.connect(proc);
        proc.connect(mute);
        mute.connect(this.ctx.destination);
        this.node = proc;
        this.running = true;
        this.session += 1;
        this.chunks = [];
        this.speechChunks = [];
        this.speechSamples = 0;
        this.speaking = false;
        this.finalInFlight = false;
        this.partialInFlight = false;
        this.pendingFinal = false;
        this._abort = new AbortController();
        this.loudMs = 0;
        this.lastPartialAt = 0;
        this.silenceMs = 0;
        this._ttsWas = false;
        this._echoCooldownUntil = 0;
        this.onState("listening");
        return true;
      } catch (e) {
        try {
          if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
        } catch {}
        this.stream = null;
        try { if (this.ctx) await this.ctx.close(); } catch {}
        this.ctx = null;
        this.node = null;
        this.source = null;
        this.running = false;
        this.onState("error", String(e && e.message ? e.message : e));
        return false;
      } finally {
        this._starting = false;
      }
    }

    _onAudio(input) {
      const frameMs = (input.length / this.inputRate) * 1000;
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      this.onLevel(Math.min(1, rms * 5));
      const now = performance.now();
      const tts = this.isSpeaking();
      const c = new Float32Array(input.length);
      c.set(input);
      // Keep a rolling pre-roll even while TTS plays, so short words like "stop" are captured whole.
      this.chunks.push(c);
      if (this.chunks.length > 160) this.chunks.shift();
      if (tts) {
        this._ttsWas = true;
        this._ttsEndedAt = 0;
        if (rms >= this.bargeThreshold) {
          this.loudMs += frameMs;
          if (this.loudMs >= this.bargeMs) {
            this.loudMs = 0;
            const preCount = Math.max(1, Math.ceil(this.bargePrerollMs / Math.max(1, frameMs)));
            this.speechChunks = this.chunks.slice(-preCount);
            this.speechSamples = this.speechChunks.reduce((n, a) => n + a.length, 0);
            this.speaking = true;
            this.silenceMs = 0;
            this.lastPartialAt = 0;
            this._speechWasActive = true;
            // TTS stops in onBargeIn(); capture continues without a cooldown gap.
            this._echoCooldownUntil = 0;
            this._ttsWas = false;
            this._ttsEndedAt = 0;
            this.onBargeIn();
          }
        } else {
          this.loudMs = Math.max(0, this.loudMs - frameMs);
        }
        return;
      }
      if (this._ttsWas) {
        if (!this._ttsEndedAt) this._ttsEndedAt = now;
        if (now - this._ttsEndedAt < 260) return;
        this._ttsWas = false;
        this._ttsEndedAt = 0;
      }
      if (now < this._echoCooldownUntil) return;

      if (rms >= this.vadThreshold) {
        this.silenceMs = 0;
        this.speaking = true;
        this.speechChunks.push(c);
        this.speechSamples += c.length;
        // Bound long utterances: cap retained audio, then finish/upload.
        const maxUtteranceSamples = Math.floor(this.inputRate * this.maxUtteranceSec);
        if (this.speechSamples > maxUtteranceSamples) {
          const keep = maxUtteranceSamples;
          while (this.speechSamples > keep && this.speechChunks.length > 1) {
            this.speechSamples -= this.speechChunks.shift().length;
          }
          if (!this.finalInFlight) this._finishUtterance();
        }
        this._speechWasActive = true;
        // Streaming partial at a bounded interval while speech continues.
        if (!this.partialInFlight && now - this.lastPartialAt > this.partialIntervalMs && this.speechSamples > this.inputRate * 0.9) {
          this.lastPartialAt = now;
          this._uploadPartial();
        }
      } else if (this.speaking) {
        this.speechChunks.push(c);
        this.speechSamples += c.length;
        this.silenceMs += frameMs;
        if (this.silenceMs >= 850) {
          this._finishUtterance();
        }
      } else {
        this._ttsWas = false;
      }
    }

    _takeSpeechWav() {
      const chunks = this.speechChunks;
      const seconds = this.speechSamples / this.inputRate;
      this.speechChunks = [];
      this.speechSamples = 0;
      this.speaking = false;
      this.silenceMs = 0;
      this.lastPartialAt = 0;
      if (seconds < 0.35) return null;
      return encodeWavMono16(chunks, this.inputRate, 16000);
    }

    async _uploadPartial() {
      if (this.partialInFlight || !this.speechChunks.length) return;
      this.partialInFlight = true;
      const session = this.session;
      try {
        // Incremental partials upload only a bounded recent window (<=6s),
        // not the repeatedly growing whole utterance prefix.
        const maxSamples = Math.floor(this.inputRate * 6);
        const recent = [];
        let count = 0;
        for (let i = this.speechChunks.length - 1; i >= 0 && count < maxSamples; i--) {
          recent.unshift(this.speechChunks[i]);
          count += this.speechChunks[i].length;
        }
        const blob = encodeWavMono16(recent, this.inputRate, 16000);
        const text = await this._postStt(blob, session);
        if (session === this.session && this.running && text && !this.isSpeaking()) this.onPartial(text);
      } catch (e) {
        /* partials are best effort (including abort) */
      } finally {
        this.partialInFlight = false;
      }
    }

    async _finishUtterance() {
      const session = this.session;
      // Do not clear the audio chunks while the previous final upload is still
      // in flight; keep them and retry the final once the in-flight one ends.
      if (this.finalInFlight) {
        this.pendingFinal = true;
        return;
      }
      const blob = this._takeSpeechWav();
      if (!blob) return;
      this.finalInFlight = true;
      this.onState("transcribing");
      try {
        const text = await this._postStt(blob, session);
        if (session === this.session && this.running) {
          if (text) this.onFinal(text);
          this.onState("listening");
        }
      } catch (e) {
        if (e && e.name === "AbortError") return;
        if (session === this.session && this.running) {
          this.onState("error", String(e && e.message ? e.message : e));
        }
      } finally {
        this.finalInFlight = false;
        if (this.pendingFinal && this.running) {
          this.pendingFinal = false;
          setTimeout(() => { if (this.running) this._finishUtterance(); }, 120);
        }
      }
    }

    async _postStt(blob, session) {
      const fd = new FormData();
      fd.append("file", new Blob([blob], { type: "audio/wav" }), "hands-free.wav");
      const h = this.headers() || {};
      const hdrs = { "X-KPC-Stt-Id": newSttCorrId() };
      if (h["X-KPC-Token"]) hdrs["X-KPC-Token"] = h["X-KPC-Token"];
      const res = await fetch(this.sttUrl + "?language=" + encodeURIComponent(this.language), {
        method: "POST",
        headers: hdrs,
        body: fd,
        signal: this._abort ? this._abort.signal : undefined,
      });
      const raw = await res.text();
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {
        body = {};
      }
      if (!res.ok) {
        const d = body && typeof body.detail === "object" ? body.detail && body.detail.detail : body.detail;
        throw new Error(d || "STT HTTP " + res.status);
      }
      return (body.text || "").trim();
    }

    async stop() {
      this.running = false;
      this.session += 1;
      this._startToken = (this._startToken || 0) + 1;
      try { if (this._abort) this._abort.abort(); } catch {}
      this._abort = null;
      try {
        if (this.node) this.node.disconnect();
      } catch {}
      try {
        if (this.source) this.source.disconnect();
      } catch {}
      if (this.ctx) {
        try {
          await this.ctx.close();
        } catch {}
      }
      this.ctx = null;
      this.node = null;
      this.source = null;
      if (this.stream) {
        this.stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
      this.stream = null;
      this.speechChunks = [];
      this.chunks = [];
      this.speaking = false;
      this.finalInFlight = false;
      this.partialInFlight = false;
      this.pendingFinal = false;
      this.loudMs = 0;
      this.silenceMs = 0;
      this._ttsWas = false;
      this.onLevel(0);
      this.onState("stopped");
    }
  }

  global.KPCVoice = {
    SpeechQueue,
    ClassicRecognizer,
    HandsFreeSession,
    PcmWavRecorder,
    encodeWavMono16,
    WakeGate,
    MicLevelMonitor,
    LocalSttCapture,
    MicLock,
    micSelfTest,
    localSttProbe,
    formatSttProbeReport,
    newSttCorrId,
    swInterceptionStatus,
    preferPcmWavCapture,
    isAppleMobile,
    drawWaveform,
    splitSentences,
    matchVoiceControl,
    WAKE_PATTERNS,
    hasSpeechRecognition,
    queryMicPermission,
  };
})(window);
