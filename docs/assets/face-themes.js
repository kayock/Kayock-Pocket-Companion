/**
 * Kayock Face themes v1.2 — Little Robot, Lens Core, Federation, Holographic, Pixel Bot.
 * Inspired aesthetics only — no trademarked names or protected layout copies.
 */
(function (global) {
  const SDK = global.KayockFaceSDK;
  if (!SDK) {
    console.error("face-themes.js requires face-sdk.js first");
    return;
  }
  const { registerTheme, utils } = SDK;
  const { clamp, hexToRgb } = utils;

  function bg(frame, snap, c0, c1) {
    const { ctx, w, h } = frame;
    const g = ctx.createRadialGradient(w * 0.5, h * 0.42, h * 0.04, w * 0.5, h * 0.5, h * 0.8);
    g.addColorStop(0, c1 || snap.palette.bg1);
    g.addColorStop(1, c0 || snap.palette.bg0);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function center(frame, snap) {
    const scale = snap.custom.faceScale || 1;
    const breath = 1 + Math.sin(snap.breath) * 0.01 * (snap.custom.animationIntensity || 1);
    return {
      cx: frame.w * 0.5 + frame.burnIn.x,
      cy: frame.h * 0.48 + frame.burnIn.y,
      R: Math.min(frame.w, frame.h) * 0.34 * scale * breath,
    };
  }

  // ----- Little Robot (LOOI-inspired minimalist eyes) -----
  registerTheme(
    "little_robot",
    {
      name: "Little Robot",
      blurb: "Minimal cute robot eyes — clean and mobile-friendly.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params;
        bg(frame, snap, "#081018", "#142033");
        const { cx, cy, R } = center(frame, snap);
        // body plate
        const rw = R * 1.55;
        const rh = R * 1.15;
        ctx.save();
        roundRect(ctx, cx - rw, cy - rh, rw * 2, rh * 2, R * 0.35);
        ctx.fillStyle = "#1a2438";
        ctx.fill();
        ctx.strokeStyle = snap.palette.accent || "#6be6dd";
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
        ctx.globalAlpha = 1;

        const eyeSep = R * 0.48;
        const eyeR = R * 0.28 * (1 - p.lid * 0.5);
        const blink = snap.state === "sleep" ? 1 : clamp(snap.blink, 0, 1);
        const open = 1 - blink;
        drawBotEye(ctx, cx - eyeSep, cy - R * 0.08, eyeR, open, p, snap, -1);
        drawBotEye(ctx, cx + eyeSep, cy - R * 0.08, eyeR, open, p, snap, 1);

        // smile LED bar
        const barW = R * 0.55 * (0.7 + Math.max(0, p.mouth));
        const barH =
          snap.state === "speaking"
            ? R * (0.04 + snap.audioLevel * 0.12)
            : R * 0.045 * (0.6 + Math.abs(p.mouth));
        ctx.fillStyle = snap.palette.accent || "#7cf0c3";
        roundRect(ctx, cx - barW, cy + R * 0.42, barW * 2, Math.max(2 * dpr, barH), barH);
        ctx.fill();

        // antenna
        ctx.strokeStyle = "#6a7f9a";
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(cx, cy - rh);
        ctx.lineTo(cx, cy - rh - R * 0.25);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy - rh - R * 0.28, R * 0.06, 0, Math.PI * 2);
        ctx.fillStyle = p.sparkle > 0.5 ? "#ff9e7a" : snap.palette.accent;
        ctx.fill();
        ctx.restore();
      },
    }
  );

  function drawBotEye(ctx, x, y, r, open, p, snap, side) {
    if (open < 0.05) {
      ctx.strokeStyle = snap.palette.accent;
      ctx.lineWidth = Math.max(2, r * 0.15);
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.stroke();
      return;
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * open, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#0a1018";
    ctx.fill();
    ctx.strokeStyle = snap.palette.accent || "#6be6dd";
    ctx.lineWidth = Math.max(1.5, r * 0.1);
    ctx.stroke();
    const pr = r * 0.45 * p.pupilScale * open;
    const px = x + snap.gaze.x * r * 0.35;
    const py = y + snap.gaze.y * r * 0.25 * open;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fillStyle = snap.palette.iris || "#5ec8ff";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px - pr * 0.3, py - pr * 0.3, pr * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
  }

  // ----- Lens Core (HAL-inspired red eye — no branding) -----
  registerTheme(
    "lens_core",
    {
      name: "Lens Core",
      blurb: "Atmospheric red computer lens — friendly assistant mood.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params;
        bg(frame, snap, "#050308", "#1a080c");
        const { cx, cy, R } = center(frame, snap);
        const mood = (p.mood + 1) * 0.5;
        const pulse =
          snap.state === "speaking"
            ? 0.85 + snap.audioLevel * 0.4
            : 0.75 + Math.sin(snap.time * (snap.state === "listening" ? 3 : 1.2)) * 0.08 * mood;

        // outer rings
        for (let i = 3; i >= 1; i--) {
          ctx.beginPath();
          ctx.arc(cx, cy, R * (0.55 + i * 0.18) * pulse, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(180,20,30,${0.08 * i})`;
          ctx.lineWidth = (4 - i) * dpr;
          ctx.stroke();
        }

        const eyeR = R * 0.42 * pulse;
        const g = ctx.createRadialGradient(cx, cy, eyeR * 0.1, cx, cy, eyeR);
        const red = snap.state === "sleep" ? 80 : 220;
        g.addColorStop(0, `rgb(255,${120 + mood * 80},${100 + mood * 40})`);
        g.addColorStop(0.35, `rgb(${red},30,40)`);
        g.addColorStop(1, "rgba(40,0,0,0.9)");
        ctx.beginPath();
        ctx.arc(cx + snap.gaze.x * R * 0.08, cy + snap.gaze.y * R * 0.08, eyeR, 0, Math.PI * 2);
        ctx.fillStyle = g;
        if (snap.quality !== "low" && !snap.reducedMotion) {
          ctx.shadowColor = "rgba(255,40,40,0.55)";
          ctx.shadowBlur = 28 * dpr * snap.custom.glow;
        }
        ctx.fill();
        ctx.shadowBlur = 0;

        // iris slit / lid
        const lid = snap.state === "sleep" ? 0.92 : clamp(p.lid + snap.blink * 0.8, 0, 0.95);
        if (lid > 0.05) {
          ctx.fillStyle = "#0a0406";
          ctx.beginPath();
          ctx.ellipse(cx, cy - eyeR * (1 - lid), eyeR * 1.05, eyeR * lid * 0.95, 0, Math.PI, 0);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(cx, cy + eyeR * (1 - lid), eyeR * 1.05, eyeR * lid * 0.95, 0, 0, Math.PI);
          ctx.fill();
        }

        // status ticks
        ctx.strokeStyle = `rgba(255,120,120,${0.25 + mood * 0.35})`;
        ctx.lineWidth = 2 * dpr;
        const ticks = snap.state === "thinking" ? 12 : 8;
        for (let i = 0; i < ticks; i++) {
          const a = (i / ticks) * Math.PI * 2 + snap.time * (snap.state === "thinking" ? 0.8 : 0.15);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * R * 0.7, cy + Math.sin(a) * R * 0.7);
          ctx.lineTo(cx + Math.cos(a) * R * 0.82, cy + Math.sin(a) * R * 0.82);
          ctx.stroke();
        }

        // soft caption bar (not branded)
        if (snap.state === "listening" || snap.state === "speaking") {
          ctx.fillStyle = "rgba(255,80,80,0.15)";
          roundRect(ctx, cx - R * 0.5, cy + R * 0.85, R, R * 0.12, 4);
          ctx.fill();
        }
      },
    }
  );

  // ----- Federation Computer (LCARS-inspired) -----
  registerTheme(
    "federation",
    {
      name: "Federation Computer",
      blurb: "Starship computer panels — inspired LCARS language for Starship mode.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params;
        bg(frame, snap, "#0a070d", "#171020");
        const { cx, cy, R } = center(frame, snap);
        const orange = "#ffb46e";
        const lilac = "#c4a0ff";
        const cream = "#fff0dd";

        // side rails
        ctx.fillStyle = orange;
        roundRect(ctx, cx - R * 1.55, cy - R * 1.1, R * 0.28, R * 2.2, R * 0.08);
        ctx.fill();
        ctx.fillStyle = lilac;
        roundRect(ctx, cx + R * 1.27, cy - R * 1.1, R * 0.28, R * 2.2, R * 0.08);
        ctx.fill();

        // top bar
        ctx.fillStyle = orange;
        roundRect(ctx, cx - R * 1.2, cy - R * 1.15, R * 2.4, R * 0.22, R * 0.06);
        ctx.fill();
        ctx.fillStyle = "#09070d";
        ctx.font = `600 ${R * 0.11}px "IBM Plex Sans", system-ui, sans-serif`;
        ctx.fillText("COMPUTER ONLINE", cx - R * 1.05, cy - R * 0.99);

        // main screen
        roundRect(ctx, cx - R * 1.15, cy - R * 0.85, R * 2.3, R * 1.7, R * 0.08);
        ctx.fillStyle = "#120e18";
        ctx.fill();
        ctx.strokeStyle = cream;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // schematic face: two amber ovals + waveform mouth
        const eyeY = cy - R * 0.15;
        const eyeSep = R * 0.4;
        const open = 1 - (snap.state === "sleep" ? 1 : clamp(snap.blink, 0, 1));
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(cx + side * eyeSep, eyeY, R * 0.22, R * 0.16 * open * (1 - p.lid * 0.5), 0, 0, Math.PI * 2);
          ctx.fillStyle = orange;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(
            cx + side * eyeSep + snap.gaze.x * R * 0.08,
            eyeY + snap.gaze.y * R * 0.05,
            R * 0.07 * p.pupilScale * open,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = "#1a0e08";
          ctx.fill();
        }

        // LCARS mouth = status waveform
        const my = cy + R * 0.35;
        ctx.strokeStyle = lilac;
        ctx.lineWidth = 3 * dpr;
        ctx.beginPath();
        const segs = 24;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const x = cx - R * 0.55 + t * R * 1.1;
          const speak =
            snap.state === "speaking" ? snap.audioLevel * 0.5 + Math.sin(snap.time * 16 + i) * 0.2 : p.mouth * 0.15;
          const y = my + Math.sin(t * Math.PI * 2 + snap.time) * R * 0.08 + speak * R * 0.25;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // bottom chips
        const labels = snap.state === "listening" ? ["AUDIO", "IN"] : snap.state === "thinking" ? ["PROC", "…"] : ["READY", "OK"];
        ctx.fillStyle = orange;
        roundRect(ctx, cx - R * 1.15, cy + R * 0.95, R * 0.7, R * 0.2, 4);
        ctx.fill();
        ctx.fillStyle = lilac;
        roundRect(ctx, cx - R * 0.35, cy + R * 0.95, R * 0.7, R * 0.2, 4);
        ctx.fill();
        ctx.fillStyle = "#09070d";
        ctx.font = `700 ${R * 0.1}px system-ui, sans-serif`;
        ctx.fillText(labels[0], cx - R * 1.05, cy + R * 1.09);
        ctx.fillText(labels[1], cx - R * 0.2, cy + R * 1.09);
      },
    }
  );

  // ----- Holographic AI -----
  registerTheme(
    "holographic",
    {
      name: "Holographic AI",
      blurb: "Wireframe projection — elegant glow and scan lines.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params;
        bg(frame, snap, "#030912", "#0a1a2e");
        const { cx, cy, R } = center(frame, snap);
        const rgb = hexToRgb(snap.custom.accent || "#6be6dd");
        const col = (a) => `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;

        // scan
        if (!snap.reducedMotion) {
          const sy = ((snap.time * 40 * dpr) % (h + 40)) - 20;
          ctx.fillStyle = col(0.06);
          ctx.fillRect(0, sy, w, 12 * dpr);
        }

        ctx.save();
        // wireframe head oval
        ctx.strokeStyle = col(0.55);
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * 0.95, R * 1.1, 0, 0, Math.PI * 2);
        ctx.stroke();
        // longitude/latitude
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.ellipse(cx, cy, R * 0.95 * Math.cos(i * 0.25), R * 1.1, 0, 0, Math.PI * 2);
          ctx.strokeStyle = col(0.12);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * 0.95, R * 1.1 * 0.35, 0, 0, Math.PI * 2);
        ctx.strokeStyle = col(0.2);
        ctx.stroke();

        const open = 1 - (snap.state === "sleep" ? 0.85 : clamp(snap.blink, 0, 1));
        const eyeSep = R * 0.38;
        for (const side of [-1, 1]) {
          const ex = cx + side * eyeSep + snap.gaze.x * R * 0.1;
          const ey = cy - R * 0.1 + snap.gaze.y * R * 0.08;
          ctx.strokeStyle = col(0.85);
          ctx.lineWidth = 2.5 * dpr;
          ctx.beginPath();
          ctx.ellipse(ex, ey, R * 0.18, R * 0.12 * open * (1 - p.lid * 0.4), 0, 0, Math.PI * 2);
          ctx.stroke();
          if (open > 0.2) {
            ctx.beginPath();
            ctx.arc(ex, ey, R * 0.05 * p.pupilScale, 0, Math.PI * 2);
            ctx.fillStyle = col(0.9);
            ctx.fill();
          }
        }

        // mouth polyline
        const my = cy + R * 0.45;
        const amp =
          snap.state === "speaking" ? 0.2 + snap.audioLevel * 0.6 : 0.08 + Math.max(0, p.mouth) * 0.2;
        ctx.beginPath();
        ctx.moveTo(cx - R * 0.35, my);
        ctx.quadraticCurveTo(cx, my + R * amp * (p.mouth >= 0 ? 1 : -0.6), cx + R * 0.35, my);
        ctx.strokeStyle = col(0.75);
        ctx.lineWidth = 2.5 * dpr;
        ctx.stroke();

        // floating nodes
        if (!snap.reducedMotion && p.sparkle > 0.3) {
          for (let i = 0; i < 8; i++) {
            const a = snap.time * 0.7 + i;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * R * 1.25, cy + Math.sin(a * 1.3) * R * 1.05, 2 * dpr, 0, Math.PI * 2);
            ctx.fillStyle = col(0.35 + 0.35 * Math.sin(a));
            ctx.fill();
          }
        }
        ctx.restore();
      },
    }
  );

  // ----- Pixel Bot (Cardputer-ready) -----
  registerTheme(
    "pixel_bot",
    {
      name: "Pixel Bot",
      blurb: "Retro pixel face — Cardputer-ready, readable at tiny sizes.",
      cardputer: true,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h } = frame;
        const p = snap.params;
        // Integer pixel grid (logical 32x24 face cell)
        const cols = 32;
        const rows = 24;
        const cell = Math.floor(Math.min(w / (cols + 4), h / (rows + 6)));
        const ox = Math.floor((w - cols * cell) / 2) + Math.round(frame.burnIn.x / cell) * cell;
        const oy = Math.floor((h - rows * cell) / 2) + Math.round(frame.burnIn.y / cell) * cell;

        ctx.fillStyle = "#05070c";
        ctx.fillRect(0, 0, w, h);

        const grid = emptyGrid(cols, rows);
        // head outline
        rectOn(grid, 6, 4, 20, 16, 1);
        // clear interior
        rectOn(grid, 7, 5, 18, 14, 0);

        const blink = snap.state === "sleep" || snap.blink > 0.5;
        const eyeY = 9;
        const pupilX = 11 + Math.round(snap.gaze.x);
        const pupilY = eyeY + Math.round(snap.gaze.y);
        if (blink) {
          rectOn(grid, 10, eyeY, 4, 1, 1);
          rectOn(grid, 18, eyeY, 4, 1, 1);
        } else {
          rectOn(grid, 10, 8, 4, 4, 1);
          rectOn(grid, 18, 8, 4, 4, 1);
          // pupils
          plot(grid, clamp(pupilX, 10, 13), clamp(pupilY, 8, 11), 2);
          plot(grid, clamp(pupilX + 8, 18, 21), clamp(pupilY, 8, 11), 2);
        }

        // mouth
        const my = 16;
        if (snap.state === "speaking") {
          const hgt = 1 + Math.round(snap.audioLevel * 2);
          rectOn(grid, 13, my, 6, hgt, 1);
        } else if (p.mouth > 0.3) {
          // smile
          plot(grid, 12, my, 1);
          plot(grid, 13, my + 1, 1);
          plot(grid, 14, my + 1, 1);
          plot(grid, 15, my + 1, 1);
          plot(grid, 16, my + 1, 1);
          plot(grid, 17, my + 1, 1);
          plot(grid, 18, my, 1);
        } else if (p.mouth < -0.15) {
          plot(grid, 13, my + 1, 1);
          plot(grid, 14, my, 1);
          plot(grid, 15, my, 1);
          plot(grid, 16, my, 1);
          plot(grid, 17, my + 1, 1);
        } else {
          rectOn(grid, 13, my, 6, 1, 1);
        }

        // thinking dots
        if (snap.state === "thinking") {
          const phase = Math.floor(snap.time * 3) % 3;
          for (let i = 0; i <= phase; i++) plot(grid, 24 + i * 2, 6, 1);
        }

        const on = snap.palette.accent || "#7cf0c3";
        const dim = "#1a2838";
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const v = grid[y][x];
            ctx.fillStyle = v === 2 ? "#e8f0ff" : v === 1 ? on : dim;
            if (v === 0 && ((x + y) & 1) === 0) continue; // sparse bg for OLED
            if (v === 0) ctx.fillStyle = "#0a1018";
            ctx.fillRect(ox + x * cell, oy + y * cell, cell - 1, cell - 1);
          }
        }
      },
    }
  );

  function emptyGrid(c, r) {
    const g = [];
    for (let y = 0; y < r; y++) {
      g[y] = [];
      for (let x = 0; x < c; x++) g[y][x] = 0;
    }
    return g;
  }
  function plot(g, x, y, v) {
    if (y >= 0 && y < g.length && x >= 0 && x < g[0].length) g[y][x] = v;
  }
  function rectOn(g, x, y, w, h, v) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) plot(g, x + i, y + j, v);
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
})(window);
