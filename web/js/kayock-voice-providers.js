/**
 * Kayock Voice Providers — universal device-native / premium / hybrid TTS (SDK 3.1+)
 *
 * Modes:
 *   device_native  — browser speechSynthesis only
 *   kayock_premium — network Kayock Voice / Onyx (WAV)
 *   hybrid         — native for acks/notifications; Premium for conversation;
 *                    Onyx phrase cache for instant replay of frequent lines
 *
 * Works in iPhone Safari, Android Chrome, Windows/Linux Chromium/Firefox (where APIs exist).
 * Does not modify OS installs — client-side only.
 */
(function (global) {
  "use strict";

  const MODES = Object.freeze({
    DEVICE_NATIVE: "device_native",
    KAYOCK_PREMIUM: "kayock_premium",
    HYBRID: "hybrid",
  });

  const DEFAULT_ACKS = [
    "Okay.",
    "Got it.",
    "One moment.",
    "Ready.",
    "I'm listening.",
    "Sure.",
    "On it.",
  ];

  function normalizeText(t) {
    return (t || "").replace(/\s+/g, " ").trim();
  }

  function isShortCue(text) {
    const t = normalizeText(text);
    if (!t) return false;
    if (t.length <= 28) return true;
    return DEFAULT_ACKS.some((a) => a.toLowerCase() === t.toLowerCase());
  }

  function supportsSpeechSynthesis() {
    return typeof global.speechSynthesis !== "undefined" && typeof global.SpeechSynthesisUtterance !== "undefined";
  }

  /** @returns {Promise<SpeechSynthesisVoice[]>} */
  function listDeviceVoices() {
    return new Promise((resolve) => {
      if (!supportsSpeechSynthesis()) return resolve([]);
      const grab = () => {
        const v = speechSynthesis.getVoices() || [];
        if (v.length) resolve(v.slice());
      };
      grab();
      if ((speechSynthesis.getVoices() || []).length) return;
      const onChange = () => {
        speechSynthesis.removeEventListener("voiceschanged", onChange);
        grab();
        // Firefox/Safari sometimes fire late
        setTimeout(() => resolve(speechSynthesis.getVoices() || []), 250);
      };
      speechSynthesis.addEventListener("voiceschanged", onChange);
      // iOS may never fire if empty — resolve soon
      setTimeout(() => resolve(speechSynthesis.getVoices() || []), 800);
    });
  }

  function pickDefaultNativeVoice(voices, preferLang) {
    const lang = (preferLang || "en").toLowerCase();
    const en = voices.filter((v) => (v.lang || "").toLowerCase().startsWith(lang));
    const pool = en.length ? en : voices;
    // Prefer local/enhanced when flagged
    const local = pool.find((v) => v.localService) || pool.find((v) => /enhanced|premium|neural/i.test(v.name));
    return local || pool[0] || null;
  }

  class PhraseCache {
    constructor({ maxEntries = 48 } = {}) {
      this.maxEntries = maxEntries;
      this._mem = new Map(); // key -> ArrayBuffer
      this.hits = 0;
      this.misses = 0;
      this._db = null;
      this._dbName = "kayock-voice-phrase-cache";
    }

    key(text, voice) {
      return `${voice || "am_onyx"}|${normalizeText(text).toLowerCase()}`;
    }

    async init() {
      if (!global.indexedDB) return;
      try {
        this._db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(this._dbName, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("wav")) db.createObjectStore("wav");
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      } catch {
        this._db = null;
      }
    }

    async get(text, voice) {
      const k = this.key(text, voice);
      if (this._mem.has(k)) {
        this.hits++;
        return this._mem.get(k);
      }
      if (!this._db) {
        this.misses++;
        return null;
      }
      try {
        const buf = await new Promise((resolve, reject) => {
          const tx = this._db.transaction("wav", "readonly");
          const req = tx.objectStore("wav").get(k);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
        if (buf) {
          this._mem.set(k, buf);
          this.hits++;
          return buf;
        }
      } catch {}
      this.misses++;
      return null;
    }

    async put(text, voice, arrayBuffer) {
      const k = this.key(text, voice);
      if (!arrayBuffer) return;
      this._mem.set(k, arrayBuffer);
      while (this._mem.size > this.maxEntries) {
        const first = this._mem.keys().next().value;
        this._mem.delete(first);
      }
      if (!this._db) return;
      try {
        await new Promise((resolve, reject) => {
          const tx = this._db.transaction("wav", "readwrite");
          tx.objectStore("wav").put(arrayBuffer, k);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch {}
    }

    stats() {
      return { entries: this._mem.size, hits: this.hits, misses: this.misses };
    }
  }

  /**
   * Unified speak router for browsers.
   */
  class VoiceProvider {
    /**
     * @param {object} opts
     * @param {() => Record<string,string>} opts.headers
     * @param {string} [opts.speakUrl="/api/speak"]
     * @param {string} [opts.mode]
     * @param {string} [opts.premiumVoice="am_onyx"]
     * @param {string} [opts.nativeVoiceURI]
     * @param {string} [opts.lang="en-US"]
     * @param {(name:string, detail?:object)=>void} [opts.onTiming]
     * @param {(level:number)=>void} [opts.onLevel]
     */
    constructor(opts) {
      this.headers = opts.headers || (() => ({ "Content-Type": "application/json" }));
      this.speakUrl = opts.speakUrl || "/api/speak";
      this.mode = opts.mode || MODES.KAYOCK_PREMIUM;
      this.premiumVoice = opts.premiumVoice || "am_onyx";
      this.nativeVoiceURI = opts.nativeVoiceURI || "";
      this.lang = opts.lang || "en-US";
      this.onTiming = opts.onTiming || (() => {});
      this.onLevel = opts.onLevel || (() => {});
      this.cache = new PhraseCache();
      this.audioCtx = null;
      this._gen = 0;
      this._voices = [];
      this._nativeVoice = null;
      this.ready = this._init();
    }

    async _init() {
      await this.cache.init();
      this._voices = await listDeviceVoices();
      this._nativeVoice = this._resolveNative();
    }

    _resolveNative() {
      if (!this._voices.length) return null;
      if (this.nativeVoiceURI) {
        const hit = this._voices.find((v) => v.voiceURI === this.nativeVoiceURI || v.name === this.nativeVoiceURI);
        if (hit) return hit;
      }
      return pickDefaultNativeVoice(this._voices, this.lang.slice(0, 2));
    }

    setMode(mode) {
      if (Object.values(MODES).includes(mode)) this.mode = mode;
    }

    setPremiumVoice(v) {
      this.premiumVoice = v || "am_onyx";
    }

    setNativeVoiceURI(uri) {
      this.nativeVoiceURI = uri || "";
      this._nativeVoice = this._resolveNative();
    }

    async refreshVoices() {
      this._voices = await listDeviceVoices();
      this._nativeVoice = this._resolveNative();
      return this.describeVoices();
    }

    describeVoices() {
      return this._voices.map((v) => ({
        name: v.name,
        lang: v.lang,
        voiceURI: v.voiceURI,
        localService: !!v.localService,
        default: !!v.default,
      }));
    }

    capabilities() {
      return {
        modes: Object.values(MODES),
        mode: this.mode,
        speechSynthesis: supportsSpeechSynthesis(),
        deviceVoiceCount: this._voices.length,
        premiumVoice: this.premiumVoice,
        nativeVoiceURI: this._nativeVoice ? this._nativeVoice.voiceURI : null,
        cache: this.cache.stats(),
        notes: [
          "iOS Safari: speechSynthesis voices appear after user gesture; quality varies by system language packs.",
          "Android Chrome: often many Google TTS voices; localService may be false for cloud voices.",
          "Windows/Linux: depends on installed browser TTS engines — not modified by Kayock.",
          "Physical-device TTAP must be measured on the target handset/desktop; desktop automation is not a substitute for iPhone.",
        ],
      };
    }

    cancel() {
      this._gen++;
      try {
        if (supportsSpeechSynthesis()) speechSynthesis.cancel();
      } catch {}
      if (this.audioCtx) {
        try {
          this.audioCtx.close();
        } catch {}
        this.audioCtx = null;
      }
      this.onLevel(0);
    }

    /**
     * Preview a device voice (native only).
     */
    async previewNative(text, voiceURI) {
      const prev = this.nativeVoiceURI;
      if (voiceURI) this.setNativeVoiceURI(voiceURI);
      try {
        await this.speakNative(text || "This is a device native voice preview.");
      } finally {
        this.setNativeVoiceURI(prev);
      }
    }

    /**
     * @param {string} text
     * @param {{kind?: 'conversation'|'ack'|'notification'|'cue', forceMode?: string}} [opts]
     */
    async speak(text, opts) {
      await this.ready;
      const t = normalizeText(text);
      if (!t) return { provider: "none" };
      const kind = (opts && opts.kind) || "conversation";
      const mode = (opts && opts.forceMode) || this.mode;
      const useNative =
        mode === MODES.DEVICE_NATIVE ||
        (mode === MODES.HYBRID && (kind === "ack" || kind === "notification" || kind === "cue" || isShortCue(t)));

      if (useNative && supportsSpeechSynthesis()) {
        try {
          return await this.speakNative(t);
        } catch (e) {
          if (mode === MODES.DEVICE_NATIVE) throw e;
          // hybrid fallback to premium
        }
      }
      return await this.speakPremium(t);
    }

    async speakNative(text) {
      const gen = ++this._gen;
      const t0 = performance.now();
      this.onTiming("tts_request", { provider: "device_native", text });
      return new Promise((resolve, reject) => {
        if (!supportsSpeechSynthesis()) return reject(new Error("speechSynthesis unavailable"));
        const u = new SpeechSynthesisUtterance(text);
        u.lang = this.lang;
        if (this._nativeVoice) u.voice = this._nativeVoice;
        let audible = false;
        u.onstart = () => {
          if (gen !== this._gen) return;
          audible = true;
          this.onTiming("first_audible", {
            provider: "device_native",
            ttap_ms: Math.round(performance.now() - t0),
          });
          this.onTiming("tts_audio_ready", { provider: "device_native", ms: 0 });
        };
        u.onend = () => {
          if (gen !== this._gen) return resolve({ provider: "device_native", ttap_ms: audible ? Math.round(performance.now() - t0) : null });
          resolve({ provider: "device_native" });
        };
        u.onerror = (ev) => {
          if (gen !== this._gen) return resolve({ provider: "device_native", error: true });
          reject(new Error((ev && ev.error) || "native TTS error"));
        };
        try {
          speechSynthesis.cancel();
        } catch {}
        speechSynthesis.speak(u);
        // Some browsers never fire onstart for tiny utterances — mark TTAP shortly after speak()
        setTimeout(() => {
          if (gen !== this._gen || audible) return;
          if (speechSynthesis.speaking || speechSynthesis.pending) {
            audible = true;
            this.onTiming("first_audible", {
              provider: "device_native",
              ttap_ms: Math.round(performance.now() - t0),
              approx: true,
            });
          }
        }, 40);
      });
    }

    async speakPremium(text) {
      const gen = this._gen;
      const t0 = performance.now();
      this.onTiming("tts_request", { provider: "kayock_premium", text });
      let buf = await this.cache.get(text, this.premiumVoice);
      let fromCache = !!buf;
      if (!buf) {
        const res = await fetch(this.speakUrl, {
          method: "POST",
          headers: this.headers(),
          body: JSON.stringify({ text, voice: this.premiumVoice }),
        });
        if (!res.ok) throw new Error("TTS " + res.status);
        buf = await res.arrayBuffer();
        await this.cache.put(text, this.premiumVoice, buf);
      }
      this.onTiming("tts_audio_ready", {
        provider: "kayock_premium",
        bytes: buf.byteLength,
        cache: fromCache,
        ms: Math.round(performance.now() - t0),
      });
      if (gen !== this._gen) return { provider: "kayock_premium", cancelled: true };
      await this._playWav(buf, gen, t0, fromCache);
      return { provider: "kayock_premium", cache: fromCache };
    }

    async _playWav(arrayBuffer, gen, t0, fromCache) {
      if (!this.audioCtx) {
        this.audioCtx = new (global.AudioContext || global.webkitAudioContext)();
      }
      if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
      const audioBuf = await this.audioCtx.decodeAudioData(arrayBuffer.slice(0));
      if (gen !== this._gen) return;
      await new Promise((resolve) => {
        const src = this.audioCtx.createBufferSource();
        const analyser = this.audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.buffer = audioBuf;
        src.connect(analyser);
        analyser.connect(this.audioCtx.destination);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let ended = false;
        src.onended = () => {
          ended = true;
          resolve();
        };
        src.start();
        this.onTiming("first_audible", {
          provider: "kayock_premium",
          ttap_ms: Math.round(performance.now() - t0),
          cache: !!fromCache,
        });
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

    /** Prefetch common Onyx phrases into cache (network). */
    async warmPremiumPhrases(phrases) {
      await this.ready;
      const list = phrases && phrases.length ? phrases : DEFAULT_ACKS;
      const out = [];
      for (const p of list) {
        try {
          const existing = await this.cache.get(p, this.premiumVoice);
          if (existing) {
            out.push({ text: p, cached: true });
            continue;
          }
          const res = await fetch(this.speakUrl, {
            method: "POST",
            headers: this.headers(),
            body: JSON.stringify({ text: p, voice: this.premiumVoice }),
          });
          if (!res.ok) throw new Error(String(res.status));
          const buf = await res.arrayBuffer();
          await this.cache.put(p, this.premiumVoice, buf);
          out.push({ text: p, cached: false, bytes: buf.byteLength });
        } catch (e) {
          out.push({ text: p, error: String(e) });
        }
      }
      return out;
    }
  }

  /**
   * Browser TTAP micro-benchmark (must run after a user gesture on mobile).
   */
  async function benchmarkTtaps(provider, { nativeText, premiumText } = {}) {
    await provider.ready;
    const results = [];
    const nText = nativeText || "Okay.";
    const pText = premiumText || "Okay.";

    if (supportsSpeechSynthesis()) {
      const t0 = performance.now();
      let ttap = null;
      const prev = provider.onTiming;
      provider.onTiming = (name, d) => {
        if (name === "first_audible" && d && d.provider === "device_native" && ttap == null) {
          ttap = d.ttap_ms != null ? d.ttap_ms : Math.round(performance.now() - t0);
        }
        prev(name, d);
      };
      try {
        await provider.speakNative(nText);
        results.push({
          path: "device_native",
          ttap_ms: ttap,
          note: "Measured in this browser session",
        });
      } catch (e) {
        results.push({ path: "device_native", error: String(e) });
      }
      provider.onTiming = prev;
    } else {
      results.push({ path: "device_native", error: "speechSynthesis unavailable" });
    }

    {
      const t0 = performance.now();
      let ttap = null;
      const prev = provider.onTiming;
      provider.onTiming = (name, d) => {
        if (name === "first_audible" && d && d.provider === "kayock_premium" && ttap == null) {
          ttap = d.ttap_ms != null ? d.ttap_ms : Math.round(performance.now() - t0);
        }
        prev(name, d);
      };
      try {
        // bypass cache for cold premium
        const k = provider.cache.key(pText, provider.premiumVoice);
        provider.cache._mem.delete(k);
        await provider.speakPremium(pText);
        results.push({
          path: "kayock_premium_coldish",
          ttap_ms: ttap,
          note: "Network Onyx to audible (cache cleared for this phrase)",
        });
        // warm cache
        ttap = null;
        const t1 = performance.now();
        await provider.speakPremium(pText);
        results.push({
          path: "kayock_premium_cached",
          ttap_ms: ttap != null ? ttap : Math.round(performance.now() - t1),
          note: "Cached Onyx WAV decode→play",
        });
      } catch (e) {
        results.push({ path: "kayock_premium", error: String(e) });
      }
      provider.onTiming = prev;
    }

    return {
      ua: navigator.userAgent,
      platform: navigator.platform,
      at: new Date().toISOString(),
      results,
      capabilities: provider.capabilities(),
    };
  }

  global.KayockVoiceProviders = {
    MODES,
    DEFAULT_ACKS,
    supportsSpeechSynthesis,
    listDeviceVoices,
    PhraseCache,
    VoiceProvider,
    benchmarkTtaps,
    isShortCue,
    version: "3.1.1-providers",
  };
})(typeof window !== "undefined" ? window : globalThis);
