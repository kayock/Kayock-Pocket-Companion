/* Node tests for Pocket Companion 2.1: new arcade games, emotion engine,
   Badgey face theme, and Life Tools pure helpers (no network). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
const store = new Map();
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
global.requestAnimationFrame = () => 0;
global.cancelAnimationFrame = () => {};
global.devicePixelRatio = 1;
global.matchMedia = () => ({ matches: false });
global.addEventListener = () => {};
global.removeEventListener = () => {};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "arcade.js"), "utf8"));
const { MemoryGame, BeatGame } = global.KPCArcade;

// ---------- Memory Cards ----------
for (const k of ["kpc.arcade.best.memory", "kpc.arcade.best.beat"]) store.delete(k);
const mem = new MemoryGame({ rng: () => 0.42 });
assert.strictEqual(mem.cards.length, 12);
assert.strictEqual(mem.over, false);
assert.strictEqual(mem.flip(-1).result, "ignored");
const first = mem.flip(0);
assert.strictEqual(first.result, "selected");
const second = mem.flip(1);
assert.ok(["matched", "mismatch"].includes(second.result));
if (second.result === "mismatch") {
  assert.ok(mem.pendingHide > 0);
  assert.strictEqual(mem.flip(2).result, "ignored", "input locked while mismatch shows");
  mem.update(0.8);
  assert.strictEqual(mem.selected.length, 0, "mismatch hides after delay");
}
// Solve all pairs by pairing equal values.
mem.reset();
const pairs = new Map();
mem.cards.forEach((c, i) => {
  if (!pairs.has(c.value)) pairs.set(c.value, []);
  pairs.get(c.value).push(i);
});
assert.strictEqual(pairs.size, 6);
let result = null;
for (const [, ids] of pairs) {
  const firstFlip = mem.flip(ids[0]);
  assert.strictEqual(firstFlip.result, "selected");
  result = mem.flip(ids[1]);
  assert.strictEqual(result.result, "matched");
}
assert.strictEqual(mem.pendingHide, 0);
assert.strictEqual(mem.over, true, "all pairs matched");
assert.strictEqual(mem.won, true);
assert.strictEqual(mem.pairsFound, 6);
assert.ok(mem.best > 0 && mem.best < 999);
assert.strictEqual(store.get("kpc.arcade.best.memory"), String(mem.best));
assert.strictEqual(result.won, true);
const mem2 = new MemoryGame({ rng: () => 0.7 });
assert.strictEqual(mem2.best, mem.best, "fewest moves persists");
assert.strictEqual(mem2.cards.length, 12);

// ---------- Beat Keeper ----------
const beat = new BeatGame({ beats: 12, interval: 0.9, window: 0.16, lead: 0.8 });
assert.strictEqual(beat.over, false);
assert.strictEqual(beat.tap().result, "early", "no tap before the ring arrives");
assert.strictEqual(beat.falseStarts, 1);
// Simulate perfect hits on every beat.
let hits = 0;
for (let guard = 0; guard < 500 && !beat.over; guard++) {
  const delta = beat.current ? beat.current.due - beat.t : 9;
  if (beat.current && Math.abs(delta) <= 0.065) {
    const r = beat.tap();
    assert.strictEqual(r.result, "hit");
    assert.ok(r.points >= 80 && r.points <= 100, "accurate hit scores high: " + r.points);
    hits++;
  } else {
    beat.update(0.05);
  }
}
assert.strictEqual(hits, 12);
assert.strictEqual(beat.over, true);
assert.strictEqual(beat.won, true);
assert.strictEqual(beat.misses, 0);
assert.ok(beat.score >= 12 * 80);
assert.ok(beat.bestCombo >= 5);
assert.strictEqual(beat.newRecord, true);
assert.strictEqual(store.get("kpc.arcade.best.beat"), String(beat.score));
assert.strictEqual(beat.tap().result, "over");
// Misses count and a fresh game can lose.
const beatBad = new BeatGame({ beats: 12, interval: 0.9, window: 0.16, lead: 0.8 });
for (let i = 0; i < 400 && !beatBad.over; i++) beatBad.update(0.05);
assert.strictEqual(beatBad.over, true);
assert.strictEqual(beatBad.misses, 12);
assert.strictEqual(beatBad.won, false);
assert.strictEqual(beatBad.hits, 0);

// ---------- Emotion engine ----------
const Emo = require("../web/js/emotion-engine.js");
assert.ok(Emo && global.KPCEmotion === Emo);
const eng = new Emo.EmotionEngine({ expressiveness: "normal", seed: 7 });
const s0 = eng.snapshot();
assert.strictEqual(s0.preset, "normal");
assert.ok(s0.curiosity > 0 && s0.energy > 0);
const s1 = eng.event("success");
assert.strictEqual(s1.reaction, "celebrate");
assert.ok(s1.mood > s0.mood && s1.arousal > s0.arousal, "success lifts mood and arousal");
const s2 = eng.event("confusion");
assert.strictEqual(s2.reaction, "confusion");
assert.strictEqual(s2.emotion, "confusion");
const s3 = eng.setState("listening");
assert.strictEqual(s3.hostState, "listening");
assert.strictEqual(s3.emotion, "listening");
const beforeDecay = eng.snapshot();
for (let i = 0; i < 120; i++) eng.tick(0.1);
const afterDecay = eng.snapshot();
assert.ok(afterDecay.arousal <= beforeDecay.arousal, "arousal decays over time");
assert.ok(afterDecay.reaction === null || afterDecay.reactionT < beforeDecay.reactionT, "reaction fades");
// Determinism + presets.
const a = new Emo.EmotionEngine({ seed: 3 }); const b = new Emo.EmotionEngine({ seed: 3 });
for (let i = 0; i < 50; i++) { a.tick(0.1); b.tick(0.1); }
assert.deepStrictEqual(a.snapshot(), b.snapshot(), "seeded engine is deterministic");
const off = new Emo.EmotionEngine({ expressiveness: "off" });
const offBefore = off.mood;
off.event("success");
assert.strictEqual(off.reaction, null, "off preset suppresses expressive reactions");
assert.strictEqual(off.mood, offBefore);
assert.ok(Emo.EXPRESSIVENESS.lively.intensity > Emo.EXPRESSIVENESS.subtle.intensity);
assert.ok(Array.isArray(Emo.listEvents()) && Emo.listEvents().includes("success"));
assert.ok(Emo.listReactions().some((r) => r.id === "confuse" || r.id === "confusion"));
const prev = Emo.preview("game_win", { mischievous: true, seed: 2 });
assert.strictEqual(prev.reaction, "celebrate");
// Attach to fake face and apply without throwing.
let applied = null;
const fakeFace = { setState() {}, setEmotion(e) { applied = e; }, setExpressionContext() {} };
eng.attach(fakeFace);
eng.event("repair");
eng.apply();
assert.ok(applied, "engine applies expression to face");

// ---------- Badgey face theme ----------
const calls = [];
function makeCtx() {
  const gradient = { addColorStop() {} };
  const methods = [
    "clearRect", "fillRect", "strokeRect", "beginPath", "closePath", "moveTo", "lineTo",
    "quadraticCurveTo", "bezierCurveTo", "arc", "arcTo", "ellipse", "fill", "stroke",
    "save", "restore", "translate", "rotate", "scale", "clip", "fillText", "strokeText",
    "setTransform", "measureText",
  ];
  const ctx = { createRadialGradient: () => gradient, createLinearGradient: () => gradient, measureText: () => ({ width: 10 }) };
  for (const m of methods) ctx[m] = (...args) => calls.push([m, ...args]);
  return ctx;
}
const ctx = makeCtx();
const canvas = { style: {}, parentElement: null, width: 180, height: 180, getContext: () => ctx };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "face-sdk.js"), "utf8"));
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "face-themes.js"), "utf8"));
const themes = global.KayockFaceSDK.listThemes().map((t) => t.id);
assert.ok(themes.includes("badgey"), "badgey theme registered");
assert.ok(themes.includes("orb"), "glow orb theme registered");
assert.strictEqual(themes.length, 9, "eight faces plus optional Glow Orb retained");
for (const id of ["classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot", "eyes_only", "badgey", "orb"]) {
  assert.ok(themes.includes(id), "theme present: " + id);
}
const badge = new global.CompanionFace(canvas, { theme: "badgey", fixedSize: { w: 180, h: 180 }, quality: "high" });
assert.strictEqual(badge.getTheme(), "badgey");
for (const emo of Object.keys(global.KayockFaceSDK.EMOTIONS)) {
  for (const st of ["idle", "listening", "thinking", "speaking", "wake"]) {
    badge.setEmotion(emo, true);
    badge.setState(st);
    badge.setAudioLevel(0.4);
    badge.setGaze(0.3, -0.2);
    badge.poke(0.5, 0.5);
    badge.update(0.016);
    calls.length = 0;
    badge.draw();
    assert.ok(calls.some((c) => c[0] === "fillRect"), "badgey draws background");
    assert.ok(calls.some((c) => c[0] === "ellipse" || c[0] === "quadraticCurveTo"), "badgey draws eyes/grin");
  }
}
// Mischievous option renders without error.
try { badge.setFaceSettings && badge.setFaceSettings({ custom: { mischievous: true } }); } catch {}
calls.length = 0;
badge.draw();
assert.ok(calls.length > 10);

// ---------- Life Tools pure helpers (with minimal DOM stub) ----------
function fakeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(), children: [], style: {}, dataset: {}, hidden: false,
    textContent: "", innerHTML: "", className: "", scrollTop: 0, value: "",
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    prepend() {}, remove() {}, focus() {}, blur() {}, click() {},
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
    querySelector() { return fakeEl("div"); }, querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; },
    getContext() { return makeCtx(); },
  };
  return el;
}
global.document = {
  hidden: false, readyState: "complete", activeElement: null, fullscreenElement: null,
  body: fakeEl("body"), documentElement: fakeEl("html"),
  createElement: fakeEl, createTextNode: (t) => ({ nodeValue: t }),
  addEventListener() {}, removeEventListener() {}, getElementById() { return null; },
  querySelector() { return null; }, querySelectorAll() { return []; }, contains() { return false; },
  exitFullscreen() {},
};
const K = global.KPC = global.KPC || {};
K.settings = { deviceId: "test", profileId: "default" };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "life-tools.js"), "utf8"));
const LT = global.KPCLifeTools;
assert.ok(LT && LT.version === "2.3.0-rc3");
assert.strictEqual(LT.safeCalculate("2 + 3 * 4"), 14);
assert.strictEqual(LT.safeCalculate("(10 - 4) / 3"), 2);
assert.throws(() => LT.safeCalculate("window.alert(1)"));
assert.throws(() => LT.safeCalculate("1/0"));
assert.ok(Math.abs(LT.convertUnit("length", "km", "mi", 1.609344) - 1) < 1e-6);
assert.ok(Math.abs(LT.convertUnit("temperature", "C", "F", 100) - 212) < 1e-6);
assert.ok(Math.abs(LT.convertUnit("mass", "lb", "kg", 1) - 0.45359237) < 1e-6);
assert.throws(() => LT.convertUnit("length", "m", "bogus", 1));
const due = Date.now();
const good = LT.srsUpdate({ ease: 2.5, interval: 0, reps: 0, lapses: 0 }, "good", due);
assert.strictEqual(good.reps, 1);
assert.strictEqual(good.interval, 1);
assert.ok(good.dueAt > due);
const again = LT.srsUpdate(good, "again", due);
assert.strictEqual(again.lapses, 1);
assert.strictEqual(again.interval, 0);
assert.strictEqual(again.dueAt, due + 10 * 60 * 1000);
const easy = LT.srsUpdate(good, "easy", due);
assert.ok(easy.interval > good.interval);
assert.deepStrictEqual(LT.offlineNotes(), []);

console.log(JSON.stringify({ ok: true, memory: true, beat: true, emotion: true, badgey: true, lifeTools: true }));
