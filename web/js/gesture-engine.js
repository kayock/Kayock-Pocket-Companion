/*
 * Pocket local gesture + attention engine.
 *
 * Gesture vocabulary and the stable-confidence/release pattern are adapted
 * from Orbit's Gestures.kt:
 * https://github.com/dinosaurmike/Orbit (MIT License, Copyright (c) 2026
 * Mike Warren (dinosaurmike) and Orbit contributors). See
 * docs/THIRD_PARTY_NOTICES.md. This is an original, dependency-free local
 * implementation for Pocket. It uses small ephemeral masks/frames only, has
 * no network calls, no frame storage, no identity recognition, and never
 * starts the camera by itself.
 */
(function (global) {
  "use strict";

  const GESTURE_IDS = ["wave", "thumbs_up", "thumbs_down", "victory", "raised_finger", "ok"];
  const GESTURE_ACTIONS = Object.freeze({
    wave: "wave_back",
    thumbs_up: "celebrate",
    thumbs_down: "disappointed",
    victory: "wink",
    raised_finger: "pause_speech",
    ok: "snapshot_focus",
  });
  const GESTURE_LABELS = Object.freeze({
    wave: "Open-palm wave",
    open_palm: "Open palm",
    thumbs_up: "Thumbs up",
    thumbs_down: "Thumbs down",
    victory: "Victory sign",
    raised_finger: "Raised finger",
    ok: "OK sign",
  });
  const ACTION_LABELS = Object.freeze({
    wave_back: "Wave back",
    celebrate: "Celebrate",
    disappointed: "Look disappointed",
    wink: "Wink",
    pause_speech: "Pause speech",
    snapshot_focus: "Snapshot (only when armed)",
  });

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }
  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  function mean(arr) {
    return arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;
  }

  // ---------------------------------------------------------------------------
  // Landmark classifier (21-point hand model; also usable for OK fallback)
  // ---------------------------------------------------------------------------
  function normalizeLandmarks(raw) {
    if (!Array.isArray(raw) || raw.length < 21) return null;
    const pts = raw.slice(0, 21).map((p) => {
      if (Array.isArray(p)) return { x: Number(p[0]), y: Number(p[1]) };
      return { x: Number(p && p.x), y: Number(p && p.y) };
    });
    if (pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
    // Accept either normalized (0..1) or pixel-like coordinates.
    let maxV = 0;
    for (const p of pts) maxV = Math.max(maxV, Math.abs(p.x), Math.abs(p.y));
    if (maxV > 2.5) {
      for (const p of pts) {
        p.x /= maxV;
        p.y /= maxV;
      }
    }
    return pts;
  }

  function classifyLandmarks(raw, opts = {}) {
    const pts = normalizeLandmarks(raw);
    if (!pts) {
      return { gesture: null, confidence: 0, reason: "no_landmarks", source: "landmarks", center: { x: 0.5, y: 0.5 } };
    }
    const wrist = pts[0];
    const thumb = { cmc: pts[1], mcp: pts[2], ip: pts[3], tip: pts[4] };
    const index = { mcp: pts[5], pip: pts[6], dip: pts[7], tip: pts[8] };
    const middle = { mcp: pts[9], pip: pts[10], dip: pts[11], tip: pts[12] };
    const ring = { mcp: pts[13], pip: pts[14], dip: pts[15], tip: pts[16] };
    const pinky = { mcp: pts[17], pip: pts[18], dip: pts[19], tip: pts[20] };

    const palm = Math.max(0.04, dist(wrist, middle.mcp), dist(index.mcp, pinky.mcp) * 0.9);
    const extended = (f) =>
      dist(f.tip, wrist) > dist(f.pip, wrist) * 1.08 &&
      dist(f.tip, f.mcp) > dist(f.pip, f.mcp) * 0.98;
    const indexExt = extended(index);
    const middleExt = extended(middle);
    const ringExt = extended(ring);
    const pinkyExt = extended(pinky);
    const fourExt = indexExt && middleExt && ringExt && pinkyExt;
    const thumbExt =
      dist(thumb.tip, pinky.mcp) > dist(thumb.mcp, pinky.mcp) * 1.18 &&
      dist(thumb.tip, middle.mcp) > palm * 0.62;
    const okClose = dist(thumb.tip, index.tip) < palm * 0.38;
    const victorySpread = dist(index.tip, middle.tip) > palm * 0.34;
    // Reject implausible 21-point blobs (e.g. random/noisy coordinates that are
    // not a hand skeleton): the four finger chains must have bounded total
    // length relative to the palm, and a fist needs compact folded fingers.
    const chain = (f) => dist(f.mcp, f.pip) + dist(f.pip, f.dip) + dist(f.dip, f.tip);
    const chainRatio = mean([chain(index), chain(middle), chain(ring), chain(pinky)]) / palm;
    const foldedCompact = [index, middle, ring, pinky].every((f) => dist(f.tip, f.mcp) < palm * 0.85);
    const plausibleHand = chainRatio >= 0.22 && chainRatio <= 2.6;

    // Thumbs up/down is a screen-vertical semantic: compare the thumb tip to
    // the palm centre so both a wrist-below fist and a wrist-above fist work.
    const palmCenterY = mean([index.mcp.y, middle.mcp.y, ring.mcp.y, pinky.mcp.y]);
    const thumbVertical = (palmCenterY - thumb.tip.y) / palm;

    const candidates = [];
    const add = (gesture, confidence) => candidates.push({ gesture, confidence });

    // OK ring: thumb + index tips nearly touch, other three fingers extended.
    if (okClose && middleExt && ringExt && pinkyExt && !indexExt) add("ok", 0.94);
    // Victory: index + middle up, ring + pinky folded; require spread.
    if (indexExt && middleExt && !ringExt && !pinkyExt) {
      if (victorySpread) add("victory", 0.92);
      else add("ambiguous", 0.52);
    }
    // Raised finger: index only up, thumb folded.
    if (indexExt && !middleExt && !ringExt && !pinkyExt) {
      if (!thumbExt) add("raised_finger", 0.9);
      else add("ambiguous", 0.56);
    }
    // Thumbs up/down: fist (no four fingers) with thumb clearly aligned up/down.
    if (plausibleHand && !indexExt && !middleExt && !ringExt && !pinkyExt && thumbExt && foldedCompact) {
      if (thumbVertical > 0.24) add("thumbs_up", 0.91);
      else if (thumbVertical < -0.22) add("thumbs_down", 0.91);
      else add("ambiguous", 0.5);
    }
    // Open palm: all four fingers extended (thumb may be tucked or out).
    if (fourExt) {
      if (okClose) add("ok", 0.8);
      else add("open_palm", thumbExt ? 0.93 : 0.86);
    }
    // Any other count is an unknown/ambiguous pose and must do nothing.
    const extCount = [indexExt, middleExt, ringExt, pinkyExt].filter(Boolean).length;
    if (!plausibleHand && candidates.length) {
      // Discard matches from an implausible point set.
      candidates.length = 0;
      add("unknown", 0.3);
    }
    if (!candidates.length && extCount > 0) {
      add(extCount === 2 || extCount === 3 ? "ambiguous" : "unknown", 0.42);
    }
    if (!candidates.length) add("unknown", 0.35);

    candidates.sort((a, b) => b.confidence - a.confidence);
    const top = candidates[0];
    const known = candidates.filter((c) => GESTURE_IDS.includes(c.gesture) || c.gesture === "open_palm");
    const threshold = opts.minConfidence != null ? Math.max(0.55, opts.minConfidence) : 0.78;
    // Ambiguous / competing hypotheses must be rejected (do nothing).
    const second = candidates.find((c) => c.gesture !== top.gesture && c.confidence > 0);
    const competing = second && top.confidence - second.confidence < 0.12 && top.confidence < 0.88;
    let gesture = null;
    let reason = "no_gesture";
    let confidence = top.confidence;
    if (known.length && !competing && top.confidence >= threshold) {
      gesture = top.gesture;
      confidence = top.confidence;
      reason = "confident";
    } else if (candidates.some((c) => c.gesture === "ambiguous") || competing) {
      reason = "ambiguous";
      confidence = Math.min(confidence, 0.6);
    } else if (top.gesture === "unknown") {
      reason = "unknown";
    } else {
      reason = "low_confidence";
    }
    const center = {
      x: clamp(mean([index.mcp.x, middle.mcp.x, ring.mcp.x, pinky.mcp.x]), 0, 1),
      y: clamp(mean([index.mcp.y, middle.mcp.y, ring.mcp.y, pinky.mcp.y, wrist.y]), 0, 1),
    };
    return {
      gesture,
      confidence,
      reason,
      source: "landmarks",
      center,
      fingers: { thumb: thumbExt, index: indexExt, middle: middleExt, ring: ringExt, pinky: pinkyExt },
      candidates,
      palm,
      hand: true,
    };
  }

  // ---------------------------------------------------------------------------
  // Lightweight pixel / contour classifier (64x48 ephemeral frames)
  // ---------------------------------------------------------------------------
  function isSkinPixel(r, g, b) {
    if (r < 40 || g < 20 || b < 10) return false;
    if (r <= g || r <= b) return false;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min < 12) return false;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    return cb >= 77 && cb <= 135 && cr >= 133 && cr <= 180;
  }

  function findLargestComponent(mask, w, h) {
    const n = w * h;
    const seen = new Uint8Array(n);
    const stack = new Int32Array(n);
    let best = null;
    for (let i = 0; i < n; i++) {
      if (!mask[i] || seen[i]) continue;
      let sp = 0;
      stack[sp++] = i;
      seen[i] = 1;
      const pixels = [];
      let minX = w, maxX = 0, minY = h, maxY = 0, sx = 0, sy = 0;
      while (sp > 0) {
        const p = stack[--sp];
        pixels.push(p);
        const x = p % w;
        const y = (p / w) | 0;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sx += x;
        sy += y;
        if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (x + 1 < w && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
        if (y + 1 < h && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
      }
      if (!best || pixels.length > best.area) {
        best = {
          area: pixels.length,
          pixels,
          bbox: { minX, maxX, minY, maxY, w: maxX - minX + 1, h: maxY - minY + 1 },
          centroid: { x: sx / pixels.length / w, y: sy / pixels.length / h },
        };
      }
    }
    return best;
  }

  function countRunsAtRow(compMask, w, y, minX, maxX) {
    const runs = [];
    let start = -1;
    for (let x = minX; x <= maxX; x++) {
      const on = !!compMask[y * w + x];
      if (on && start < 0) start = x;
      if ((!on || x === maxX) && start >= 0) {
        const end = on && x === maxX ? x : x - 1;
        if (end - start + 1 >= 1) runs.push({ x0: start, x1: end, width: end - start + 1 });
        start = -1;
      }
    }
    return runs;
  }

  function findHole(compMask, comp, w, h) {
    const { minX, maxX, minY, maxY } = comp.bbox;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const local = new Uint8Array(bw * bh);
    const seen = new Uint8Array(bw * bh);
    const stack = new Int32Array(bw * bh);
    let sp = 0;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const idx = y * bw + x;
        local[idx] = compMask[(minY + y) * w + (minX + x)] ? 1 : 0;
        if (!local[idx] && (x === 0 || y === 0 || x === bw - 1 || y === bh - 1)) {
          seen[idx] = 1;
          stack[sp++] = idx;
        }
      }
    }
    // Flood-fill background from bbox border; unreached background is a hole.
    while (sp > 0) {
      const p = stack[--sp];
      const x = p % bw;
      const y = (p / bw) | 0;
      const push = (q) => { if (!local[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; } };
      if (x > 0) push(p - 1);
      if (x + 1 < bw) push(p + 1);
      if (y > 0) push(p - bw);
      if (y + 1 < bh) push(p + bw);
    }
    let holeArea = 0;
    let hx = 0, hy = 0;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const idx = y * bw + x;
        if (!local[idx] && !seen[idx]) {
          holeArea++;
          hx += minX + x;
          hy += minY + y;
        }
      }
    }
    if (!holeArea) return null;
    return { area: holeArea, x: hx / holeArea, y: hy / holeArea };
  }

  /** Build pseudo landmarks from a ring-shaped pixel mask for the OK fallback. */
  function extractLandmarksFromMask(compMask, comp, w, h) {
    const { minX, maxX, minY, maxY } = comp.bbox;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const px = (fx, fy) => ({
      x: clamp((minX + fx * bw) / w, 0, 1),
      y: clamp((minY + fy * bh) / h, 0, 1),
    });
    const hole = findHole(compMask, comp, w, h);
    // Index curls into the ring; middle/ring/pinky extend upward. Thumb tip is
    // placed close to the index tip so the shared landmark classifier sees OK.
    const ringX = hole ? clamp((hole.x - minX) / bw, 0.25, 0.62) : 0.38;
    const ringY = hole ? clamp((hole.y - minY) / bh, 0.2, 0.62) : 0.5;
    const pts = new Array(21);
    pts[0] = px(0.5, 1); // wrist
    pts[1] = px(0.22, 0.88); // thumb cmc
    pts[2] = px(0.24, 0.7);
    pts[3] = px(ringX - 0.08, ringY + 0.08);
    pts[4] = px(ringX, ringY); // thumb tip at ring
    pts[5] = px(0.3, 0.68); // index mcp
    pts[6] = px(0.32, 0.6);
    pts[7] = px(ringX - 0.02, ringY + 0.03);
    pts[8] = px(ringX + 0.04, ringY + 0.02); // index tip near thumb (folded)
    pts[9] = px(0.48, 0.66); // middle mcp
    pts[10] = px(0.48, 0.44);
    pts[11] = px(0.48, 0.3);
    pts[12] = px(0.48, 0.14); // middle extended
    pts[13] = px(0.64, 0.7); // ring mcp
    pts[14] = px(0.65, 0.5);
    pts[15] = px(0.65, 0.36);
    pts[16] = px(0.65, 0.22); // ring extended
    pts[17] = px(0.8, 0.76); // pinky mcp
    pts[18] = px(0.82, 0.58);
    pts[19] = px(0.83, 0.46);
    pts[20] = px(0.84, 0.32); // pinky extended
    return pts;
  }

  function classifyPixels(frame, opts = {}) {
    const data = frame && frame.data;
    const w = frame && (frame.width || frame.w);
    const h = frame && (frame.height || frame.h);
    const empty = (reason, extra = {}) => ({
      gesture: null,
      confidence: 0,
      reason,
      source: "pixels",
      center: { x: 0.5, y: 0.5 },
      hand: false,
      lowLight: false,
      ...extra,
    });
    if (!data || !w || !h || data.length < w * h * 4) return empty("no_frame");
    const n = w * h;
    const mask = new Uint8Array(n);
    let lumaSum = 0;
    let skinCount = 0;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      lumaSum += r * 0.299 + g * 0.587 + b * 0.114;
      if (isSkinPixel(r, g, b)) {
        mask[i] = 1;
        skinCount++;
      }
    }
    const avgLuma = lumaSum / n;
    if (avgLuma < 16) {
      return empty("low_light", { lowLight: true, avgLuma: Math.round(avgLuma * 10) / 10 });
    }
    if (skinCount < Math.max(18, n * 0.012)) {
      return empty("no_hand", { avgLuma: Math.round(avgLuma * 10) / 10 });
    }
    const comp = findLargestComponent(mask, w, h);
    if (!comp || comp.area < Math.max(18, n * 0.012)) return empty("no_hand");
    const { minX, maxX, minY, maxY, w: bw, h: bh } = comp.bbox;
    // A wall or full-frame skin-coloured surface is not a hand silhouette.
    if (comp.area > n * 0.78 || (bw > w * 0.96 && bh > h * 0.92)) {
      return empty("ambiguous", { hand: true, features: { rejected: "background" } });
    }

    // Component mask for contour probes.
    const compMask = new Uint8Array(n);
    for (const p of comp.pixels) compMask[p] = 1;

    const topRow = minY + Math.max(0, Math.round(bh * 0.16));
    const upperRow = minY + Math.max(0, Math.round(bh * 0.32));
    const midRow = minY + Math.round(bh * 0.55);
    const bottomRow = maxY - Math.max(0, Math.round(bh * 0.14));
    const topRuns = countRunsAtRow(compMask, w, topRow, minX, maxX);
    const upperRuns = countRunsAtRow(compMask, w, upperRow, minX, maxX);
    const midRuns = countRunsAtRow(compMask, w, midRow, minX, maxX);
    const bottomRuns = countRunsAtRow(compMask, w, bottomRow, minX, maxX);
    const maxRun = (runs) => runs.reduce((m, r) => Math.max(m, r.width), 0);
    const hole = findHole(compMask, comp, w, h);
    const center = {
      x: clamp((minX + bw / 2) / w, 0, 1),
      y: clamp((minY + bh / 2) / h, 0, 1),
    };
    const features = {
      area: comp.area,
      bbox: [minX, minY, bw, bh],
      topRuns: topRuns.length,
      upperRuns: upperRuns.length,
      upperMaxRunFrac: maxRun(upperRuns) / Math.max(1, bw),
      midMaxRunFrac: maxRun(midRuns) / Math.max(1, bw),
      topMaxRunFrac: maxRun(topRuns) / Math.max(1, bw),
      bottomMaxRunFrac: maxRun(bottomRuns) / Math.max(1, bw),
      aspect: bw / Math.max(1, bh),
      holeArea: hole ? hole.area : 0,
    };
    const result = (gesture, confidence, extra = {}) => ({
      gesture,
      confidence,
      reason: extra.reason || "confident",
      source: "pixels",
      center,
      hand: true,
      lowLight: false,
      features,
      ...extra,
    });

    // OK ring / hole: classifier defers to the landmark fallback when possible.
    if (hole && hole.area >= Math.max(2, n * 0.001)) {
      const upperFingerRuns = upperRuns.filter((r) => r.width <= bw * 0.34).length;
      if (upperFingerRuns >= 2) {
        return result(null, 0.72, { reason: "landmark_fallback", compMask, comp, hole });
      }
      return result(null, 0, { reason: "ambiguous", hand: true });
    }

    // Four or more narrow finger runs across the upper silhouette: open palm.
    const narrowUpper = upperRuns.filter((r) => r.width <= bw * 0.34).length;
    if (topRuns.length >= 4 || narrowUpper >= 4) return result("open_palm", 0.84);
    // Two narrow separated upper fingers: victory.
    if (narrowUpper === 2 && upperRuns.length === 2) {
      const gap = upperRuns[1].x0 - upperRuns[0].x1 - 1;
      if (gap >= 1) return result("victory", 0.83);
    }
    // Three fingers is intentionally ambiguous (does nothing).
    if (narrowUpper === 3) return result(null, 0.35, { reason: "ambiguous" });

    // One narrow protrusion above a wider palm: raised finger or thumbs up.
    if (narrowUpper === 1 && upperRuns.length === 1) {
      const widePalm = features.midMaxRunFrac >= 0.5 || features.upperMaxRunFrac >= 0.5;
      if (widePalm) {
        // A narrow tall silhouette is a raised finger; a compact/wide fist with
        // a single protrusion is a thumbs-up shape.
        if (features.aspect < 0.5) return result("raised_finger", 0.82);
        if (features.aspect < 0.95) return result("thumbs_up", 0.8);
      }
      return result(null, 0.4, { reason: "ambiguous" });
    }
    // Mirrored compact shape with one narrow bottom protrusion: thumbs down.
    const narrowBottom = bottomRuns.filter((r) => r.width <= bw * 0.34).length;
    if (
      narrowBottom === 1 &&
      bottomRuns.length === 1 &&
      (features.upperMaxRunFrac >= 0.5 || features.midMaxRunFrac >= 0.5) &&
      features.aspect < 0.95
    ) {
      return result("thumbs_down", 0.8);
    }
    // A plain compact blob or broad silhouette is not a known gesture.
    return result(null, 0, { reason: "ambiguous" });
  }

  function classifyFrame(frame, opts = {}) {
    const pixel = classifyPixels(frame, opts);
    // Use the supplied (or mask-extracted) landmarks when pixels cannot
    // confidently classify, including the shared OK-sign fallback.
    let lmRaw = opts.landmarks || null;
    let lmSource = opts.landmarks ? "landmarks" : "";
    if (!lmRaw && pixel.reason === "landmark_fallback" && pixel.compMask && pixel.comp) {
      lmRaw = extractLandmarksFromMask(pixel.compMask, pixel.comp, frame.width || frame.w, frame.height || frame.h);
      lmSource = "landmarks_pixel_fallback";
    }
    if (lmRaw) {
      const lm = classifyLandmarks(lmRaw, opts);
      if (lm.gesture) {
        return {
          ...lm,
          source: lmSource || "landmarks",
          pixelReason: pixel.reason,
          center: pixel.reason === "landmark_fallback" || !pixel.hand ? lm.center : pixel.center,
        };
      }
      if (pixel.gesture) return pixel;
      // Preserve landmark ambiguity when pixels also found nothing.
      return { ...pixel, reason: pixel.reason === "low_light" ? "low_light" : lm.reason, confidence: lm.confidence };
    }
    if (pixel.gesture) return pixel;
    return {
      gesture: null,
      confidence: pixel.confidence || 0,
      reason: pixel.reason || "no_gesture",
      source: "pixels",
      center: pixel.center,
      hand: !!pixel.hand,
      lowLight: !!pixel.lowLight,
      features: pixel.features,
    };
  }

  // ---------------------------------------------------------------------------
  // Wave motion detector + stable-confidence/release gate
  // ---------------------------------------------------------------------------
  class WaveDetector {
    constructor(opts = {}) {
      this.windowMs = opts.waveWindowMs || 1100;
      this.minSpan = opts.waveMinSpan || 0.16;
      this.minStep = opts.waveMinStep || 0.018;
      this.minReversals = opts.waveReversals || 2;
      this.history = [];
      this.lastAt = 0;
    }
    reset() {
      this.history = [];
      this.lastAt = 0;
    }
    observe(center, now) {
      if (!center || !Number.isFinite(center.x)) {
        this.reset();
        return { wave: false, reversals: 0, span: 0 };
      }
      if (this.lastAt && now - this.lastAt > 320) this.history = [];
      this.lastAt = now;
      this.history.push({ x: center.x, t: now });
      this.history = this.history.filter((s) => now - s.t <= this.windowMs);
      let minX = Infinity, maxX = -Infinity, dir = 0, reversals = 0;
      for (let i = 0; i < this.history.length; i++) {
        const s = this.history[i];
        minX = Math.min(minX, s.x);
        maxX = Math.max(maxX, s.x);
        if (i > 0) {
          const dx = s.x - this.history[i - 1].x;
          if (Math.abs(dx) >= this.minStep) {
            const d = dx > 0 ? 1 : -1;
            if (dir && d !== dir) reversals++;
            dir = d;
          }
        }
      }
      const span = maxX - minX;
      const wave = reversals >= this.minReversals && span >= this.minSpan && this.history.length >= 4;
      if (wave) {
        this.history = [];
        this.lastAt = 0;
      }
      return { wave, reversals, span };
    }
  }

  class GestureGate {
    constructor(opts = {}) {
      this.minConfidence = opts.minConfidence != null ? opts.minConfidence : 0.78;
      this.stableFrames = opts.stableFrames || 3;
      this.waveStableFrames = opts.waveStableFrames || 1;
      this.releaseFrames = opts.releaseFrames || 2;
      this.cooldownMs = opts.cooldownMs || 850;
      this.wave = new WaveDetector(opts);
      this.reset();
    }
    reset() {
      this.candidate = null;
      this.streak = 0;
      this.latched = null;
      this.releaseCount = 0;
      this.lastTrigger = -Infinity;
      this.lastGesture = null;
      this.triggerCount = 0;
      this.lastResult = null;
      this.history = [];
      this.wave.reset();
    }
    _out(extra) {
      const out = {
        trigger: null,
        gesture: null,
        pending: null,
        streak: this.streak,
        latched: this.latched,
        released: false,
        reason: "",
        ...extra,
      };
      this.lastResult = out;
      return out;
    }
    observe(reading, now = Date.now()) {
      const rawGesture = (reading && reading.gesture) || null;
      const confidence = (reading && reading.confidence) || 0;
      const reason = (reading && reading.reason) || "no_gesture";
      const isConfident =
        !!rawGesture && rawGesture !== "unknown" && rawGesture !== "ambiguous" && confidence >= this.minConfidence;

      let candidateGesture = null;
      let waveInfo = null;
      if (rawGesture === "open_palm") {
        waveInfo = this.wave.observe(reading.center, now);
        if (waveInfo.wave) candidateGesture = "wave";
      } else {
        this.wave.reset();
        if (isConfident) candidateGesture = rawGesture;
      }

      if (this.latched) {
        // Holding the same pose (or keeping the palm open after a wave) does not
        // re-trigger. Another pose, a dropped hand, or an ambiguous frame counts
        // toward release; release must be seen before a new streak can begin.
        const holdingSame =
          (rawGesture === this.latched) || (this.latched === "wave" && rawGesture === "open_palm");
        if (holdingSame) {
          this.releaseCount = 0;
          this.candidate = null;
          this.streak = 0;
          return this._out({ latched: this.latched, reason: "held_latched", wave: waveInfo });
        }
        this.releaseCount++;
        this.candidate = null;
        this.streak = 0;
        if (this.releaseCount >= this.releaseFrames) {
          const was = this.latched;
          this.latched = null;
          this.releaseCount = 0;
          this.history.push({ event: "release", gesture: was, at: now });
          if (this.history.length > 30) this.history.shift();
          return this._out({ released: true, reason: "released" });
        }
        return this._out({ latched: this.latched, reason: "awaiting_release" });
      }

      if (!candidateGesture || confidence < this.minConfidence) {
        this.candidate = null;
        this.streak = 0;
        return this._out({ reason: rawGesture === "open_palm" ? "palm_not_waving" : reason });
      }
      if (this.candidate === candidateGesture) this.streak++;
      else {
        this.candidate = candidateGesture;
        this.streak = 1;
      }
      const need = candidateGesture === "wave" ? this.waveStableFrames : this.stableFrames;
      if (this.streak < need) {
        return this._out({ pending: candidateGesture, reason: "stabilizing" });
      }
      if (now - this.lastTrigger < this.cooldownMs) {
        return this._out({ pending: candidateGesture, reason: "cooldown" });
      }
      this.latched = candidateGesture;
      this.lastTrigger = now;
      this.lastGesture = candidateGesture;
      this.triggerCount++;
      this.candidate = null;
      this.streak = 0;
      this.releaseCount = 0;
      this.history.push({ event: "trigger", gesture: candidateGesture, at: now, confidence });
      if (this.history.length > 30) this.history.shift();
      return this._out({
        trigger: candidateGesture,
        gesture: candidateGesture,
        reason: "triggered",
        confidence,
        source: reading && reading.source,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Controller: lightweight RAF sampler + attention/callback plumbing
  // ---------------------------------------------------------------------------
  class GestureController {
    constructor(opts = {}) {
      this.video = opts.video || null;
      this.fpsCap = opts.fpsCap || 8;
      this.sampleW = opts.sampleW || 64;
      this.sampleH = opts.sampleH || 48;
      this.gate = opts.gate instanceof GestureGate ? opts.gate : new GestureGate(opts.gate || {});
      this.onGesture = opts.onGesture || (() => {});
      this.onAttention = opts.onAttention || (() => {});
      this.onStatus = opts.onStatus || (() => {});
      // Optional custom reading source (e.g. opt-in landmark detector). Returns
      // null/falsy to fall back to the built-in contour classifier.
      this.classify = typeof opts.classify === "function" ? opts.classify : null;
      this.enabled = opts.enabled !== false;
      this._wantActive = false;
      this._active = false;
      this._paused = true;
      this._pausedReason = "camera_off";
      this._raf = 0;
      this._lastTick = 0;
      this._frameTimes = [];
      this._frames = 0;
      this._gestureCount = 0;
      this._simulated = 0;
      this._lastGesture = null;
      this._handVisible = false;
      this._lastHand = null;
      this._lowLight = false;
      this._missingSince = 0;
      this._lastStatus = "";
      this._canvas = null;
      this._ctx = null;
      this._visibilityBound = false;
      this._onVisibility = () => {
        if (global.document && global.document.hidden) this.pause("tab_hidden");
        else if (this._wantActive && this.enabled) this.resume();
      };
      this._tick = this._tick.bind(this);
      this._setStatus("Camera off — gestures wait for explicit Camera on.", true);
    }

    setVideo(video) {
      this.video = video || null;
    }

    setEnabled(on) {
      this.enabled = !!on;
      if (!this.enabled) {
        this.pause("disabled");
        this._setStatus("Gestures off — choose Gestures on to resume local recognition.", true);
      } else if (this._wantActive) {
        this._pausedReason = "";
        this.resume();
      }
      return this.enabled;
    }

    /** Begin sampling an already-authorized, explicitly enabled camera stream. */
    start() {
      this._wantActive = true;
      if (!this.enabled) {
        this._paused = true;
        this._pausedReason = "disabled";
        this._active = false;
        this._setStatus("Gestures off — local recognition disabled.", true);
        return false;
      }
      if (global.document && global.document.hidden) {
        this._wantActive = true;
        this._paused = true;
        this._pausedReason = "tab_hidden";
        this._active = false;
        this._setStatus("Gestures paused while tab is hidden.", true);
        return false;
      }
      this._bindVisibility();
      this._paused = false;
      this._pausedReason = "";
      this._active = true;
      this._lastTick = 0;
      this._missingSince = 0;
      this._bindStreamGuards();
      this._setStatus("Gestures ready — local only, no frames stored.", true);
      if (!this._raf) this._raf = global.requestAnimationFrame(this._tick);
      return true;
    }

    /** Hard stop (camera released / turn off). Never captures in the background. */
    stop(reason = "camera_off") {
      this._wantActive = false;
      this._active = false;
      this._paused = true;
      this._pausedReason = reason;
      if (this._raf) {
        try { global.cancelAnimationFrame(this._raf); } catch {}
      }
      this._raf = 0;
      this.gate.reset();
      this._clearAttention();
      this._clearCanvas();
      this._unbindVisibility();
      this._setStatus("Camera off — gestures wait for explicit Camera on.", true);
    }

    pause(reason = "paused") {
      if (this._raf) {
        try { global.cancelAnimationFrame(this._raf); } catch {}
      }
      this._raf = 0;
      this._active = false;
      this._paused = true;
      this._pausedReason = reason;
      this._clearAttention();
      this._clearCanvas();
      if (reason === "tab_hidden") this._setStatus("Gestures paused while tab is hidden.", true);
      else if (reason === "camera_missing") this._setStatus("Camera missing — gesture tracking paused.", true);
      else if (reason === "disabled") this._setStatus("Gestures off.", true);
    }

    resume() {
      if (!this._wantActive || !this.enabled) return false;
      if (global.document && global.document.hidden) {
        this.pause("tab_hidden");
        return false;
      }
      this._paused = false;
      this._pausedReason = "";
      this._active = true;
      this._lastTick = 0;
      this._missingSince = 0;
      this._setStatus("Gestures ready — local only, no frames stored.", true);
      if (!this._raf) this._raf = global.requestAnimationFrame(this._tick);
      return true;
    }

    _bindVisibility() {
      if (this._visibilityBound || !global.document || !global.document.addEventListener) return;
      global.document.addEventListener("visibilitychange", this._onVisibility);
      this._visibilityBound = true;
    }
    _unbindVisibility() {
      if (!this._visibilityBound || !global.document || !global.document.removeEventListener) return;
      global.document.removeEventListener("visibilitychange", this._onVisibility);
      this._visibilityBound = false;
    }
    _bindStreamGuards() {
      const v = this.video;
      if (!v || !v.addEventListener || this._streamGuarded) return;
      this._streamGuarded = true;
      const lost = () => {
        if (!this._wantActive) return;
        // A tab-hide hardware release also ends tracks; keep the tab_hidden
        // reason so the hidden state stays accurate until explicit resume.
        if (global.document && global.document.hidden) this.pause("tab_hidden");
        else this.pause("camera_missing");
      };
      v.addEventListener("emptied", lost);
      v.addEventListener("error", lost);
      if (v.srcObject && v.srcObject.getVideoTracks) {
        for (const t of v.srcObject.getVideoTracks()) t.addEventListener("ended", lost);
      }
    }

    _setStatus(text, force = false) {
      if (!force && text === this._lastStatus) return;
      this._lastStatus = text;
      try { this.onStatus(text); } catch {}
    }

    statusText() {
      return this._lastStatus;
    }

    _clearAttention() {
      const was = this._handVisible || this._lastHand;
      this._handVisible = false;
      this._lastHand = null;
      if (was) {
        try {
          this.onAttention({ source: "hand", handVisible: false, handX: 0, handY: 0, confidence: 0 });
        } catch {}
      }
    }

    _ensureCanvas() {
      if (this._canvas) return;
      this._canvas = { width: this.sampleW, height: this.sampleH };
      if (global.document && global.document.createElement) {
        const c = global.document.createElement("canvas");
        c.width = this.sampleW;
        c.height = this.sampleH;
        this._canvasEl = c;
        this._ctx = c.getContext("2d", { willReadFrequently: true });
      } else {
        this._canvasEl = null;
        this._ctx = null;
      }
    }

    _clearCanvas() {
      try {
        if (this._ctx && this._ctx.clearRect) this._ctx.clearRect(0, 0, this.sampleW, this.sampleH);
      } catch {}
    }

    _tick(now) {
      this._raf = 0;
      if (!this._active) return;
      if (global.document && global.document.hidden) {
        this.pause("tab_hidden");
        return;
      }
      const interval = 1000 / Math.max(1, this.fpsCap);
      if (!this._lastTick || now - this._lastTick >= interval - 2) {
        this._lastTick = now;
        this._processFrame(now);
      }
      if (this._active && !this._raf) this._raf = global.requestAnimationFrame(this._tick);
    }

    _processFrame(now) {
      const v = this.video;
      if (!v || !v.videoWidth || !v.videoHeight || (typeof v.readyState === "number" && v.readyState < 2)) {
        if (!this._missingSince) this._missingSince = now;
        this.gate.observe({ gesture: null, confidence: 0, reason: "no_frame", hand: false }, now);
        this._clearAttention();
        if (now - this._missingSince > 1500) this.pause("camera_missing");
        return;
      }
      this._missingSince = 0;
      this._ensureCanvas();
      if (!this._ctx || !this._canvasEl) return;
      const ctx = this._ctx;
      let image;
      try {
        ctx.drawImage(v, 0, 0, this.sampleW, this.sampleH);
        image = ctx.getImageData(0, 0, this.sampleW, this.sampleH);
      } catch {
        this._clearCanvas();
        return;
      }
      // Ephemeral analysis only: classify immediately, then discard pixels.
      let reading = null;
      if (this.classify) {
        try { reading = this.classify(v, now); } catch { reading = null; }
      }
      if (!reading) reading = classifyFrame(image, {});
      this._clearCanvas();
      image = null;
      this._frames++;
      this._frameTimes.push(now);
      const cutoff = now - 2000;
      while (this._frameTimes.length && this._frameTimes[0] < cutoff) this._frameTimes.shift();
      this._handleReading(reading, now, { simulated: false });
    }

    _handleReading(reading, now, meta = {}) {
      const hand = !!(reading && reading.hand && reading.center);
      if (hand) {
        this._lowLight = false;
        this._handVisible = true;
        const cx = clamp(reading.center.x, 0, 1);
        const cy = clamp(reading.center.y, 0, 1);
        // Mirror camera x so the character glances toward the hand as seen by
        // the user. Position only; no identity features are computed.
        const handX = clamp((0.5 - cx) * 2, -1, 1);
        const handY = clamp((cy - 0.5) * 2, -1, 1);
        this._lastHand = { x: handX, y: handY, at: now };
        try {
          this.onAttention({
            source: "hand",
            handVisible: true,
            handX,
            handY,
            normalizedX: cx,
            normalizedY: cy,
            confidence: (reading && reading.confidence) || 0,
          });
        } catch {}
      } else {
        this._lowLight = !!(reading && reading.lowLight);
        this._handVisible = false;
        this._lastHand = null;
        try {
          this.onAttention({ source: "hand", handVisible: false, handX: 0, handY: 0, confidence: 0 });
        } catch {}
        if (this._lowLight) this._setStatus("Low light — gesture tracking is waiting for more light.");
        else if (reading && reading.reason === "no_hand") {
          this._setStatus("Gestures ready — no hand in view. Local only, no frames stored.");
        }
      }

      const result = this.gate.observe(reading, now);
      if (result.trigger) {
        this._gestureCount++;
        if (meta.simulated) this._simulated++;
        const payload = {
          gesture: result.trigger,
          action: GESTURE_ACTIONS[result.trigger] || null,
          confidence: result.confidence || 0,
          source: (reading && reading.source) || "pixels",
          simulated: !!meta.simulated,
          at: now,
        };
        this._lastGesture = payload;
        this._setStatus(
          `Last gesture: ${GESTURE_LABELS[result.trigger] || result.trigger} → ${
            ACTION_LABELS[payload.action] || payload.action
          }${meta.simulated ? " (simulation)" : ""}.`
        );
        try { this.onGesture(payload); } catch {}
      }
      return result;
    }

    /**
     * Fixture/simulation entry point for demos and browser tests. It feeds the
     * same classifier gate with synthetic high-confidence readings; it is
     * labelled simulated and never reads a frame.
     */
    simulate(name, opts = {}) {
      const target = name === "open_palm" ? "wave" : name;
      if (!GESTURE_IDS.includes(target)) return false;
      this.gate.reset();
      const base = opts.now != null ? opts.now : (global.performance && global.performance.now ? global.performance.now() : Date.now());
      let found = null;
      const previousOnGesture = this.onGesture;
      this.onGesture = (payload) => {
        if (!found) found = payload;
        try { previousOnGesture(payload); } catch {}
      };
      try {
        if (target === "wave") {
          const xs = [0.32, 0.68, 0.34, 0.66, 0.36, 0.64];
          for (let i = 0; i < xs.length; i++) {
            this._handleReading(
              { gesture: "open_palm", confidence: 0.95, reason: "confident", source: "fixture", hand: true, center: { x: xs[i], y: 0.5 } },
              base + i * 130,
              { simulated: true }
            );
            if (found) break;
          }
        } else {
          const need = this.gate.stableFrames + 1;
          for (let i = 0; i < need; i++) {
            this._handleReading(
              { gesture: target, confidence: 0.95, reason: "confident", source: "fixture", hand: true, center: { x: 0.5, y: 0.5 } },
              base + i * 130,
              { simulated: true }
            );
          }
        }
        // Release the latch so the next simulation or camera gesture can start clean.
        for (let i = 0; i < this.gate.releaseFrames; i++) {
          this.gate.observe({ gesture: null, confidence: 0, reason: "no_hand", hand: false }, base + 2000 + i * 130);
        }
      } finally {
        this.onGesture = previousOnGesture;
      }
      return found ? found.gesture : null;
    }

    frameRate() {
      const n = this._frameTimes.length;
      if (n < 2) return 0;
      const span = (this._frameTimes[n - 1] - this._frameTimes[0]) / 1000;
      return span > 0 ? Math.round(((n - 1) / span) * 10) / 10 : 0;
    }

    stats() {
      return {
        enabled: this.enabled,
        active: this._active,
        paused: this._paused,
        pausedReason: this._pausedReason,
        wantActive: this._wantActive,
        hiddenPaused: this._pausedReason === "tab_hidden",
        fps: this.frameRate(),
        fpsCap: this.fpsCap,
        frames: this._frames,
        gestures: this._gestureCount,
        simulated: this._simulated,
        lastGesture: this._lastGesture ? { ...this._lastGesture } : null,
        handVisible: this._handVisible,
        hand: this._lastHand ? { ...this._lastHand } : null,
        lowLight: this._lowLight,
        latched: this.gate.latched,
        candidate: this.gate.candidate,
        status: this._lastStatus,
        sampleSize: { w: this.sampleW, h: this.sampleH },
        retainedFrames: 0,
        storedFrames: 0,
        uploads: 0,
        cloudCalls: 0,
        identityRecognition: false,
        motorControl: false,
        canvasCleared: true,
      };
    }
  }

  const api = {
    GESTURE_IDS,
    GESTURE_ACTIONS,
    GESTURE_LABELS,
    ACTION_LABELS,
    WaveDetector,
    GestureGate,
    GestureController,
    classifyLandmarks,
    classifyPixels,
    classifyFrame,
    extractLandmarksFromMask,
    isSkinPixel,
  };
  global.KPCGestures = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
