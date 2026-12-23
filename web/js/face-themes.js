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

  // Gesture-wink view shared by all face themes: one eye closes into a happy
  // lid, the other stays fully open, and no natural blink interrupts it.
  function winkInfo(snap) {
    const ex = snap && snap.expression && snap.expression.active ? snap.expression : null;
    const amount = ex ? clamp(ex.wink || 0, 0, 1) : 0;
    const side = ex && ex.winkSide ? ex.winkSide : 1;
    return { active: amount > 0.05, amount, side, closed: amount > 0.55, open: 1 - amount };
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
        const wink = winkInfo(snap);
        const blink = snap.state === "sleep" ? 1 : wink.active ? 0 : clamp(snap.blink, 0, 1);
        const open = 1 - blink;
        for (const side of [-1, 1]) {
          const ex = cx + side * eyeSep;
          if (wink.closed && side === wink.side) {
            drawBotWink(ctx, ex, cy - R * 0.08, eyeR, snap, side, wink.amount, dpr);
          } else {
            drawBotEye(ctx, ex, cy - R * 0.08, eyeR * (wink.active ? 1.05 : 1), open, p, snap, side);
          }
        }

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

  function drawBotWink(ctx, x, y, r, snap, side, amount, dpr) {
    const accent = snap.palette.accent || "#6be6dd";
    const k = clamp(amount, 0, 1);
    ctx.save();
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.95, y + r * 0.2);
    ctx.quadraticCurveTo(x, y - r * (0.55 + 0.45 * k), x + r * 0.95, y + r * 0.2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2.5, r * 0.23);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + side * r * 0.88, y + r * 0.12);
    ctx.lineTo(x + side * r * 1.14, y - r * 0.22);
    ctx.strokeStyle = snap.palette.iris || accent;
    ctx.lineWidth = Math.max(1.5, r * 0.1);
    ctx.stroke();
    ctx.restore();
  }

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
        const wink = winkInfo(snap);
        if (wink.closed) {
          // Single-eye face: show a clear happy red wink arc instead of a full eye.
          ctx.save();
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx - eyeR * 1.08, cy + eyeR * 0.2);
          ctx.quadraticCurveTo(cx, cy - eyeR * (0.55 + 0.45 * wink.amount), cx + eyeR * 1.08, cy + eyeR * 0.2);
          ctx.strokeStyle = "#ff5a5a";
          if (snap.quality !== "low" && !snap.reducedMotion) {
            ctx.shadowColor = "rgba(255,40,40,0.55)";
            ctx.shadowBlur = 28 * dpr * snap.custom.glow;
          }
          ctx.lineWidth = Math.max(6, eyeR * 0.24);
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(255,220,220,0.7)";
          ctx.lineWidth = Math.max(1.5, eyeR * 0.06);
          ctx.beginPath();
          ctx.moveTo(cx - eyeR * 0.5, cy + eyeR * 0.08);
          ctx.quadraticCurveTo(cx, cy - eyeR * 0.45, cx + eyeR * 0.5, cy + eyeR * 0.04);
          ctx.stroke();
          ctx.restore();
        } else {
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
        const lid = snap.state === "sleep" ? 0.92 : clamp(p.lid + (wink.active ? 0 : snap.blink * 0.8), 0, 0.95);
        if (lid > 0.05) {
          ctx.fillStyle = "#0a0406";
          ctx.beginPath();
          ctx.ellipse(cx, cy - eyeR * (1 - lid), eyeR * 1.05, eyeR * lid * 0.95, 0, Math.PI, 0);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(cx, cy + eyeR * (1 - lid), eyeR * 1.05, eyeR * lid * 0.95, 0, 0, Math.PI);
          ctx.fill();
        }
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
        const wink = winkInfo(snap);
        const open = 1 - (snap.state === "sleep" ? 1 : wink.active ? 0 : clamp(snap.blink, 0, 1));
        for (const side of [-1, 1]) {
          const ex = cx + side * eyeSep;
          if (wink.closed && side === wink.side) {
            ctx.save();
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(ex - R * 0.23, eyeY + R * 0.06);
            ctx.quadraticCurveTo(ex, eyeY - R * (0.12 + 0.1 * wink.amount), ex + R * 0.23, eyeY + R * 0.06);
            ctx.strokeStyle = orange;
            ctx.lineWidth = Math.max(3 * dpr, R * 0.07);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(ex + side * R * 0.21, eyeY + R * 0.03);
            ctx.lineTo(ex + side * R * 0.28, eyeY - R * 0.06);
            ctx.lineWidth = Math.max(2 * dpr, R * 0.04);
            ctx.stroke();
            ctx.restore();
            continue;
          }
          const lift = wink.active ? 1.05 : 1;
          ctx.beginPath();
          ctx.ellipse(ex, eyeY, R * 0.22 * lift, R * 0.16 * open * (1 - p.lid * 0.5) * lift, 0, 0, Math.PI * 2);
          ctx.fillStyle = orange;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(
            ex + snap.gaze.x * R * 0.08,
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

        const wink = winkInfo(snap);
        const open = 1 - (snap.state === "sleep" ? 0.85 : wink.active ? 0 : clamp(snap.blink, 0, 1));
        const eyeSep = R * 0.38;
        for (const side of [-1, 1]) {
          const ex = cx + side * eyeSep + snap.gaze.x * R * 0.1;
          const ey = cy - R * 0.1 + snap.gaze.y * R * 0.08;
          ctx.strokeStyle = col(0.85);
          ctx.lineWidth = 2.5 * dpr;
          if (wink.closed && side === wink.side) {
            ctx.beginPath();
            ctx.moveTo(ex - R * 0.19, ey + R * 0.05);
            ctx.quadraticCurveTo(ex, ey - R * (0.1 + 0.09 * wink.amount), ex + R * 0.19, ey + R * 0.05);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(ex + side * R * 0.18, ey + R * 0.02);
            ctx.lineTo(ex + side * R * 0.25, ey - R * 0.06);
            ctx.stroke();
            continue;
          }
          const lift = wink.active ? 1.05 : 1;
          ctx.beginPath();
          ctx.ellipse(ex, ey, R * 0.18 * lift, R * 0.12 * open * (1 - p.lid * 0.4) * lift, 0, 0, Math.PI * 2);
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

        const wink = winkInfo(snap);
        const blink = snap.state === "sleep" || (!wink.active && snap.blink > 0.5);
        const eyeY = 9;
        const pupilX = 11 + Math.round(snap.gaze.x);
        const pupilY = eyeY + Math.round(snap.gaze.y);
        if (blink) {
          rectOn(grid, 10, eyeY, 4, 1, 1);
          rectOn(grid, 18, eyeY, 4, 1, 1);
        } else {
          const winkLeft = wink.closed && wink.side === -1;
          const winkRight = wink.closed && wink.side === 1;
          if (winkLeft) {
            // Upturned pixel wink arc for the left eye.
            plot(grid, 10, 10, 1); plot(grid, 11, 9, 1); plot(grid, 12, 8, 1); plot(grid, 13, 9, 1);
            plot(grid, 9, 8, 1);
          } else {
            rectOn(grid, 10, 8, 4, 4, 1);
            plot(grid, clamp(pupilX, 10, 13), clamp(pupilY, 8, 11), 2);
          }
          if (winkRight) {
            plot(grid, 18, 9, 1); plot(grid, 19, 8, 1); plot(grid, 20, 9, 1); plot(grid, 21, 10, 1);
            plot(grid, 21, 8, 1);
          } else {
            rectOn(grid, 18, 8, 4, 4, 1);
            plot(grid, clamp(pupilX + 8, 18, 21), clamp(pupilY, 8, 11), 2);
          }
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

  // ----- Eyes Only (advanced LOOI-inspired pure eyes) -----
  registerTheme(
    "eyes_only",
    {
      name: "Eyes Only",
      blurb: "Advanced LOOI-style glowing eyes on black — pure expression, no mouth.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params;
        const pal = snap.palette;
        ctx.fillStyle = "#02050a";
        ctx.fillRect(0, 0, w, h);
        const { cx, cy, R } = center(frame, snap);
        const rgb = hexToRgb(snap.custom.accent || pal.accent || "#6be6dd");
        const accent = `rgb(${rgb.r},${rgb.g},${rgb.b})`;
        // LOOI-like turquoise core with a deeper blue rim; follows the Accent color picker.
        const iris = snap.custom.accent || pal.accent || "#6be6dd";
        const irisInner = pal.iris || "#5ec8ff";
        // Procedural expression channels from KPCExpressions (null / inactive = old look).
        const ex = snap.expression && snap.expression.active ? snap.expression : null;
        const exBright = ex ? clamp(ex.brightness != null ? ex.brightness : 1, 0.5, 1.35) : 1;
        const exEyeOpen = ex ? clamp(ex.eyeOpen != null ? ex.eyeOpen : 1, 0.2, 1.35) : 1;
        const exShape = ex ? ex.eyeShape || 0 : 0;
        const exAsym = ex ? ex.asymmetry || 0 : 0;
        const exTilt = ex ? ex.tilt || 0 : 0;
        const exSquash = ex ? ex.squash || 0 : 0;
        const exStretch = ex ? ex.stretch || 0 : 0;
        const exWink = ex ? clamp(ex.wink || 0, 0, 1) : 0;
        const exWinkSide = ex && ex.winkSide ? ex.winkSide : 1;
        const winkActive = !!(ex && exWink > 0.05 && exWinkSide);
        const exBreath = ex ? ex.breath || 0 : 0;

        // Soft ambient halo behind the eyes only.
        const halo = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 2.0);
        halo.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},${((0.11 + Math.max(0, p.mood) * 0.05) * clamp(exBright, 0.65, 1.25)).toFixed(3)})`);
        halo.addColorStop(0.55, `rgba(${rgb.r},${rgb.g},${rgb.b},0.025)`);
        halo.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);

        const happy = clamp(((p.mouth || 0) + 0.12) / 0.82, 0, 1);
        const sad = clamp(-(p.mouth || 0) / 0.35, 0, 1);
        const surprise = clamp(((p.pupilScale || 1) - 1.0) / 0.22, 0, 1);
        const sleepy = snap.state === "sleep";
        const thinking = snap.state === "thinking";
        const speaking = snap.state === "speaking";
        const listening = snap.state === "listening";
        const speakLevel = speaking ? clamp(snap.audioLevel || 0, 0, 1) : 0;
        const blink = sleepy ? 1 : clamp(Math.max(snap.blink || 0, ex ? ex.blink || 0 : 0), 0, 1);
        // A gesture wink closes exactly one eye; block blinks and happy-arc
        // substitution on the other eye for the whole wink envelope.
        const eyeBlink = winkActive ? 0 : blink;
        const open = sleepy ? 0 : clamp((1 - (p.lid || 0) - eyeBlink * 0.9) * exEyeOpen, 0, 1.35);
        const lookX = clamp((snap.gaze.x || 0) + (ex ? (ex.gazeX || 0) * 0.7 : 0), -1.2, 1.2);
        const lookY = clamp((snap.gaze.y || 0) + (ex ? (ex.gazeY || 0) * 0.55 : 0), -1.2, 1.2);
        const exprStretchX = exStretch - exSquash * 0.7;
        const exprStretchY = exSquash - exStretch * 0.7;
        const eyeW = R * 0.39 * (1 + surprise * 0.05 + (listening ? 0.03 : 0)) * (1 + exShape * 0.1 + exprStretchX * 0.16);
        const eyeH = R * 0.48 * (1 + surprise * 0.12 + speakLevel * 0.07) * (1 + exShape * 0.08 + exprStretchY * 0.16);
        const sep = R * 0.50;
        const eyeY =
          cy - R * 0.02 + (thinking ? -R * 0.05 : 0) + lookY * R * 0.035 - speakLevel * R * 0.03 +
          exBreath * R * 0.014;
        const happyArcRaw =
          clamp(((p.mouth || 0) - 0.43) / 0.24, 0, 1) *
          (snap.emotion === "happiness" || snap.emotion === "greeting" || snap.emotion === "excitement" ? 1 : 0);
        const happyArc = winkActive ? 0 : happyArcRaw;

        ctx.save();
        if (ex && Math.abs(exTilt) > 0.0005) {
          const t = clamp(exTilt, -0.4, 0.4);
          ctx.translate(cx, cy);
          ctx.rotate(t);
          ctx.translate(-cx, -cy);
        }
        for (const side of [-1, 1]) {
          const sideAsym = clamp(exAsym * side, -0.65, 0.65);
          let sideOpen = clamp(open * (1 + sideAsym * 0.42), 0, 1.35);
          const winkAmount = ex && exWink > 0.01 && side === exWinkSide ? clamp(exWink, 0, 1) : 0;
          sideOpen = clamp(sideOpen * (1 - winkAmount), 0, 1.35);
          const sideW = eyeW * (1 - Math.max(0, sideAsym) * 0.08);
          // The open eye gets a tiny playful lift during the wink; the wink
          // side closes to a bright curved lid instead of a full eye or blink.
          const openLift = winkActive && side !== exWinkSide ? 1.06 : 1;
          drawEyesOnlyEye(ctx, cx + side * sep + lookX * R * 0.04, eyeY, sideW * openLift, eyeH, side, snap, p, dpr, {
            open: sideOpen, happy, sad, sleepy, happyArc, speaking, thinking, listening,
            gazeX: lookX, gazeY: lookY, accent, iris, irisInner, glow: rgb, speakLevel,
            brightness: exBright, eyeTilt: side * exAsym * 0.22,
            wink: winkAmount > 0.55, openLift,
          });
        }

        // Small LOOI-like hearts for warm, happy expressions (still eyes-only; no mouth).
        if (!snap.reducedMotion && !sleepy &&
            (snap.emotion === "happiness" || snap.emotion === "excitement" || snap.emotion === "greeting") &&
            (p.sparkle || 0) > 0.55) {
          const count = snap.emotion === "excitement" ? 3 : 2;
          for (let i = 0; i < count; i++) {
            const phase = (snap.time * 0.16 + i * 0.37) % 1;
            const side = i % 2 ? 1 : -1;
            const hx = cx + side * (sep + eyeW * 0.78) + Math.sin(snap.time * 1.3 + i) * R * 0.035;
            const hy = eyeY - eyeH * 0.95 - phase * R * 0.55;
            const alpha = Math.sin(phase * Math.PI) * 0.55 * clamp(p.sparkle || 0, 0, 1) * clamp(exBright, 0.6, 1.25);
            drawEyesHeart(ctx, hx, hy, R * 0.085, `rgba(255,122,168,${alpha.toFixed(3)})`);
          }
        }

        // Soft four-point sparkles for curious or excited moods.
        if (!snap.reducedMotion && !sleepy && (p.sparkle || 0) > 0.4) {
          const n = snap.quality === "low" ? 2 : 4;
          for (let i = 0; i < n; i++) {
            const a = snap.time * 0.7 + i * 1.7;
            const sx = cx + Math.cos(a * 0.9 + i) * R * 1.08;
            const sy = eyeY + Math.sin(a * 1.2 + i * 0.8) * R * 0.62 - eyeH * 0.12;
            const alpha = (0.2 + 0.32 * Math.abs(Math.sin(snap.time * 1.5 + i))) * clamp(p.sparkle || 0, 0, 1) * clamp(exBright, 0.6, 1.25);
            drawEyesSparkle(ctx, sx, sy, R * (0.035 + 0.015 * (i % 2)), `rgba(255,255,255,${alpha.toFixed(3)})`, dpr);
          }
        }
        ctx.restore();

        for (const r of frame.ripples) {
          ctx.beginPath();
          ctx.arc(r.x * w, r.y * h, r.r * Math.min(w, h), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${(r.life * 0.55).toFixed(3)})`;
          ctx.lineWidth = 2.5 * dpr;
          ctx.stroke();
        }
      },
    }
  );

  function drawEyesOnlyEye(ctx, x, y, ew, eh, side, snap, p, dpr, opt) {
    const { open, happy, sad, sleepy, happyArc, speaking, thinking, listening, gazeX, gazeY, accent, iris, irisInner, glow, speakLevel } = opt;
    const bloom = 26 * dpr * (snap.custom.glow != null ? snap.custom.glow : 0.7) * clamp(opt.brightness != null ? opt.brightness : 1, 0.65, 1.25);
    ctx.save();
    ctx.globalAlpha = clamp(opt.brightness != null ? opt.brightness : 1, 0.45, 1.15);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Gesture wink: a clear, happy upturned closed eye with a small lash tick.
    if (opt.wink && !sleepy) {
      ctx.beginPath();
      ctx.moveTo(x - ew * 0.94, y + eh * 0.16);
      ctx.quadraticCurveTo(x - ew * 0.08, y - eh * 0.62, x + ew * 0.96, y + eh * 0.04);
      ctx.strokeStyle = iris;
      ctx.lineWidth = Math.max(5 * dpr, ew * 0.23);
      ctx.shadowColor = accent;
      ctx.shadowBlur = bloom;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.62)";
      ctx.lineWidth = Math.max(1.6 * dpr, ew * 0.06);
      ctx.beginPath();
      ctx.moveTo(x - ew * 0.5, y + eh * 0.05);
      ctx.quadraticCurveTo(x - ew * 0.06, y - eh * 0.38, x + ew * 0.46, y - eh * 0.02);
      ctx.stroke();
      // Two short outer lash ticks make the playful wink read clearly.
      ctx.strokeStyle = iris;
      ctx.lineWidth = Math.max(2 * dpr, ew * 0.07);
      const lashX = side > 0 ? x + ew * 0.98 : x - ew * 0.98;
      const lashDir = side > 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(lashX, y + eh * (side > 0 ? 0.02 : 0.18));
      ctx.lineTo(lashX + lashDir * ew * 0.2, y - eh * 0.22);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Sleep or blink: a single smooth glowing lid line.
    if (sleepy || open < 0.16) {
      const up = happy > 0.55 && !sleepy;
      const dir = up ? -1 : 1;
      const y0 = y + (dir > 0 ? eh * 0.05 : -eh * 0.06);
      ctx.beginPath();
      ctx.moveTo(x - ew * 0.92, y0);
      ctx.quadraticCurveTo(x, y0 + dir * eh * 0.55, x + ew * 0.92, y0);
      ctx.strokeStyle = iris;
      ctx.lineWidth = Math.max(5 * dpr, ew * 0.21);
      ctx.shadowColor = accent;
      ctx.shadowBlur = bloom * 0.8;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = Math.max(1.5 * dpr, ew * 0.055);
      ctx.beginPath();
      ctx.moveTo(x - ew * 0.52, y0 + dir * eh * 0.16);
      ctx.quadraticCurveTo(x, y0 + dir * eh * 0.34, x + ew * 0.52, y0 + dir * eh * 0.16);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Happy eyes: upward glowing arcs like LOOI's smiling eyes.
    if (happyArc > 0.62 && !speaking) {
      ctx.beginPath();
      ctx.moveTo(x - ew * 0.94, y + eh * 0.24);
      ctx.quadraticCurveTo(x, y - eh * 0.95, x + ew * 0.94, y + eh * 0.24);
      ctx.strokeStyle = iris;
      ctx.lineWidth = Math.max(5.5 * dpr, ew * 0.22);
      ctx.shadowColor = accent;
      ctx.shadowBlur = bloom;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.62)";
      ctx.lineWidth = Math.max(1.5 * dpr, ew * 0.06);
      ctx.beginPath();
      ctx.moveTo(x - ew * 0.56, y + eh * 0.03);
      ctx.quadraticCurveTo(x, y - eh * 0.57, x + ew * 0.56, y + eh * 0.03);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const tilt = side * (sad * 0.16 - happy * 0.035) + (opt.eyeTilt || 0);
    const top = eh * open * (1 + speakLevel * 0.05);
    const bottom = eh * open * (1 - happy * 0.10 * (1 - speakLevel));
    const eyePath = () => {
      ctx.beginPath();
      ctx.moveTo(-ew, 0);
      ctx.bezierCurveTo(-ew, -top * 1.06, -ew * 0.56, -top * 1.42, 0, -top * 1.36);
      ctx.bezierCurveTo(ew * 0.56, -top * 1.42, ew, -top * 1.06, ew, 0);
      ctx.bezierCurveTo(ew, bottom * 1.06, ew * 0.56, bottom * 1.42, 0, bottom * 1.36);
      ctx.bezierCurveTo(-ew * 0.56, bottom * 1.42, -ew, bottom * 1.06, -ew, 0);
      ctx.closePath();
    };

    ctx.translate(x, y);
    ctx.rotate(tilt);

    // Outer glow pass.
    ctx.save();
    eyePath();
    ctx.fillStyle = iris;
    ctx.shadowColor = accent;
    ctx.shadowBlur = bloom;
    ctx.fill();
    ctx.restore();

    // Eye body, pupil, catchlights and subtle rim, clipped to the eye shape.
    ctx.save();
    eyePath();
    ctx.clip();
    const body = ctx.createRadialGradient(-ew * 0.28, -top * 0.35, ew * 0.05, 0, 0, Math.max(ew, top) * 1.65);
    body.addColorStop(0, "#e8ffff");
    body.addColorStop(0.2, iris);
    body.addColorStop(0.68, irisInner);
    body.addColorStop(1, "#031a2b");
    ctx.fillStyle = body;
    ctx.fillRect(-ew * 1.3, -top * 1.7, ew * 2.6, (top + bottom) * 1.9 + eh);

    const lidG = ctx.createLinearGradient(0, -top * 1.45, 0, -top * 0.12);
    lidG.addColorStop(0, "rgba(1,8,16,0.58)");
    lidG.addColorStop(0.55, "rgba(1,8,16,0.16)");
    lidG.addColorStop(1, "rgba(1,8,16,0)");
    ctx.fillStyle = lidG;
    ctx.fillRect(-ew * 1.3, -top * 1.6, ew * 2.6, top * 1.6);

    const rimG = ctx.createLinearGradient(0, bottom * 0.3, 0, bottom * 1.45);
    rimG.addColorStop(0, "rgba(255,255,255,0)");
    rimG.addColorStop(1, "rgba(255,255,255,0.22)");
    ctx.fillStyle = rimG;
    ctx.fillRect(-ew * 1.3, bottom * 0.3, ew * 2.6, bottom * 1.3);

    const px = gazeX * ew * 0.24;
    const py = gazeY * top * 0.30 + (thinking ? -top * 0.1 : 0);
    const prx = ew * 0.40 * (p.pupilScale || 1);
    const pry = top * 0.44 * (p.pupilScale || 1);
    const pupilG = ctx.createRadialGradient(px, py, prx * 0.1, px, py, Math.max(prx, pry) * 1.45);
    pupilG.addColorStop(0, "#020b14");
    pupilG.addColorStop(0.55, "#041624");
    pupilG.addColorStop(1, "rgba(4,22,36,0)");
    ctx.fillStyle = pupilG;
    ctx.beginPath();
    ctx.ellipse(px, py, prx * 1.4, pry * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(px, py, prx * 0.92, pry * 0.92, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.34)";
    ctx.lineWidth = Math.max(1.5 * dpr, ew * 0.045);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(px - prx * 0.42, py - pry * 0.5, prx * 0.30, pry * 0.22, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.ellipse(px + prx * 0.35, py + pry * 0.38, prx * 0.14, pry * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.ellipse(0, bottom * 0.2, ew * 0.62, bottom * 0.55, 0, Math.PI * 0.2, Math.PI * 0.8);
    ctx.strokeStyle = "rgba(255,255,255,0.30)";
    ctx.lineWidth = Math.max(1.5 * dpr, ew * 0.05);
    ctx.stroke();
    ctx.restore();

    // Crisp colored rim.
    eyePath();
    ctx.strokeStyle = `rgba(${glow.r},${glow.g},${glow.b},0.65)`;
    ctx.lineWidth = Math.max(1.5 * dpr, ew * 0.045);
    ctx.stroke();
    ctx.restore();
  }

  function drawEyesHeart(ctx, x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.beginPath();
    ctx.moveTo(0, 0.32);
    ctx.bezierCurveTo(-0.55, -0.18, -0.5, -0.62, -0.16, -0.58);
    ctx.bezierCurveTo(-0.04, -0.56, 0, -0.46, 0, -0.38);
    ctx.bezierCurveTo(0, -0.46, 0.04, -0.56, 0.16, -0.58);
    ctx.bezierCurveTo(0.5, -0.62, 0.55, -0.18, 0, 0.32);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function drawEyesSparkle(ctx, x, y, size, color, dpr) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.quadraticCurveTo(size * 0.16, -size * 0.16, size, 0);
    ctx.quadraticCurveTo(size * 0.16, size * 0.16, 0, size);
    ctx.quadraticCurveTo(-size * 0.16, size * 0.16, -size, 0);
    ctx.quadraticCurveTo(-size * 0.16, -size * 0.16, 0, -size);
    ctx.fill();
    ctx.restore();
  }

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

  // ----- Badgey (original Starfleet-inspired delta badge face; no copied art) -----
  registerTheme(
    "badgey",
    {
      name: "Badgey",
      blurb: "Original golden delta badge face — bright eyes, a wide grin and an optional mischievous streak.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params;
        const { cx, cy, R } = center(frame, snap);
        const emo = snap.emotion || "neutral";
        const ex = snap.expression && snap.expression.active ? snap.expression : null;
        const mischief = !!(snap.custom && snap.custom.mischievous);
        const happy = Math.max(0, p.mouth || 0);
        const sad = Math.max(0, -(p.mouth || 0));
        const asleep = snap.state === "sleep" || emo === "sleep";
        const blink = asleep ? 1 : clamp(snap.blink || 0, 0, 1);
        const wink = winkInfo(snap);
        const tilt = (snap.gaze && snap.gaze.x ? snap.gaze.x : 0) * 0.05;

        bg(frame, snap, "#07111f", "#15253c");

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt * (snap.reducedMotion ? 0.4 : 1));

        // Soft gold halo behind the badge.
        ctx.globalAlpha = 0.24;
        ctx.beginPath();
        ctx.ellipse(0, 0, R * 1.28, R * 1.28, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#ffce6a";
        ctx.fill();
        ctx.globalAlpha = 1;

        // Delta/arrowhead badge silhouette: rounded outer gold shell.
        ctx.beginPath();
        ctx.moveTo(0, -R * 1.08);
        ctx.quadraticCurveTo(R * 0.98, -R * 0.35, R * 1.02, R * 0.82);
        ctx.quadraticCurveTo(R * 0.48, R * 0.62, 0, R * 0.44);
        ctx.quadraticCurveTo(-R * 0.48, R * 0.62, -R * 1.02, R * 0.82);
        ctx.quadraticCurveTo(-R * 0.98, -R * 0.35, 0, -R * 1.08);
        ctx.closePath();
        ctx.fillStyle = "#e2ad4b";
        ctx.fill();
        ctx.lineWidth = Math.max(2 * dpr, R * 0.055);
        ctx.strokeStyle = snap.palette.accent || "#ffe7a3";
        ctx.globalAlpha = 0.85;
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Recessed inner panel.
        ctx.beginPath();
        ctx.moveTo(0, -R * 0.84);
        ctx.quadraticCurveTo(R * 0.72, -R * 0.26, R * 0.76, R * 0.62);
        ctx.quadraticCurveTo(R * 0.34, R * 0.48, 0, R * 0.33);
        ctx.quadraticCurveTo(-R * 0.34, R * 0.48, -R * 0.76, R * 0.62);
        ctx.quadraticCurveTo(-R * 0.72, -R * 0.26, 0, -R * 0.84);
        ctx.closePath();
        ctx.fillStyle = "#10203a";
        ctx.fill();
        ctx.lineWidth = Math.max(1.4 * dpr, R * 0.03);
        ctx.strokeStyle = "rgba(255,231,163,0.45)";
        ctx.stroke();

        // Brow bar: lifts with curiosity/surprise, furrows for confusion.
        const browLift = (p.brow || 0) * R * 0.22;
        ctx.strokeStyle = "#ffdf94";
        ctx.lineWidth = Math.max(2 * dpr, R * 0.07);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-R * 0.56, -R * 0.39 + browLift);
        ctx.quadraticCurveTo(-R * 0.38, -R * 0.49 + browLift, -R * 0.18, -R * 0.41 + browLift);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(R * 0.18, -R * 0.41 + browLift);
        ctx.quadraticCurveTo(R * 0.38, -R * 0.49 + browLift, R * 0.56, -R * 0.39 + browLift);
        ctx.stroke();

        // Eyes: round friendly eyes with gaze-driven pupils (or happy winks).
        const gx = (snap.gaze && snap.gaze.x ? snap.gaze.x : 0) * R * 0.08;
        const gy = (snap.gaze && snap.gaze.y ? snap.gaze.y : 0) * R * 0.06;
        const look = emo === "thinking" ? -0.18 : 0;
        for (const side of [-1, 1]) {
          const exx = side * R * 0.35;
          const eyeY = -R * 0.08 + (asleep ? R * 0.06 : 0);
          const eyeR = R * 0.25 * (p.pupilScale || 1);
          if (wink.closed && side === wink.side) {
            ctx.beginPath();
            ctx.moveTo(exx - eyeR * 0.85, eyeY + eyeR * 0.22);
            ctx.quadraticCurveTo(exx, eyeY - eyeR * 0.55, exx + eyeR * 0.85, eyeY + eyeR * 0.22);
            ctx.strokeStyle = "#d9fbff";
            ctx.lineWidth = Math.max(2.2 * dpr, R * 0.075);
            ctx.stroke();
          } else if (blink > 0.55) {
            ctx.beginPath();
            ctx.moveTo(exx - eyeR * 0.8, eyeY);
            ctx.quadraticCurveTo(exx, eyeY + eyeR * 0.25, exx + eyeR * 0.8, eyeY);
            ctx.strokeStyle = "#d9fbff";
            ctx.lineWidth = Math.max(2.2 * dpr, R * 0.075);
            ctx.stroke();
          } else {
            const open = 1 - blink * 0.55;
            const iris = snap.palette.iris || "#8fe8ff";
            ctx.beginPath();
            ctx.ellipse(exx, eyeY, eyeR * 0.92, eyeR * open, 0, 0, Math.PI * 2);
            ctx.fillStyle = "#e9fbff";
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(exx + gx + look * R, eyeY + gy, eyeR * 0.48, eyeR * 0.55 * open, 0, 0, Math.PI * 2);
            ctx.fillStyle = iris;
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(exx + gx + look * R, eyeY + gy, eyeR * 0.24, eyeR * 0.28 * open, 0, 0, Math.PI * 2);
            ctx.fillStyle = "#07111f";
            ctx.fill();
            // Sparkle highlight.
            if ((p.sparkle || 0) > 0.2 && !snap.reducedMotion) {
              ctx.beginPath();
              ctx.ellipse(exx + gx + look * R - eyeR * 0.17, eyeY + gy - eyeR * 0.22, eyeR * 0.11, eyeR * 0.08, 0, 0, Math.PI * 2);
              ctx.fillStyle = "#ffffff";
              ctx.fill();
            }
            // Mischievous lidded eye catches the light on one side.
            if (mischief && side === 1 && (emo === "happiness" || emo === "excitement" || happy > 0.3)) {
              ctx.beginPath();
              ctx.moveTo(exx - eyeR * 0.9, eyeY - eyeR * 0.35);
              ctx.quadraticCurveTo(exx, eyeY - eyeR * 0.92, exx + eyeR * 0.9, eyeY - eyeR * 0.35);
              ctx.strokeStyle = "rgba(16,32,58,0.8)";
              ctx.lineWidth = Math.max(1.8 * dpr, R * 0.05);
              ctx.stroke();
            }
          }
        }

        // Cheek lights.
        ctx.globalAlpha = 0.55 + happy * 0.3;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(side * R * 0.62, R * 0.16, R * 0.13, R * 0.075, 0, 0, Math.PI * 2);
          ctx.fillStyle = mischief ? "#ffad6b" : "#ff9fb2";
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Grin / mouth: wide friendly curve, open while speaking, small when sad.
        const mouthY = R * 0.26;
        const grinW = R * (0.35 + happy * 0.18);
        const grinH = R * (0.10 + happy * 0.20 + (snap.state === "speaking" ? 0.08 + (snap.audioLevel || 0) * 0.18 : 0));
        ctx.beginPath();
        ctx.moveTo(-grinW, mouthY);
        ctx.quadraticCurveTo(0, mouthY + (sad > 0.15 ? -grinH * 0.55 : grinH), grinW, mouthY);
        if (happy > 0.35 || snap.state === "speaking") {
          ctx.quadraticCurveTo(0, mouthY + grinH * 0.35, -grinW, mouthY);
          ctx.fillStyle = snap.palette.mouth || "#ff7a9a";
          ctx.fill();
        } else {
          ctx.strokeStyle = "#ffd47d";
          ctx.lineWidth = Math.max(2.2 * dpr, R * 0.075);
          ctx.lineCap = "round";
          ctx.stroke();
        }
        if (mischief && (happy > 0.25 || emo === "happiness")) {
          // Tiny fang glint for the optional mischievous streak.
          ctx.beginPath();
          ctx.moveTo(grinW * 0.28, mouthY + grinH * 0.32);
          ctx.lineTo(grinW * 0.38, mouthY + grinH * 0.32);
          ctx.lineTo(grinW * 0.32, mouthY + grinH * 0.68);
          ctx.closePath();
          ctx.fillStyle = "#fff6dd";
          ctx.fill();
        }

        // Delta rank pips at the bottom point of the badge.
        for (const dx of [-0.13, 0, 0.13]) {
          ctx.beginPath();
          ctx.ellipse(R * dx, R * 0.52, R * 0.035, R * 0.035, 0, 0, Math.PI * 2);
          ctx.fillStyle = snap.palette.accent || "#ffe7a3";
          ctx.fill();
        }
        // Small reaction spark above the badge for celebrations / curiosity.
        if ((p.sparkle || 0) > 0.7 || (ex && (ex.celebrate || ex.happy || 0) > 0.4)) {
          ctx.beginPath();
          ctx.moveTo(R * 0.78, -R * 0.92);
          ctx.quadraticCurveTo(R * 0.84, -R * 0.76, R * 1.0, -R * 0.7);
          ctx.quadraticCurveTo(R * 0.84, -R * 0.64, R * 0.78, -R * 0.48);
          ctx.quadraticCurveTo(R * 0.72, -R * 0.64, R * 0.56, -R * 0.7);
          ctx.quadraticCurveTo(R * 0.72, -R * 0.76, R * 0.78, -R * 0.92);
          ctx.fillStyle = "#ffe7a3";
          ctx.fill();
        }
        ctx.restore();
      },
    }
  );

  // ----- Glow Orb (v2.3.0-rc3 original optional orb face) -----
  // Animated from real face states: listening, thinking, speaking, sleep, idle.
  registerTheme(
    "orb",
    {
      name: "Glow Orb",
      blurb: "Original glowing energy orb — pulses with real listening, thinking and speaking states.",
      cardputer: false,
    },
    {
      draw(frame, snap) {
        const { ctx, w, h, dpr } = frame;
        const p = snap.params || {};
        const { cx, cy } = center(frame, snap);
        const baseR = Math.min(w, h) * 0.25 * (snap.custom.faceScale || 1);
        const t = snap.time || 0;
        const state = snap.state || "idle";
        const level = clamp(snap.audioLevel || 0, 0, 1);
        const accent = snap.palette.accent || "#6be6dd";
        const iris = snap.palette.iris || "#5ec8ff";
        const emo = snap.emotion || "neutral";
        const reduced = !!snap.reducedMotion;
        bg(frame, snap, "#040912", "#0d1b2e");

        // State-driven pulse and motion (directly from real face state).
        let pulse = 1 + Math.sin(t * (reduced ? 0.7 : 1.6)) * 0.025;
        let tilt = 0;
        let ringSpeed = 0.35;
        let hue = accent;
        if (state === "listening") {
          pulse = 1.05 + Math.sin(t * (reduced ? 1.2 : 4.2)) * 0.045 + level * 0.12;
          ringSpeed = 1.6;
          hue = "#7cf0c3";
        } else if (state === "thinking") {
          pulse = 1 + Math.sin(t * 2.2) * 0.03;
          ringSpeed = 2.4;
          hue = "#ffcc66";
        } else if (state === "speaking") {
          pulse = 1.06 + level * 0.2 + Math.sin(t * 9) * 0.02 * (0.3 + level);
          ringSpeed = 1.9;
          hue = "#ffb36b";
        } else if (state === "sleep") {
          pulse = 0.94 + Math.sin(t * 0.5) * 0.012;
          ringSpeed = 0.15;
          hue = "#6f8cff";
        } else if (state === "greeting" || state === "wake" || state === "listening") {
          pulse = 1.05;
        }
        if (emo === "sadness" || emo === "boredom") hue = "#7d8fb8";
        if (emo === "excitement" || emo === "happiness") pulse += 0.025;
        const R = baseR * pulse;

        // Outer soft aura.
        const aura = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.05);
        aura.addColorStop(0, hue + "55");
        aura.addColorStop(0.55, iris + "22");
        aura.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 2.05, 0, Math.PI * 2);
        ctx.fill();

        // Rotating orbit rings (thinking spins faster; listening breathes).
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 3; i++) {
          const rr = R * (1.28 + i * 0.2);
          ctx.save();
          ctx.rotate(t * ringSpeed * (i % 2 ? -1 : 1) * (0.5 + i * 0.2) + i * 1.3);
          ctx.beginPath();
          const span = state === "thinking" ? Math.PI * 1.35 : state === "listening" ? Math.PI * 1.1 : Math.PI * 0.75;
          ctx.ellipse(0, 0, rr, rr * (0.74 + 0.05 * i), 0, 0, span);
          ctx.strokeStyle = i === 0 ? hue : iris;
          ctx.globalAlpha = state === "sleep" ? 0.25 : 0.45 - i * 0.08;
          ctx.lineWidth = Math.max(1.4 * dpr, R * 0.025);
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        // Core sphere with layered glow.
        const core = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.3, R * 0.08, cx, cy, R);
        core.addColorStop(0, "#ffffff");
        core.addColorStop(0.18, hue);
        core.addColorStop(0.55, iris);
        core.addColorStop(0.86, "#0f2a45");
        core.addColorStop(1, "#06111f");
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fillStyle = core;
        ctx.fill();
        ctx.strokeStyle = hue;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = Math.max(1.5 * dpr, R * 0.022);
        ctx.stroke();
        ctx.globalAlpha = 1;

        // State symbol inside the orb: clear, readable, original.
        if (state === "listening") {
          // Expanding sound-wave rings.
          for (let i = 0; i < 3; i++) {
            const rr = R * (0.28 + ((t * 0.45 + i * 0.33) % 1) * 0.62);
            ctx.beginPath();
            ctx.arc(cx, cy, rr, 0, Math.PI * 2);
            ctx.strokeStyle = "#061522";
            ctx.globalAlpha = 0.55 * (1 - (rr / R - 0.28) / 0.7);
            ctx.lineWidth = Math.max(1.6 * dpr, R * 0.035);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          // center listening dot
          ctx.beginPath();
          ctx.arc(cx, cy, R * 0.16, 0, Math.PI * 2);
          ctx.fillStyle = "#061522";
          ctx.fill();
        } else if (state === "thinking") {
          // Three orbiting thought dots.
          for (let i = 0; i < 3; i++) {
            const a = t * (reduced ? 1.2 : 3.2) + (i * Math.PI * 2) / 3;
            const dx = Math.cos(a) * R * 0.42;
            const dy = Math.sin(a) * R * 0.42;
            ctx.beginPath();
            ctx.arc(cx + dx, cy + dy, R * (0.11 + i * 0.025), 0, Math.PI * 2);
            ctx.fillStyle = "#1a1206";
            ctx.globalAlpha = 0.7;
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        } else if (state === "speaking") {
          // Audio-reactive bars driven by real speech audio level.
          const bars = 5;
          const bw = R * 0.12;
          const gap = R * 0.07;
          const total = bars * bw + (bars - 1) * gap;
          for (let i = 0; i < bars; i++) {
            const phase = Math.sin(t * 11 + i * 1.7);
            const amp = 0.16 + level * 0.62 + Math.abs(phase) * 0.16 * (0.25 + level);
            const bh = Math.min(R * 1.05, R * amp);
            ctx.fillStyle = "#1a0d04";
            ctx.globalAlpha = 0.78;
            const x = cx - total / 2 + i * (bw + gap);
            ctx.beginPath();
            const rad = bw / 2;
            const y = cy - bh / 2;
            ctx.moveTo(x + rad, y);
            ctx.arcTo(x + bw, y, x + bw, y + bh, rad);
            ctx.arcTo(x + bw, y + bh, x, y + bh, rad);
            ctx.arcTo(x, y + bh, x, y, rad);
            ctx.arcTo(x, y, x + bw, y, rad);
            ctx.closePath();
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        } else if (state === "sleep") {
          ctx.fillStyle = "rgba(7,14,28,0.7)";
          ctx.beginPath();
          ctx.ellipse(cx, cy, R * 0.46, R * 0.11, 0, 0, Math.PI * 2);
          ctx.fill();
          if (!reduced) {
            for (let i = 0; i < 3; i++) {
              const zt = (t * 0.32 + i * 0.33) % 1;
              ctx.globalAlpha = 0.5 * (1 - zt);
              ctx.font = `700 ${Math.round(R * (0.2 + zt * 0.16))}px "Avenir Next","Segoe UI",sans-serif`;
              ctx.fillStyle = "#b9c8ff";
              ctx.textAlign = "center";
              ctx.fillText("z", cx + R * (0.3 + zt * 0.45) + i * 2, cy - R * 0.25 - zt * R * 0.9);
            }
            ctx.globalAlpha = 1;
          }
        } else {
          // Idle / greeting / wake / other: calm inner core with tiny sparkle.
          const inner = ctx.createRadialGradient(cx - R * 0.12, cy - R * 0.14, R * 0.02, cx, cy, R * 0.46);
          inner.addColorStop(0, "rgba(255,255,255,0.85)");
          inner.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = inner;
          ctx.beginPath();
          ctx.arc(cx, cy, R * 0.46, 0, Math.PI * 2);
          ctx.fill();
          if ((p.sparkle || 0) > 0.4) {
            const tw = 0.55 + 0.45 * Math.abs(Math.sin(t * 2.4));
            ctx.save();
            ctx.translate(cx + R * 0.32, cy - R * 0.34);
            ctx.rotate(t * 0.4);
            ctx.fillStyle = "#ffffff";
            ctx.globalAlpha = 0.8 * tw;
            ctx.beginPath();
            for (let k = 0; k < 8; k++) {
              const a = (Math.PI * k) / 4;
              const rad = k % 2 ? R * 0.035 : R * 0.13;
              ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }
        // Small reflection highlight for depth.
        ctx.beginPath();
        ctx.ellipse(cx - R * 0.34, cy - R * 0.38, R * 0.16, R * 0.08, -0.55, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fill();
      },
    }
  );
})(window);
