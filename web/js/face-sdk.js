/**
 * Kayock Face SDK v1.2 — theme-agnostic companion face host.
 * Decoupled from speech / TTS / STT / memory. Themes only render shared state.
 */
(function (global) {
  const EMOTIONS = {
    happiness: { lid: 0.08, brow: -0.12, pupilScale: 1.0, mouth: 0.55, sparkle: 1, mood: 0.8 },
    sadness: { lid: 0.28, brow: 0.22, pupilScale: 0.92, mouth: -0.35, sparkle: 0, mood: -0.4 },
    curiosity: { lid: 0.02, brow: -0.18, pupilScale: 1.08, mouth: 0.1, sparkle: 0.6, mood: 0.35 },
    surprise: { lid: -0.05, brow: -0.35, pupilScale: 1.2, mouth: 0.65, sparkle: 1, mood: 0.7 },
    confusion: { lid: 0.12, brow: 0.08, pupilScale: 0.95, mouth: -0.05, sparkle: 0.2, mood: 0.05 },
    boredom: { lid: 0.35, brow: 0.05, pupilScale: 0.85, mouth: -0.15, sparkle: 0, mood: -0.2 },
    excitement: { lid: 0.0, brow: -0.25, pupilScale: 1.15, mouth: 0.7, sparkle: 1.2, mood: 1 },
    sleep: { lid: 1.0, brow: 0.1, pupilScale: 0.7, mouth: 0.0, sparkle: 0, mood: -0.6 },
    neutral: { lid: 0.1, brow: 0, pupilScale: 1, mouth: 0.05, sparkle: 0.3, mood: 0.1 },
    listening: { lid: 0.05, brow: -0.1, pupilScale: 1.05, mouth: 0.08, sparkle: 0.5, mood: 0.25 },
    thinking: { lid: 0.18, brow: 0.05, pupilScale: 0.9, mouth: -0.08, sparkle: 0.4, mood: 0.15 },
    speaking: { lid: 0.08, brow: -0.05, pupilScale: 1.0, mouth: 0.4, sparkle: 0.7, mood: 0.45 },
    greeting: { lid: 0.04, brow: -0.2, pupilScale: 1.1, mouth: 0.6, sparkle: 0.9, mood: 0.85 },
    wake: { lid: -0.02, brow: -0.28, pupilScale: 1.15, mouth: 0.45, sparkle: 1, mood: 0.75 },
  };

  const THEME_META = {};
  const THEMES = {};

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function ease(t) {
    return t * t * (3 - 2 * t);
  }
  function hexToRgb(hex) {
    const h = String(hex || "").replace("#", "");
    if (h.length !== 6) return { r: 107, g: 230, b: 221 };
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }

  function registerTheme(id, meta, renderer) {
    THEME_META[id] = Object.assign({ id, name: id, blurb: "" }, meta || {});
    THEMES[id] = renderer;
  }

  // Shared gesture-wink view for themes: one eye closes into a happy lid while
  // the other stays fully open. No expression / inactive means no wink.
  function winkInfo(snap) {
    const ex = snap && snap.expression && snap.expression.active ? snap.expression : null;
    const amount = ex ? clamp(ex.wink || 0, 0, 1) : 0;
    const side = ex && ex.winkSide ? ex.winkSide : 1;
    return { active: amount > 0.05, amount, side, closed: amount > 0.55, open: 1 - amount };
  }

  /**
   * FaceHost — drop-in CompanionFace replacement with pluggable themes.
   */
  class FaceHost {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
      this.dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr || 2);
      this.quality = opts.quality || "high";
      this.brightness = opts.brightness ?? 0.85;
      this.themeId = opts.theme || "classic";
      this.custom = Object.assign(
        {
          accent: "#6be6dd",
          glow: 0.7,
          animationIntensity: 1,
          idleFrequency: 1,
          faceScale: 1,
        },
        opts.custom || {}
      );
      this.palette = Object.assign(
        {
          bg0: "#070b14",
          bg1: "#121a2e",
          skin: "#1a2744",
          eyeWhite: "#e8f0ff",
          iris: "#5ec8ff",
          irisInner: "#1b6fff",
          pupil: "#05080f",
          highlight: "#ffffff",
          mouth: "#ff7a9a",
          glow: "rgba(94,200,255,0.35)",
          accent: "#7cf0c3",
        },
        opts.palette || {}
      );

      this.emotion = "neutral";
      this.targetEmotion = "neutral";
      this.emotionT = 1;
      this.state = "idle";
      this.gaze = { x: 0, y: 0 };
      this.gazeTarget = { x: 0, y: 0 };
      this.audioLevel = 0;
      this.blink = 0;
      this.nextBlink = 1.5 + Math.random() * 3;
      this.time = 0;
      this.burnIn = { x: 0, y: 0, next: 120 };
      this.nextIdle = 4 + Math.random() * 6;
      this.touchRipples = [];
      this.running = false;
      this._raf = 0;
      this._last = 0;
      this.breath = 0;
      this.curiosityHold = 0;
      this.sleepDepth = 0;
      this.quietMode = false;
      this.reducedMotion =
        !!(opts.reducedMotion) ||
        (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      this.expressionEngine = null;
      this.propDirector = null;
      this.fixedSize = opts.fixedSize || null; // {w,h} for gallery thumbnails
      this.onResize = this.resize.bind(this);
      if (!this.fixedSize) window.addEventListener("resize", this.onResize);
      this._ensureTheme();
      this.resize();
    }

    static listThemes() {
      return Object.keys(THEME_META).map((id) => ({ ...THEME_META[id] }));
    }

    static registerTheme(id, meta, renderer) {
      registerTheme(id, meta, renderer);
    }

    _ensureTheme() {
      if (!THEMES[this.themeId]) this.themeId = "classic";
      this.renderer = THEMES[this.themeId];
    }

    setTheme(id) {
      if (!THEMES[id]) return false;
      this.themeId = id;
      this._ensureTheme();
      return true;
    }

    getTheme() {
      return this.themeId;
    }

    setCustomization(partial) {
      Object.assign(this.custom, partial || {});
      if (partial && partial.accent) {
        this.palette.accent = partial.accent;
        const rgb = hexToRgb(partial.accent);
        this.palette.glow = `rgba(${rgb.r},${rgb.g},${rgb.b},${0.25 + this.custom.glow * 0.35})`;
      }
      if (partial && partial.glow != null) {
        const rgb = hexToRgb(this.custom.accent || this.palette.accent);
        this.palette.glow = `rgba(${rgb.r},${rgb.g},${rgb.b},${0.25 + this.custom.glow * 0.35})`;
      }
    }

    setPalette(partial) {
      Object.assign(this.palette, partial || {});
    }

    setQuality(q) {
      this.quality = q;
      this.dpr =
        q === "low"
          ? 1
          : q === "medium"
            ? Math.min(window.devicePixelRatio || 1, 1.5)
            : Math.min(window.devicePixelRatio || 1, 2);
      this.resize();
    }

    setBrightness(b) {
      this.brightness = clamp(b, 0.15, 1);
      this.canvas.style.filter = `brightness(${this.brightness})`;
    }

    setQuietMode(on) {
      this.quietMode = !!on;
    }

    setEmotion(name, immediate) {
      if (!EMOTIONS[name]) name = "neutral";
      if (immediate) {
        this.emotion = name;
        this.targetEmotion = name;
        this.emotionT = 1;
      } else {
        this.emotion = this.targetEmotion;
        this.targetEmotion = name;
        this.emotionT = 0;
      }
    }

    setState(state) {
      this.state = state;
      if (state === "listening") this.setEmotion("listening");
      else if (state === "thinking") this.setEmotion("thinking");
      else if (state === "speaking") this.setEmotion("speaking");
      else if (state === "sleep") this.setEmotion("sleep");
      else if (state === "greeting") this.setEmotion("greeting");
      else if (state === "wake") this.setEmotion("wake");
      else if (state === "idle" && (this.targetEmotion === "speaking" || this.targetEmotion === "wake"))
        this.setEmotion("neutral");
      if (this.expressionEngine && typeof this.expressionEngine.setHostState === "function") {
        this.expressionEngine.setHostState(state);
      }
    }

    setExpressionEngine(engine) {
      this.expressionEngine = engine && typeof engine.update === "function" ? engine : null;
      if (this.expressionEngine) {
        if (typeof this.expressionEngine.setReducedMotion === "function") {
          this.expressionEngine.setReducedMotion(this.reducedMotion);
        }
        if (typeof this.expressionEngine.setHostState === "function") {
          this.expressionEngine.setHostState(this.state);
        }
      }
      return this.expressionEngine;
    }

    getExpressionEngine() {
      return this.expressionEngine;
    }

    /** Optional post-render prop overlay drawn on this same main canvas. */
    setPropDirector(director) {
      this.propDirector = director && typeof director.draw === "function" ? director : null;
      return this.propDirector;
    }

    getPropDirector() {
      return this.propDirector;
    }

    setGaze(x, y) {
      this.gazeTarget.x = clamp(x, -1, 1);
      this.gazeTarget.y = clamp(y, -1, 1);
    }

    setAudioLevel(level) {
      this.audioLevel = clamp(level, 0, 1);
    }

    poke(nx, ny) {
      this.touchRipples.push({ x: nx, y: ny, r: 0, life: 1 });
      const emotions = ["surprise", "happiness", "curiosity", "excitement", "greeting"];
      this.setEmotion(emotions[(Math.random() * emotions.length) | 0]);
      this.gazeTarget.x = clamp((nx - 0.5) * 2, -1, 1);
      this.gazeTarget.y = clamp((ny - 0.5) * 2, -1, 1);
      this.nextIdle = 2 + Math.random() * 2;
    }

    resize() {
      if (this.fixedSize) {
        const w = this.fixedSize.w;
        const h = this.fixedSize.h;
        this.dpr = 1;
        this.canvas.width = w;
        this.canvas.height = h;
        this.canvas.style.width = w + "px";
        this.canvas.style.height = h + "px";
        this.w = w;
        this.h = h;
        this.setBrightness(this.brightness);
        return;
      }
      const parent = this.canvas.parentElement || document.body;
      const w = parent.clientWidth || window.innerWidth;
      const h = parent.clientHeight || window.innerHeight;
      this.canvas.width = Math.max(1, Math.floor(w * this.dpr));
      this.canvas.height = Math.max(1, Math.floor(h * this.dpr));
      this.canvas.style.width = w + "px";
      this.canvas.style.height = h + "px";
      this.w = this.canvas.width;
      this.h = this.canvas.height;
      this.setBrightness(this.brightness);
    }

    start() {
      if (this.running) return;
      this.running = true;
      this._last = performance.now();
      const loop = (now) => {
        if (!this.running) return;
        const dt = Math.min(0.05, (now - this._last) / 1000);
        this._last = now;
        this.update(dt);
        this.draw();
        this._raf = requestAnimationFrame(loop);
      };
      this._raf = requestAnimationFrame(loop);
    }

    stop() {
      this.running = false;
      cancelAnimationFrame(this._raf);
    }

    destroy() {
      this.stop();
      if (!this.fixedSize) window.removeEventListener("resize", this.onResize);
    }

    currentParams() {
      const a = EMOTIONS[this.emotion] || EMOTIONS.neutral;
      const b = EMOTIONS[this.targetEmotion] || EMOTIONS.neutral;
      const t = ease(this.emotionT);
      const out = {};
      for (const k of Object.keys(b)) out[k] = lerp(a[k], b[k], t);
      return out;
    }

    /** Snapshot for theme renderers + future Cardputer mapping. */
    snapshot() {
      return {
        theme: this.themeId,
        state: this.state,
        emotion: this.targetEmotion,
        params: this.currentParams(),
        gaze: { ...this.gaze },
        audioLevel: this.audioLevel,
        blink: this.blink,
        breath: this.breath,
        sleepDepth: this.sleepDepth,
        quietMode: this.quietMode,
        time: this.time,
        quality: this.quality,
        custom: { ...this.custom },
        palette: { ...this.palette },
        reducedMotion: this.reducedMotion,
        expression:
          this.expressionEngine && typeof this.expressionEngine.snapshot === "function"
            ? this.expressionEngine.snapshot()
            : null,
      };
    }

    update(dt) {
      const inten = this.reducedMotion || this.quietMode ? 0.35 : this.custom.animationIntensity;
      const idleMul = this.reducedMotion ? 0.4 : this.custom.idleFrequency;
      this.time += dt;
      if (this.emotionT < 1) this.emotionT = Math.min(1, this.emotionT + dt * 2.2);
      this.gaze.x = lerp(this.gaze.x, this.gazeTarget.x, 1 - Math.pow(0.001, dt));
      this.gaze.y = lerp(this.gaze.y, this.gazeTarget.y, 1 - Math.pow(0.001, dt));
      this.breath += dt * (this.state === "sleep" ? 0.7 : 1.15) * inten;

      // Hold natural blinks for the whole gesture wink, in every face, so the
      // open eye never looks shut while the other eye is winking.
      const exNow =
        this.expressionEngine && typeof this.expressionEngine.snapshot === "function"
          ? this.expressionEngine.snapshot()
          : null;
      const winkHold = !!(exNow && exNow.active && (exNow.wink || 0) > 0.05 && exNow.winkSide);
      if (winkHold) {
        this.nextBlink = Math.max(this.nextBlink, 0.45);
        this.blink = 0;
      } else {
        this.nextBlink -= dt;
        if (this.nextBlink <= 0 && this.state !== "sleep") {
          this.blink = 1;
          const sleepy = this.targetEmotion === "boredom" || this.targetEmotion === "sadness";
          this.nextBlink = ((sleepy ? 1.2 : 2.2) + Math.random() * (sleepy ? 2.5 : 4.5)) / Math.max(0.4, idleMul);
          if (Math.random() < 0.18 * inten) this.nextBlink = 0.12;
        }
        if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * (7 + Math.random()));
      }

      if (this.state === "sleep") {
        this.sleepDepth = Math.min(1, this.sleepDepth + dt * 0.15);
        this.blink = Math.max(this.blink, 0.92 + Math.sin(this.time * 0.8) * 0.04);
      } else {
        this.sleepDepth = Math.max(0, this.sleepDepth - dt * 0.4);
      }

      this.burnIn.next -= dt;
      if (this.burnIn.next <= 0) {
        const amp = (this.reducedMotion ? 2 : 6) * this.dpr;
        this.burnIn.x = (Math.random() * 2 - 1) * amp;
        this.burnIn.y = (Math.random() * 2 - 1) * amp;
        this.burnIn.next = 90 + Math.random() * 60;
      }

      if (this.state === "idle" && !this.quietMode) {
        this.nextIdle -= dt * idleMul;
        if (this.nextIdle <= 0) {
          this._runIdle();
          this.nextIdle = 4 + Math.random() * 9;
        }
      } else if (this.state === "listening") {
        if (Math.random() < dt * 0.4 * inten) this.setEmotion("curiosity");
      } else if (this.state === "thinking") {
        if (Math.random() < dt * 0.25 * inten) {
          this.gazeTarget.x = (Math.random() * 2 - 1) * 0.55;
          this.gazeTarget.y = -0.15 - Math.random() * 0.25;
        }
      }

      if (Math.abs(this.gazeTarget.x) < 0.05 && this.state === "idle" && !this.reducedMotion) {
        if (Math.random() < dt * 0.35 * inten) {
          this.gazeTarget.x = (Math.random() * 2 - 1) * 0.35;
          this.gazeTarget.y = (Math.random() * 2 - 1) * 0.2;
        }
      }
      if (this.curiosityHold > 0) this.curiosityHold -= dt;

      if (this.expressionEngine && typeof this.expressionEngine.update === "function") {
        this.expressionEngine.update(dt, this);
      }
      if (this.propDirector && typeof this.propDirector.update === "function") {
        this.propDirector.update(dt, this);
      }

      for (const r of this.touchRipples) {
        r.r += dt * 0.55;
        r.life -= dt * 0.9;
      }
      this.touchRipples = this.touchRipples.filter((r) => r.life > 0);
    }

    _runIdle() {
      const roll = Math.random();
      if (roll < 0.22) {
        this.setEmotion("curiosity");
        this.curiosityHold = 2 + Math.random() * 3;
        this.gazeTarget.x = (Math.random() * 2 - 1) * 0.8;
        this.gazeTarget.y = (Math.random() * 2 - 1) * 0.35;
      } else if (roll < 0.38) this.setEmotion("happiness");
      else if (roll < 0.5) this.setEmotion("boredom");
      else if (roll < 0.6) this.setEmotion("confusion");
      else if (roll < 0.72) {
        this.gazeTarget.x = (Math.random() * 2 - 1) * 0.7;
        this.gazeTarget.y = (Math.random() * 2 - 1) * 0.35;
      } else if (roll < 0.8) {
        this.setEmotion("boredom");
        this.blink = 0.55;
      } else {
        this.setEmotion("neutral");
      }
    }

    draw() {
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      const snap = this.snapshot();
      const frame = {
        ctx,
        w: this.w,
        h: this.h,
        dpr: this.dpr,
        burnIn: this.burnIn,
        ripples: this.touchRipples,
        host: this,
        utils: { lerp, clamp, ease, hexToRgb },
      };
      if (this.renderer && typeof this.renderer.draw === "function") {
        this.renderer.draw(frame, snap);
      }
      if (this.propDirector && typeof this.propDirector.draw === "function") {
        try {
          this.propDirector.draw(ctx, frame, snap);
        } catch (e) {
          console.warn("Face prop overlay error", e);
        }
      }
    }
  }

  // ---------- Classic Samwise (reference implementation) ----------
  const classicTheme = {
    draw(frame, snap) {
      const { ctx, w, h, dpr, burnIn, ripples, utils } = frame;
      const { clamp } = utils;
      const p = snap.params;
      const pal = snap.palette;
      const g = ctx.createRadialGradient(w * 0.5, h * 0.45, h * 0.05, w * 0.5, h * 0.5, h * 0.75);
      g.addColorStop(0, pal.bg1);
      g.addColorStop(1, pal.bg0);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(burnIn.x, burnIn.y);
      const breathScale = 1 + Math.sin(snap.breath) * 0.012 * snap.custom.animationIntensity;
      const scale = snap.custom.faceScale || 1;
      const cx = w * 0.5;
      const cy = h * 0.48;
      const faceR = Math.min(w, h) * 0.34 * breathScale * scale;

      ctx.beginPath();
      ctx.arc(cx, cy, faceR * 1.15, 0, Math.PI * 2);
      ctx.fillStyle = pal.glow;
      ctx.filter = snap.quality === "low" || snap.reducedMotion ? "none" : "blur(24px)";
      ctx.fill();
      ctx.filter = "none";

      ctx.beginPath();
      ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
      const fg = ctx.createLinearGradient(cx, cy - faceR, cx, cy + faceR);
      fg.addColorStop(0, "#243556");
      fg.addColorStop(1, pal.skin);
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.lineWidth = faceR * 0.03;
      ctx.strokeStyle = pal.accent || "rgba(124,240,195,0.25)";
      ctx.globalAlpha = 0.45;
      ctx.stroke();
      ctx.globalAlpha = 1;

      const eyeY = cy - faceR * 0.12;
      const eyeSep = faceR * 0.42;
      const eyeW = faceR * 0.28;
      const eyeH = faceR * 0.22 * (1 - p.lid * 0.85);
      const wink = winkInfo(snap);
      const blinkClose = snap.state === "sleep" ? 1 : wink.active ? 0 : clamp(snap.blink * 1.2, 0, 1);
      const open = 1 - blinkClose;

      for (const side of [-1, 1]) {
        const ex = cx + side * eyeSep;
        if (wink.active && side === wink.side) {
          classicDrawWinkEye(ctx, ex, eyeY, eyeW, eyeH, dpr, snap, side, wink.amount);
        } else {
          const lift = wink.active ? 1.05 : 1;
          classicDrawEye(ctx, ex, eyeY, eyeW, eyeH * open * lift, p, snap, side);
        }
      }
      classicDrawBrow(ctx, cx - eyeSep, eyeY - eyeH * 1.4, eyeW, p.brow, -1);
      classicDrawBrow(ctx, cx + eyeSep, eyeY - eyeH * 1.4, eyeW, p.brow, 1);

      const mouthOpen =
        snap.state === "speaking"
          ? 0.25 + snap.audioLevel * 0.75 + Math.abs(Math.sin(snap.time * 14)) * 0.12
          : Math.abs(p.mouth);
      classicDrawMouth(ctx, cx, cy + faceR * 0.38, faceR * 0.34, mouthOpen, p.mouth, pal);

      if (p.sparkle > 0.4 && !snap.reducedMotion) {
        ctx.fillStyle = `rgba(255,255,255,${0.15 * p.sparkle})`;
        for (let i = 0; i < 6; i++) {
          const a = snap.time * 1.5 + i;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * faceR * 0.85, cy + Math.sin(a * 1.3) * faceR * 0.55, 2 * dpr * p.sparkle, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      for (const r of ripples) {
        ctx.beginPath();
        ctx.arc(r.x * w, r.y * h, r.r * Math.min(w, h), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(124,240,195,${r.life * 0.7})`;
        ctx.lineWidth = 3 * dpr;
        ctx.stroke();
      }
      if (snap.state === "sleep") {
        ctx.fillStyle = "rgba(200,220,255,0.55)";
        ctx.font = `${faceR * 0.22}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillText("z", cx + faceR * 0.55, cy - faceR * 0.3 - Math.sin(snap.time) * 8);
        ctx.fillText("z", cx + faceR * 0.7, cy - faceR * 0.5 - Math.sin(snap.time + 1) * 8);
      }
      ctx.restore();
    },
  };

  function classicDrawWinkEye(ctx, x, y, ew, eh, dpr, snap, side, amount) {
    const pal = snap.palette;
    const k = clamp(amount, 0, 1);
    ctx.save();
    ctx.lineCap = "round";
    ctx.translate(x, y);
    ctx.rotate(-side * 0.08 * k);
    // Upturned happy lid, clearly different from a flat blink line.
    ctx.beginPath();
    ctx.moveTo(-ew * 0.96, eh * 0.2);
    ctx.quadraticCurveTo(0, -eh * (0.55 + 0.45 * k), ew * 0.96, eh * 0.2);
    ctx.strokeStyle = pal.eyeWhite || "#e8f0ff";
    ctx.shadowColor = pal.iris || "#5ec8ff";
    ctx.shadowBlur = snap.quality === "low" ? 0 : 10 * dpr;
    ctx.lineWidth = Math.max(4, ew * 0.26);
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Small outer lash tick makes the playful wink read at a glance.
    ctx.beginPath();
    ctx.moveTo(side * ew * 0.9, eh * 0.12);
    ctx.lineTo(side * ew * 1.16, -eh * 0.22);
    ctx.strokeStyle = pal.iris || "#5ec8ff";
    ctx.lineWidth = Math.max(2, ew * 0.1);
    ctx.stroke();
    ctx.restore();
  }

  function classicDrawEye(ctx, x, y, ew, eh, p, snap, side) {
    if (eh < 1) return;
    const pal = snap.palette;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, ew, Math.max(eh, 1), 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.eyeWhite;
    ctx.fill();
    const pupilR = Math.min(ew, eh) * 0.55 * p.pupilScale;
    const maxOffX = ew - pupilR * 1.1;
    const maxOffY = eh - pupilR * 1.1;
    const px = x + snap.gaze.x * maxOffX * 0.85;
    const py = y + snap.gaze.y * maxOffY * 0.85;
    const ig = ctx.createRadialGradient(px, py, pupilR * 0.2, px, py, pupilR);
    ig.addColorStop(0, pal.iris);
    ig.addColorStop(1, pal.irisInner);
    ctx.beginPath();
    ctx.arc(px, py, pupilR, 0, Math.PI * 2);
    ctx.fillStyle = ig;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, pupilR * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = pal.pupil;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px - pupilR * 0.25, py - pupilR * 0.3, pupilR * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = pal.highlight;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, y - eh * 0.15, ew * 1.02, eh * 0.55, 0, Math.PI, 0);
    ctx.fillStyle = "rgba(10,16,28,0.25)";
    ctx.fill();
    ctx.restore();
  }

  function classicDrawBrow(ctx, x, y, ew, brow, side) {
    ctx.save();
    ctx.translate(x, y + brow * ew * 0.8);
    ctx.rotate(side * brow * 0.5);
    ctx.beginPath();
    ctx.moveTo(-ew * 0.9, 0);
    ctx.quadraticCurveTo(0, -ew * 0.15 * (1 - brow), ew * 0.9, side * brow * ew * 0.2);
    ctx.strokeStyle = "rgba(232,240,255,0.75)";
    ctx.lineWidth = Math.max(2, ew * 0.12);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }

  function classicDrawMouth(ctx, x, y, mw, open, smile, pal) {
    ctx.save();
    const mh = mw * (0.18 + open * 0.55);
    ctx.beginPath();
    if (smile >= 0) {
      ctx.moveTo(x - mw, y);
      ctx.quadraticCurveTo(x, y + mh * (0.6 + smile), x + mw, y);
      ctx.quadraticCurveTo(x, y + mh * open * 1.2, x - mw, y);
    } else {
      ctx.moveTo(x - mw * 0.85, y + mh * 0.2);
      ctx.quadraticCurveTo(x, y + smile * mw * 0.4, x + mw * 0.85, y + mh * 0.2);
    }
    ctx.closePath();
    ctx.fillStyle = pal.mouth;
    ctx.fill();
    if (open > 0.35) {
      ctx.beginPath();
      ctx.ellipse(x, y + mh * 0.25, mw * 0.45, mh * 0.35, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(20,8,16,0.65)";
      ctx.fill();
    }
    ctx.restore();
  }

  registerTheme(
    "classic",
    {
      name: "Classic Samwise",
      blurb: "Full expressive reference face — polished default companion.",
      cardputer: false,
    },
    classicTheme
  );

  global.KayockFaceSDK = {
    FaceHost,
    EMOTIONS,
    registerTheme,
    listThemes: () => FaceHost.listThemes(),
    utils: { lerp, clamp, ease, hexToRgb },
  };
  // Backward-compatible export used by app.js
  global.CompanionFace = FaceHost;
  global.COMPANION_EMOTIONS = Object.keys(EMOTIONS);
})(window);
