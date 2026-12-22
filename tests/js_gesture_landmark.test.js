/* Node tests: optional MediaPipe hand-landmark module, custom calibration and
 * gesture-to-action mapping. No model download or camera is used here. */
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

global.window = global;
global.devicePixelRatio = 1;
global.matchMedia = () => ({ matches: false });
global.addEventListener = () => {};
global.removeEventListener = () => {};
global.requestAnimationFrame = () => 1;
global.cancelAnimationFrame = () => {};

const G = require("../web/js/gesture-engine.js");
const L = require("../web/js/gesture-landmark.js");

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

// Same synthetic 21-point hand generator style as the existing gesture tests.
function hand(opts = {}) {
  const { ext = [false, false, false, false], thumb = "fold", ok = false, spread = false } = opts;
  const wrist = { x: 0.5, y: 0.95 };
  const xs = [0.38, 0.47, 0.56, 0.65];
  const mcpY = [0.62, 0.60, 0.62, 0.67];
  const ys = [
    [0.48, 0.36, 0.26],
    [0.46, 0.34, 0.24],
    [0.48, 0.36, 0.26],
    [0.53, 0.42, 0.33],
  ];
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

function transform(pts, { scale = 1, dx = 0, dy = 0, rot = 0 } = {}) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const cx = 0.5;
  const cy = 0.6;
  return pts.map((p) => {
    const x = (p.x - cx) * scale;
    const y = (p.y - cy) * scale;
    return { x: cx + x * c - y * s + dx, y: cy + x * s + y * c + dy };
  });
}

const fixtures = {
  open_palm: hand({ ext: [true, true, true, true], thumb: "out" }),
  victory: hand({ ext: [true, true, false, false], thumb: "fold", spread: true }),
  raised_finger: hand({ ext: [true, false, false, false], thumb: "fold" }),
  thumbs_up: hand({ ext: [false, false, false, false], thumb: "up" }),
  thumbs_down: hand({ ext: [false, false, false, false], thumb: "down" }),
  ok: hand({ ok: true, ext: [false, true, true, true], thumb: "ok" }),
};

// 1. Built-in classification through the landmark module (existing classifier).
let builtinCorrect = 0;
for (const [expected, pts] of Object.entries(fixtures)) {
  const r = L.classify(pts, { storage: memoryStorage() });
  assert.strictEqual(r.gesture, expected, "built-in via landmark module: " + expected);
  assert.strictEqual(r.source, "landmark_mediapipe");
  assert.strictEqual(r.reason, "confident");
  const reading = L.toReading({ hand: true, landmarks: pts, ...r });
  assert.strictEqual(reading.gesture, expected);
  assert.strictEqual(reading.hand, true);
  assert.ok(reading.center.x >= 0 && reading.center.x <= 1);
  builtinCorrect++;
}
assert.strictEqual(builtinCorrect, 6);

// No-hand reading never invents a gesture.
for (const bad of [[], null, [{ x: 0, y: 0 }], [{ x: NaN, y: 0 }]]) {
  const r = L.classify(bad, { storage: memoryStorage() });
  assert.strictEqual(r.gesture, null);
}
assert.strictEqual(L.toReading(null).gesture, null);
assert.strictEqual(L.toReading(null).reason, "no_hand");

// 2. Feature vectors are translation + scale invariant.
const v1 = L.featureVector(fixtures.thumbs_up);
const v2 = L.featureVector(transform(fixtures.thumbs_up, { scale: 1.3, dx: 0.1, dy: -0.2 }));
assert.ok(v1.length === 40);
const invDist = Math.sqrt(v1.reduce((s, x, i) => s + (x - v2[i]) ** 2, 0));
assert.ok(invDist < 1e-6, "translation/scale invariance, dist=" + invDist);

// 3. Calibration flow: record jittered samples, finish, classify.
const storage = memoryStorage();
const store = L.createStore(storage);
const session = L.createCalibrationSession(store);
let st = session.start("Peace Sign Hold", { samples: 5 });
assert.strictEqual(st.gesture, "custom_peace_sign_hold");
assert.strictEqual(st.target, 5);
const jitter = [
  { scale: 1.0, dx: 0.0, dy: 0.0 },
  { scale: 1.08, dx: 0.03, dy: -0.02 },
  { scale: 0.94, dx: -0.04, dy: 0.03 },
  { scale: 1.04, dx: 0.02, dy: 0.01 },
  { scale: 0.98, dx: -0.01, dy: -0.01 },
];
for (let i = 0; i < jitter.length; i++) {
  const res = session.addSample(transform(fixtures.victory, jitter[i]));
  assert.strictEqual(res.collected, i + 1);
  assert.strictEqual(res.complete, i === 4);
}
const rec = session.finish();
assert.strictEqual(rec.gesture, "custom_peace_sign_hold");
assert.strictEqual(rec.samples, 5);
assert.ok(rec.threshold > 0.1 && rec.threshold < 1.4);
assert.strictEqual(session.status(), null);
assert.throws(() => session.addSample(fixtures.ok), /not started/);
assert.throws(() => session.start("!!!"), /invalid gesture id/);
// Errors cannot corrupt an active session start with insufficient samples.
const s2 = L.createCalibrationSession(store);
s2.start("short", { samples: 3 });
s2.addSample(fixtures.ok);
assert.throws(() => s2.finish(), /at least 2 samples/);
s2.cancel();

