#!/usr/bin/env node
/*
 * Gesture benchmark: bundled MediaPipe Hand Landmarker vs existing contour
 * detector on synthetic frames in headless Chromium. Local only: serves
 * web/ on 127.0.0.1, no external network calls.
 *
 * Usage: node scripts/benchmark_gestures_2_1.mjs [--json out.json]
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "web");
const require = createRequire(import.meta.url);
let chromium;
for (const p of [
  "/home/kayock/.local/playwright-mcp/node_modules/playwright",
  "playwright",
]) {
  try {
    ({ chromium } = require(p));
    break;
  } catch {}
}
if (!chromium) {
  console.error("playwright module not found");
  process.exit(2);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const BENCH_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>gesture bench</title></head>
<body><canvas id="c" width="640" height="480"></canvas>
<script src="/js/gesture-engine.js"></script>
<script src="/js/gesture-landmark.js"></script>
</body></html>`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  if (url === "/bench.html") {
    res.writeHead(200, { "content-type": MIME[".html"] });
    res.end(BENCH_HTML);
    return;
  }
  const file = path.join(root, path.normalize(url).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  res.writeHead(200, {
    "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(file).pipe(res);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
await page.goto(`http://127.0.0.1:${port}/bench.html`);

const cdp = await page.context().newCDPSession(page);
await cdp.send("Performance.enable");
const metrics = async () => {
  const m = await cdp.send("Performance.getMetrics");
  const o = {};
  for (const x of m.metrics) o[x.name] = x.value;
  return o;
};

// --- Contour detector benchmark on synthetic frames (no camera) ------------
const contour = await page.evaluate(() => {
  const W = 64, H = 48;
  function frameWith(draw) {
    const img = new ImageData(W, H);
    const bg = [32, 34, 38];
    for (let i = 0; i < W * H; i++) {
      img.data[i * 4] = bg[0]; img.data[i * 4 + 1] = bg[1];
      img.data[i * 4 + 2] = bg[2]; img.data[i * 4 + 3] = 255;
    }
    draw(img.data);
    return { data: img.data, width: W, height: H };
  }
  const skin = [198, 134, 104];
  function rect(data, x0, y0, x1, y1) {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        const p = (y * W + x) * 4;
        data[p] = skin[0]; data[p + 1] = skin[1]; data[p + 2] = skin[2];
      }
    }
  }
  // Open palm: palm block + 4 fingers + thumb.
  const palmFrame = frameWith((d) => {
    rect(d, 20, 22, 44, 44);
    rect(d, 21, 8, 26, 24);
    rect(d, 27, 5, 32, 24);
    rect(d, 33, 7, 38, 24);
    rect(d, 39, 10, 44, 24);
    rect(d, 12, 26, 21, 32);
  });
  // Fist: compact blob, no extended fingers.
  const fistFrame = frameWith((d) => {
    rect(d, 20, 18, 44, 42);
    rect(d, 26, 14, 38, 20);
  });
  // Two-finger V.
  const victoryFrame = frameWith((d) => {
    rect(d, 22, 26, 42, 42);
    rect(d, 22, 8, 27, 28);
    rect(d, 36, 8, 41, 28);
  });
  // 20 random-noise no-hand frames + 5 low-light frames.
  const noiseFrames = [];
  for (let n = 0; n < 20; n++) {
    noiseFrames.push(frameWith((d) => {
      let s = 12345 + n * 7919;
      for (let i = 0; i < W * H; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const p = i * 4;
        if ((s & 0xff) > 235) {
          d[p] = 190; d[p + 1] = 130; d[p + 2] = 105; // rare skin-like specks
        }
      }
    }));
  }

  function run(frames, reps = 50) {
    for (let r = 0; r < 5; r++) for (const f of frames) KPCGestures.classifyPixels(f);
    const times = [];
    let out = null;
    for (let r = 0; r < reps; r++) {
      for (const f of frames) {
        const t0 = performance.now();
        out = KPCGestures.classifyPixels(f);
        times.push(performance.now() - t0);
      }
    }
    times.sort((a, b) => a - b);
    return {
      p50_ms: +times[Math.floor(times.length * 0.5)].toFixed(4),
      p95_ms: +times[Math.floor(times.length * 0.95)].toFixed(4),
      mean_ms: +(times.reduce((s, x) => s + x, 0) / times.length).toFixed(4),
      last: out,
    };
  }
  const palm = run([palmFrame]);
  const fist = run([fistFrame]);
  const victory = run([victoryFrame]);
  const noise = run(noiseFrames, 5);
  let noiseHand = 0, noiseGesture = 0, noiseReasons = {};
  for (let n = 0; n < 20; n++) {
    const r = KPCGestures.classifyPixels(noiseFrames[n]);
    if (r.hand) noiseHand++;
    if (r.gesture) noiseGesture++;
    noiseReasons[r.reason] = (noiseReasons[r.reason] || 0) + 1;
  }
  return {
    contour: {
      palm: { gesture: palm.last.gesture, confidence: palm.last.confidence, reason: palm.last.reason, p50_ms: palm.p50_ms, p95_ms: palm.p95_ms },
      victory: { gesture: victory.last.gesture, confidence: victory.last.confidence, reason: victory.last.reason, p50_ms: victory.p50_ms },
      fist: { gesture: fist.last.gesture, confidence: fist.last.confidence, reason: fist.last.reason, p50_ms: fist.p50_ms },
      noise_false_hand: noiseHand + "/20",
      noise_false_gesture: noiseGesture + "/20",
      noise_reasons: noiseReasons,
      noise_p50_ms: noise.p50_ms,
    },
  };
});

// --- Real MediaPipe Hand Landmarker benchmark + synthetic-frame checks ------
const before = await metrics();
const model = await page.evaluate(async () => {
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  function paint(kind) {
    ctx.fillStyle = "#202226";
    ctx.fillRect(0, 0, W, H);
    if (kind === "noise") {
      let s = 99991;
      for (let y = 0; y < H; y += 4) {
        for (let x = 0; x < W; x += 4) {
          s = (s * 1664525 + 1013904223) >>> 0;
          const v = s & 0xff;
          ctx.fillStyle = `rgb(${v},${(v * 3) & 0xff},${(v * 7) & 0xff})`;
          ctx.fillRect(x, y, 4, 4);
        }
      }
    } else if (kind === "skin_blob") {
      ctx.fillStyle = "rgb(198,134,104)";
      ctx.fillRect(220, 140, 200, 220);
      ctx.fillRect(240, 40, 30, 120);
      ctx.fillRect(285, 20, 30, 140);
      ctx.fillRect(330, 45, 30, 115);
      ctx.fillRect(375, 75, 30, 90);
    }
    return canvas;
  }
  // Built-in classifier accuracy over transformed landmark fixtures.
  function hand(opts = {}) {
    const { ext = [false, false, false, false], thumb = "fold", ok = false, spread = false } = opts;
    const wrist = { x: 0.5, y: 0.95 };
    const xs = [0.38, 0.47, 0.56, 0.65];
    const mcpY = [0.62, 0.60, 0.62, 0.67];
    const ys = [[0.48, 0.36, 0.26], [0.46, 0.34, 0.24], [0.48, 0.36, 0.26], [0.53, 0.42, 0.33]];
    const pts = new Array(21);
    pts[0] = wrist;
    if (ok) {
      pts[1] = { x: 0.42, y: 0.86 }; pts[2] = { x: 0.35, y: 0.76 };
      pts[3] = { x: 0.36, y: 0.66 }; pts[4] = { x: 0.43, y: 0.59 };
    } else if (thumb === "up") {
      pts[1] = { x: 0.42, y: 0.86 }; pts[2] = { x: 0.34, y: 0.76 };
      pts[3] = { x: 0.29, y: 0.62 }; pts[4] = { x: 0.26, y: 0.48 };
    } else if (thumb === "down") {
      pts[1] = { x: 0.42, y: 0.88 }; pts[2] = { x: 0.42, y: 0.94 };
      pts[3] = { x: 0.44, y: 1.0 }; pts[4] = { x: 0.46, y: 1.08 };
    } else if (thumb === "out") {
      pts[1] = { x: 0.42, y: 0.86 }; pts[2] = { x: 0.34, y: 0.76 };
      pts[3] = { x: 0.29, y: 0.62 }; pts[4] = { x: 0.26, y: 0.48 };
    } else {
      pts[1] = { x: 0.42, y: 0.82 }; pts[2] = { x: 0.46, y: 0.76 };
      pts[3] = { x: 0.49, y: 0.70 }; pts[4] = { x: 0.50, y: 0.66 };
    }
    for (let f = 0; f < 4; f++) {
      const base = 5 + f * 4;
      pts[base] = { x: xs[f], y: mcpY[f] };
      if (ext[f]) {
        let dx = 0;
        if (spread && f === 0) dx = -0.04;
        if (spread && f === 1) dx = 0.04;
        pts[base + 1] = { x: xs[f] + dx, y: ys[f][0] };
        pts[base + 2] = { x: xs[f] + dx * 1.3, y: ys[f][1] };
        pts[base + 3] = { x: xs[f] + dx * 1.5, y: ys[f][2] };
      } else {
        pts[base + 1] = { x: xs[f], y: mcpY[f] - 0.06 };
        pts[base + 2] = { x: xs[f], y: mcpY[f] - 0.02 };
        pts[base + 3] = { x: xs[f], y: mcpY[f] + 0.03 };
      }
    }
    return pts;
  }
  const fixtures = {
    open_palm: hand({ ext: [true, true, true, true], thumb: "out" }),
    victory: hand({ ext: [true, true, false, false], thumb: "fold", spread: true }),
    raised_finger: hand({ ext: [true, false, false, false], thumb: "fold" }),
    thumbs_up: hand({ ext: [false, false, false, false], thumb: "up" }),
    thumbs_down: hand({ ext: [false, false, false, false], thumb: "down" }),
    ok: hand({ ok: true, ext: [false, true, true, true], thumb: "ok" }),
  };
  function transform(pts, scale, dx, dy) {
    return pts.map((p) => ({ x: 0.5 + (p.x - 0.5) * scale + dx, y: 0.6 + (p.y - 0.6) * scale + dy }));
  }
  let total = 0, correct = 0, confSum = 0;
  const scaleFactors = [0.75, 0.9, 1.0, 1.1, 1.25];
  for (const [name, pts] of Object.entries(fixtures)) {
    for (const s of scaleFactors) {
      for (const [dx, dy] of [[0, 0], [0.05, -0.04], [-0.06, 0.03]]) {
        const r = KPCGestureLandmark.classify(transform(pts, s, dx, dy), { storage: null });
        total++;
        if (r.gesture === name) correct++;
        confSum += r.confidence || 0;
      }
    }
  }
  // Unknown / background poses must not fire a built-in gesture.
  const unknownPoses = [];
  for (let n = 0; n < 30; n++) {
    let s = 7 + n * 131;
    unknownPoses.push(new Array(21).fill(0).map(() => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return { x: (s & 0xffff) / 65535, y: ((s >>> 16) & 0xffff) / 65535 };
    }));
  }
  let falsePos = 0;
  for (const p of unknownPoses) {
    const r = KPCGestureLandmark.classify(p, { storage: null });
    if (r.gesture) falsePos++;
  }

  // Load the real model from local assets (explicit opt-in).
  const info = await KPCGestureLandmark.load();
  const frameTimes = {};
  const frameResults = {};
  for (const kind of ["blank", "noise", "skin_blob"]) {
    const cv = paint(kind);
    // warm-up call
    KPCGestureLandmark.detect(cv);
    const times = [];
    let last = null;
    for (let i = 0; i < 10; i++) {
      last = KPCGestureLandmark.detect(cv);
      times.push(last.infer_ms);
    }
    times.sort((a, b) => a - b);
    frameTimes[kind] = { p50_ms: times[5], max_ms: times[9] };
    frameResults[kind] = { hand: last.hand, gesture: last.gesture, reason: last.reason };
  }
  const st = KPCGestureLandmark.status();
  return {
    model: info,
    classify: {
      fixtures: total, correct, accuracy: +(correct / total).toFixed(3),
      mean_confidence: +(confSum / total).toFixed(3),
      unknown_poses: unknownPoses.length, false_positives: falsePos,
    },
    real_model_synthetic_frames: frameResults,
    frame_inference: frameTimes,
    status: st,
    heap_used_mb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null,
  };
});
const after = await metrics();
const heapAfter = await page.evaluate(() => (performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null));
await browser.close();
server.close();

const out = {
  date: new Date().toISOString(),
  environment: { browser: "chromium headless", viewport: "640x480 synthetic frames", node: process.version },
  contour: contour.contour,
  landmark: {
    ...model,
    heap_after_mb: heapAfter,
    load_heap_delta_mb: model.heap_used_mb != null && after.JSHeapUsedSize != null
      ? +(after.JSHeapUsedSize / 1048576).toFixed(2)
      : null,
    cdp_task_duration_ms: Math.round(after.TaskDuration * 1000),
    cdp_script_duration_ms: Math.round(after.ScriptDuration * 1000),
  },
  console_errors: consoleErrors,
};
const argIdx = process.argv.indexOf("--json");
if (argIdx > 0 && process.argv[argIdx + 1]) {
  fs.writeFileSync(path.resolve(process.argv[argIdx + 1]), JSON.stringify(out, null, 2));
}
console.log(JSON.stringify(out, null, 2));
