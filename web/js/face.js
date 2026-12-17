/**
 * GPU-composited canvas face — expressive, idle-alive companion.
 * Uses 2D canvas with requestAnimationFrame; CSS filters for OLED brightness.
 */
(function (global) {
  const EMOTIONS = {
    happiness: { lid: 0.08, brow: -0.12, pupilScale: 1.0, mouth: 0.55, sparkle: 1 },
    sadness: { lid: 0.28, brow: 0.22, pupilScale: 0.92, mouth: -0.35, sparkle: 0 },
    curiosity: { lid: 0.02, brow: -0.18, pupilScale: 1.08, mouth: 0.1, sparkle: 0.6 },
    surprise: { lid: -0.05, brow: -0.35, pupilScale: 1.2, mouth: 0.65, sparkle: 1 },
    confusion: { lid: 0.12, brow: 0.08, pupilScale: 0.95, mouth: -0.05, sparkle: 0.2 },
    boredom: { lid: 0.35, brow: 0.05, pupilScale: 0.85, mouth: -0.15, sparkle: 0 },
    excitement: { lid: 0.0, brow: -0.25, pupilScale: 1.15, mouth: 0.7, sparkle: 1.2 },
    sleep: { lid: 1.0, brow: 0.1, pupilScale: 0.7, mouth: 0.0, sparkle: 0 },
    neutral: { lid: 0.1, brow: 0, pupilScale: 1, mouth: 0.05, sparkle: 0.3 },
    listening: { lid: 0.05, brow: -0.1, pupilScale: 1.05, mouth: 0.08, sparkle: 0.5 },
    thinking: { lid: 0.18, brow: 0.05, pupilScale: 0.9, mouth: -0.08, sparkle: 0.4 },
    speaking: { lid: 0.08, brow: -0.05, pupilScale: 1.0, mouth: 0.4, sparkle: 0.7 },
  };

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function ease(t) {
    return t * t * (3 - 2 * t);
  }

  class CompanionFace {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
      this.dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr || 2);
      this.quality = opts.quality || "high";
      this.brightness = opts.brightness ?? 0.85;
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
      this.state = "idle"; // idle|listening|thinking|speaking|sleep
      this.gaze = { x: 0, y: 0 }; // -1..1
      this.gazeTarget = { x: 0, y: 0 };
      this.audioLevel = 0;
      this.blink = 0;
      this.nextBlink = 1.5 + Math.random() * 3;
      this.time = 0;
      this.burnIn = { x: 0, y: 0, next: 120 };
      this.idleAction = null;
      this.nextIdle = 4 + Math.random() * 6;
      this.touchRipples = [];
      this.running = false;
      this._raf = 0;
      this._last = 0;
      this.breath = 0;
      this.curiosityHold = 0;
      this.sleepDepth = 0;
      this.onResize = this.resize.bind(this);
      window.addEventListener("resize", this.onResize);
      this.resize();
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
      else if (state === "idle" && this.targetEmotion === "speaking")
        this.setEmotion("neutral");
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
      const emotions = ["surprise", "happiness", "curiosity", "excitement"];
      this.setEmotion(emotions[(Math.random() * emotions.length) | 0]);
      this.gazeTarget.x = clamp((nx - 0.5) * 2, -1, 1);
      this.gazeTarget.y = clamp((ny - 0.5) * 2, -1, 1);
      this.nextIdle = 2 + Math.random() * 2;
    }

    resize() {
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
      window.removeEventListener("resize", this.onResize);
    }

    currentParams() {
      const a = EMOTIONS[this.emotion] || EMOTIONS.neutral;
      const b = EMOTIONS[this.targetEmotion] || EMOTIONS.neutral;
      const t = ease(this.emotionT);
      const out = {};
      for (const k of Object.keys(b)) out[k] = lerp(a[k], b[k], t);
      return out;
    }

    update(dt) {
      this.time += dt;
      if (this.emotionT < 1) this.emotionT = Math.min(1, this.emotionT + dt * 2.2);
      this.gaze.x = lerp(this.gaze.x, this.gazeTarget.x, 1 - Math.pow(0.001, dt));
      this.gaze.y = lerp(this.gaze.y, this.gazeTarget.y, 1 - Math.pow(0.001, dt));

      // Natural breathing (subtle scale of face plate via breath phase)
      this.breath += dt * (this.state === "sleep" ? 0.7 : 1.15);

      // Blink — double-blink chance, slower when bored/sleepy
      this.nextBlink -= dt;
      if (this.nextBlink <= 0 && this.state !== "sleep") {
        this.blink = 1;
        const sleepy =
          this.targetEmotion === "boredom" || this.targetEmotion === "sadness";
        this.nextBlink = (sleepy ? 1.2 : 2.2) + Math.random() * (sleepy ? 2.5 : 4.5);
        if (Math.random() < 0.18) this.nextBlink = 0.12; // double blink
      }
      if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * (7 + Math.random()));

      if (this.state === "sleep") {
        this.sleepDepth = Math.min(1, this.sleepDepth + dt * 0.15);
        this.blink = Math.max(this.blink, 0.92 + Math.sin(this.time * 0.8) * 0.04);
      } else {
        this.sleepDepth = Math.max(0, this.sleepDepth - dt * 0.4);
      }

      // Burn-in mitigation: slow pixel shift
      this.burnIn.next -= dt;
      if (this.burnIn.next <= 0) {
        const amp = 6 * this.dpr;
        this.burnIn.x = (Math.random() * 2 - 1) * amp;
        this.burnIn.y = (Math.random() * 2 - 1) * amp;
        this.burnIn.next = 90 + Math.random() * 60;
      }

      // Idle behaviors
      if (this.state === "idle") {
        this.nextIdle -= dt;
        if (this.nextIdle <= 0) {
          this._runIdle();
          this.nextIdle = 4 + Math.random() * 9;
        }
      } else if (this.state === "listening") {
        if (Math.random() < dt * 0.4) this.setEmotion("curiosity");
      } else if (this.state === "thinking") {
        if (Math.random() < dt * 0.25) {
          this.gazeTarget.x = (Math.random() * 2 - 1) * 0.55;
          this.gazeTarget.y = -0.15 - Math.random() * 0.25;
        }
      }

      // Micro saccades when no camera gaze
      if (Math.abs(this.gazeTarget.x) < 0.05 && this.state === "idle") {
        if (Math.random() < dt * 0.35) {
          this.gazeTarget.x = (Math.random() * 2 - 1) * 0.35;
          this.gazeTarget.y = (Math.random() * 2 - 1) * 0.2;
        }
      }
      if (this.curiosityHold > 0) this.curiosityHold -= dt;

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
        // soft "almost sleep" droop without leaving idle
        this.setEmotion("boredom");
        this.blink = 0.55;
      } else {
        this.setEmotion("neutral");
      }
    }

    draw() {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      const p = this.currentParams();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Background atmosphere
      const g = ctx.createRadialGradient(
        w * 0.5,
        h * 0.45,
        h * 0.05,
        w * 0.5,
        h * 0.5,
        h * 0.75
      );
      g.addColorStop(0, this.palette.bg1);
      g.addColorStop(1, this.palette.bg0);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(this.burnIn.x, this.burnIn.y);

      const breathScale = 1 + Math.sin(this.breath) * 0.012;
      const cx = w * 0.5;
      const cy = h * 0.48;
      const faceR = Math.min(w, h) * 0.34 * breathScale;

      // Soft face plate glow
      ctx.beginPath();
      ctx.arc(cx, cy, faceR * 1.15, 0, Math.PI * 2);
      ctx.fillStyle = this.palette.glow;
      ctx.filter = this.quality === "low" ? "none" : "blur(24px)";
      ctx.fill();
      ctx.filter = "none";

      // Face disk
      ctx.beginPath();
      ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
      const fg = ctx.createLinearGradient(cx, cy - faceR, cx, cy + faceR);
      fg.addColorStop(0, "#243556");
      fg.addColorStop(1, this.palette.skin);
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.lineWidth = faceR * 0.03;
      ctx.strokeStyle = "rgba(124,240,195,0.25)";
      ctx.stroke();

      const eyeY = cy - faceR * 0.12;
      const eyeSep = faceR * 0.42;
      const eyeW = faceR * 0.28;
      const eyeH = faceR * 0.22 * (1 - p.lid * 0.85);
      const blinkClose = this.state === "sleep" ? 1 : clamp(this.blink * 1.2, 0, 1);
      const open = 1 - blinkClose;

      this._drawEye(cx - eyeSep, eyeY, eyeW, eyeH * open, p, -1);
      this._drawEye(cx + eyeSep, eyeY, eyeW, eyeH * open, p, 1);

      // Brows
      this._drawBrow(cx - eyeSep, eyeY - eyeH * 1.4, eyeW, p.brow, -1);
      this._drawBrow(cx + eyeSep, eyeY - eyeH * 1.4, eyeW, p.brow, 1);

      // Mouth — audio reactive when speaking
      const mouthOpen =
        this.state === "speaking"
          ? 0.25 + this.audioLevel * 0.75 + Math.abs(Math.sin(this.time * 14)) * 0.12
          : Math.abs(p.mouth);
      const smile = p.mouth;
      this._drawMouth(cx, cy + faceR * 0.38, faceR * 0.34, mouthOpen, smile);

      // Cheek sparkles / excitement
      if (p.sparkle > 0.4) {
        ctx.fillStyle = `rgba(255,255,255,${0.15 * p.sparkle})`;
        for (let i = 0; i < 6; i++) {
          const a = this.time * 1.5 + i;
          const sx = cx + Math.cos(a) * faceR * 0.85;
          const sy = cy + Math.sin(a * 1.3) * faceR * 0.55;
          ctx.beginPath();
          ctx.arc(sx, sy, 2 * this.dpr * p.sparkle, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Touch ripples
      for (const r of this.touchRipples) {
        ctx.beginPath();
        ctx.arc(r.x * w, r.y * h, r.r * Math.min(w, h), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(124,240,195,${r.life * 0.7})`;
        ctx.lineWidth = 3 * this.dpr;
        ctx.stroke();
      }

      // Sleep Zzz
      if (this.state === "sleep") {
        ctx.fillStyle = "rgba(200,220,255,0.55)";
        ctx.font = `${faceR * 0.22}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillText("z", cx + faceR * 0.55, cy - faceR * 0.3 - Math.sin(this.time) * 8);
        ctx.fillText("z", cx + faceR * 0.7, cy - faceR * 0.5 - Math.sin(this.time + 1) * 8);
      }

      ctx.restore();
    }

    _drawEye(x, y, ew, eh, p, side) {
      const ctx = this.ctx;
      if (eh < 1) return;
      ctx.save();
      // White
      ctx.beginPath();
      ctx.ellipse(x, y, ew, Math.max(eh, 1), 0, 0, Math.PI * 2);
      ctx.fillStyle = this.palette.eyeWhite;
      ctx.fill();

      const pupilR = Math.min(ew, eh) * 0.55 * p.pupilScale;
      const maxOffX = ew - pupilR * 1.1;
      const maxOffY = eh - pupilR * 1.1;
      const px = x + this.gaze.x * maxOffX * 0.85;
      const py = y + this.gaze.y * maxOffY * 0.85;

      // Iris
      const ig = ctx.createRadialGradient(px, py, pupilR * 0.2, px, py, pupilR);
      ig.addColorStop(0, this.palette.iris);
      ig.addColorStop(1, this.palette.irisInner);
      ctx.beginPath();
      ctx.arc(px, py, pupilR, 0, Math.PI * 2);
      ctx.fillStyle = ig;
      ctx.fill();

      // Pupil
      ctx.beginPath();
      ctx.arc(px, py, pupilR * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = this.palette.pupil;
      ctx.fill();

      // Highlight
      ctx.beginPath();
      ctx.arc(px - pupilR * 0.25, py - pupilR * 0.3, pupilR * 0.18, 0, Math.PI * 2);
      ctx.fillStyle = this.palette.highlight;
      ctx.fill();

      // Upper lid shade
      ctx.beginPath();
      ctx.ellipse(x, y - eh * 0.15, ew * 1.02, eh * 0.55, 0, Math.PI, 0);
      ctx.fillStyle = "rgba(10,16,28,0.25)";
      ctx.fill();
      ctx.restore();
    }

    _drawBrow(x, y, ew, brow, side) {
      const ctx = this.ctx;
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

    _drawMouth(x, y, mw, open, smile) {
      const ctx = this.ctx;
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
      ctx.fillStyle = this.palette.mouth;
      ctx.fill();
      if (open > 0.35) {
        ctx.beginPath();
        ctx.ellipse(x, y + mh * 0.25, mw * 0.45, mh * 0.35, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(20,8,16,0.65)";
        ctx.fill();
      }
      ctx.restore();
    }
  }

  global.CompanionFace = CompanionFace;
  global.COMPANION_EMOTIONS = Object.keys(EMOTIONS);
})(window);
