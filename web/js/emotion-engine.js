/**
 * Pocket Companion 2.1 — unified emotional / attention state engine.
 * Deterministic, local-only state model: curiosity, energy, arousal, mood,
 * attention and gaze with decay. It maps state to procedural face expressions
 * without blocking audio/network work. No camera data is stored or sent.
 */
(function (global) {
  const EXPRESSIVENESS = {
    off: { intensity: 0, idleRate: 0, decay: 0.5, misch: 0 },
    subtle: { intensity: 0.55, idleRate: 0.5, decay: 0.35, misch: 0.25 },
    normal: { intensity: 1, idleRate: 1, decay: 0.28, misch: 0.5 },
    lively: { intensity: 1.3, idleRate: 1.5, decay: 0.36, misch: 0.8 },
  };
  const EVENTS = {
    greeting: { mood: 0.35, arousal: 0.25, energy: 0.15, curiosity: 0.2, reaction: "returning_to_view", emotion: "greeting" },
    chat_user: { mood: 0.05, arousal: 0.18, energy: 0.1, curiosity: 0.25, reaction: "listening", emotion: "listening" },
    chat_reply: { mood: 0.12, arousal: 0.2, energy: 0.08, curiosity: 0.12, reaction: "speaking", emotion: "speaking" },
    success: { mood: 0.4, arousal: 0.35, energy: 0.2, curiosity: 0.05, reaction: "celebrate", emotion: "excitement" },
    game_win: { mood: 0.5, arousal: 0.45, energy: 0.25, curiosity: 0.05, reaction: "celebrate", emotion: "excitement" },
    game_lose: { mood: -0.2, arousal: 0.15, energy: -0.1, curiosity: 0.05, reaction: "disappointed", emotion: "sadness" },
    error: { mood: -0.25, arousal: 0.22, energy: -0.08, curiosity: 0.12, reaction: "confusion", emotion: "confusion" },
    repair: { mood: 0.18, arousal: 0.12, energy: 0.05, curiosity: 0.2, reaction: "success", emotion: "happiness" },
    confusion: { mood: -0.05, arousal: 0.15, energy: 0.02, curiosity: 0.4, reaction: "confusion", emotion: "confusion" },
    interruption: { mood: -0.08, arousal: 0.3, energy: 0.1, curiosity: 0.1, reaction: "interruption", emotion: "neutral" },
    tone_playful: { mood: 0.22, arousal: 0.18, energy: 0.12, curiosity: 0.15, reaction: "playful_idle", emotion: "happiness" },
    tone_uncertain: { mood: -0.05, arousal: 0.05, energy: -0.04, curiosity: 0.3, reaction: "confusion", emotion: "confusion" },
    tone_concise: { mood: 0.02, arousal: 0.04, energy: -0.02, curiosity: 0.05, reaction: "ok_focus", emotion: "listening" },
    wake: { mood: 0.15, arousal: 0.3, energy: 0.3, curiosity: 0.35, reaction: "returning_to_view", emotion: "wake" },
    pause: { mood: 0, arousal: -0.1, energy: -0.05, curiosity: 0.05, reaction: "pause_speech", emotion: "neutral" },
    camera_on: { mood: 0.05, arousal: 0.08, energy: 0.03, curiosity: 0.4, reaction: "ok_focus", emotion: "curiosity" },
    screen_share: { mood: 0.03, arousal: 0.08, energy: 0.03, curiosity: 0.35, reaction: "ok_focus", emotion: "curiosity" },
    memory_saved: { mood: 0.18, arousal: 0.12, energy: 0.05, curiosity: 0.1, reaction: "success", emotion: "happiness" },
    silence: { mood: -0.02, arousal: -0.05, energy: -0.03, curiosity: 0.04, reaction: "silence", emotion: "neutral" },
  };
  const CONTEXT_REACTIONS = ["listening", "thinking", "speaking", "confusion", "success", "celebrate", "playful_idle"];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = (v) => Math.round(v * 1000) / 1000;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class EmotionEngine {
    constructor(opts = {}) {
      this.preset = EXPRESSIVENESS[opts.expressiveness] ? opts.expressiveness : "normal";
      this.expressiveness = this.preset;
      this.mischievous = !!opts.mischievous;
      this.reducedMotion = !!opts.reducedMotion;
      this.deviceId = opts.deviceId || "";
      this.seed = Number.isFinite(opts.seed) ? opts.seed : 2011;
      this.rng = mulberry32(this.seed);
      this.curiosity = 0.45;
      this.energy = 0.55;
      this.arousal = 0.2;
      this.mood = 0.1;
      this.attention = { target: "user", x: 0, y: 0 };
      this.gaze = { x: 0, y: 0 };
      this.hostState = "idle";
      this.reaction = null;
      this.reactionT = 0;
      this.emotion = "neutral";
      this.idleT = 2.5 + this.rng() * 3;
      this._raf = 0;
      this._last = 0;
      this._face = null;
      this._expressions = null;
      this._running = false;
      this._lastEvent = "";
      this._history = [];
    }

    configure(opts = {}) {
      if (opts.expressiveness && EXPRESSIVENESS[opts.expressiveness]) {
        this.preset = opts.expressiveness;
        this.expressiveness = opts.expressiveness;
      }
      if (typeof opts.mischievous === "boolean") this.mischievous = opts.mischievous;
      if (typeof opts.reducedMotion === "boolean") this.reducedMotion = opts.reducedMotion;
      if (opts.deviceId) this.deviceId = opts.deviceId;
      return this.snapshot();
    }

    setState(state) {
      const next = ["idle", "listening", "thinking", "speaking", "sleep", "greeting", "wake"].includes(state) ? state : "idle";
      const changed = next !== this.hostState;
      this.hostState = next;
      if (changed) {
        if (next === "listening") this._bump({ curiosity: 0.25, arousal: 0.12, energy: 0.08 });
        else if (next === "thinking") this._bump({ curiosity: 0.2, arousal: 0.08, energy: 0.03 });
        else if (next === "speaking") this._bump({ arousal: 0.15, mood: 0.06 });
        else if (next === "sleep") this._bump({ energy: -0.25, arousal: -0.2, curiosity: -0.2 });
        else if (next === "greeting" || next === "wake") this.event(next);
        this._syncEmotion();
      }
      return this.snapshot();
    }

    _bump(delta) {
      const k = (EXPRESSIVENESS[this.preset] || EXPRESSIVENESS.normal).intensity;
      if (delta.curiosity) this.curiosity = clamp(this.curiosity + delta.curiosity * k, 0, 1);
      if (delta.energy) this.energy = clamp(this.energy + delta.energy * k, 0, 1);
      if (delta.arousal) this.arousal = clamp(this.arousal + delta.arousal * k, 0, 1);
      if (delta.mood) this.mood = clamp(this.mood + delta.mood * k, -1, 1);
    }

    event(name) {
      const def = EVENTS[name];
      if (!def) return this.snapshot();
      const cfg = EXPRESSIVENESS[this.preset] || EXPRESSIVENESS.normal;
      this._lastEvent = name;
      this._bump(def);
      if (cfg.intensity > 0 && def.reaction) {
        // Mischievous streak makes playful/celebration moments a little livelier.
        if (this.mischievous && (name === "game_win" || name === "tone_playful" || name === "success")) {
          this._bump({ mood: 0.1, arousal: 0.08 });
        }
        this.reaction = def.reaction;
        this.reactionT = 1.6 + this.rng() * 0.8;
        this._history.unshift({ event: name, at: round((this._now = (this._now || 0) + 1)) });
        this._history = this._history.slice(0, 20);
        if (this._expressions && typeof this._expressions.trigger === "function") {
          try { this._expressions.trigger(def.reaction); } catch {}
        }
      }
      this._syncEmotion(def.emotion);
      this.apply();
      return this.snapshot();
    }

    observeUserText(text) {
      const low = String(text || "").toLowerCase();
      if (!low) return this.snapshot();
      if (/[!]|haha|lol|play|game|fun|joke|yay|awesome|cool/.test(low)) return this.event("tone_playful");
      if (/\b(not sure|unsure|maybe|i think|confused|what\?|hmm)\b/.test(low)) return this.event("tone_uncertain");
      if (low.length < 28) return this.event("tone_concise");
      return this.event("chat_user");
    }

    setAttention(target, x, y) {
      const ok = ["user", "camera", "screen", "idle", "away"].includes(target) ? target : "user";
      this.attention.target = ok;
      if (Number.isFinite(x)) this.attention.x = clamp(x, -1, 1);
      if (Number.isFinite(y)) this.attention.y = clamp(y, -1, 1);
      return this.snapshot();
    }

    setAudioLevel(level) {
      const v = clamp(Number(level) || 0, 0, 1);
      if (v > 0.05) this._bump({ arousal: 0.01 + v * 0.02, energy: 0.01 });
      this.audioLevel = v;
      return this.snapshot();
    }

    tick(dt) {
      const step = clamp(Number(dt) || 0, 0, 1);
      const cfg = EXPRESSIVENESS[this.preset] || EXPRESSIVENESS.normal;
      const decay = cfg.decay * (this.reducedMotion ? 0.7 : 1);
      const baseline = this.hostState === "sleep" ? { curiosity: 0.1, energy: 0.15, arousal: 0.05, mood: 0 } : { curiosity: 0.42, energy: 0.55, arousal: 0.2, mood: 0.1 };
      for (const key of ["curiosity", "energy", "arousal", "mood"]) {
        this[key] += (baseline[key] - this[key]) * Math.min(1, decay * step);
      }
      if (this.hostState === "speaking" || this.hostState === "listening") this.energy = Math.min(1, this.energy + step * 0.05);
      if (this.reactionT > 0) {
        this.reactionT = Math.max(0, this.reactionT - step);
        if (this.reactionT === 0) this.reaction = null;
      }
      // Restrained idle drift and gaze toward the current attention target.
      const k = cfg.intensity;
      if (this.hostState === "idle" && !this.reducedMotion && k > 0) {
        this.idleT -= step * cfg.idleRate;
        if (this.idleT <= 0) {
          this.idleT = 4 + this.rng() * 7;
          if (this.reactionT <= 0 && this._expressions) {
            const pick = ["playful_idle", "idle_tilt", "idle_peek", "idle_blink", "idle_daydream"][Math.floor(this.rng() * 5)];
            try { this._expressions.trigger(pick); } catch {}
          }
          this.curiosity = clamp(this.curiosity + (this.rng() - 0.4) * 0.08, 0, 1);
        }
      }
      const targetX = this.attention.target === "away" ? (this.rng() - 0.5) * 0.25 : this.attention.x;
      const targetY = this.attention.target === "away" ? -0.15 : this.attention.y;
      const driftK = clamp(step * (this.reducedMotion ? 1.2 : 3.2), 0, 1);
      this.gaze.x += (targetX - this.gaze.x) * driftK;
      this.gaze.y += (targetY - this.gaze.y) * driftK;
      if (this.hostState === "thinking" && !this.reducedMotion) {
        this.gaze.x += Math.sin((this.gaze.x + step) * 2.2) * step * 0.05 * k;
        this.gaze.y += Math.cos(step * 1.6) * step * 0.03 * k;
      }
      this._syncEmotion();
      return this.snapshot();
    }

    _syncEmotion(preferred) {
      if (preferred) {
        this.emotion = preferred;
        return;
      }
      if (this.hostState === "sleep") this.emotion = "sleep";
      else if (this.hostState === "thinking") this.emotion = "thinking";
      else if (this.hostState === "speaking") this.emotion = this.mood > 0.3 ? "speaking" : "neutral";
      else if (this.hostState === "listening") this.emotion = "listening";
      else if (this.arousal > 0.65 && this.mood > 0.35) this.emotion = "excitement";
      else if (this.mood > 0.45) this.emotion = "happiness";
      else if (this.mood < -0.35) this.emotion = "sadness";
      else if (this.curiosity > 0.7) this.emotion = "curiosity";
      else if (this.energy < 0.25) this.emotion = "boredom";
      else this.emotion = "neutral";
    }

    attach(face, expressions) {
      this._face = face || null;
      this._expressions = expressions || null;
      this.apply();
      return this;
    }

    apply() {
      const face = this._face;
      if (!face) return;
      try {
        if (typeof face.setEmotion === "function") face.setEmotion(this.emotion);
        if (typeof face.setGaze === "function") face.setGaze(this.gaze.x, this.gaze.y);
        if (typeof face.setCustomization === "function") {
          face.setCustomization({ mischievous: this.mischievous });
        }
      } catch {}
    }

    start(face, expressions) {
      this.attach(face, expressions);
      if (this._running) return this;
      this._running = true;
      const loop = (ts) => {
        if (!this._running) return;
        const dt = this._last ? Math.min(0.1, (ts - this._last) / 1000) : 0.016;
        this._last = ts;
        if (!global.document || !global.document.hidden) {
          this.tick(dt);
          if (this._face && typeof this._face.setState === "function") this.apply();
        }
        if (typeof global.requestAnimationFrame === "function") this._raf = global.requestAnimationFrame(loop);
      };
      if (typeof global.requestAnimationFrame === "function") this._raf = global.requestAnimationFrame(loop);
      return this;
    }

    stop() {
      this._running = false;
      if (this._raf && typeof global.cancelAnimationFrame === "function") global.cancelAnimationFrame(this._raf);
      this._raf = 0;
    }

    snapshot() {
      return {
        preset: this.preset,
        expressiveness: this.expressiveness,
        mischievous: this.mischievous,
        reducedMotion: this.reducedMotion,
        curiosity: round(this.curiosity),
        energy: round(this.energy),
        arousal: round(this.arousal),
        mood: round(this.mood),
        attention: { ...this.attention },
        gaze: { x: round(this.gaze.x), y: round(this.gaze.y) },
        hostState: this.hostState,
        emotion: this.emotion,
        reaction: this.reaction,
        reactionT: round(this.reactionT),
        lastEvent: this._lastEvent,
        history: this._history.slice(0, 6),
      };
    }
  }

  const api = {
    EXPRESSIVENESS,
    EVENTS,
    CONTEXT_REACTIONS,
    EmotionEngine,
    listEvents: () => Object.keys(EVENTS),
    listReactions: () => [
      { id: "listening", label: "Listening", emotion: "listening" },
      { id: "thinking", label: "Thinking", emotion: "thinking" },
      { id: "speaking", label: "Speaking", emotion: "speaking" },
      { id: "celebrate", label: "Celebrate", emotion: "excitement" },
      { id: "confusion", label: "Uncertainty / repair", emotion: "confusion" },
      { id: "playful_idle", label: "Playful idle", emotion: "happiness" },
    ],
    preview: (eventName, opts = {}) => {
      const eng = new EmotionEngine(opts);
      if (eventName) eng.event(eventName);
      return eng.snapshot();
    },
  };
  global.KPCEmotion = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
