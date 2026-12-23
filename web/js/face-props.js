/**
 * Pocket Companion 2.3 — Face Props Director.
 * Original vector prop animations drawn directly on the main face canvas
 * (post-render overlay). No images, no external assets, no DOM widgets.
 */
(function (global) {
  "use strict";

  const VERSION = "2.3.0-rc3";

  // Priority: higher wins if a prop is already playing. Social/celebration
  // cues outrank quiet check-ins. Durations are milliseconds.
  const PROPS = {
    burger: { label: "Hamburger bite", emotion: "happiness", reaction: "munch", sound: "eat", priority: 6, cooldown: 30000, duration: 2600 },
    sip: { label: "Sip a drink", emotion: "happiness", reaction: "sip", sound: "sip", priority: 6, cooldown: 30000, duration: 2000 },
    cheers: { label: "Clink glasses", emotion: "excitement", reaction: "cheers", sound: "cheers", priority: 8, cooldown: 50000, duration: 2400 },
    popcorn: { label: "Popcorn", emotion: "excitement", reaction: "munch", sound: "eat", priority: 7, cooldown: 50000, duration: 3000 },
    yawn: { label: "Yawn", emotion: "boredom", reaction: "sleepy", sound: "sleepy", priority: 2, cooldown: 120000, duration: 2500 },
    sleep: { label: "Sleep", emotion: "sleep", reaction: "sleepy", sound: "sleepy", priority: 1, cooldown: 120000, duration: 3400 },
    cake: { label: "Birthday cake", emotion: "excitement", reaction: "celebrate", sound: "celebrate", priority: 9, cooldown: 75000, duration: 3300 },
    notes: { label: "Musical notes", emotion: "happiness", reaction: "appreciate", sound: "appreciate", priority: 5, cooldown: 40000, duration: 2900 },
    pet: { label: "Playful pet", emotion: "happiness", reaction: "appreciate", sound: "appreciate", priority: 5, cooldown: 40000, duration: 2600 },
    curious: { label: "Curiosity", emotion: "curiosity", reaction: "listening", sound: "curious", priority: 4, cooldown: 45000, duration: 2300 },
    surprise: { label: "Surprise", emotion: "surprise", reaction: "surprised", sound: "curious", priority: 5, cooldown: 50000, duration: 2000 },
    laugh: { label: "Laughter", emotion: "happiness", reaction: "laugh", sound: "excited", priority: 4, cooldown: 45000, duration: 2300 },
    celebrate: { label: "Celebration", emotion: "excitement", reaction: "celebrate", sound: "excited", priority: 10, cooldown: 60000, duration: 3300 },
    read: { label: "Reading", emotion: "curiosity", reaction: "listening", sound: "curious", priority: 4, cooldown: 55000, duration: 2500 },
    clap: { label: "Clap", emotion: "happiness", reaction: "appreciate", sound: "appreciate", priority: 5, cooldown: 35000, duration: 2100 },
    focus: { label: "Focus check-in", emotion: "thinking", reaction: "ok_focus", sound: "focus", priority: 3, cooldown: 80000, duration: 2500 },
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  };
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeIn = (t) => Math.pow(clamp(t, 0, 1), 2.2);
  function rnd(i, seed) {
    const x = Math.sin((i + 1) * 127.1 + (seed || 1) * 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function rr(ctx, x, y, w, h, r) {
    const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
  function circle(ctx, x, y, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw || 2;
      ctx.stroke();
    }
  }
  function star(ctx, x, y, r, fill, points, rot) {
    const n = points || 5;
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const rad = i % 2 ? r * 0.42 : r;
      const a = (Math.PI * i) / n - Math.PI / 2 + (rot || 0);
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill || "#ffd97a";
    ctx.fill();
  }
  function text(ctx, str, x, y, size, color, weight, rot, align) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.font = `${weight || 800} ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = align || "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color || "#fff";
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }
  function sparkles(ctx, t, seed, count, radius, color) {
    for (let i = 0; i < (count || 8); i++) {
      const a = rnd(i, seed) * Math.PI * 2 + t * 0.4;
      const d = radius * (0.35 + rnd(i + 30, seed) * 0.65);
      const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 4 + i));
      star(ctx, Math.cos(a) * d, Math.sin(a) * d, (3.2 + rnd(i + 7, seed) * 4) * tw, color || "#ffe7a0", 4, a);
    }
  }

  // ---------- individual original props (coordinates: face radius = 100) ----------
  const DRAW = {
    burger(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = smooth(p / 0.16);
      const outT = 1 - smooth((p - 0.86) / 0.14);
      const y = lerp(150, 64, easeOut(inT)) - 8 * Math.sin(inT * Math.PI);
      const scale = 1.12 * lerp(0.55, 1, easeOut(inT)) * lerp(1, 0.9, 1 - outT);
      ctx.save();
      ctx.globalAlpha *= outT;
      ctx.translate(0, y);
      ctx.scale(scale, scale);
      ctx.rotate(-0.04 + Math.sin(t * 5) * 0.025);

      const bites = Math.min(5, Math.floor(p * 5.6));
      // Bitten silhouette: outer rounded rect minus circular bite holes.
      let clipped = false;
      try {
        if (typeof Path2D !== "undefined") {
          const path = new Path2D();
          path.rect(-64, -46, 128, 92);
          for (let i = 0; i < bites; i++) {
            const by = -32 + i * 17;
            const bx = 48 + (i % 2 ? 5 : 0);
            path.moveTo(bx + 22, by);
            path.arc(bx, by, 22, 0, Math.PI * 2, true);
          }
          ctx.clip(path, "evenodd");
          clipped = true;
        }
      } catch {}
      if (!clipped) {
        rr(ctx, -64, -46, 128, 92, 26);
        ctx.clip();
      }
      // bottom bun
      rr(ctx, -60, 10, 120, 34, 16);
      ctx.fillStyle = "#c9863c";
      ctx.fill();
      ctx.fillStyle = "#a86a2c";
      ctx.fillRect(-58, 30, 116, 8);
      // patty
      rr(ctx, -64, -4, 128, 24, 12);
      ctx.fillStyle = "#6f3f23";
      ctx.fill();
      ctx.fillStyle = "rgba(255,205,140,0.18)";
      for (let i = 0; i < 9; i++) ctx.fillRect(-52 + i * 12, -1 + (i % 3), 5, 3);
      // cheese
      ctx.beginPath();
      ctx.moveTo(-62, 2);
      ctx.lineTo(62, 2);
      ctx.lineTo(48, 14);
      ctx.lineTo(24, 8);
      ctx.lineTo(2, 18);
      ctx.lineTo(-22, 9);
      ctx.lineTo(-46, 15);
      ctx.closePath();
      ctx.fillStyle = "#ffc63d";
      ctx.fill();
      // lettuce
      ctx.beginPath();
      ctx.moveTo(-64, -8);
      for (let i = 0; i <= 10; i++) {
        const x = -64 + i * 12.8;
        ctx.quadraticCurveTo(x + 6.4, i % 2 ? -18 : 0, x + 12.8, -8);
      }
      ctx.lineTo(64, 0);
      ctx.lineTo(-64, 0);
      ctx.closePath();
      ctx.fillStyle = "#65c466";
      ctx.fill();
      // top bun
      ctx.beginPath();
      ctx.moveTo(-62, -8);
      ctx.bezierCurveTo(-62, -58, 62, -58, 62, -8);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -52, 0, -8);
      g.addColorStop(0, "#f6c569");
      g.addColorStop(1, "#d9963f");
      ctx.fillStyle = g;
      ctx.fill();
      // sesame seeds
      ctx.fillStyle = "#fff3d0";
      for (let i = 0; i < 11; i++) {
        const sx = -46 + rnd(i, seed) * 92;
        const sy = -38 + rnd(i + 20, seed) * 22;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rnd(i + 9, seed) * Math.PI);
        ctx.beginPath();
        ctx.ellipse(0, 0, 4, 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // crumbs falling from the bitten edge
      if (bites > 0) {
        const crumbT = (p * 2.2) % 1;
        for (let i = 0; i < 16; i++) {
          const phase = (crumbT + rnd(i, seed)) % 1;
          const cx = 40 + rnd(i + 5, seed) * 26;
          const cy = 24 + phase * 76;
          const alpha = (1 - phase) * 0.95;
          ctx.save();
          ctx.globalAlpha *= alpha;
          ctx.translate(cx + Math.sin(phase * 9 + i) * 7, cy);
          ctx.rotate(phase * 7 + i);
          ctx.fillStyle = i % 3 === 0 ? "#ffc63d" : i % 3 === 1 ? "#f6c569" : "#65c466";
          rr(ctx, -3.5, -2.5, 7 + rnd(i, seed) * 3, 5, 2);
          ctx.fill();
          ctx.restore();
        }
      }
    },

    sip(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = smooth(p / 0.2);
      const tilt = smooth(p / 0.28) * 0.5 - smooth((p - 0.68) / 0.32) * 0.5;
      const x = lerp(118, 38, easeOut(inT));
      const y = lerp(126, 38, easeOut(inT)) - Math.sin(clamp((p - 0.2) / 0.5, 0, 1) * Math.PI) * 4;
      const outT = 1 - smooth((p - 0.84) / 0.16);
      ctx.save();
      ctx.globalAlpha *= outT;
      ctx.translate(x, y);
      ctx.rotate(tilt);
      const scale = 1.08;
      ctx.scale(scale, scale);
      // straw reaching to the mouth (rotates back toward center)
      ctx.save();
      ctx.rotate(-tilt * 0.9);
      ctx.strokeStyle = "#ff8f8f";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-2, -32);
      ctx.lineTo(-6, -62);
      ctx.lineTo(-46, -84);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-2, -36);
      ctx.lineTo(-5, -60);
      ctx.stroke();
      ctx.restore();
      // cup body
      ctx.beginPath();
      ctx.moveTo(-34, -30);
      ctx.lineTo(34, -30);
      ctx.lineTo(25, 52);
      ctx.quadraticCurveTo(0, 60, -25, 52);
      ctx.closePath();
      const cg = ctx.createLinearGradient(-34, 0, 34, 0);
      cg.addColorStop(0, "rgba(235,250,255,0.92)");
      cg.addColorStop(0.55, "rgba(170,225,245,0.82)");
      cg.addColorStop(1, "rgba(225,248,255,0.9)");
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = "rgba(120,210,240,0.9)";
      ctx.lineWidth = 3;
      ctx.stroke();
      // liquid
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-31, -10);
      ctx.lineTo(31, -10);
      ctx.lineTo(24, 49);
      ctx.quadraticCurveTo(0, 56, -24, 49);
      ctx.closePath();
      ctx.clip();
      const level = lerp(6, 34, smooth(clamp(p / 0.8, 0, 1)));
      const lg = ctx.createLinearGradient(0, -20, 0, 54);
      lg.addColorStop(0, "#ffb46b");
      lg.addColorStop(1, "#ff7b7b");
      ctx.fillStyle = lg;
      ctx.fillRect(-36, -18 + level, 72, 80);
      ctx.restore();
      // lid + bubbles
      rr(ctx, -38, -36, 76, 10, 5);
      ctx.fillStyle = "#d7f3ff";
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        const bp = (p * 2 + rnd(i, seed)) % 1;
        circle(ctx, -18 + rnd(i + 4, seed) * 36, 34 - bp * 46, 2 + rnd(i, seed) * 2, "rgba(255,255,255,0.7)");
      }
      ctx.restore();
    },

    cheers(ctx, t, dur, seed) {
      const p = t / dur;
      const rise = easeOut(clamp(p / 0.34, 0, 1)) * (1 - easeIn(clamp((p - 0.82) / 0.18, 0, 1)));
      const meet = smooth(clamp((p - 0.2) / 0.24, 0, 1)) * (1 - smooth(clamp((p - 0.55) / 0.3, 0, 1)));
      const clinkT = clamp((p - 0.46) / 0.2, 0, 1);
      const drawGlass = (side) => {
        ctx.save();
        const gx = side * lerp(112, 34, meet);
        const gy = lerp(140, 18, rise) - meet * 6;
        ctx.translate(gx, gy);
        ctx.rotate(side * lerp(0.26, 0.56, meet));
        // bowl
        ctx.beginPath();
        ctx.moveTo(-30, -44);
        ctx.quadraticCurveTo(-36, 18, 0, 24);
        ctx.quadraticCurveTo(36, 18, 30, -44);
        ctx.closePath();
        ctx.fillStyle = "rgba(205,235,255,0.28)";
        ctx.fill();
        ctx.strokeStyle = "rgba(220,245,255,0.95)";
        ctx.lineWidth = 4;
        ctx.stroke();
        // drink
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(-25, -44);
        ctx.quadraticCurveTo(-30, 10, 0, 16);
        ctx.quadraticCurveTo(30, 10, 25, -44);
        ctx.closePath();
        ctx.clip();
        const lg = ctx.createLinearGradient(0, -44, 0, 18);
        lg.addColorStop(0, side < 0 ? "#ffd36b" : "#ff9ad2");
        lg.addColorStop(1, side < 0 ? "#ff9d4d" : "#c678ff");
        ctx.fillStyle = lg;
        ctx.fillRect(-36, -22, 72, 44);
        ctx.restore();
        // bubbles
        for (let i = 0; i < 4; i++) {
          const bp = (t * 1.7 + rnd(i, seed + (side > 0 ? 5 : 0))) % 1;
          circle(ctx, -14 + rnd(i + 3, seed) * 28, 6 - bp * 38, 2 + rnd(i, seed) * 2, "rgba(255,255,255,0.75)");
        }
        // stem + base
        ctx.strokeStyle = "rgba(225,246,255,0.95)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, 24);
        ctx.lineTo(0, 58);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-24, 60);
        ctx.quadraticCurveTo(0, 68, 24, 60);
        ctx.stroke();
        // rim highlight
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-30, -44);
        ctx.lineTo(30, -44);
        ctx.stroke();
        ctx.restore();
      };
      drawGlass(-1);
      drawGlass(1);
      if (clinkT > 0 && clinkT < 1) {
        ctx.save();
        ctx.globalAlpha *= 1 - Math.abs(clinkT * 2 - 1);
        const r = 10 + clinkT * 54;
        star(ctx, 0, -8, r * 0.6, "#fff4c2", 8, clinkT * 0.8);
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI * 2 * i) / 8 + 0.3;
          ctx.strokeStyle = "rgba(255,245,200,0.9)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r * 0.55, -8 + Math.sin(a) * r * 0.55);
          ctx.lineTo(Math.cos(a) * r, -8 + Math.sin(a) * r);
          ctx.stroke();
        }
        ctx.restore();
      }
    },

    popcorn(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.18, 0, 1));
      const outT = 1 - smooth((p - 0.86) / 0.14);
      const y = lerp(140, 74, inT);
      ctx.save();
      ctx.globalAlpha *= outT;
      // tub
      ctx.save();
      ctx.translate(0, y);
      ctx.rotate(-0.045 + Math.sin(t * 6) * 0.03);
      ctx.beginPath();
      ctx.moveTo(-48, -26);
      ctx.lineTo(48, -26);
      ctx.lineTo(38, 46);
      ctx.lineTo(-38, 46);
      ctx.closePath();
      ctx.fillStyle = "#fff6ec";
      ctx.fill();
      ctx.save();
      ctx.clip();
      for (let i = -3; i <= 3; i += 2) {
        ctx.fillStyle = "#ef4f5f";
        ctx.beginPath();
        ctx.moveTo(i * 16 - 10, -28);
        ctx.lineTo(i * 16 + 10, -28);
        ctx.lineTo(i * 16 + 3, 48);
        ctx.lineTo(i * 16 - 17, 48);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = "#c93d4c";
      ctx.lineWidth = 3;
      ctx.stroke();
      // popcorn mound
      for (let i = 0; i < 10; i++) {
        const kx = -40 + i * 9;
        const ky = -34 - rnd(i, seed) * 10;
        circle(ctx, kx, ky, 9 + rnd(i + 3, seed) * 4, i % 2 ? "#fff3c4" : "#ffe7a0", "#e4b95f", 1.5);
      }
      ctx.restore();
      // popping kernels
      for (let i = 0; i < 16; i++) {
        const start = rnd(i, seed) * 0.55;
        const kp = clamp((p - start) / 0.6, 0, 1);
        if (kp <= 0 || kp >= 1) continue;
        const angle = -Math.PI / 2 + (rnd(i + 11, seed) - 0.5) * 2.2;
        const speed = 90 + rnd(i + 5, seed) * 95;
        const px = Math.cos(angle) * speed * kp;
        const py = y - 36 + Math.sin(angle) * speed * kp + 115 * kp * kp;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(kp * 7 + i);
        ctx.globalAlpha *= 1 - kp * kp * 0.6;
        const kr = 7 + rnd(i, seed) * 6;
        circle(ctx, -kr * 0.35, 0, kr * 0.7, "#fff3c4", "#e2b75b", 1.2);
        circle(ctx, kr * 0.35, -kr * 0.25, kr * 0.62, "#ffe9a8", "#e2b75b", 1.2);
        circle(ctx, 0, kr * 0.3, kr * 0.7, "#fffbdf", "#e2b75b", 1.2);
        ctx.restore();
      }
      ctx.restore();
    },

    yawn(ctx, t, dur, seed) {
      const p = t / dur;
      const open = Math.sin(clamp(p / 0.86, 0, 1) * Math.PI);
      const k = 0.25 + 0.75 * open;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, open * 2.2) * (1 - smooth((p - 0.9) / 0.1));
      // A big sleepy mouth overlay covers the base mouth area.
      ctx.save();
      ctx.translate(0, 38);
      ctx.scale(1, 0.25 + 0.95 * k);
      const mg = ctx.createRadialGradient(0, -8, 4, 0, 0, 40);
      mg.addColorStop(0, "#371428");
      mg.addColorStop(1, "#140812");
      circle(ctx, 0, 0, 33, null, "rgba(255,190,205,0.35)", 4);
      ctx.fillStyle = "#1e0b17";
      ctx.beginPath();
      ctx.ellipse(0, 0, 32, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e86886";
      ctx.beginPath();
      ctx.ellipse(0, 18, 20, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // finger / hand over mouth edge (stylized mitten)
      ctx.save();
      ctx.translate(-42, 40 + Math.sin(t * 5) * 2);
      ctx.rotate(-0.3);
      rr(ctx, -12, -8, 40, 22, 11);
      ctx.fillStyle = "rgba(190,225,255,0.9)";
      ctx.fill();
      ctx.restore();
      // tear and sleepy arcs
      const tp = (p * 2.4) % 1;
      ctx.save();
      ctx.globalAlpha *= 1 - tp;
      ctx.translate(-46 + tp * 6, -26 + tp * 14);
      ctx.rotate(-0.5);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(7, 3, 0, 8);
      ctx.quadraticCurveTo(-7, 3, 0, -8);
      ctx.fillStyle = "#8fdcff";
      ctx.fill();
      ctx.restore();
      text(ctx, "Y", -58, -28 - 6 * open, 22, "rgba(255,225,170,0.9)", 800, -0.2);
      text(ctx, "A", -70, -46 - 6 * open, 17, "rgba(255,225,170,0.75)", 800, -0.3);
      text(ctx, "W", -80, -60 - 6 * open, 13, "rgba(255,225,170,0.55)", 800, -0.4);
      ctx.restore();
    },

    sleep(ctx, t, dur, seed, pal, reduced) {
      const p = t / dur;
      const a = Math.min(1, p / 0.12) * (1 - smooth((p - 0.86) / 0.14));
      ctx.save();
      ctx.globalAlpha *= a;
      // crescent moon top-left
      const mx = -78 + Math.sin(t * 1.2) * 3;
      const my = -6 + Math.cos(t * 1.1) * 2;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(-0.35);
      ctx.fillStyle = "#ffe6a0";
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0.35, Math.PI * 2 - 0.35, false);
      ctx.arc(10, -4, 21, Math.PI * 2 - 0.6, 0.6, true);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // pillow under the chin
      ctx.save();
      ctx.translate(0, 112);
      rr(ctx, -70, -22, 140, 42, 20);
      const pg = ctx.createLinearGradient(0, -22, 0, 20);
      pg.addColorStop(0, "#dfeaff");
      pg.addColorStop(1, "#9db7e8");
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-52, -8);
      ctx.quadraticCurveTo(0, 2, 52, -8);
      ctx.strokeStyle = "rgba(110,140,200,0.5)";
      ctx.stroke();
      ctx.restore();
      // rising zzz
      const drift = reduced ? 0 : (t * 16) % 26;
      for (let i = 0; i < 3; i++) {
        const zx = 56 + i * 18 + Math.sin(t * 1.5 + i) * 5;
        const zy = -16 - i * 27 - drift * 0.35;
        const alpha = clamp(1 - i * 0.22, 0.3, 1) * (0.7 + 0.3 * Math.sin(t * 2 + i));
        ctx.globalAlpha = a * alpha;
        text(ctx, "z", zx, zy, 24 + i * 8, "#cfe6ff", 800, 0.12 * i);
      }
      ctx.globalAlpha = a;
      sparkles(ctx, reduced ? 0 : t, seed, 6, 105, "rgba(220,235,255,0.8)");
      ctx.restore();
    },

    cake(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.16, 0, 1));
      const outT = 1 - smooth((p - 0.88) / 0.12);
      const bob = Math.sin(t * 3) * 2;
      ctx.save();
      ctx.globalAlpha *= outT;
      ctx.translate(0, lerp(150, 74, inT) + bob);
      ctx.scale(1.12, 1.12);
      // plate
      ctx.beginPath();
      ctx.ellipse(0, 42, 84, 13, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#cfe5ff";
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, 39, 70, 9, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#eef7ff";
      ctx.fill();
      // bottom tier
      rr(ctx, -56, -2, 112, 42, 10);
      ctx.fillStyle = "#ffd0dd";
      ctx.fill();
      ctx.fillStyle = "#f4a7bf";
      ctx.fillRect(-56, 28, 112, 10);
      // frosting drips
      ctx.fillStyle = "#fff8ef";
      ctx.beginPath();
      ctx.moveTo(-56, -2);
      ctx.lineTo(56, -2);
      ctx.lineTo(56, 8);
      for (let i = 5; i >= -5; i--) {
        ctx.quadraticCurveTo(i * 10.5 + 5, 26 + (i % 2 ? 8 : 0), i * 10.5 - 5, 8);
      }
      ctx.closePath();
      ctx.fill();
      // top tier
      rr(ctx, -38, -34, 76, 34, 9);
      ctx.fillStyle = "#ffe1ea";
      ctx.fill();
      ctx.fillStyle = "#ffb3c8";
      ctx.fillRect(-38, -10, 76, 8);
      // sprinkles
      for (let i = 0; i < 12; i++) {
        const sx = -46 + rnd(i, seed) * 92;
        const sy = 4 + rnd(i + 9, seed) * 26;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rnd(i + 2, seed) * 3);
        rr(ctx, -3, -1, 6, 2.4, 1.2);
        ctx.fillStyle = ["#7cf0c3", "#8fb6ff", "#ffd36b", "#ff8fb0"][i % 4];
        ctx.fill();
        ctx.restore();
      }
      // candle
      rr(ctx, -5, -66, 10, 34, 4);
      ctx.fillStyle = "#8fb6ff";
      ctx.fill();
      ctx.fillStyle = "#f4f8ff";
      for (let i = 0; i < 3; i++) ctx.fillRect(-5, -60 + i * 10, 10, 4);
      // flame
      const fl = Math.sin(t * 13) * 2.4;
      ctx.save();
      ctx.translate(0, -76);
      const fg = ctx.createRadialGradient(0, 4, 1, 0, 0, 20);
      fg.addColorStop(0, "#fffbe0");
      fg.addColorStop(0.45, "#ffd35c");
      fg.addColorStop(1, "rgba(255,120,60,0)");
      circle(ctx, fl * 0.4, 0, 19, fg);
      ctx.beginPath();
      ctx.moveTo(fl, -15);
      ctx.quadraticCurveTo(11 + fl, 0, 0, 9);
      ctx.quadraticCurveTo(-11 + fl, 0, fl, -15);
      ctx.fillStyle = "#ffd15c";
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(fl * 0.6, -6);
      ctx.quadraticCurveTo(5, 2, 0, 7);
      ctx.quadraticCurveTo(-5, 2, fl * 0.6, -6);
      ctx.fillStyle = "#fff7d0";
      ctx.fill();
      ctx.restore();
      ctx.restore();
      // confetti/streamers burst on the celebration beat
      const burst = clamp((p - 0.5) / 0.45, 0, 1);
      if (burst > 0) {
        for (let i = 0; i < 26; i++) {
          const a = rnd(i, seed) * Math.PI * 2;
          const d = 55 + burst * (70 + rnd(i + 4, seed) * 80);
          const x = Math.cos(a) * d;
          const y = -20 + Math.sin(a) * d * 0.7 - burst * 20 + burst * burst * 90;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(burst * 6 + i);
          ctx.globalAlpha *= 1 - burst * 0.65;
          ctx.fillStyle = ["#ffd36b", "#7cf0c3", "#ff8fb0", "#8fb6ff", "#ffe6a0"][i % 5];
          rr(ctx, -4, -2.5, 8, 5, 2);
          ctx.fill();
          ctx.restore();
        }
      }
    },

    notes(ctx, t, dur, seed) {
      const p = t / dur;
      const a = Math.min(1, p / 0.12) * (1 - smooth((p - 0.82) / 0.18));
      ctx.save();
      ctx.globalAlpha *= a;
      const colors = ["#8fe7ff", "#ffd36b", "#ff9ad2", "#7cf0c3", "#b9a6ff"];
      for (let i = 0; i < 7; i++) {
        const st = rnd(i, seed) * 0.35;
        const kp = clamp((p - st) / 0.72, 0, 1);
        if (kp <= 0) continue;
        const side = i % 2 ? 1 : -1;
        const x = side * (34 + rnd(i + 3, seed) * 86) + Math.sin(t * 3 + i * 1.7) * 12;
        const y = 70 - kp * (140 + rnd(i, seed) * 35) + Math.sin(t * 4 + i) * 5;
        const size = 0.75 + rnd(i + 8, seed) * 0.55;
        const alpha = (1 - kp * kp * 0.45) * (0.55 + 0.45 * Math.abs(Math.sin(t * 5 + i)));
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(t * 3 + i) * 0.22);
        ctx.scale(size, size);
        ctx.globalAlpha *= alpha;
        const col = colors[i % colors.length];
        // note head
        ctx.beginPath();
        ctx.ellipse(0, 0, 12, 8.5, -0.35, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        // stem
        ctx.strokeStyle = col;
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(10, -3);
        ctx.lineTo(10, -42);
        ctx.stroke();
        // flag (beamed pairs on some)
        if (i % 3 === 0) {
          ctx.beginPath();
          ctx.moveTo(10, -42);
          ctx.quadraticCurveTo(34, -34, 24, -12);
          ctx.lineWidth = 5;
          ctx.stroke();
        } else if (i % 3 === 1) {
          ctx.beginPath();
          ctx.moveTo(10, -42);
          ctx.lineTo(28, -46);
          ctx.lineTo(28, -34);
          ctx.lineTo(10, -30);
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.fill();
        }
        ctx.restore();
      }
      // sound arcs from the lower corners
      ctx.strokeStyle = "rgba(160,225,255,0.35)";
      ctx.lineWidth = 3;
      for (let j = 0; j < 3; j++) {
        const r = 40 + j * 16 + Math.sin(t * 4 + j) * 3;
        ctx.beginPath();
        ctx.arc(-72, 84, r, -Math.PI * 0.72, -Math.PI * 0.28);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(72, 84, r, Math.PI * 1.28, Math.PI * 1.72);
        ctx.stroke();
      }
      sparkles(ctx, t, seed + 3, 6, 106, "rgba(200,235,255,0.75)");
      ctx.restore();
    },

    pet(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.16, 0, 1));
      const outT = 1 - smooth((p - 0.86) / 0.14);
      ctx.save();
      ctx.globalAlpha *= outT;
      // bouncing ball on the left
      const bx = -66 + Math.sin(t * 4.2) * 8;
      const by = 42 - Math.abs(Math.sin(t * 4.6)) * 34 * inT;
      circle(ctx, bx, by, 15, "#ff8f8f", "#ffd0d0", 3);
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, by, 8, 0.2 + t * 3, 2.4 + t * 3);
      ctx.stroke();
      // paw lifting and waving at bottom center
      const pawY = lerp(150, 84, inT);
      const wave = Math.sin(t * 7) * 0.18;
      ctx.save();
      ctx.translate(0, pawY);
      ctx.rotate(wave);
      ctx.scale(1.05, 1.05);
      const fur = "#ffd7a8";
      const pad = "#ff9aad";
      // pad
      ctx.beginPath();
      ctx.ellipse(0, 4, 30, 23, 0, 0, Math.PI * 2);
      ctx.fillStyle = fur;
      ctx.fill();
      ctx.strokeStyle = "#b77b4d";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 9, 15, 11, 0, 0, Math.PI * 2);
      ctx.fillStyle = pad;
      ctx.fill();
      // toes
      for (let i = 0; i < 4; i++) {
        const a = -1.05 + i * 0.7;
        const tx = Math.sin(a) * 25;
        const ty = -17 - Math.cos(a) * 8;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.ellipse(0, 0, 8, 11, 0, 0, Math.PI * 2);
        ctx.fillStyle = fur;
        ctx.fill();
        ctx.strokeStyle = "#b77b4d";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 1, 4, 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = pad;
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      // hearts floating up on the right
      for (let i = 0; i < 4; i++) {
        const hp = clamp(((p - rnd(i, seed) * 0.3) / 0.72), 0, 1);
        if (hp <= 0) continue;
        const hx = 54 + rnd(i + 3, seed) * 32 + Math.sin(t * 3 + i) * 6;
        const hy = 44 - hp * 88;
        const s = (0.65 + rnd(i + 5, seed) * 0.5) * (0.6 + 0.4 * Math.sin(clamp(hp * 1.6, 0, 1) * Math.PI));
        ctx.save();
        ctx.translate(hx, hy);
        ctx.scale(s, s);
        ctx.rotate(Math.sin(t * 3 + i) * 0.25);
        ctx.globalAlpha *= 1 - hp * 0.55;
        ctx.beginPath();
        ctx.moveTo(0, 12);
        ctx.bezierCurveTo(-22, -4, -12, -20, 0, -8);
        ctx.bezierCurveTo(12, -20, 22, -4, 0, 12);
        ctx.closePath();
        ctx.fillStyle = i % 2 ? "#ff8fb0" : "#ffb3c8";
        ctx.fill();
        ctx.restore();
      }
      sparkles(ctx, t, seed, 5, 100, "rgba(255,225,170,0.75)");
      ctx.restore();
    },

    curious(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.18, 0, 1));
      const outT = 1 - smooth((p - 0.86) / 0.14);
      ctx.save();
      ctx.globalAlpha *= outT;
      // magnifying glass hovering by the right eye
      const mx = lerp(130, 60, inT) + Math.sin(t * 3.4) * 5;
      const my = lerp(60, 6, inT) + Math.cos(t * 3) * 4;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(-0.55 + Math.sin(t * 2.4) * 0.12);
      ctx.strokeStyle = "#ffd36b";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 24);
      ctx.lineTo(16, 56);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(150,225,255,0.22)";
      ctx.fill();
      ctx.strokeStyle = "#bfeaff";
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-8, -8, 13, Math.PI * 0.9, Math.PI * 1.5);
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
      // question marks
      const qs = [
        { x: -70, y: -22, r: 0.2, s: 34, c: "#ffd36b" },
        { x: -48, y: -58, r: -0.2, s: 24, c: "#8fe7ff" },
        { x: 88, y: -50, r: 0.25, s: 20, c: "#ff9ad2" },
      ];
      for (let i = 0; i < qs.length; i++) {
        const q = qs[i];
        const bob = Math.sin(t * 4 + i * 1.4) * 5;
        const pop = clamp((p * 4 - i * 0.5), 0, 1);
        ctx.save();
        ctx.globalAlpha *= pop;
        text(ctx, "?", q.x, q.y + bob, q.s * (0.7 + 0.3 * pop), q.c, 800, q.r + Math.sin(t * 3 + i) * 0.08);
        ctx.restore();
      }
      sparkles(ctx, t, seed, 5, 108, "rgba(180,235,255,0.7)");
      ctx.restore();
    },

    surprise(ctx, t, dur, seed) {
      const p = t / dur;
      const pop = Math.sin(clamp(p / 0.9, 0, 1) * Math.PI);
      const a = clamp(p / 0.1, 0, 1) * (1 - smooth((p - 0.85) / 0.15));
      ctx.save();
      ctx.globalAlpha *= a;
      // radial shock lines
      const r0 = 62 + pop * 20;
      for (let i = 0; i < 14; i++) {
        const ang = (Math.PI * 2 * i) / 14 + 0.15;
        const len = 14 + rnd(i, seed) * 16 + pop * 12;
        ctx.strokeStyle = i % 2 ? "rgba(255,225,150,0.85)" : "rgba(150,225,255,0.85)";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0 + 4);
        ctx.lineTo(Math.cos(ang) * (r0 + len), Math.sin(ang) * (r0 + len) + 4);
        ctx.stroke();
      }
      // exclamation badge top-right
      ctx.save();
      ctx.translate(66, -24 - pop * 6);
      ctx.rotate(0.12 + Math.sin(t * 8) * 0.04);
      ctx.scale(0.75 + 0.25 * pop, 0.75 + 0.25 * pop);
      circle(ctx, 0, 0, 30, "rgba(255,215,100,0.2)", "rgba(255,225,150,0.9)", 4);
      rr(ctx, -7, -22, 14, 28, 7);
      ctx.fillStyle = "#ffe08a";
      ctx.fill();
      circle(ctx, 0, 16, 7.5, "#ffe08a");
      ctx.restore();
      // sparkle burst
      sparkles(ctx, reducedSafe(t), seed + 2, 10, 108, "rgba(255,235,180,0.9)");
      ctx.restore();
      function reducedSafe(x) {
        return x;
      }
    },

    laugh(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.18, 0, 1));
      const outT = 1 - smooth((p - 0.84) / 0.16);
      ctx.save();
      ctx.globalAlpha *= outT;
      // bounce ha-ha arcs
      const ha = ["HA", "ha", "HA"];
      for (let i = 0; i < 3; i++) {
        const kp = clamp((p - i * 0.12) / 0.5, 0, 1);
        if (kp <= 0) continue;
        const side = i % 2 ? 1 : -1;
        const x = side * (56 + i * 10) + Math.sin(t * 6 + i) * 5;
        const y = 4 - i * 24 - Math.sin(kp * Math.PI) * 16;
        ctx.save();
        ctx.globalAlpha *= (0.55 + 0.45 * Math.sin(t * 9 + i));
        text(ctx, ha[i], x, y, 24 + i * 9, i % 2 ? "#8fe7ff" : "#ffe08a", 800, side * 0.14 + Math.sin(t * 7 + i) * 0.06);
        ctx.restore();
      }
      // happy tear drops flying from eyes
      for (let i = 0; i < 6; i++) {
        const side = i % 2 ? 1 : -1;
        const tp = (clamp(p / 0.8, 0, 1) + rnd(i, seed) * 0.35) % 1;
        const x = side * (42 + tp * 40) + Math.sin(tp * 5 + i) * 4;
        const y = -14 - Math.sin(tp * Math.PI) * 26 - tp * 12;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(side * 0.8);
        ctx.globalAlpha *= 1 - tp * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.quadraticCurveTo(7, 3, 0, 8);
        ctx.quadraticCurveTo(-7, 3, 0, -8);
        ctx.fillStyle = "#8fdcff";
        ctx.fill();
        ctx.restore();
      }
      // shaking shoulder lines
      ctx.strokeStyle = "rgba(255,235,170,0.55)";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      for (let i = 0; i < 2; i++) {
        const r = 84 + i * 12 + Math.sin(t * 8 + i) * 3;
        ctx.beginPath();
        ctx.arc(0, 22, r, 0.35 * Math.PI, 0.65 * Math.PI);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 22, r, 1.35 * Math.PI, 1.65 * Math.PI);
        ctx.stroke();
      }
      sparkles(ctx, t, seed + 6, 5, 106, "rgba(255,230,170,0.7)");
      ctx.restore();
    },

    celebrate(ctx, t, dur, seed, pal, reduced) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.16, 0, 1));
      const outT = 1 - smooth((p - 0.86) / 0.14);
      ctx.save();
      ctx.globalAlpha *= outT;
      // party hat on top of the face
      ctx.save();
      ctx.translate(0, lerp(-130, -106, inT));
      ctx.rotate(Math.sin(t * 5) * 0.04);
      ctx.beginPath();
      ctx.moveTo(-36, 18);
      ctx.lineTo(0, -64);
      ctx.lineTo(36, 18);
      ctx.closePath();
      const hg = ctx.createLinearGradient(-36, 0, 36, 0);
      hg.addColorStop(0, "#ff8fb0");
      hg.addColorStop(0.5, "#ffd36b");
      hg.addColorStop(1, "#8fb6ff");
      ctx.fillStyle = hg;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = 3;
      ctx.stroke();
      for (let i = 0; i < 5; i++) {
        circle(ctx, -22 + i * 11, 2 + (i % 2) * 6, 4.5, i % 2 ? "#7cf0c3" : "#fff6d8");
      }
      circle(ctx, 0, -68, 11, "#fff2a8");
      ctx.restore();
      // popper cone bottom-right
      ctx.save();
      ctx.translate(72, 84);
      ctx.rotate(-0.5 + Math.sin(t * 3) * 0.08);
      ctx.beginPath();
      ctx.moveTo(-18, 20);
      ctx.lineTo(0, -22);
      ctx.lineTo(24, 14);
      ctx.closePath();
      ctx.fillStyle = "#ffd36b";
      ctx.fill();
      ctx.strokeStyle = "#ff9a5c";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
      // streamers and confetti
      const n = reduced ? 16 : 42;
      for (let i = 0; i < n; i++) {
        const burst = clamp((p - 0.1) / 0.8, 0, 1);
        const x0 = 66 + rnd(i, seed) * 30;
        const y0 = 70 + rnd(i + 3, seed) * 16;
        const ang = -1.9 + rnd(i, seed) * 2.6;
        const dist = (60 + rnd(i + 6, seed) * 120) * easeOut(burst);
        const x = x0 + Math.cos(ang) * dist + Math.sin(t * 4 + i) * 10;
        const y = y0 + Math.sin(ang) * dist * 0.55 + burst * burst * 95;
        if (y < -140) continue;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(burst * 8 + i);
        ctx.globalAlpha *= 1 - burst * 0.35;
        if (i % 4 === 0) {
          ctx.strokeStyle = ["#ffd36b", "#8fb6ff", "#ff8fb0", "#7cf0c3"][i % 16 / 4 | 0];
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(10, 8, 2, 16);
          ctx.stroke();
        } else {
          ctx.fillStyle = ["#ffd36b", "#7cf0c3", "#ff8fb0", "#8fb6ff", "#ffe6a0"][i % 5];
          rr(ctx, -4, -2.5, 8 + (i % 3), 5, 2);
          ctx.fill();
        }
        ctx.restore();
      }
      // star bursts
      for (let i = 0; i < 4; i++) {
        const sp = clamp((p - i * 0.08) / 0.55, 0, 1);
        if (sp <= 0 || sp >= 1) continue;
        star(ctx, -76 + i * 52, -64 + Math.sin(i * 2) * 16, 10 + sp * 12, "rgba(255,230,150,0.9)", 5, sp * 2);
      }
      ctx.restore();
    },

    read(ctx, t, dur, seed) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.2, 0, 1));
      const outT = 1 - smooth((p - 0.84) / 0.16);
      ctx.save();
      ctx.globalAlpha *= outT;
      ctx.translate(0, lerp(150, 70, inT) + Math.sin(t * 2.6) * 3);
      ctx.scale(1.12, 1.12);
      // open book
      ctx.save();
      ctx.rotate(Math.sin(t * 2.2) * 0.03);
      // page block
      rr(ctx, -74, -36, 70, 62, 8);
      ctx.fillStyle = "#fff6e2";
      ctx.fill();
      rr(ctx, 4, -36, 70, 62, 8);
      ctx.fillStyle = "#fffdf5";
      ctx.fill();
      ctx.strokeStyle = "#b7874c";
      ctx.lineWidth = 4;
      rr(ctx, -78, -40, 156, 70, 10);
      ctx.stroke();
      // cover edges
      ctx.fillStyle = "#3e8f9d";
      rr(ctx, -82, -30, 10, 62, 4);
      ctx.fill();
      rr(ctx, 72, -30, 10, 62, 4);
      ctx.fill();
      // lines
      ctx.strokeStyle = "rgba(90,110,140,0.45)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-64, -24 + i * 11);
        ctx.lineTo(-16, -24 + i * 11);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(16, -24 + i * 11);
        ctx.lineTo(62, -24 + i * 11);
        ctx.stroke();
      }
      // turning page
      const flip = Math.sin(clamp((p - 0.16) / 0.62, 0, 1) * Math.PI);
      ctx.save();
      ctx.translate(0, -36);
      const wScale = Math.cos(flip * Math.PI * 0.9);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(70 * wScale, 8);
      ctx.lineTo(70 * wScale, 62);
      ctx.lineTo(0, 64);
      ctx.closePath();
      ctx.fillStyle = flip > 0.5 ? "#f2e3c5" : "#fffaf0";
      ctx.fill();
      ctx.strokeStyle = "rgba(183,135,76,0.7)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ctx.restore();
      ctx.restore();
      // little idea sparkles
      sparkles(ctx, t, seed + 4, 5, 108, "rgba(255,235,170,0.75)");
    },

    clap(ctx, t, dur, seed) {
      const p = t / dur;
      const env = Math.sin(clamp(p / 0.92, 0, 1) * Math.PI);
      const closes = Math.abs(Math.sin(p * Math.PI * 5));
      const gap = 8 + closes * 28;
      const outT = 1 - smooth((p - 0.88) / 0.12);
      ctx.save();
      ctx.globalAlpha *= outT * Math.min(1, p * 8);
      const hand = (side) => {
        ctx.save();
        ctx.translate(side * (gap + 34), 34 - env * 8);
        ctx.rotate(side * -0.25);
        ctx.scale(side, 1);
        // palm
        rr(ctx, -26, -20, 52, 48, 20);
        ctx.fillStyle = "#ffd8b8";
        ctx.fill();
        ctx.strokeStyle = "#c58f68";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        // fingers
        for (let i = 0; i < 4; i++) {
          rr(ctx, -22 + i * 12, -42 - (i === 1 || i === 2 ? 8 : 0), 10, 32, 5);
          ctx.fillStyle = "#ffe3c9";
          ctx.fill();
          ctx.strokeStyle = "#c58f68";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        // thumb
        ctx.save();
        ctx.translate(-24, 4);
        ctx.rotate(-0.6);
        rr(ctx, -8, -18, 16, 30, 8);
        ctx.fillStyle = "#ffe3c9";
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        ctx.restore();
      };
      hand(-1);
      hand(1);
      // clap impact stars
      for (let i = 1; i <= 5; i++) {
        const cp = (p * 5 + rnd(i, seed)) % 1;
        const kp = (p * 5) % 1;
        if (closes > 0.75) {
          ctx.save();
          ctx.globalAlpha *= 1 - kp;
          star(ctx, (i - 3) * 24 + (rnd(i, seed) - 0.5) * 16, 20 + (rnd(i + 2, seed) - 0.5) * 40, 9 + (1 - kp) * 8, i % 2 ? "#ffe08a" : "#8fe7ff", 5, cp * 2);
          ctx.restore();
        }
      }
      ctx.restore();
    },

    focus(ctx, t, dur, seed, pal) {
      const p = t / dur;
      const inT = easeOut(clamp(p / 0.22, 0, 1));
      const outT = 1 - smooth((p - 0.84) / 0.16);
      ctx.save();
      ctx.globalAlpha *= outT;
      // calm orbit ring
      ctx.save();
      ctx.translate(0, 0);
      ctx.rotate(t * 0.5);
      ctx.strokeStyle = "rgba(124,240,195,0.45)";
      ctx.lineWidth = 4;
      ctx.setLineDash([10, 16]);
      ctx.beginPath();
      ctx.arc(0, 0, 112, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI / 2) * i;
        circle(ctx, Math.cos(a) * 112, Math.sin(a) * 112, 6, i % 2 ? "#8fe7ff" : "#7cf0c3");
      }
      ctx.restore();
      // checklist card lower right
      ctx.save();
      ctx.translate(lerp(120, 64, inT), lerp(100, 54, inT));
      ctx.rotate(-0.1);
      rr(ctx, -32, -34, 64, 74, 12);
      ctx.fillStyle = "rgba(12,24,38,0.9)";
      ctx.fill();
      ctx.strokeStyle = "rgba(124,240,195,0.8)";
      ctx.lineWidth = 3;
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const done = i === 0 || (i === 1 && p > 0.45);
        circle(ctx, -18, -16 + i * 20, 7, done ? "#7cf0c3" : "transparent", "rgba(180,220,240,0.6)", 2);
        if (done) {
          ctx.strokeStyle = "#08131f";
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(-22, -16 + i * 20);
          ctx.lineTo(-18, -12 + i * 20);
          ctx.lineTo(-12, -20 + i * 20);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(180,220,240,0.55)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-4, -16 + i * 20);
        ctx.lineTo(20, -16 + i * 20);
        ctx.stroke();
      }
      ctx.restore();
      // lightbulb idea top-left
      ctx.save();
      ctx.translate(lerp(-120, -74, inT), -44 + Math.sin(t * 2.4) * 4);
      circle(ctx, 0, -4, 17, "rgba(255,225,150,0.22)", "rgba(255,225,150,0.9)", 3);
      circle(ctx, 0, -4, 7, "#ffe08a");
      rr(ctx, -6, 13, 12, 8, 3);
      ctx.fillStyle = "#ffe08a";
      ctx.fill();
      ctx.restore();
      sparkles(ctx, t, seed, 4, 104, "rgba(124,240,195,0.6)");
      ctx.restore();
    },
  };

  function createDirector(opts) {
    const o = opts || {};
    const state = {
      active: null, // {id, meta, t, dur, seed, priority, variant, source, silent}
      last: null,
    };
    function trigger(id, options) {
      const meta = PROPS[id];
      if (!meta) return false;
      const opts2 = options || {};
      const now = typeof opts2.now === "number" ? opts2.now : Date.now();
      const priority = typeof opts2.priority === "number" ? opts2.priority : meta.priority;
      if (state.active && !opts2.force) {
        const remaining = state.active.dur - state.active.t;
        if (remaining > 0.12) {
          // Keep the currently playing prop unless the new one clearly outranks it.
          if (priority <= state.active.priority) return false;
        }
      }
      state.active = {
        id,
        meta,
        t: 0,
        dur: Math.max(0.5, Number(opts2.duration || meta.duration) / 1000),
        seed: typeof opts2.seed === "number" ? opts2.seed : Math.floor(Math.random() * 100000) + 1,
        priority,
        variant: opts2.variant || 0,
        source: opts2.source || "manual",
        silent: !!opts2.silent,
        startedAt: now,
      };
      state.last = { id, at: now, source: state.active.source };
      if (typeof o.onStart === "function") {
        try {
          o.onStart(id, Object.assign({}, state.active), meta);
        } catch (e) {
          console.error("Face prop onStart error", e);
        }
      }
      return true;
    }
    function update(dt) {
      if (!state.active) return;
      state.active.t += Math.max(0, dt || 0);
      if (state.active.t >= state.active.dur) {
        const done = state.active;
        state.active = null;
        if (typeof o.onEnd === "function") {
          try {
            o.onEnd(done.id, done.source);
          } catch {}
        }
      }
    }
    function draw(ctx, frame, snap) {
      const a = state.active;
      if (!a) return;
      const w = frame.w || ctx.canvas.width;
      const h = frame.h || ctx.canvas.height;
      const scale = (snap && snap.custom && snap.custom.faceScale) || 1;
      const cx = w * 0.5;
      const cy = h * 0.48;
      const R = Math.min(w, h) * 0.34 * scale;
      const fn = DRAW[a.id];
      if (!fn) return;
      ctx.save();
      ctx.translate(cx, cy);
      const unit = R / 100;
      ctx.scale(unit, unit);
      // gentle "alive" breathing (wait: keeping coordinates in normalized face units)
      try {
        fn(ctx, a.t, a.dur, a.seed, (snap && snap.palette) || {}, !!(snap && snap.reducedMotion));
      } catch (e) {
        // Never let a prop error break the main face renderer.
        if (global.console && console.warn) console.warn("Face prop draw failed", a.id, e);
      }
      ctx.restore();
    }
    function active() {
      if (!state.active) return null;
      return {
        id: state.active.id,
        priority: state.active.priority,
        remainingMs: Math.max(0, (state.active.dur - state.active.t) * 1000),
        durationMs: state.active.dur * 1000,
        progress: state.active.t / state.active.dur,
        source: state.active.source,
      };
    }
    function cancel() {
      state.active = null;
    }
    return {
      trigger,
      update,
      draw,
      active,
      cancel,
      isPlaying: () => !!state.active,
      last: () => (state.last ? Object.assign({}, state.last) : null),
      list: () => Object.keys(PROPS),
    };
  }

  function listProps() {
    return Object.keys(PROPS).map((id) => ({ id, ...PROPS[id] }));
  }

  const api = { VERSION, PROPS, DRAW, createDirector, listProps, utils: { rnd, clamp, lerp, smooth, easeOut } };
  global.KPCFaceProps = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
