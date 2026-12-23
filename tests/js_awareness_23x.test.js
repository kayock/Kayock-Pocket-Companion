/* Pocket Companion 2.3.0-rc3 — Smart Awareness + face props (Node, synthetic).
 * Scripted visual observations, confidence failures, repeated events, scene
 * changes, low light, offline workers, manual overrides, noisy backgrounds,
 * speech interruption, room learning thresholds and static contracts.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const WEB = path.join(ROOT, "web");
const core = require("../web/js/awareness-core.js");
const props = require("../web/js/face-props.js");

let passed = 0;
function ok(name, cond, extra) {
  assert.ok(cond, name + (extra ? ": " + extra : ""));
  passed += 1;
  console.log("PASS", name);
}
function eq(name, actual, expected) {
  assert.strictEqual(actual, expected, name + ": got " + actual + ", expected " + expected);
  passed += 1;
  console.log("PASS", name);
}

const OPEN = { awarenessEnabled: true, cameraOn: true };
const food = (c = 0.86, extra) => Object.assign({ scene: "food", confidence: c, evidence: "burger on plate" }, extra || {});

// ---------------------------------------------------------------------------
// 1. Feature extraction (privacy-safe numeric signatures, no pixels kept)
// ---------------------------------------------------------------------------
function frame(fill) {
  const w = 16, h = 12, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = fill(i % w, Math.floor(i / w));
    data[i * 4] = p[0]; data[i * 4 + 1] = p[1]; data[i * 4 + 2] = p[2]; data[i * 4 + 3] = 255;
  }
  return { data, w, h };
}
const dark = core.extractFeaturesFromPixels(frame(() => [8, 10, 16]).data, 16, 12);
const brightWarm = core.extractFeaturesFromPixels(frame(() => [240, 180, 90]).data, 16, 12);
const cool = core.extractFeaturesFromPixels(frame(() => [40, 120, 230]).data, 16, 12);
ok("local features are a fixed numeric signature", dark.features.length === 16 && dark.features.every((v) => typeof v === "number" && v >= 0 && v <= 1));
ok("dark room detected as low light", dark.lowLight === true && dark.luma < 0.16);
ok("bright warm scene is not low light and has warm ratio", brightWarm.lowLight === false && brightWarm.warmRatio > 0.9);
ok("cool scene has cool ratio", cool.coolRatio > 0.9);
ok("no image/blob fields in feature output", !/data:|base64|pixel/i.test(JSON.stringify(dark)));
const m1 = core.frameMotion(null, [0.2, 0.4]);
eq("first frame motion is zero", m1, 0);
const m2 = core.frameMotion([0.2, 0.4, 0.6], [0.2, 0.4, 0.6]);
eq("static frames have zero motion", m2, 0);
ok("moving frames report motion", core.frameMotion([0.1, 0.2, 0.3], [0.8, 0.9, 0.7]) > 0.4);

// ---------------------------------------------------------------------------
// 2. Observation normalization / confidence failures
// ---------------------------------------------------------------------------
const nLow = core.normalizeObservation(food(0.6), {});
ok("low-confidence food does not qualify", nLow.qualifies === false);
eq("unknown stays unknown", core.normalizeObservation({ scene: "unsure", confidence: 0.9 }, {}).scene, "unknown");
const nLowLight = core.normalizeObservation(food(0.86), { lowLight: true });
ok("low light reduces effective confidence below threshold", nLowLight.confidence < 0.72 && nLowLight.qualifies === false);
const nNoisy = core.normalizeObservation(food(0.86), { noisy: true });
ok("noisy background lowers confidence", nNoisy.confidence < 0.86 && nNoisy.confidence >= 0.72);
const nBlur = core.normalizeObservation(food(0.88, { blurry: true }), {});
ok("blurry observation is penalized", nBlur.confidence < 0.72 && nBlur.qualifies === false);
eq("alias raised_glass maps to toast", core.normalizeObservation({ scene: "raised_glass", confidence: 0.9 }, {}).scene, "toast");
eq("alias guitar maps to instrument", core.normalizeObservation({ scene: "guitar", confidence: 0.9 }, {}).scene, "instrument");

// ---------------------------------------------------------------------------
// 3. Temporal evidence + scripted varied observations
// ---------------------------------------------------------------------------
function makeEngine() { return core.createEngine(); }
function run(engine, obs, now, gating, local, extra) {
  return engine.process(Object.assign({ observation: obs, local: local || {}, gating: gating || OPEN, now }, extra || {}));
}
{
  const e = makeEngine();
  let d = run(e, food(0.86), 1000).decision;
  eq("one confident observation is not enough", d.reason, "no_confident_candidate");
  d = run(e, food(0.5), 2500).decision;
  eq("confidence failure resets evidence instead of guessing", d.reason, "no_confident_candidate");
  d = run(e, food(0.86), 4000).decision;
  eq("evidence needs two consistent observations after failure", d.reason, "no_confident_candidate");
  d = run(e, food(0.9), 6000).decision;
  ok("two consistent confident observations trigger food", d.reason === "triggered" && d.action === "burger" && d.scene === "food");
  ok("trigger decision carries reaction/emotion/sound/priority", d.reaction === "munch" && d.emotion === "happiness" && d.sound === "eat" && d.priority === 6);
  ok("unfamiliar room is not assumed", d.room === null && d.roomUnknown === true);
}

// Scene changes must not combine evidence from old and new scenes.
{
  const e = makeEngine();
  run(e, food(0.9), 1000);
  let d = run(e, { scene: "drink", confidence: 0.86 }, 2500).decision;
  eq("scene change discards old evidence and needs fresh samples", d.reason, "no_confident_candidate");
  d = run(e, { scene: "drink", confidence: 0.86 }, 4500).decision;
  ok("stable drink scene triggers sip", d.reason === "triggered" && d.action === "sip");
  eq("water-like repeated scene does not use old food action", d.scene, "drink");
}

// Repeated events / same object should not repeatedly trigger.
{
  const e = makeEngine();
  run(e, food(0.9), 1000);
  let d = run(e, food(0.9), 3000).decision;
  eq("initial food trigger", d.reason, "triggered");
  // Keep observing the same food object for 20 seconds.
  let blocked = true;
  const reasons = [];
  for (let t = 6000; t <= 22000; t += 4000) {
    const dec = run(e, food(0.92), t).decision;
    reasons.push(dec.reason);
    if (dec.reason === "triggered") blocked = false;
  }
  ok("same object held in view is not retriggered", blocked && reasons.every((r) => r === "no_confident_candidate" || r === "repeated_same_object"), reasons.join(","));
  // Scene leaves view for longer than sceneGoneMs.
  run(e, { scene: "unknown", confidence: 0.1 }, 24000);
  run(e, { scene: "unknown", confidence: 0.1 }, 40000);
  // Cooldown (45s) must still be respected after return.
  let dec = run(e, food(0.92), 41000).decision;
  dec = run(e, food(0.92), 43000).decision;
  eq("same object returning before cooldown is held back", dec.reason, "cooldown");
  run(e, { scene: "unknown", confidence: 0.1 }, 46000);
  run(e, { scene: "unknown", confidence: 0.1 }, 62000);
  dec = run(e, food(0.92), 63000).decision;
  dec = run(e, food(0.92), 65000).decision;
  ok("scene that left view long enough can react again after cooldown", dec.reason === "triggered" && dec.action === "burger");
}

// Global gap and prop priority.
{
  const e = makeEngine();
  run(e, { scene: "celebration", confidence: 0.92 }, 1000);
  let d = run(e, { scene: "celebration", confidence: 0.92 }, 3000).decision;
  eq("celebration triggers celebrate", d.action, "celebrate");
  // A new lower-priority scene right after another trigger is held back by global gap.
  run(e, { scene: "book", confidence: 0.9 }, 4000);
  d = run(e, { scene: "book", confidence: 0.9 }, 5500).decision;
  eq("global gap prevents rapid back-to-back triggers", d.reason, "global_gap");
  // Priority: stable food evidence plus a direct high-confidence gesture cue.
  const e2 = makeEngine();
  e2.observe(core.normalizeObservation(food(0.9), {}), {}, { now: 1000 });
  e2.observe(core.normalizeObservation(food(0.9), {}), {}, { now: 3000 });
  e2.observeGesture("thumbs_up", { now: 3100 });
  d = e2.evaluate(OPEN, {}, { now: 3500 });
  eq("higher priority scene wins when both are stable", d.action, "celebrate");
  const e4 = makeEngine();
  const busyGate = Object.assign({}, OPEN, { propActive: { id: "celebrate", priority: 10, remainingMs: 2000 } });
  run(e4, food(0.9), 1000, busyGate);
  d = run(e4, food(0.9), 3000, busyGate).decision;
  eq("lower-priority prop yields to active higher-priority prop", d.reason, "prop_busy");
  const e5 = makeEngine();
  const lowActive = Object.assign({}, OPEN, { propActive: { id: "focus", priority: 3, remainingMs: 2000 } });
  run(e5, food(0.9), 1000, lowActive);
  d = run(e5, food(0.9), 3000, lowActive).decision;
  eq("higher-priority prop is allowed over a lower active prop", d.reason, "triggered");
}

// ---------------------------------------------------------------------------
// 4. Low light local cues
// ---------------------------------------------------------------------------
{
  const EVENING = Object.assign({}, OPEN, { lateEvening: true });
  const e = makeEngine();
  let r = run(e, { scene: "unknown", confidence: 0.1 }, 1000, EVENING, { lowLight: true, luma: 0.08 });
  eq("dim room first cue is not enough", r.decision.reason, "no_confident_candidate");
  r = run(e, { scene: "unknown", confidence: 0.1 }, 3000, EVENING, { lowLight: true, luma: 0.08 });
  ok("sustained dim room gives a soft yawn in the evening", r.decision.reason === "triggered" && r.decision.action === "yawn" && r.decision.priority === 2);
  const e2 = makeEngine();
  run(e2, { scene: "unknown", confidence: 0.1 }, 1000, OPEN, { lowLight: true });
  r = run(e2, { scene: "unknown", confidence: 0.1 }, 3000, OPEN, { lowLight: true });
  eq("dim room does not trigger yawn during the day unless allowed", r.decision.reason, "no_confident_candidate");
  // Low light never converts a semantic false positive into food.
  const e3 = makeEngine();
  r = run(e3, food(0.86), 1000, OPEN, { lowLight: true, luma: 0.05 });
  eq("low light suppresses food confidence failure without action", r.decision.reason, "no_confident_candidate");
}

// ---------------------------------------------------------------------------
// 5. Gating: quiet hours, focus, sleep, manual mode, camera off, speech
// ---------------------------------------------------------------------------
{
  const gateReasons = [
    [{ awarenessEnabled: false, cameraOn: true }, "disabled"],
    [{ awarenessEnabled: true, cameraOn: false }, "camera_off"],
    [Object.assign({}, OPEN, { quietHours: true }), "quiet_hours"],
    [Object.assign({}, OPEN, { focusMode: true }), "focus_mode"],
    [Object.assign({}, OPEN, { sleep: true }), "sleep"],
    [Object.assign({}, OPEN, { manualMode: "bedtime" }), "manual_mode"],
  ];
  for (const [gating, reason] of gateReasons) {
    const e = makeEngine();
    run(e, food(0.92), 1000, gating);
    const d = run(e, food(0.92), 3000, gating).decision;
    eq("gating " + reason + " blocks actions", d.reason, reason);
  }
  // Manual social mode explicitly allows props when gate allows it.
  const e = makeEngine();
  run(e, { scene: "celebration", confidence: 0.92 }, 1000, Object.assign({}, OPEN, { manualMode: "party", allowDuringManualMode: true }));
  const d = run(e, { scene: "celebration", confidence: 0.92 }, 3000, Object.assign({}, OPEN, { manualMode: "party", allowDuringManualMode: true })).decision;
  ok("manual party mode can still host celebration prop", d.reason === "triggered" && d.action === "celebrate");
}

// Speech interruption: never interrupt speaking; resume after conversation ends.
{
  const e = makeEngine();
  const speakingGate = Object.assign({}, OPEN, { speaking: true });
  run(e, food(0.9), 1000, speakingGate);
  let d = run(e, food(0.9), 3000, speakingGate).decision;
  eq("conversation blocks awareness action", d.reason, "conversation");
  eq("no speech line while speaking", d.speech, null);
  d = run(e, food(0.9), 4000, OPEN).decision;
  eq("after conversation ends, stable evidence can trigger", d.reason, "triggered");
  // Optional spoken reaction only when allowed and not in conversation.
  const e2 = makeEngine();
  run(e2, food(0.9), 1000, OPEN);
  d = run(e2, food(0.9), 3000, Object.assign({}, OPEN, { speechAllowed: true })).decision;
  ok("short spoken line appears only when speechAllowed", d.reason === "triggered" && typeof d.speech === "string" && d.speech.length > 4);
  const e3 = makeEngine();
  run(e3, food(0.9), 1000, OPEN);
  d = run(e3, food(0.9), 3000, OPEN).decision;
  eq("speech stays off by default", d.speech, null);
}

// ---------------------------------------------------------------------------
// 6. Manual overrides, Not now, room quiet, room matching
// ---------------------------------------------------------------------------
{
  const e = makeEngine();
  e.setOverride({ activity: "none", until: 999999 }, 1000);
  run(e, { scene: "celebration", confidence: 0.92 }, 1000);
  let d = run(e, { scene: "celebration", confidence: 0.92 }, 3000).decision;
  eq("override none mutes automatic actions", d.reason, "override_none");

  e.setOverride({ activity: "book", until: 100000 }, 3000);
  run(e, food(0.9), 4000);
  d = run(e, food(0.9), 6000).decision;
  eq("override to book ignores food", d.reason, "no_confident_candidate");
  run(e, { scene: "book", confidence: 0.9 }, 7000);
  d = run(e, { scene: "book", confidence: 0.9 }, 9000).decision;
  ok("override to book allows book prop", d.reason === "triggered" && d.action === "read");

  // Suppression ("Not now") pauses for 10 minutes.
  const e2 = makeEngine();
  e2.suppress(10 * 60 * 1000, 1000);
  run(e2, food(0.9), 2000);
  d = run(e2, food(0.9), 4000).decision;
  eq("Not now suppresses automatic actions", d.reason, "suppressed");
  run(e2, food(0.9), 1000 + 10 * 60 * 1000 + 5000);
  d = run(e2, food(0.9), 1000 + 10 * 60 * 1000 + 8000).decision;
  eq("Not now expires automatically", d.reason, "triggered");

  // Override expiry.
  const e3 = makeEngine();
  e3.setOverride({ activity: "none", until: 5000 }, 1000);
  run(e3, food(0.9), 6000);
  d = run(e3, food(0.9), 8000).decision;
  eq("temporary override expires", d.reason, "triggered");
}

// Room matching (core) — conservative thresholds.
{
  const featA = core.extractFeaturesFromPixels(frame(() => [230, 190, 110]).data, 16, 12).features;
  const featA2 = core.extractFeaturesFromPixels(frame(() => [226, 186, 108]).data, 16, 12).features;
  const featB = core.extractFeaturesFromPixels(frame(() => [30, 80, 210]).data, 16, 12).features;
  const room = (extra) => Object.assign({ id: "r1", name: "Kitchen", features: featA, examples_count: 2, scene_tags: ["food"], tags: [] }, extra || {});
  let m = core.matchRoom([room()], featA2, "food", {});
  ok("familiar room recognized with 2 confirmed examples", m.reason === "matched" && m.room && m.room.name === "Kitchen" && m.score >= 0.84);
  m = core.matchRoom([room({ examples_count: 1 })], featA2, "food", {});
  eq("one confirmed example is not enough", m.reason, "too_few_examples");
  m = core.matchRoom([room()], featB, "food", {});
  eq("different room features are not guessed", m.room, null);
  m = core.matchRoom([room()], featA2, "book", {});
  eq("scene mismatch does not assume the room", m.room, null);
  m = core.matchRoom([], featA2, "food", {});
  eq("no learned rooms means unfamiliar, not guessed", m.reason, "no_rooms");
  // Low light threshold stricter.
  const close = featA.map((v, i) => Math.round((v + (i % 2 ? 0.03 : -0.03)) * 1000) / 1000);
  const normal = core.matchRoom([room()], close, "food", {});
  const dim = core.matchRoom([room()], close, "food", { lowLight: true });
  ok("low light requires stronger room evidence", dim.threshold === 0.9 && (dim.room === null || dim.score >= 0.9) && normal.score === dim.score);

  // Room quiet tag suppresses automatic actions; unknown room does not block.
  const e = makeEngine();
  const matched = core.matchRoom([room({ tags: ["quiet"] })], featA2, "food", {});
  run(e, food(0.9), 1000, OPEN, {}, { roomResult: matched });
  let d = run(e, food(0.9), 3000, OPEN, {}, { roomResult: matched }).decision;
  eq("room tagged quiet pauses automatic actions", d.reason, "room_quiet");
  // Matched room name appears in decision metadata.
  const e2 = makeEngine();
  const m2 = core.matchRoom([room()], featA2, "food", {});
  run(e2, food(0.9), 1000, OPEN, {}, { roomResult: m2 });
  d = run(e2, food(0.9), 3000, OPEN, {}, { roomResult: m2 }).decision;
  ok("matched room is reported with decision", d.reason === "triggered" && d.room && d.room.name === "Kitchen" && d.roomUnknown === false, JSON.stringify(d));
}

// ---------------------------------------------------------------------------
// 7. Gesture path + offline/local-only behavior
// ---------------------------------------------------------------------------
{
  const e = makeEngine();
  let r = e.process({ gesture: "thumbs_up", gating: OPEN, now: 1000 });
  ok("thumbs-up gesture path triggers celebration", r.decision.reason === "triggered" && r.decision.action === "celebrate");
  r = e.process({ gesture: "thumbs_up", gating: OPEN, now: 4000 });
  eq("same gesture repeated immediately is held back", r.decision.reason, "repeated_same_object");
  r = e.process({ gesture: "wave", gating: OPEN, now: 5000 });
  eq("unmapped gesture stays with existing greeting path", r.decision.reason, "no_confident_candidate");
  const e2 = makeEngine();
  r = e2.process({ gesture: "victory", gating: Object.assign({}, OPEN, { speaking: true }), now: 1000 });
  eq("gesture celebration respects conversation gate", r.decision.reason, "conversation");

  // Offline worker / no observation: local-only cues produce no semantic guess.
  const e3 = makeEngine();
  r = e3.process({ localOnly: true, local: { lowLight: false, noisy: true }, gating: OPEN, now: 1000 });
  eq("offline worker with no observation takes no action", r.decision.reason, "no_confident_candidate");
  r = e3.process({ localOnly: true, local: { lowLight: true }, gating: Object.assign({}, OPEN, { lateEvening: false }), now: 3000 });
  eq("local cues alone never invent food/drink/tool scenes", r.decision.reason, "no_confident_candidate");
}

// ---------------------------------------------------------------------------
// 8. Noisy background evidence accumulation
// ---------------------------------------------------------------------------
{
  const e = makeEngine();
  const noisyLocal = { noisy: true };
  run(e, food(0.92), 1000, OPEN, noisyLocal);
  let d = run(e, food(0.92), 3000, OPEN, noisyLocal).decision;
  eq("noisy but strong repeated observation can still qualify", d.reason, "triggered");
  const e2 = makeEngine();
  run(e2, food(0.78), 1000, OPEN, noisyLocal);
  d = run(e2, food(0.78), 3000, OPEN, noisyLocal).decision;
  eq("noisy moderate confidence is held back", d.reason, "no_confident_candidate");
}

// ---------------------------------------------------------------------------
// 9. Face props registry + director priority/overlap
// ---------------------------------------------------------------------------
{
  const ids = props.listProps().map((p) => p.id);
  for (const required of ["burger", "sip", "cheers", "popcorn", "yawn", "sleep", "cake", "notes", "pet", "curious", "surprise", "laugh", "celebrate", "read", "clap", "focus"]) {
    ok("face prop exists: " + required, ids.includes(required));
  }
  const p = props.PROPS;
  ok("every prop has original metadata and timing", ids.every((id) => p[id].label && p[id].duration >= 1500 && p[id].priority >= 1 && typeof props.DRAW[id] === "function"));
  const events = [];
  const dir = props.createDirector({ onStart: (id) => events.push("start:" + id), onEnd: (id) => events.push("end:" + id) });
  ok("director triggers a prop", dir.trigger("burger", { seed: 7, now: 1000 }) === true);
  ok("low-priority prop cannot interrupt a playing higher-priority prop", dir.trigger("yawn", { now: 1100 }) === false);
  ok("higher-priority prop can replace a lower one", dir.trigger("celebrate", { now: 1200 }) === true);
  ok("director reports active prop and remaining time", dir.active().id === "celebrate" && dir.active().remainingMs > 3000);
  dir.update(1.0);
  ok("active prop advances", dir.active().progress > 0);
  dir.update(5.0);
  ok("director ends props after duration", dir.active() === null && events.includes("end:celebrate"));
  ok("unknown prop rejected safely", dir.trigger("not_a_prop") === false);

  // Draw smoke test with a minimal recording 2D context.
  function fakeCtx() {
    const noop = () => {};
    const gradient = { addColorStop: noop };
    return new Proxy({
      canvas: { width: 1000, height: 800 },
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      measureText: () => ({ width: 10 }),
      save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, beginPath: noop, closePath: noop,
      moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, ellipse: noop, rect: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
      fill: noop, stroke: noop, fillRect: noop, clearRect: noop, fillText: noop, clip: noop, setLineDash: noop,
      drawImage: noop, getImageData: noop, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, font: "", textAlign: "", textBaseline: "", lineCap: "", shadowBlur: 0, shadowColor: "",
    }, { get(t, k) { return k in t ? t[k] : noop; }, set(t, k, v) { t[k] = v; return true; } });
  }
  const c = fakeCtx();
  const frameObj = { w: 1000, h: 800 };
  const snap = { custom: { faceScale: 1 }, palette: {}, reducedMotion: false, quality: "high" };
  for (const id of ids) {
    const d2 = props.createDirector();
    assert.strictEqual(d2.trigger(id, { seed: 5 }), true);
    let drew = false;
    try {
      for (const frac of [0.05, 0.3, 0.55, 0.8, 0.95]) {
        d2.cancel();
        d2.trigger(id, { seed: 5 });
        d2.update(p[id].duration / 1000 * frac);
        d2.draw(c, frameObj, snap);
        drew = true;
      }
    } catch (e) {
      assert.fail("draw failed for " + id + ": " + e.message);
    }
    ok("prop draws across its lifecycle: " + id, drew);
  }
}

// ---------------------------------------------------------------------------
// 10. Static contracts
// ---------------------------------------------------------------------------
{
  const appSrc = fs.readFileSync(path.join(WEB, "js", "app.js"), "utf8");
  const settingsSrc = fs.readFileSync(path.join(WEB, "settings.html"), "utf8");
  const indexSrc = fs.readFileSync(path.join(WEB, "index.html"), "utf8");
  const swSrc = fs.readFileSync(path.join(WEB, "sw.js"), "utf8");
  const coreSrc = fs.readFileSync(path.join(WEB, "js", "awareness-core.js"), "utf8");
  const awSrc = fs.readFileSync(path.join(WEB, "js", "awareness.js"), "utf8");
  const faceSrc = fs.readFileSync(path.join(WEB, "js", "face-sdk.js"), "utf8");
  const propSrc = fs.readFileSync(path.join(WEB, "js", "face-props.js"), "utf8");
  const engineSrc = fs.readFileSync(path.join(WEB, "js", "mode-engine.js"), "utf8");
  const diningSrc = fs.readFileSync(path.join(WEB, "js", "modes", "dining.js"), "utf8");
  const partySrc = fs.readFileSync(path.join(WEB, "js", "modes", "party.js"), "utf8");
  const petSrc = fs.readFileSync(path.join(WEB, "js", "modes", "pet.js"), "utf8");
  const dateSrc = fs.readFileSync(path.join(WEB, "js", "modes", "date.js"), "utf8");
  const bedtimeSrc = fs.readFileSync(path.join(WEB, "js", "modes", "bedtime.js"), "utf8");

  ok("awareness defaults off in app settings", /awarenessEnabled:\s*false/.test(appSrc));
  ok("awareness defaults off in settings page", /awarenessEnabled:\s*false/.test(settingsSrc));
  ok("deep vision default on, spoken awareness default off", /awarenessDeep:\s*true/.test(appSrc) && /awarenessSpeech:\s*false/.test(appSrc));
  ok("index loads face-props, awareness-core, awareness", /face-props\.js/.test(indexSrc) && /awareness-core\.js/.test(indexSrc) && /awareness\.js/.test(indexSrc));
  ok("index has Awareness control", /id="awarenessBtn"/.test(indexSrc));
  ok("service worker caches awareness + props modules and rc3 shell", /face-props\.js/.test(swSrc) && /awareness-core\.js/.test(swSrc) && /awareness\.js/.test(swSrc) && /kpc-shell-v2\.3\.0-rc3/.test(swSrc));
  ok("props are drawn post-render on the FaceHost canvas", /renderer\.draw\(frame, snap\)[\s\S]{0,220}propDirector\.draw/.test(faceSrc));
  ok("face-props has no DOM/canvas preview widget or image URLs", !/createElement|document\.|new Image|https?:\/\//.test(propSrc));
  ok("mode engine exposes ctx.prop with immersive stage", /prop\(id, opts\)/.test(engineSrc) && /lifeModeStage/.test(engineSrc) && /immersive/.test(engineSrc));
  ok("dining triggers burger/sip/cheers/celebrate on main face and is immersive", /ctx\.prop\("burger"/.test(diningSrc) && /ctx\.prop\("sip"/.test(diningSrc) && /ctx\.prop\("cheers"/.test(diningSrc) && /ctx\.prop\("celebrate"/.test(diningSrc) && /immersive:\s*true/.test(diningSrc));
  ok("party triggers notes/celebrate/cake/laugh/clap on main face and is immersive", ["notes", "celebrate", "cake", "laugh", "clap"].every((id) => partySrc.includes('ctx.prop("' + id + '"')) && /immersive:\s*true/.test(partySrc));
  ok("pet triggers pet/sleep props on main face and is immersive", /ctx\.prop\("pet"/.test(petSrc) && /ctx\.prop\("sleep"/.test(petSrc) && /immersive:\s*true/.test(petSrc));
  ok("Bedtime and Date Night environments are preserved (not immersive)", !/immersive:\s*true/.test(dateSrc) && !/immersive:\s*true/.test(bedtimeSrc));
  ok("awareness runtime calls LAN scene endpoint only and no station/cloud inference", /\/api\/awareness\/scene/.test(awSrc) && !/ollama|llama_cpp|station.*infer(?!ence)|openai|anthropic/i.test(awSrc.replace(/station_inference:\s*false/g, "")));
  ok("awareness runtime never records or stores frames", !/MediaRecorder|indexedDB|localStorage\.setItem\([^)]*frame|canvas\.toDataURL/.test(awSrc));
  ok("awareness core is DOM-free and camera-free", !/document\.|navigator\.mediaDevices|getUserMedia|fetch\(/.test(coreSrc));
  ok("awareness core prompt/identity handling has no person identification fields", !/face_id|person_id|ethnicity/.test(coreSrc) && /never identify a person/i.test(fs.readFileSync(path.join(ROOT, "server", "awareness.py"), "utf8")));
  ok("room learning posts numeric features and discards frames before save", /features:\s*pendingSample\.features/.test(awSrc) && /pendingSample\s*=\s*null/.test(awSrc) && /No camera frame was stored/.test(awSrc));
  ok("instant stop stops awareness, cancels awareness prop and releases camera", /function stopAll\(\)[\s\S]{0,500}setEnabled\(false\)[\s\S]{0,220}setCameraEnabled\(false\)/.test(awSrc) && /function stopAll\(\)[\s\S]{0,900}cancelFaceProp\(\)/.test(awSrc));
  ok("mode deactivation cancels active face prop and hides toast", /async function deactivateCurrent[\s\S]{0,1800}cancelFaceProp\(\)/.test(engineSrc) && /async function deactivateCurrent[\s\S]{0,1800}lifeModesToast/.test(engineSrc));
  ok("HUD + stop control built for visible camera awareness", /awarenessHud/.test(awSrc) && /awarenessHudStop/.test(awSrc) && /Awareness on · camera live/.test(awSrc));
  ok("voice awareness commands exist and do not auto-start camera", /awarenessRuntime\.stopAll\(\)/.test(appSrc) && /awarenessRuntime\.setEnabled\(true\)/.test(appSrc) && !/setCameraEnabled\(true\)/.test((appSrc.match(/Smart Awareness voice toggles[\s\S]{0,900}/) || [""])[0]));
}

console.log(`\njs_awareness_23x: ${passed} checks passed`);
