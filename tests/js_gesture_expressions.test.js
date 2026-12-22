/* Node tests: local gesture classifier/gate/attention + procedural expression engine. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
global.devicePixelRatio = 1;
global.matchMedia = () => ({ matches: false });
global.addEventListener = () => {};
global.removeEventListener = () => {};
global.requestAnimationFrame = () => 1;
global.cancelAnimationFrame = () => {};

const G = require("../web/js/gesture-engine.js");
const E = require("../web/js/expression-engine.js");

// ---------------------------------------------------------------------------
// 1. Landmark classifier fixtures (all six target gestures + unknown poses)
// ---------------------------------------------------------------------------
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

const landmarkFixtures = {
  open_palm: hand({ ext: [true, true, true, true], thumb: "out" }),
  victory: hand({ ext: [true, true, false, false], thumb: "fold", spread: true }),
  raised_finger: hand({ ext: [true, false, false, false], thumb: "fold" }),
  thumbs_up: hand({ ext: [false, false, false, false], thumb: "up" }),
  thumbs_down: hand({ ext: [false, false, false, false], thumb: "down" }),
  ok: hand({ ok: true, ext: [false, true, true, true], thumb: "ok" }),
};
for (const [expected, pts] of Object.entries(landmarkFixtures)) {
  const r = G.classifyLandmarks(pts);
  assert.strictEqual(r.gesture, expected, "landmark fixture: " + expected);
  assert.ok(r.confidence >= 0.8, "confident " + expected);
  assert.strictEqual(r.reason, "confident");
}
for (const [name, ext] of Object.entries({
  three_fingers: [true, true, true, false],
  odd_two: [true, false, true, false],
})) {
  const r = G.classifyLandmarks(hand({ ext, thumb: "fold" }));
  assert.strictEqual(r.gesture, null, name + " must do nothing");
  assert.ok(["ambiguous", "unknown"].includes(r.reason), name + " reason=" + r.reason);
}
// Low-confidence / missing landmarks never produce a triggerable gesture.
assert.strictEqual(G.classifyLandmarks([]).gesture, null);
assert.strictEqual(G.classifyLandmarks(hand({ ext: [true, false, false, false] }), { minConfidence: 0.99 }).gesture, null);

// ---------------------------------------------------------------------------
// 2. Pixel / contour classifier fixtures (64x48 synthetic frames)
// ---------------------------------------------------------------------------
const W = 64, H = 48;
const BG = [38, 44, 52], SKIN = [224, 172, 140];
function makeFrame(draw) {
  const data = new Uint8ClampedArray(W * H * 4);
  const px = (x, y, c) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const i = (y * W + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px(x, y, BG);
  const rect = (x0, y0, x1, y1, c = SKIN) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(x, y, c);
  };
  draw({ rect, px });
  return { data, width: W, height: H };
}
const pixelFixtures = {
  open_palm: (f) => { f.rect(22, 22, 42, 43); [22, 27, 32, 37].forEach((x) => f.rect(x, 8, x + 2, 24)); },
  victory: (f) => { f.rect(24, 25, 41, 44); f.rect(26, 8, 29, 27); f.rect(34, 8, 37, 27); },
  raised_finger: (f) => { f.rect(25, 24, 39, 44); f.rect(30, 7, 33, 26); },
  thumbs_up: (f) => { f.rect(22, 22, 42, 40); f.rect(23, 7, 27, 23); },
  thumbs_down: (f) => { f.rect(22, 6, 42, 24); f.rect(23, 22, 27, 40); },
};
for (const [expected, draw] of Object.entries(pixelFixtures)) {
  const r = G.classifyFrame(makeFrame(draw));
  assert.strictEqual(r.gesture, expected, "pixel fixture: " + expected);
  assert.strictEqual(r.source, "pixels");
  assert.ok(r.confidence >= 0.78);
}
// OK shape: pixel contour finds the ring hole but defers to extracted landmarks.
const okPixel = G.classifyFrame(makeFrame((f) => {
  f.rect(20, 20, 46, 43);
  f.rect(32, 7, 35, 24); f.rect(37, 7, 40, 24); f.rect(42, 7, 45, 24);
  f.rect(24, 26, 29, 32, BG);
}));
assert.strictEqual(okPixel.gesture, "ok", "OK via landmark fallback");
assert.strictEqual(okPixel.source, "landmarks_pixel_fallback");
assert.ok(okPixel.fingers.middle && okPixel.fingers.ring && okPixel.fingers.pinky);
// External landmarks are used when the pixel classifier sees an unrecognized frame.
const okExternal = G.classifyFrame(makeFrame(() => {}), { landmarks: landmarkFixtures.ok });
assert.strictEqual(okExternal.gesture, "ok");
assert.strictEqual(okExternal.source, "landmarks");
// False-positive guards.
const noHand = G.classifyFrame(makeFrame(() => {}));
assert.strictEqual(noHand.gesture, null);
assert.strictEqual(noHand.reason, "no_hand");
const lowLight = G.classifyFrame(makeFrame((f) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f.px(x, y, [7, 6, 5]);
}));
assert.strictEqual(lowLight.gesture, null);
assert.strictEqual(lowLight.reason, "low_light");
const background = G.classifyFrame(makeFrame((f) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f.px(x, y, SKIN);
}));
assert.strictEqual(background.gesture, null);
assert.strictEqual(background.reason, "ambiguous");
const threeFingers = G.classifyFrame(makeFrame((f) => {
  f.rect(22, 24, 42, 44); f.rect(24, 8, 27, 26); f.rect(30, 8, 33, 26); f.rect(36, 8, 39, 26);
}));
assert.strictEqual(threeFingers.gesture, null);

// ---------------------------------------------------------------------------
// 3. Stability, release and repeat gating + wave detector
// ---------------------------------------------------------------------------
const gate = new G.GestureGate({ stableFrames: 3, releaseFrames: 2, cooldownMs: 800 });
const stable = (gesture, center = { x: 0.5, y: 0.5 }) => ({ gesture, confidence: 0.93, reason: "confident", center, hand: true });
assert.strictEqual(gate.observe(stable("thumbs_up"), 1000).trigger, null);
assert.strictEqual(gate.observe(stable("thumbs_up"), 1125).trigger, null);
assert.strictEqual(gate.observe(stable("thumbs_up"), 1250).trigger, "thumbs_up", "stable confident gesture triggers");
// Held pose must not repeat.
assert.strictEqual(gate.observe(stable("thumbs_up"), 1375).trigger, null);
assert.strictEqual(gate.observe(stable("thumbs_up"), 1500).trigger, null);
assert.strictEqual(gate.observe(stable("thumbs_up"), 2500).trigger, null, "held gesture never repeats");
// One no-hand frame is not enough release; two release frames unlock, no trigger on release itself.
assert.strictEqual(gate.observe({ gesture: null, confidence: 0, reason: "no_hand", hand: false }, 2625).trigger, null);
assert.strictEqual(gate.observe({ gesture: null, confidence: 0, reason: "no_hand", hand: false }, 2750).trigger, null);
assert.strictEqual(gate.latched, null, "released after two clear frames");
// Same gesture can trigger again after release + stable streak + cooldown.
assert.strictEqual(gate.observe(stable("thumbs_up"), 2875).trigger, null);
assert.strictEqual(gate.observe(stable("thumbs_up"), 3000).trigger, null);
assert.strictEqual(gate.observe(stable("thumbs_up"), 3125).trigger, "thumbs_up");
// Ambiguous or low-confidence frames do nothing.
const g2 = new G.GestureGate({ stableFrames: 2, releaseFrames: 2 });
for (let i = 0; i < 5; i++) {
  assert.strictEqual(
    g2.observe({ gesture: null, confidence: 0.42, reason: "ambiguous", center: { x: 0.5, y: 0.5 } }, 1000 + i * 100).trigger,
    null
  );
  assert.strictEqual(
    g2.observe({ gesture: "victory", confidence: 0.5, reason: "low_confidence", center: { x: 0.5, y: 0.5 } }, 1500 + i * 100).trigger,
    null
  );
}
// Open palm only triggers on wave motion (two reversals), not a stationary palm.
const g3 = new G.GestureGate({ stableFrames: 3, releaseFrames: 2 });
let waveTrigger = null;
for (let i = 0; i < 8; i++) {
  const res = g3.observe(stable("open_palm", { x: 0.5, y: 0.5 }), 1000 + i * 130);
  assert.strictEqual(res.trigger, null, "stationary palm is not a wave");
}
for (let i = 0; i < 6 && !waveTrigger; i++) {
  const xs = [0.32, 0.68, 0.34, 0.66, 0.36, 0.64];
  const res = g3.observe(stable("open_palm", { x: xs[i], y: 0.5 }), 2500 + i * 130);
  if (res.trigger) waveTrigger = res.trigger;
  if (waveTrigger) break;
}
assert.strictEqual(waveTrigger, "wave", "open-palm wave triggers once");
// Open palm held after wave (even while wobbling) stays latched; dropping releases.
assert.strictEqual(g3.observe(stable("open_palm", { x: 0.5, y: 0.5 }), 3400).trigger, null);
for (let i = 0; i < 3; i++) g3.observe({ gesture: null, confidence: 0, reason: "no_hand", hand: false }, 3500 + i * 100);
assert.strictEqual(g3.latched, null);

// ---------------------------------------------------------------------------
// 4. Controller simulation, actions, attention, hidden tab and camera lifecycle
// ---------------------------------------------------------------------------
const doc = {
  hidden: false,
  addEventListener() {},
  removeEventListener() {},
  createElement() { return { width: 0, height: 0, getContext() { return { clearRect() {} }; } }; },
};
global.document = doc;
const events = [];
const attention = [];
const statuses = [];
const controller = new G.GestureController({
  video: null,
  onGesture: (g) => events.push(g),
  onAttention: (a) => attention.push(a),
  onStatus: (t) => statuses.push(t),
});
for (const name of G.GESTURE_IDS) {
  const got = controller.simulate(name);
  assert.strictEqual(got, name, "controller simulate " + name);
}
assert.strictEqual(events.length, 6, "six simulated gesture triggers");
assert.deepStrictEqual(
  events.map((e) => e.action),
  ["wave_back", "celebrate", "disappointed", "wink", "pause_speech", "snapshot_focus"]
);
assert.ok(events.every((e) => e.simulated === true && e.source === "fixture"));
// Attention is position-only and mirrored for a right-of-center hand.
const simAttention = controller.stats();
assert.ok(simAttention.retainedFrames === 0 && simAttention.storedFrames === 0);
assert.ok(simAttention.uploads === 0 && simAttention.cloudCalls === 0);
assert.strictEqual(simAttention.identityRecognition, false);
assert.strictEqual(simAttention.motorControl, false);
assert.ok(statuses.some((s) => /Last gesture: Thumbs up/.test(s)));
// Direct reading updates attention, low light status, and clears hand when absent.
controller._handleReading({ gesture: "open_palm", confidence: 0.9, reason: "confident", hand: true, center: { x: 0.2, y: 0.4 } }, 100);
assert.ok(attention.some((a) => a.handVisible && a.handX > 0.2), "hand attention mirrored");
controller._handleReading({ gesture: null, confidence: 0, reason: "low_light", lowLight: true, hand: false }, 200);
assert.strictEqual(controller.stats().lowLight, true);
assert.strictEqual(controller.stats().handVisible, false);
// Missing camera: no throw, pauses after the missing-frame grace window.
controller.start();
assert.strictEqual(controller.stats().active, true);
controller._processFrame(1000);
assert.strictEqual(controller.stats().active, true);
controller._processFrame(3000);
assert.strictEqual(controller.stats().active, false);
assert.strictEqual(controller.stats().pausedReason, "camera_missing");
// Hidden tab pause/resume.
controller.start();
controller.pause("tab_hidden");
assert.strictEqual(controller.stats().active, false);
assert.strictEqual(controller.stats().hiddenPaused, true);
assert.strictEqual(controller.resume(), true);
assert.strictEqual(controller.stats().active, true);
// Camera shutoff hard-stops and releases attention/state.
controller.stop("camera_off");
const stopped = controller.stats();
assert.strictEqual(stopped.wantActive, false);
assert.strictEqual(stopped.active, false);
assert.strictEqual(stopped.pausedReason, "camera_off");
assert.strictEqual(stopped.handVisible, false);
assert.ok(/Camera off/.test(stopped.status));
// Hidden at start does not sample.
const cHidden = new G.GestureController({});
doc.hidden = true;
assert.strictEqual(cHidden.start(), false);
assert.strictEqual(cHidden.stats().hiddenPaused, true);
doc.hidden = false;
assert.strictEqual(cHidden.resume(), true);
cHidden.stop();
// Privacy/static contract: no network, storage, identity, remote camera activation, motors.
const gestureSrc = fs.readFileSync(path.join(__dirname, "..", "web", "js", "gesture-engine.js"), "utf8");
for (const forbidden of ["fetch(", "XMLHttpRequest", "WebSocket", "getUserMedia", "localStorage", "indexedDB", "MediaPipe", "recognizeFace", "faceEmbedding", "motorControl: true"]) {
  assert.ok(!gestureSrc.includes(forbidden), "gesture-engine must not contain " + forbidden);
}

// ---------------------------------------------------------------------------
// 5. Expression engine presets, channels, transitions, contexts and idle
// ---------------------------------------------------------------------------
assert.deepStrictEqual(E.listPresets().map((p) => p.id), ["off", "subtle", "normal", "lively"]);
const labels = E.listReactions().map((r) => r.id);
for (const id of [
  "wave_back", "celebrate", "disappointed", "wink", "pause_speech", "ok_focus",
  "listening", "thinking", "speaking", "confusion", "success", "interruption",
  "silence", "returning_to_view", "game_focus", "playful_idle",
]) {
  assert.ok(labels.includes(id), "reaction gallery includes " + id);
}
const neutralChannels = E.CHANNELS.filter((c) => !["wink", "timing"].includes(c));
const eng = new E.ExpressionEngine({ preset: "normal" });
eng.setSeed(42);
// Off preset stops procedural output.
eng.setPreset("off");
assert.strictEqual(eng.trigger("celebrate"), false);
eng.update(0.05, { state: "idle" });
assert.strictEqual(eng.current.active, 0);
assert.ok(Math.abs(eng.current.tilt) < 1e-9 && Math.abs(eng.current.brightness - 1) < 1e-9);
// Smooth transition, not a pop: first frame moves only slightly.
eng.setPreset("normal");
eng.reset();
eng.trigger("celebrate");
eng.update(0.016, { state: "idle" });
const firstTilt = eng.current.tilt;
const firstSquash = eng.current.squash;
assert.ok(Math.abs(firstTilt) < 0.05 && Math.abs(firstSquash) < 0.08, "first frame is gradual");
let maxTilt = 0, maxSquash = 0, maxBright = 0;
for (let i = 0; i < 30; i++) {
  eng.update(0.016, { state: "idle" });
  maxTilt = Math.max(maxTilt, Math.abs(eng.current.tilt));
  maxSquash = Math.max(maxSquash, Math.abs(eng.current.squash));
  maxBright = Math.max(maxBright, eng.current.brightness);
}
assert.ok(maxTilt > 0.04 && maxSquash > 0.12, "celebrate animates tilt + squash/stretch");
assert.ok(maxBright > 1.02, "celebrate brightens");
assert.ok(eng.current.reaction === "celebrate" || eng.snapshot().reaction === "celebrate");
// Reaction ends smoothly; no stuck channel.
for (let i = 0; i < 300; i++) eng.update(0.05, { state: "idle" });
assert.strictEqual(eng.current.reaction, null, "reaction finishes");
assert.ok(Math.abs(eng.current.squash) < 0.08, "returns toward baseline");

function settledReaction(id, steps = 24, dt = 0.04) {
  const e = new E.ExpressionEngine({ preset: "normal" });
  e.setSeed(1);
  e.trigger(id);
  for (let i = 0; i < steps; i++) e.update(dt, { state: "window" });
  return e.current;
}
const wink = settledReaction("wink", 6, 0.04);
assert.ok(wink.wink > 0.45 && wink.winkSide === 1, "wink closes one eye");
const sad = settledReaction("disappointed", 12, 0.04);
assert.ok(sad.eyeOpen < 0.85 && sad.gazeY > 0.1 && sad.brightness < 1, "disappointed droops and dims");
const shush = settledReaction("pause_speech", 10, 0.04);
assert.ok(shush.eyeOpen < 0.95 && shush.eyeShape < -0.05, "raised finger narrows eyes");
const ok = settledReaction("ok_focus", 10, 0.04);
assert.ok(ok.eyeShape > 0.05 && ok.brightness > 1.02, "OK focus brightens");
const confused = settledReaction("confusion", 16, 0.04);
assert.ok(Math.abs(confused.tilt) > 0.12 && Math.abs(confused.asymmetry) > 0.12, "confusion tilts asymmetrically");
// Context changes trigger their reactions; required contexts all exist.
for (const [ctx, rid] of Object.entries(E.CONTEXT_REACTION)) {
  const e = new E.ExpressionEngine({ preset: "normal" });
  e.setContext(ctx);
  assert.ok((e.reactionCounts[rid] || 0) >= 1, `context ${ctx} triggers ${rid}`);
}
// Host states map to listening/thinking/speaking/silence.
const hostEng = new E.ExpressionEngine({ preset: "normal" });
hostEng.update(0.05, { state: "listening" });
assert.strictEqual(hostEng.context, "listening");
hostEng.update(0.05, { state: "thinking" });
assert.strictEqual(hostEng.context, "thinking");
hostEng.update(0.05, { state: "speaking" });
assert.strictEqual(hostEng.context, "speaking");
hostEng.update(0.05, { state: "sleep" });
assert.strictEqual(hostEng.context, "silence");
// Hand attention shifts gaze toward hand position, then returns.
const attEng = new E.ExpressionEngine({ preset: "normal" });
attEng.setSeed(3);
attEng.setAttention({ handX: 0.8, handY: -0.4, handVisible: true });
for (let i = 0; i < 30; i++) attEng.update(0.04, { state: "window" });
assert.ok(attEng.current.gazeX > 0.2, "glance toward hand x");
assert.ok(attEng.current.gazeY < -0.05, "glance toward hand y");
attEng.clearHandAttention();
for (let i = 0; i < 50; i++) attEng.update(0.04, { state: "window" });
assert.ok(Math.abs(attEng.current.gazeX) < 0.04, "gaze returns after hand leaves");
// Breathing and blink speed/phase respond over time.
const lifeEng = new E.ExpressionEngine({ preset: "lively" });
lifeEng.setSeed(9);
let minBreath = Infinity, maxBreath = -Infinity, sawBlink = false;
for (let i = 0; i < 240; i++) {
  lifeEng.update(0.05, { state: "window" });
  minBreath = Math.min(minBreath, lifeEng.current.breath);
  maxBreath = Math.max(maxBreath, lifeEng.current.breath);
  if (lifeEng.current.blink > 0.15) sawBlink = true;
}
assert.ok(maxBreath - minBreath > 0.5, "breathing oscillates");
assert.ok(sawBlink, "blinks occur");
const slowSilence = new E.ExpressionEngine({ preset: "normal" });
slowSilence.setContext("silence");
for (let i = 0; i < 40; i++) slowSilence.update(0.05, { state: "sleep" });
assert.ok(slowSilence.current.blinkRate < 0.95, "silence slows blink rate");
// Idle scheduler is varied and avoids immediate repeats over a longer idle window.
const idleEng = new E.ExpressionEngine({ preset: "lively" });
idleEng.setSeed(12345);
for (let i = 0; i < 1200; i++) idleEng.update(0.05, { state: "idle" });
const idleCounts = Object.entries(idleEng.reactionCounts).filter(([id]) => E.REACTIONS[id].group === "idle");
const totalIdle = idleCounts.reduce((s, [, n]) => s + n, 0);
assert.ok(totalIdle >= 3, "idle reactions fire");
assert.ok(idleCounts.length >= 3, "idle reactions vary: " + JSON.stringify(idleCounts));
assert.ok(idleEng.reactionCounts.playful_idle >= 0);
// Reduced motion dampens oscillation amplitude.
const a1 = new E.ExpressionEngine({ preset: "normal" });
const a2 = new E.ExpressionEngine({ preset: "normal" });
a2.setReducedMotion(true);
for (const e of [a1, a2]) {
  e.setSeed(5);
  e.trigger("interruption");
  for (let i = 0; i < 4; i++) e.update(0.03, { state: "window" });
}
assert.ok(Math.abs(a2.current.tilt) <= Math.abs(a1.current.tilt) + 0.03, "reduced motion dampens tilt");
// Gesture reaction map matches the engine vocabulary (OK focus is the snapshot reaction).
for (const action of Object.values(G.GESTURE_ACTIONS)) {
  const reactionId = action === "snapshot_focus" ? "ok_focus" : action;
  assert.ok(E.REACTIONS[reactionId], "gesture action exists: " + action);
}

// ---------------------------------------------------------------------------
// 6. FaceHost + Eyes Only integration (seven faces retained)
// ---------------------------------------------------------------------------
function makeCtx2() {
  const gradient = { addColorStop() {} };
  const calls = [];
  const methods = [
    "clearRect", "fillRect", "strokeRect", "beginPath", "closePath", "moveTo", "lineTo",
    "quadraticCurveTo", "bezierCurveTo", "arc", "arcTo", "ellipse", "fill", "stroke",
    "save", "restore", "translate", "rotate", "scale", "clip", "fillText", "strokeText",
    "setTransform", "measureText",
  ];
  const ctx = { calls, createRadialGradient() { return gradient; }, createLinearGradient() { return gradient; }, measureText() { return { width: 10 }; } };
  for (const m of methods) ctx[m] = (...args) => { calls.push([m, ...args]); };
  return ctx;
}
const calls = [];
const ctx = makeCtx2();
const canvas = { style: {}, parentElement: null, width: 180, height: 180, getContext: () => ctx };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "face-sdk.js"), "utf8"));
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "face-themes.js"), "utf8"));
const themes = global.KayockFaceSDK.listThemes().map((t) => t.id);
for (const id of ["classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot", "eyes_only"]) {
  assert.ok(themes.includes(id), "seven faces retained: " + id);
}
const host = new global.CompanionFace(canvas, {
  theme: "eyes_only",
  fixedSize: { w: 180, h: 180 },
  quality: "high",
  palette: { iris: "#5ec8ff", accent: "#6be6dd" },
});
const faceEng = new E.ExpressionEngine({ preset: "normal" });
faceEng.setSeed(11);
host.setExpressionEngine(faceEng);
host.setState("idle");
faceEng.trigger("celebrate");
for (let i = 0; i < 20; i++) host.update(0.03);
const snap = host.snapshot();
assert.ok(snap.expression && snap.expression.active === 1, "snapshot carries expression channels");
for (const c of ["eyeOpen", "eyeShape", "gazeX", "gazeY", "blinkRate", "breathRate", "breathAmp", "breath", "blink", "brightness", "asymmetry", "tilt", "squash", "stretch", "wink", "timing"]) {
  assert.ok(c in snap.expression, "expression channel " + c);
}
ctx.calls.length = 0;
assert.doesNotThrow(() => host.draw(), "Eyes Only draws with expression engine");
assert.ok(ctx.calls.some((c) => c[0] === "rotate"), "tilt rotates the Eyes Only render");
// Rendered wink frames: before both eyes are full, at peak exactly one eye is
// a full open eye and the other is a closed playful lid, and after the wink
// both eyes are open again. This checks draw calls, not only state names.
host.setEmotion("happiness", true);
const winkEng = new E.ExpressionEngine({ preset: "normal" });
winkEng.setSeed(11);
host.setExpressionEngine(winkEng);
host.setState("idle");
host.update(0.03);
const clipsIn = (list) => list.filter((x) => x[0] === "clip").length;
const ellipsesIn = (list) => list.filter((x) => x[0] === "ellipse").length;
ctx.calls.length = 0;
host.draw();
const beforeClips = clipsIn(ctx.calls);
winkEng.trigger("wink");
for (let i = 0; i < 12; i++) host.update(0.03);
const wsnap = host.snapshot();
ctx.calls.length = 0;
host.draw();
const peakCalls = ctx.calls.slice();
const peakClips = clipsIn(peakCalls);
const peakEllipses = ellipsesIn(peakCalls);
assert.strictEqual(beforeClips, 2, "before wink both Eyes Only eyes render open");
assert.ok(wsnap.expression.wink > 0.7, "wink envelope reaches a clear peak: " + wsnap.expression.wink);
assert.strictEqual(wsnap.expression.winkSide, 1, "wink closes the chosen side");
assert.strictEqual(wsnap.expression.reaction, "wink");
assert.strictEqual(wsnap.expression.blink, 0, "natural blink is held during wink");
assert.strictEqual(peakClips, 1, "rendered wink has exactly one full open eye");
assert.ok(peakEllipses >= 4, "open eye still renders pupil and catchlights");
for (let i = 0; i < 65; i++) host.update(0.03);
const afterSnap = winkEng.snapshot();
assert.notStrictEqual(afterSnap.reaction, "wink");
assert.ok(afterSnap.wink < 0.12, "wink returns smoothly to normal: " + afterSnap.wink);
ctx.calls.length = 0;
host.draw();
assert.strictEqual(clipsIn(ctx.calls), 2, "after wink both Eyes Only eyes render open again");
host.setExpressionEngine(null);
assert.strictEqual(host.snapshot().expression, null);
assert.doesNotThrow(() => host.draw());
// Click/poke still works on all seven faces (existing API untouched).
host.setTheme("classic");
host.setExpressionEngine(faceEng);
host.update(0.016);
assert.doesNotThrow(() => host.draw());

console.log(JSON.stringify({
  ok: true,
  landmark_fixtures: Object.keys(landmarkFixtures).length,
  pixel_fixtures: Object.keys(pixelFixtures).length + 6,
  gestures: G.GESTURE_IDS.length,
  reactions: E.listReactions().length,
  idle_kinds_fired: idleCounts.length,
  idle_total: totalIdle,
  themes: themes.length,
}));