// Matching pose classifies as custom gesture (before built-in).
let r = L.classify(transform(fixtures.victory, { scale: 1.02, dx: 0.01, dy: 0.0 }), { storage });
assert.strictEqual(r.gesture, "custom_peace_sign_hold");
assert.strictEqual(r.reason, "custom_confident");
assert.strictEqual(r.source, "landmark_custom");
assert.ok(r.confidence >= 0.55 && r.confidence <= 0.99);

// 4. Persistence across a fresh store instance.
const store2 = L.createStore(storage);
assert.strictEqual(store2.getCalibrations().length, 1);
assert.strictEqual(store2.getCalibrations()[0].gesture, "custom_peace_sign_hold");

// 5. Mapping: allowlist only, persists, resolves default otherwise.
assert.throws(() => store2.setMapping("custom_peace_sign_hold", "delete_files"), /not allowed/);
assert.throws(() => store2.setMapping("bad id", "wink"), /invalid gesture id/);
store2.setMapping("custom_peace_sign_hold", "pause_speech", { label: "Hold to pause" });
store2.setMapping("thumbs_up", "wink");
assert.strictEqual(store2.resolveAction("custom_peace_sign_hold", G.GESTURE_ACTIONS), "pause_speech");
assert.strictEqual(store2.resolveAction("thumbs_up", G.GESTURE_ACTIONS), "wink");
assert.strictEqual(store2.resolveAction("victory", G.GESTURE_ACTIONS), "wink");
assert.strictEqual(store2.resolveAction("unknown_x", G.GESTURE_ACTIONS), "none");
assert.strictEqual(L.createStore(storage).getMapping()["thumbs_up"], "wink");
assert.strictEqual(L.createStore(storage).getMapping()["custom_peace_sign_hold__label"], "Hold to pause");
store2.clearMapping("thumbs_up");
assert.strictEqual(store2.resolveAction("thumbs_up", G.GESTURE_ACTIONS), "celebrate");
store2.setMapping("custom_peace_sign_hold", "none");
assert.strictEqual(store2.resolveAction("custom_peace_sign_hold", G.GESTURE_ACTIONS), "none");

// 6. Removing calibration also removes its mapping.
store2.removeCalibration("custom_peace_sign_hold");
assert.strictEqual(store2.getCalibrations().length, 0);
assert.strictEqual(store2.getMapping()["custom_peace_sign_hold"], undefined);

// 7. Two similar custom gestures -> ambiguous, no gesture fires.
const s3 = L.createCalibrationSession(store2);
s3.start("g_a", { samples: 2 });
s3.addSample(fixtures.thumbs_up);
s3.addSample(transform(fixtures.thumbs_up, { dx: 0.005 }));
s3.finish();
s3.start("g_b", { samples: 2 });
s3.addSample(transform(fixtures.thumbs_up, { scale: 1.004 }));
s3.addSample(transform(fixtures.thumbs_up, { dx: 0.004 }));
s3.finish();
r = L.classify(fixtures.thumbs_up, { storage });
assert.strictEqual(r.gesture, null);
assert.strictEqual(r.reason, "custom_ambiguous");

// 8. Detector default stays contour; landmark is opt-in and persisted.
const fresh = memoryStorage();
const fsStore = L.createStore(fresh);
assert.strictEqual(fsStore.getSettings().detector, "contour");
assert.strictEqual(fsStore.getSettings().enabled, false);
assert.strictEqual(fsStore.setSettings({ detector: "landmark", enabled: true }).detector, "landmark");
assert.strictEqual(L.createStore(fresh).getSettings().enabled, true);
assert.strictEqual(fsStore.setSettings({ detector: "nonsense" }).detector, "contour");

// 9. No network path in module; explicit load is required before detect.
assert.throws(() => L.detect({}), /not loaded/);
const mod = fs.readFileSync(path.join(__dirname, "..", "web", "js", "gesture-landmark.js"), "utf8");
assert.ok(!/fetch\s*\(/.test(mod), "module must not fetch at runtime");
assert.ok(!/XMLHttpRequest/.test(mod));
assert.ok(/MediaPipe/.test(mod));
assert.strictEqual(L.status().loaded, false);
assert.strictEqual(L.status().default_detector, "contour");

// 10. Bundled model assets are present, hash-pinned and Apache-2.0 licensed.
const vendor = path.join(__dirname, "..", "web", "vendor", "mediapipe");
const expectedHashes = {
  "vision_bundle.mjs": "841243fae6e875aabc14ee1578edb8ca3eb718aaa2914685dedb9ad198a5e43e",
  "hand_landmarker.task": "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
  "wasm/vision_wasm_internal.js": "67b4ad679449712b3711f2979a580f893980e05e6ccec74c89149094387ed8b4",
  "wasm/vision_wasm_internal.wasm": "19a52123f13011bc106556d5c40f5deda922e01220ebb9acca9b2c7292bd0122",
};
for (const [rel, hash] of Object.entries(expectedHashes)) {
  const file = path.join(vendor, rel);
  assert.ok(fs.existsSync(file), "missing vendor asset " + rel);
  const got = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  assert.strictEqual(got, hash, "sha256 " + rel);
}
const license = fs.readFileSync(path.join(vendor, "LICENSE"), "utf8");
assert.ok(license.includes("Apache License") && license.includes("Version 2.0"));
const pkgVersion = JSON.parse(fs.readFileSync(path.join(vendor, "VERSION.json"), "utf8"));
assert.strictEqual(pkgVersion.package, "@mediapipe/tasks-vision");
assert.strictEqual(pkgVersion.version, "1.5.0");

console.log("js_gesture_landmark: all tests passed");
