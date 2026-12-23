/*
 * Pocket procedural expression engine (Eyes Only and future faces).
 *
 * Design ideas for channel blending, smooth hold/rise/fall envelopes and
 * expressive reaction pacing are adapted from Orbit's Expressions.kt:
 * https://github.com/dinosaurmike/Orbit (MIT License, Copyright (c) 2026
 * Mike Warren (dinosaurmike) and Orbit contributors). See
 * docs/THIRD_PARTY_NOTICES.md. This implementation is original for Pocket and
 * shares no character artwork or proprietary LOOI assets.
 */
(function (global) {
  "use strict";

  const PRESETS = Object.freeze({
    off: { id: "off", label: "Off", intensity: 0, idleRate: 0 },
    subtle: { id: "subtle", label: "Subtle", intensity: 0.45, idleRate: 0.55 },
    normal: { id: "normal", label: "Normal", intensity: 0.82, idleRate: 1 },
    lively: { id: "lively", label: "Lively", intensity: 1.15, idleRate: 1.75 },
  });
  const PRESET_ORDER = ["off", "subtle", "normal", "lively"];

  // Channels combined by this engine. Renderer-safe numeric values only.
  const NEUTRAL = Object.freeze({
    eyeOpen: 1,
    eyeShape: 0,
    gazeX: 0,
    gazeY: 0,
    blinkRate: 1,
    breathAmp: 1,
    breathRate: 1,
    brightness: 1,
    asymmetry: 0,
    tilt: 0,
    squash: 0,
    stretch: 0,
    wink: 0,
    timing: 1,
  });
  const CHANNELS = Object.keys(NEUTRAL);
  const LIMITS = {
    eyeOpen: [0.2, 1.45],
    eyeShape: [-0.55, 0.55],
    gazeX: [-0.7, 0.7],
    gazeY: [-0.7, 0.7],
    blinkRate: [0.45, 2.4],
    breathAmp: [0.35, 1.9],
    breathRate: [0.45, 2],
    brightness: [0.5, 1.4],
    asymmetry: [-0.65, 0.65],
    tilt: [-0.42, 0.42],
    squash: [-0.25, 0.5],
    stretch: [-0.25, 0.5],
    wink: [0, 1],
    timing: [0.6, 1.6],
  };

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }
  function smooth(t) {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  }

  const REACTION_LIST = [];
  const REACTIONS = {};

  /**
   * Define a reaction. Channels are additive deltas on top of the contextual
   * baseline. Oscillators add procedurally timed motion (no GIF loops).
   */
  function reaction(id, def) {
    const entry = Object.assign(
      {
        id,
        label: id,
        group: "context",
        blurb: "",
        duration: 1400,
        priority: 3,
        riseMs: 180,
        fallMs: 320,
        channels: {},
        oscillators: [],
        waveform: null,
        context: null,
        gesture: null,
      },
      def
    );
    REACTIONS[id] = entry;
    REACTION_LIST.push(entry);
    return entry;
  }

  // Gesture reactions (Orbit-inspired gesture vocabulary, Pocket character).
  reaction("wave_back", {
    label: "Wave back",
    group: "gesture",
    gesture: "wave",
    blurb: "Friendly side-to-side sway with a bright gaze.",
    duration: 1500,
    priority: 5,
    channels: { tilt: 0.08, eyeOpen: 0.08, brightness: 0.08, gazeX: 0.1 },
    oscillators: [
      { channel: "tilt", amp: 0.22, freq: 2.4, phase: 0 },
      { channel: "eyeShape", amp: 0.1, freq: 4.8, phase: 0.4 },
      { channel: "brightness", amp: 0.05, freq: 4.8, phase: 1.1 },
    ],
  });
  reaction("celebrate", {
    label: "Celebrate",
    group: "gesture",
    gesture: "thumbs_up",
    blurb: "Bouncy squash and stretch with proud sparkle.",
    duration: 1800,
    priority: 5,
    channels: { eyeOpen: 0.16, eyeShape: 0.2, brightness: 0.16, stretch: 0.18, tilt: 0.04 },
    oscillators: [
      { channel: "squash", amp: 0.44, freq: 4, phase: 0 },
      { channel: "tilt", amp: 0.1, freq: 2.5, phase: 0.6 },
      { channel: "gazeY", amp: 0.08, freq: 4, phase: 0.2 },
    ],
  });
  reaction("disappointed", {
    label: "Disappointed",
    group: "gesture",
    gesture: "thumbs_down",
    blurb: "Drooping lids, lower gaze and a soft dim.",
    duration: 1700,
    priority: 5,
    channels: {
      eyeOpen: -0.35,
      eyeShape: -0.15,
      gazeY: 0.35,
      tilt: -0.1,
      brightness: -0.15,
      squash: 0.12,
      asymmetry: 0.08,
    },
    oscillators: [{ channel: "tilt", amp: 0.03, freq: 1.2, phase: 0 }],
  });
  reaction("wink", {
    label: "Wink",
    group: "gesture",
    gesture: "victory",
    blurb: "A clear playful wink — one eye closes, the other stays open.",
    duration: 1500,
    riseMs: 150,
    fallMs: 430,
    priority: 5,
    channels: { wink: 1, winkSide: 1, tilt: 0.14, brightness: 0.1, eyeShape: 0.08, asymmetry: 0.18, eyeOpen: -0.06 },
    oscillators: [{ channel: "tilt", amp: 0.055, freq: 3.2, phase: 0 }],
  });
  reaction("delighted_greeting", {
    label: "Delighted greeting",
    group: "greeting",
    blurb: "Sparkling bright eyes with a happy little bounce.",
    duration: 2400,
    priority: 6,
    riseMs: 130,
    fallMs: 520,
    channels: { eyeOpen: 0.18, eyeShape: 0.22, brightness: 0.18, stretch: 0.14, tilt: 0.06, gazeY: -0.08 },
    oscillators: [
      { channel: "squash", amp: 0.24, freq: 4.2, phase: 0 },
      { channel: "brightness", amp: 0.08, freq: 4.2, phase: 0.4 },
      { channel: "eyeOpen", amp: 0.08, freq: 4.2, phase: 0.2 },
      { channel: "tilt", amp: 0.05, freq: 2.1, phase: 0.6 },
    ],
  });
  reaction("pause_speech", {
    label: "Pause speech",
    group: "gesture",
    gesture: "raised_finger",
    blurb: "Attentive shush: narrowed, focused eyes.",
    duration: 1200,
    priority: 5,
    channels: { eyeOpen: -0.2, eyeShape: -0.18, gazeY: 0.08, tilt: 0.04, brightness: -0.05 },
  });
  reaction("ok_focus", {
    label: "Snapshot focus",
    group: "gesture",
    gesture: "ok",
    blurb: "Bright, steady focus for an armed snapshot.",
    duration: 1300,
    priority: 5,
    channels: { eyeOpen: 0.1, eyeShape: 0.25, brightness: 0.12, stretch: 0.08 },
  });

  // Context reactions requested for Eyes Only.
  reaction("listening", {
    label: "Listening",
    group: "context",
    context: "listening",
    blurb: "Perked eyes and a small attentive tilt.",
    duration: 1400,
    priority: 3,
    channels: { eyeOpen: 0.08, brightness: 0.08, tilt: 0.04, asymmetry: 0.04 },
    oscillators: [
      { channel: "tilt", amp: 0.04, freq: 1.6, phase: 0 },
      { channel: "brightness", amp: 0.02, freq: 1.2, phase: 0.7 },
    ],
  });
  reaction("thinking", {
    label: "Thinking",
    group: "context",
    context: "thinking",
    blurb: "Upward side glance with a narrowing shape.",
    duration: 1500,
    priority: 3,
    channels: { gazeX: 0.35, gazeY: -0.35, eyeShape: -0.12, eyeOpen: -0.08, tilt: -0.16, asymmetry: 0.12 },
    oscillators: [{ channel: "gazeX", amp: 0.1, freq: 0.9, phase: 0 }],
  });
  reaction("speaking", {
    label: "Speaking",
    group: "context",
    context: "speaking",
    blurb: "Light rhythmic emphasis timed to speech.",
    duration: 1400,
    priority: 3,
    channels: { eyeOpen: 0.05, brightness: 0.05, tilt: 0.03 },
    oscillators: [
      { channel: "eyeOpen", amp: 0.06, freq: 3.2, phase: 0 },
      { channel: "brightness", amp: 0.05, freq: 4.1, phase: 0.3 },
      { channel: "squash", amp: 0.06, freq: 3.2, phase: 0.8 },
    ],
  });
  reaction("confusion", {
    label: "Confusion",
    group: "context",
    context: "confusion",
    blurb: "Head tilt, uneven eyes and a curious squint.",
    duration: 1500,
    priority: 4,
    channels: { tilt: 0.24, asymmetry: 0.28, eyeShape: -0.1, eyeOpen: -0.08, gazeX: -0.15, gazeY: -0.1, brightness: -0.04 },
    oscillators: [{ channel: "tilt", amp: 0.09, freq: 1.7, phase: 0.2 }],
  });
  reaction("success", {
    label: "Success",
    group: "context",
    context: "success",
    blurb: "A bright little bounce of satisfaction.",
    duration: 1700,
    priority: 4,
    channels: { eyeOpen: 0.16, eyeShape: 0.2, brightness: 0.16, stretch: 0.14, tilt: 0.03 },
    oscillators: [
      { channel: "squash", amp: 0.26, freq: 4.6, phase: 0 },
      { channel: "tilt", amp: 0.07, freq: 2.3, phase: 0.5 },
    ],
  });
  reaction("interruption", {
    label: "Interruption",
    group: "context",
    context: "interruption",
    blurb: "Quick wide-eyed startle and shake-off.",
    duration: 900,
    priority: 6,
    riseMs: 90,
    fallMs: 260,
    channels: { eyeOpen: 0.28, eyeShape: 0.25, brightness: 0.12, stretch: 0.08 },
    oscillators: [
      { channel: "tilt", amp: 0.14, freq: 9, phase: 0 },
      { channel: "gazeX", amp: 0.12, freq: 7, phase: 0.2 },
    ],
  });
  reaction("silence", {
    label: "Silence",
    group: "context",
    context: "silence",
    blurb: "Softened glow, slow blinks and quiet breathing.",
    duration: 2200,
    priority: 2,
    riseMs: 420,
    fallMs: 650,
    channels: { eyeOpen: -0.14, eyeShape: -0.08, brightness: -0.12, blinkRate: -0.35, breathRate: -0.25, gazeY: 0.12, tilt: 0.06 },
    oscillators: [{ channel: "tilt", amp: 0.03, freq: 0.5, phase: 0 }],
  });
  reaction("returning_to_view", {
    label: "Returning to view",
    group: "context",
    context: "returning_to_view",
    blurb: "A warm re-acknowledging glance when someone returns.",
    duration: 1500,
    priority: 4,
    channels: { eyeOpen: 0.1, brightness: 0.14, tilt: -0.06, eyeShape: 0.08 },
    oscillators: [{ channel: "tilt", amp: 0.08, freq: 2.2, phase: 0 }],
  });
  reaction("game_focus", {
    label: "Game focus",
    group: "context",
    context: "games",
    blurb: "Narrowed, tracking eyes for pocket arcade play.",
    duration: 1300,
    priority: 3,
    channels: { eyeOpen: 0.04, eyeShape: -0.16, tilt: 0.04, brightness: 0.04, gazeX: 0.08 },
    oscillators: [
      { channel: "gazeX", amp: 0.08, freq: 1.8, phase: 0 },
      { channel: "eyeOpen", amp: 0.03, freq: 2.4, phase: 0.4 },
    ],
  });

  // Playful idle micro-behaviours, selected by a varied weighted scheduler.
  reaction("playful_idle", {
    label: "Playful idle",
    group: "idle",
    blurb: "A small curious tilt and glance around the room.",
    duration: 1800,
    priority: 1,
    channels: { tilt: 0.1, brightness: 0.08, eyeShape: 0.08 },
    oscillators: [
      { channel: "tilt", amp: 0.16, freq: 1.4, phase: 0 },
      { channel: "gazeX", amp: 0.2, freq: 0.8, phase: 0.3 },
      { channel: "squash", amp: 0.08, freq: 2.1, phase: 0.1 },
    ],
  });
  reaction("idle_tilt", {
    label: "Curious tilt",
    group: "idle",
    blurb: "Slow head tilt with a wandering gaze.",
    duration: 2200,
    priority: 1,
    channels: { eyeShape: 0.06, brightness: 0.03 },
    oscillators: [
      { channel: "tilt", amp: 0.14, freq: 0.8, phase: 0 },
      { channel: "gazeX", amp: 0.16, freq: 0.55, phase: 0.4 },
    ],
  });
  reaction("idle_peek", {
    label: "Little peek",
    group: "idle",
    blurb: "A curious side peek before settling back.",
    duration: 1700,
    priority: 1,
    channels: { gazeX: -0.3, gazeY: -0.1, asymmetry: 0.15, tilt: -0.08 },
    oscillators: [{ channel: "gazeX", amp: 0.12, freq: 0.7, phase: 0 }],
  });
  reaction("idle_stretch", {
    label: "Stretch",
    group: "idle",
    blurb: "A gentle stretch and soft brighten.",
    duration: 1800,
    priority: 1,
    riseMs: 280,
    fallMs: 420,
    channels: { stretch: 0.16, eyeShape: 0.12, eyeOpen: 0.08, brightness: 0.08 },
    oscillators: [{ channel: "squash", amp: 0.1, freq: 1.6, phase: 0.2 }],
  });
  reaction("idle_blink", {
    label: "Slow blink",
    group: "idle",
    blurb: "A soft double-blink with relaxed lids.",
    duration: 1100,
    priority: 1,
    channels: { blinkRate: 0.5, eyeOpen: -0.12, brightness: 0.03, eyeShape: 0.05 },
    oscillators: [{ channel: "eyeOpen", amp: -0.16, freq: 2.6, phase: 0 }],
  });
  reaction("idle_daydream", {
    label: "Daydream",
    group: "idle",
    blurb: "Distant upward glance with slower breathing.",
    duration: 2600,
    priority: 1,
    riseMs: 360,
    fallMs: 520,
    channels: { eyeOpen: -0.12, gazeY: -0.28, gazeX: 0.22, brightness: -0.05, blinkRate: -0.25, breathRate: -0.2 },
    oscillators: [{ channel: "tilt", amp: 0.07, freq: 0.5, phase: 0.3 }],
  });

  // Life Modes activity reactions (v2.3). Original Pocket expressions.
  reaction("munch", {
    label: "Munch",
    group: "activity",
    blurb: "Happy little chewing bob with bright eyes.",
    duration: 1200,
    priority: 4,
    channels: { eyeOpen: 0.1, eyeShape: 0.14, squash: 0.12, brightness: 0.08 },
    oscillators: [
      { channel: "squash", amp: 0.16, freq: 5.2, phase: 0 },
      { channel: "tilt", amp: 0.04, freq: 2.6, phase: 0.4 },
    ],
  });
  reaction("sip", {
    label: "Sip",
    group: "activity",
    blurb: "Small contented lift and slow blink.",
    duration: 1300,
    priority: 4,
    channels: { eyeOpen: -0.08, eyeShape: 0.08, tilt: 0.05, brightness: 0.05 },
    oscillators: [{ channel: "gazeY", amp: 0.1, freq: 1.1, phase: 0.4 }],
  });
  reaction("cheers", {
    label: "Cheers",
    group: "activity",
    blurb: "Bouncy toast with sparkle and a jaunty tilt.",
    duration: 1500,
    priority: 5,
    channels: { eyeOpen: 0.14, eyeShape: 0.18, brightness: 0.14, stretch: 0.14, tilt: 0.05 },
    oscillators: [
      { channel: "squash", amp: 0.3, freq: 3.4, phase: 0 },
      { channel: "tilt", amp: 0.16, freq: 2.1, phase: 0.5 },
    ],
  });
  reaction("sleepy", {
    label: "Sleepy",
    group: "activity",
    blurb: "Drooping lids, slow breathing and a soft yawn stretch.",
    duration: 2400,
    priority: 3,
    riseMs: 520,
    fallMs: 800,
    channels: { eyeOpen: -0.2, blinkRate: -0.3, breathRate: -0.3, breathAmp: 0.18, tilt: 0.08 },
    oscillators: [{ channel: "eyeOpen", amp: -0.12, freq: 0.7, phase: 0.2 }],
  });
  reaction("concentrate", {
    label: "Concentrate",
    group: "activity",
    blurb: "Narrowed focus, steady gaze, tiny rhythmic nod.",
    duration: 1900,
    priority: 3,
    channels: { eyeOpen: -0.06, eyeShape: -0.1, gazeY: -0.06, blinkRate: -0.25, squash: 0.05 },
    oscillators: [{ channel: "gazeX", amp: 0.06, freq: 0.9, phase: 0 }],
  });
  reaction("appreciate", {
    label: "Appreciate",
    group: "activity",
    blurb: "Warm, slow pleased squint with a gentle sway.",
    duration: 1600,
    priority: 4,
    channels: { eyeOpen: 0.08, eyeShape: 0.16, warmth: 0, brightness: 0.1, tilt: 0.04 },
    oscillators: [{ channel: "tilt", amp: 0.08, freq: 1.4, phase: 0.2 }],
  });
  reaction("excited", {
    label: "Excited",
    group: "activity",
    blurb: "Quick gleeful bounce with wide sparkle eyes.",
    duration: 1300,
    priority: 5,
    channels: { eyeOpen: 0.18, eyeShape: 0.2, brightness: 0.18, stretch: 0.16 },
    oscillators: [
      { channel: "squash", amp: 0.42, freq: 5.5, phase: 0 },
      { channel: "eyeShape", amp: 0.12, freq: 5.5, phase: 0.6 },
    ],
  });
  reaction("dice_roll", {
    label: "Dice roll",
    group: "activity",
    blurb: "Curious glance down and back up as dice tumble.",
    duration: 1000,
    priority: 4,
    channels: { eyeOpen: 0.1, tilt: 0.06, gazeY: 0.18, brightness: 0.06 },
    oscillators: [{ channel: "tilt", amp: 0.12, freq: 4.4, phase: 0 }],
  });

  const IDLE_POOL = REACTION_LIST.filter((r) => r.group === "idle").map((r) => r.id);

  const CONTEXT_BASE = {
    idle: {},
    playful_idle: { brightness: 0.02 },
    listening: { eyeOpen: 0.04, brightness: 0.04, tilt: 0.03 },
    thinking: { eyeShape: -0.08, gazeY: -0.12, tilt: -0.05 },
    speaking: { eyeOpen: 0.03, brightness: 0.03 },
    confusion: { asymmetry: 0.08, eyeShape: -0.06 },
    success: { brightness: 0.04 },
    interruption: { eyeOpen: 0.06 },
    silence: { eyeOpen: -0.08, brightness: -0.06, blinkRate: -0.18, breathRate: -0.18 },
    returning_to_view: { brightness: 0.05, eyeOpen: 0.04 },
    games: { eyeShape: -0.1, tilt: 0.03 },
  };
  const CONTEXT_REACTION = {
    listening: "listening",
    thinking: "thinking",
    speaking: "speaking",
    confusion: "confusion",
    success: "success",
    interruption: "interruption",
    silence: "silence",
    returning_to_view: "returning_to_view",
    games: "game_focus",
  };
  const CONTEXT_ALIASES = {
    game: "games",
    arcade: "games",
    return: "returning_to_view",
    return_to_view: "returning_to_view",
    quiet: "silence",
    interrupted: "interruption",
    speak: "speaking",
    listen: "listening",
    think: "thinking",
    confused: "confusion",
    happy_success: "success",
    playful: "playful_idle",
    home: "idle",
  };
  const HOST_STATE_CONTEXT = {
    listening: "listening",
    thinking: "thinking",
    speaking: "speaking",
    sleep: "silence",
  };

  class ExpressionEngine {
    constructor(opts = {}) {
      this.preset = PRESETS[opts.preset] ? opts.preset : "normal";
      this.reducedMotion = !!opts.reducedMotion;
      this.time = 0;
      this._rng = typeof opts.rng === "function" ? opts.rng : Math.random;
      this.attention = { personX: 0, personY: 0, personVisible: false, handX: 0, handY: 0, handVisible: false };
      this.current = this._neutralSnapshot();
      this.reset();
    }

    _neutralSnapshot() {
      const out = Object.assign({}, NEUTRAL);
      out.winkSide = 1;
      out.blink = 0;
      out.breath = 0;
      out.active = 0;
      out.preset = this.preset;
      out.context = "idle";
      out.reaction = null;
      out.progress = 0;
      out.attention = { ...this.attention };
      return out;
    }

    setSeed(seed) {
      let s = (Number(seed) >>> 0) || 1;
      this._rng = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      return this;
    }

    reset() {
      this.time = 0;
      this.context = "idle";
      this._hostState = "idle";
      this._contextLock = 0;
      this._active = null;
      this._breathPhase = 0;
      this._blink = 0;
      this._blinkTimer = 1.8 + this._rng() * 2.2;
      this._blinkElapsed = -1;
      this._idleClock = 0;
      this._nextIdle = (3.2 + this._rng() * 4.2) / Math.max(0.2, PRESETS[this.preset].idleRate);
      this._lastReactions = [];
      this.reactionCounts = {};
      this.current = this._neutralSnapshot();
    }

    getPreset() {
      return this.preset;
    }

    setPreset(id) {
      const next = PRESETS[id] ? id : "normal";
      if (next === this.preset) return this.preset;
      this.preset = next;
      this.current.preset = next;
      if (next === "off") {
        this._active = null;
        this.current = this._neutralSnapshot();
      } else {
        this._nextIdle = (3.2 + this._rng() * 4.2) / Math.max(0.2, PRESETS[next].idleRate);
        this._idleClock = 0;
      }
      return this.preset;
    }

    setReducedMotion(on) {
      this.reducedMotion = !!on;
    }

    setAttention(att) {
      if (!att || typeof att !== "object") return;
      const next = { ...this.attention };
      if (Number.isFinite(att.personX)) next.personX = clamp(att.personX, -1, 1);
      if (Number.isFinite(att.personY)) next.personY = clamp(att.personY, -1, 1);
      if (typeof att.personVisible === "boolean") next.personVisible = att.personVisible;
      if (Number.isFinite(att.handX)) next.handX = clamp(att.handX, -1, 1);
      if (Number.isFinite(att.handY)) next.handY = clamp(att.handY, -1, 1);
      if (typeof att.handVisible === "boolean") next.handVisible = att.handVisible;
      this.attention = next;
    }

    clearHandAttention() {
      this.attention.handVisible = false;
    }

    setContext(name, opts = {}) {
      const ctx = CONTEXT_ALIASES[name] || name;
      if (!CONTEXT_BASE[ctx]) return false;
      const changed = ctx !== this.context;
      this.context = ctx;
      if (opts.lock !== false) {
        const hold = Number(opts.holdSeconds);
        this._contextLock = Number.isFinite(hold) && hold > 0 ? hold : changed ? 0 : this._contextLock;
      }
      if (Number(opts.holdSeconds) > 0) this._contextLock = Number(opts.holdSeconds);
      if (opts.lock === false) this._contextLock = 0;
      if (changed && this.preset !== "off") {
        const rid = CONTEXT_REACTION[ctx];
        if (rid) this.trigger(rid, { fromContext: ctx });
      }
      return true;
    }

    /** Called by FaceHost.setState so listening/thinking/speaking map smoothly. */
    setHostState(state) {
      const next = HOST_STATE_CONTEXT[state] || "idle";
      if (next === this._hostState) return;
      this._hostState = next;
      // Active conversation states take precedence over a transient context hold.
      if (next !== "idle" && next !== "silence") {
        this._contextLock = 0;
        this._applyContext(next);
      }
    }

    _applyContext(ctx) {
      if (ctx === this.context) return;
      this.context = ctx;
      if (this.preset !== "off") {
        const rid = CONTEXT_REACTION[ctx];
        if (rid) this.trigger(rid, { fromContext: ctx });
      }
    }

    trigger(id, opts = {}) {
      if (this.preset === "off") return false;
      const def = REACTIONS[id];
      if (!def) return false;
      const active = this._active;
      if (active) {
        const remaining = active.def.duration - active.elapsed;
        // Do not let a tiny idle reaction interrupt a bigger gesture or context.
        if (def.priority < active.def.priority && remaining > 100) return false;
        if (def.group === "idle" && active.def.group !== "idle" && remaining > 60) return false;
      }
      this._active = { def, elapsed: 0 };
      this._lastReactions.push(id);
      if (this._lastReactions.length > 8) this._lastReactions.shift();
      this.reactionCounts[id] = (this.reactionCounts[id] || 0) + 1;
      this.current.context = opts.fromContext || this.context;
      this.current.reaction = id;
      return true;
    }

    /** Test/UI helper: trigger a random idle reaction immediately. */
    triggerIdle(reason) {
      if (this.preset === "off") return null;
      const candidates = IDLE_POOL.filter(
        (id) => !this._lastReactions.slice(-2).includes(id) && (!reason || id !== reason)
      );
      const pool = candidates.length ? candidates : IDLE_POOL;
      const pick = pool[(this._rng() * pool.length) | 0];
      return this.trigger(pick) ? pick : null;
    }

    update(dt, host) {
      const step = clamp(Number(dt) || 0, 0, 0.1);
      this.time += step;
      if (host && typeof host.state === "string") this.setHostState(host.state);

      this._advanceContext(step);
      const preset = PRESETS[this.preset] || PRESETS.normal;
      if (preset.intensity <= 0) {
        this.current = this._neutralSnapshot();
        return this.current;
      }

      // Advance active reaction envelope.
      if (this._active) {
        this._active.elapsed += step * 1000 * (this.reducedMotion ? 0.8 : 1);
        if (this._active.elapsed >= this._active.def.duration) this._active = null;
      }

      // Varied idle scheduler — only when otherwise idle and no reaction is playing.
      const idleContext = this.context === "idle" || this.context === "playful_idle";
      const hostIdle = !host || host.state === "idle";
      if (!this._active && idleContext && hostIdle && preset.idleRate > 0) {
        this._idleClock += step * (this.reducedMotion ? 0.55 : 1);
        if (this._idleClock >= this._nextIdle) {
          this._idleClock = 0;
          this._nextIdle = (3.2 + this._rng() * 4.2) / Math.max(0.2, preset.idleRate);
          this.triggerIdle();
        }
      }

      const desired = Object.assign({}, NEUTRAL);
      const add = (channel, amount) => {
        if (!(channel in desired)) return;
        desired[channel] += amount;
      };

      // Context baseline.
      const base = CONTEXT_BASE[this.context] || {};
      for (const k of Object.keys(base)) add(k, base[k] * preset.intensity);

      // Hand glance attention: position only, no identity; overrides gently.
      if (this.attention.handVisible) {
        add("gazeX", this.attention.handX * 0.55 * preset.intensity);
        add("gazeY", this.attention.handY * 0.32 * preset.intensity);
      }

      let env = 0;
      let targetWinkSide = 1;
      let reactionId = null;
      if (this._active) {
        const { def, elapsed } = this._active;
        reactionId = def.id;
        const rise = Math.max(1, def.riseMs || 180);
        const fall = Math.max(1, def.fallMs || 320);
        if (elapsed < rise) env = smooth(elapsed / rise);
        else if (elapsed > def.duration - fall) env = smooth((def.duration - elapsed) / fall);
        else env = 1;
        env = clamp(env, 0, 1);
        for (const k of Object.keys(def.channels)) {
          if (k === "winkSide") {
            targetWinkSide = def.channels[k];
            continue;
          }
          add(k, def.channels[k] * env * preset.intensity);
        }
        const motionScale = (this.reducedMotion ? 0.45 : 1) * preset.intensity;
        const sec = elapsed / 1000;
        for (const osc of def.oscillators || []) {
          const wave = Math.sin(sec * Math.PI * 2 * (osc.freq || 1) + (osc.phase || 0));
          add(osc.channel, (osc.amp || 0) * wave * env * motionScale);
        }
      }

      // Smooth transitions through all channels.
      const rate = (this._active ? 9 : 6.5) * (this._active && this._active.def.channels.timing ? this._active.def.channels.timing : 1);
      const k = 1 - Math.exp(-step * rate);
      const next = this.current;
      for (const c of CHANNELS) {
        const [lo, hi] = LIMITS[c];
        const target = clamp(desired[c], lo, hi);
        next[c] = clamp(next[c] + (target - next[c]) * k, lo, hi);
      }
      next.winkSide = targetWinkSide;
      next.preset = this.preset;
      next.context = this.context;
      next.reaction = reactionId;
      next.progress = this._active && this._active.def.duration ? clamp(this._active.elapsed / this._active.def.duration, 0, 1) : 0;
      next.active = 1;
      next.attention = { ...this.attention };

      // Blink timer with speed driven by the blinkRate channel.
      // Hold natural blinks during a wink so the open eye never looks shut.
      const winkHold = reactionId === "wink" && env > 0.1;
      const blinkSpeed = clamp(next.blinkRate, 0.35, 2.6) * (this.reducedMotion ? 0.75 : 1);
      if (winkHold) {
        this._blinkElapsed = -1;
        this._blink = 0;
        this._blinkTimer = Math.max(this._blinkTimer, 0.45);
      } else if (this._blinkElapsed >= 0) {
        this._blinkElapsed += step * 6.5 * blinkSpeed;
        if (this._blinkElapsed >= 1) {
          this._blinkElapsed = -1;
          this._blink = 0;
          this._blinkTimer =
            this._rng() < 0.16 ? 0.16 : (2.2 + this._rng() * 3.8) / Math.max(0.4, blinkSpeed);
        } else {
          this._blink = Math.sin(Math.PI * this._blinkElapsed);
        }
      } else {
        this._blinkTimer -= step * blinkSpeed;
        if (this._blinkTimer <= 0 && next.eyeOpen > 0.2) {
          this._blinkElapsed = 0;
          this._blink = 0;
        }
      }
      next.blink = winkHold ? 0 : clamp(this._blink, 0, 1);

      // Breath phase/value computed from breathRate and breathAmp.
      this._breathPhase += step * clamp(next.breathRate, 0.3, 2.2) * 1.35;
      if (this._breathPhase > Math.PI * 200) this._breathPhase -= Math.PI * 200;
      next.breath = Math.sin(this._breathPhase) * clamp(next.breathAmp, 0.2, 2);

      return this;
    }

    _advanceContext(step) {
      if (this.preset === "off") return;
      if (this._contextLock > 0) {
        this._contextLock = Math.max(0, this._contextLock - step);
        // A user starting to talk/listen should not wait out a transient context.
        if (this._hostState === "listening" || this._hostState === "thinking" || this._hostState === "speaking") {
          this._contextLock = 0;
          this._applyContext(this._hostState);
        } else if (this._contextLock === 0 && this.context !== this._hostState) {
          this._applyContext(this._hostState);
        }
        return;
      }
      if (this._hostState !== this.context && !(this.context === "playful_idle" && this._hostState === "idle")) {
        this._applyContext(this._hostState);
      }
    }

    snapshot() {
      return {
        ...this.current,
        attention: { ...this.current.attention },
      };
    }
  }

  function listPresets() {
    return PRESET_ORDER.map((id) => ({ ...PRESETS[id] }));
  }

  function listReactions() {
    return REACTION_LIST.map((r) => ({
      id: r.id,
      label: r.label,
      group: r.group,
      blurb: r.blurb,
      duration: r.duration,
      context: r.context,
      gesture: r.gesture,
    }));
  }

  function reactionMeta(id) {
    const r = REACTIONS[id];
    return r ? { id: r.id, label: r.label, group: r.group, blurb: r.blurb, duration: r.duration } : null;
  }

  const api = {
    PRESETS,
    PRESET_ORDER,
    NEUTRAL,
    CHANNELS,
    REACTIONS,
    CONTEXT_BASE,
    CONTEXT_REACTION,
    IDLE_POOL,
    ExpressionEngine,
    listPresets,
    listReactions,
    reactionMeta,
  };
  global.KPCExpressions = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
