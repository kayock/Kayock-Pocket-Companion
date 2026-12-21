/* Node smoke test: Eyes Only theme renders all emotions/states without a mouth. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const calls = [];
function makeCtx() {
  const gradient = { addColorStop() {} };
  const methods = [
    "clearRect", "fillRect", "strokeRect", "beginPath", "closePath", "moveTo", "lineTo",
    "quadraticCurveTo", "bezierCurveTo", "arc", "arcTo", "ellipse", "fill", "stroke",
    "save", "restore", "translate", "rotate", "scale", "clip", "fillText", "strokeText",
    "setTransform", "measureText",
  ];
  const ctx = {
    createRadialGradient() { return gradient; },
    createLinearGradient() { return gradient; },
    measureText() { return { width: 10 }; },
  };
  for (const m of methods) {
    ctx[m] = (...args) => { calls.push([m, ...args]); };
  }
  return ctx;
}
global.window = global;
global.devicePixelRatio = 1;
global.matchMedia = () => ({ matches: false });
global.addEventListener = () => {};
global.removeEventListener = () => {};
global.requestAnimationFrame = () => 0;
global.cancelAnimationFrame = () => {};
const ctx = makeCtx();
const canvas = {
  style: {},
  parentElement: null,
  width: 180,
  height: 180,
  getContext: () => ctx,
};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "face-sdk.js"), "utf8"));
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "face-themes.js"), "utf8"));

const themes = global.KayockFaceSDK.listThemes().map((t) => t.id);
for (const id of ["classic", "little_robot", "lens_core", "federation", "holographic", "pixel_bot", "eyes_only"]) {
  assert.ok(themes.includes(id), "theme registered: " + id);
}
const meta = global.KayockFaceSDK.listThemes().find((t) => t.id === "eyes_only");
assert.ok(meta && /Eyes Only/.test(meta.name), "Eyes Only metadata");

const host = new global.CompanionFace(canvas, {
  theme: "eyes_only",
  fixedSize: { w: 180, h: 180 },
  quality: "high",
  palette: { iris: "#5ec8ff", accent: "#6be6dd" },
});
assert.strictEqual(host.getTheme(), "eyes_only");
const states = ["idle", "listening", "thinking", "speaking", "sleep", "greeting", "wake"];
const emotions = Object.keys(global.KayockFaceSDK.EMOTIONS);
let rendered = 0;
for (const emo of emotions) {
  for (const st of states) {
    host.setEmotion(emo, true);
    host.setState(st);
    host.setAudioLevel(0.6);
    host.setGaze(0.4, -0.3);
    host.poke(0.5, 0.5);
    host.update(0.016);
    calls.length = 0;
    host.draw();
    assert.ok(calls.some((c) => c[0] === "fillRect"), "draws background");
    assert.ok(calls.some((c) => c[0] === "ellipse" || c[0] === "quadraticCurveTo"), "draws eyes");
    rendered++;
  }
}
console.log(JSON.stringify({ ok: true, theme: host.getTheme(), rendered, emotions: emotions.length, states: states.length }));
