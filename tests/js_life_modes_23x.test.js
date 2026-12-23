/* Node checks for Pocket Companion 2.3 Life Modes (no browser required).
 * Covers stargazer astronomy math (catalog-based predictions, uncertainty,
 * bright-point detection), the expanded sound manifest, and static contracts
 * for the unified engine and all twelve mode modules.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const WEB = path.join(ROOT, "web");

// ---------------------------------------------------------------------------
// Stargazer astronomy helpers (pure, offline)
// ---------------------------------------------------------------------------
const stargazerSource = fs.readFileSync(path.join(WEB, "js", "modes", "stargazer.js"), "utf8");
const astroSandbox = {
  console,
  Math,
  Date,
  Number,
  String,
  Object,
  Array,
  RegExp,
  JSON,
  Error,
  Uint8Array,
  document: {}, // truthy so the IIFE reaches the MODES.register guard
  KPCModes: { register() {} },
};
astroSandbox.globalThis = astroSandbox;
vm.createContext(astroSandbox);
vm.runInContext(stargazerSource, astroSandbox, { filename: "stargazer.js" });
const Astro = astroSandbox.KPCStargazerAstro;
assert.ok(Astro, "KPCStargazerAstro global exists");

// Julian date at J2000.0 (2000-01-01T12:00:00Z).
const j2000 = Astro.julianDate(new Date("2000-01-01T12:00:00Z"));
assert.ok(Math.abs(j2000 - 2451545.0) < 0.001, `J2000 JD mismatch: ${j2000}`);

// GMST at J2000 is about 280.46 degrees.
const gmst = Astro.gmstDegrees(2451545.0);
assert.ok(Math.abs(gmst - 280.4606) < 0.05, `GMST mismatch: ${gmst}`);

// Planet positions are finite, within range, and the Sun is near the ecliptic.
const winter = new Date("2026-12-21T22:00:00Z");
const planets = Astro.planetPositions(winter);
const byId = Object.fromEntries(planets.map((p) => [p.id, p]));
for (const id of ["sun", "mercury", "venus", "mars", "jupiter", "saturn"]) {
  const p = byId[id];
  assert.ok(p, `missing ${id}`);
  assert.ok(Number.isFinite(p.ra) && p.ra >= 0 && p.ra < 24, `${id} ra out of range`);
  assert.ok(Number.isFinite(p.dec) && p.dec >= -90 && p.dec <= 90, `${id} dec out of range`);
}
// Sun on the December solstice: declination near -23.44 degrees.
assert.ok(Math.abs(byId.sun.dec + 23.44) < 0.6, `Sun declination at solstice: ${byId.sun.dec}`);

// Polaris altitude approximates the observer's latitude anywhere in the north.
for (const lat of [20, 40, 65]) {
  const { alt } = Astro.eqToHorizon(2.5303, 89.264, lat, -105, winter);
  assert.ok(Math.abs(alt - lat) < 1.2, `Polaris altitude ${alt} should be near latitude ${lat}`);
}
// A star at the observer's zenith (RA = LST, dec = lat) has altitude ~90°.
const jd = Astro.julianDate(winter);
const lstHours = (((Astro.gmstDegrees(jd) - 105) % 360) + 360) % 360 / 15;
const zenith = Astro.eqToHorizon(lstHours, 40, 40, -105, winter);
assert.ok(zenith.alt > 89.9, `zenith altitude should be ~90, got ${zenith.alt}`);
// Below-horizon prediction is negative.
const below = Astro.eqToHorizon(lstHours + 12, -40, 40, -105, winter);
assert.ok(below.alt < 0, `opposite star should be below horizon, got ${below.alt}`);

// Visibility confidence is graded from altitude and never labels below-horizon as visible.
assert.strictEqual(Astro.visibilityConfidence(45).level, "high");
assert.strictEqual(Astro.visibilityConfidence(15).level, "medium");
assert.strictEqual(Astro.visibilityConfidence(2).level, "low");
assert.strictEqual(Astro.visibilityConfidence(-5).level, "none");
assert.ok(/below the horizon/i.test(Astro.visibilityNote(0, 40, -3)));

// Bright-point detection on a synthetic image: dark background + two bright blobs.
const W = 32, H = 32;
const lum = new Uint8Array(W * H);
for (let i = 0; i < lum.length; i++) lum[i] = 10;
for (const [cx, cy] of [[8, 9], [23, 21]]) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) lum[(cy + dy) * W + (cx + dx)] = 240;
  }
}
const found = Astro.detectBrightPoints(lum, W, H, { minThreshold: 150 });
assert.strictEqual(found.points.length, 2, `expected 2 synthetic bright points, got ${found.points.length}`);
assert.ok(found.mean < 40, "mean luminance should stay dark");
// Empty / uniform input yields no false points.
const dark = new Uint8Array(64).fill(0);
assert.strictEqual(Astro.detectBrightPoints(dark, 8, 8).points.length, 0);

// Catalog completeness and basic astronomical sanity.
const catalog = JSON.parse(fs.readFileSync(path.join(WEB, "assets", "astronomy", "bright_stars.json"), "utf8"));
assert.ok(catalog.stars.length >= 100, "offline catalog should contain at least 100 bright stars");
assert.ok(Object.keys(catalog.constellations).length >= 40, "offline catalog should cover 40+ constellations");
const starIds = new Set(catalog.stars.map((s) => s.id));
for (const s of catalog.stars) {
  assert.ok(s.ra >= 0 && s.ra < 24, `${s.id} ra out of range`);
  assert.ok(s.dec >= -90 && s.dec <= 90, `${s.id} dec out of range`);
  assert.ok(Number.isFinite(s.mag));
}
for (const [cid, c] of Object.entries(catalog.constellations)) {
  for (const line of c.lines || []) {
    for (const sid of line) assert.ok(starIds.has(sid), `constellation ${cid} references unknown star ${sid}`);
  }
}
// Source must be explicit that predictions are not photo matches.
assert.ok(/prediction/i.test(stargazerSource), "stargazer must label positions as predictions");
assert.ok(/not photo matches/i.test(stargazerSource) || /not matched/i.test(stargazerSource));

// ---------------------------------------------------------------------------
// Sound library additions
// ---------------------------------------------------------------------------
const soundSource = fs.readFileSync(path.join(WEB, "js", "sound-library.js"), "utf8");
const soundSandbox = {
  console, setTimeout, clearTimeout, Promise, Date, Math, Number, String, Object, Array, RegExp, JSON, Error,
  fetch() { throw new Error("not configured"); },
};
soundSandbox.globalThis = soundSandbox;
vm.createContext(soundSandbox);
vm.runInContext(soundSource, soundSandbox, { filename: "sound-library.js" });
const lib = soundSandbox.KPCSoundLibrary;
assert.ok(lib, "KPCSoundLibrary exists");
assert.strictEqual(lib.SOUNDS.length, 19);
const expectedModeSounds = [
  "mode_eat_crunch", "mode_sip", "mode_cheers_clink", "mode_sleepy_yawn",
  "mode_focus_pulse", "mode_appreciate_hum", "mode_excited_pop",
  "mode_dice_roll", "mode_bell_chime", "mode_timer_done",
];
for (const id of expectedModeSounds) {
  const snd = lib.SOUND_BY_ID[id];
  assert.ok(snd, `missing sound ${id}`);
  const file = path.join(WEB, "assets", "sounds", snd.file);
  assert.ok(fs.existsSync(file), `missing bundled sound ${snd.file}`);
  assert.ok(fs.statSync(file).size > 4000, `sound file too small: ${snd.file}`);
  assert.ok(snd.cooldownMs >= 250, `${id} must define a cooldown`);
  assert.ok(snd.origin === "original" || (snd.source && /CC0/.test(snd.source)), `${id} must be original or carry a CC0 source/credit`);
}
// Mode sounds must be reachable from automatic events and never stream remotely.
for (const ev of ["eat", "sip", "cheers", "sleepy", "focus", "appreciate", "excited", "dice", "chime", "timer_done"]) {
  assert.ok(soundSource.includes(`"${ev}"`), `event ${ev} should be mapped`);
}
assert.ok(/function playForEvent/.test(soundSource), "playForEvent exists");
assert.ok(!/https?:\/\/[^"']+\.mp3/.test(soundSource), "sounds must be bundled locally");
assert.ok(lib.SOUND_BY_ID.giggle_soft && lib.SOUND_BY_ID.giggle_chuckle && lib.SOUND_BY_ID.robot_happy, "signature sounds preserved");

// ---------------------------------------------------------------------------
// Unified engine and mode module contracts (static)
// ---------------------------------------------------------------------------
const engine = fs.readFileSync(path.join(WEB, "js", "mode-engine.js"), "utf8");
const engineChecks = [
  ["launcher", /lifeModesLauncher/],
  ["corner companion", /lifeCompanionBtn/],
  ["return chip", /lifeReturnChip/],
  ["keyboard shortcut M", /key === "m"|key === "M"|toLowerCase\(\) === "m"/],
  ["keyboard shortcut F", /key === "f"|key === "F"|toLowerCase\(\) === "f"/],
  ["voice handler export", /handleVoice/],
  ["resource cleanup", /onCleanup|releaseAll|cleanup/],
  ["tracked timers", /reg\.timeouts|reg\.intervals|setTimeout\(fn, ms\)/],
  ["camera release", /trackStream/],
  ["audio cleanup", /reg\.audioCtxs|trackAudioContext|reg\.audioEls/],
  ["per-device prefs", /deviceId|device_id/],
  ["server prefs sync", /\/api\/life\/prefs/],
  ["server state sync", /\/api\/life\/state/],
  ["full screen return", /function fullFace/],
];
for (const [name, re] of engineChecks) {
  assert.ok(re.test(engine), `engine missing contract: ${name}`);
}

const MODES = ["bedtime", "desk", "thinking", "kitchen", "dining", "party", "movie", "study", "stargazer", "adventure", "pet", "date"];
for (const id of MODES) {
  const src = fs.readFileSync(path.join(WEB, "js", "modes", `${id}.js`), "utf8");
  assert.ok(src.includes(`id: "${id}"`), `${id}.js must register id ${id}`);
  assert.ok(/\.register\(/.test(src), `${id}.js must call register()`);
  assert.ok(/activate/.test(src), `${id}.js must implement activate`);
  assert.ok(/ctx\.(setTimeout|setInterval|onCleanup|say|stopSpeech|stopSounds|trackStream|getState|setState|react|sound)/.test(src), `${id}.js should use the engine lifecycle context (auto-cleaned on exit)`);
  assert.ok(/handleVoice|ctx\.registerVoice|handleIntent/.test(src) || /voice/i.test(src), `${id}.js should handle voice or document voice behavior`);
  const css = fs.readFileSync(path.join(WEB, "css", "modes", `${id}.css`), "utf8");
  assert.ok(css.includes(`data-life-mode="${id}"`) || css.includes(`.${id}-`), `${id}.css should scope styles to its mode`);
}

// Kitchen hands-free + timers + import UI; Stargazer honesty; Dining opt-in camera.
const kitchen = fs.readFileSync(path.join(WEB, "js", "modes", "kitchen.js"), "utf8");
for (const needle of ["next", "back", "repeat", "servings", "shopping", "timer", "/api/life/recipes/import", "pantry"]) {
  assert.ok(kitchen.toLowerCase().includes(needle.toLowerCase()), `kitchen missing feature: ${needle}`);
}
assert.ok(!/hello\s*fresh/i.test(kitchen), "kitchen must not depend on HelloFresh copyrighted content");
const dining = fs.readFileSync(path.join(WEB, "js", "modes", "dining.js"), "utf8");
assert.ok(/camera/i.test(dining) && /manual/i.test(dining), "dining must support manual meal choice and opt-in camera");
assert.ok(/pretend/i.test(dining), "dining must state pretend play honestly");
const pet = fs.readFileSync(path.join(WEB, "js", "modes", "pet.js"), "utf8");
assert.ok(/does not recognize individual/i.test(pet), "pet mode must disclaim individual recognition");
assert.ok(/confirmed/i.test(pet), "pet name must be user-confirmed");
const party = fs.readFileSync(path.join(WEB, "js", "modes", "party.js"), "utf8");
assert.ok(/never records|no automatic uploads|not uploaded|privacy/i.test(party), "party must state audio privacy");
const date = fs.readFileSync(path.join(WEB, "js", "modes", "date.js"), "utf8");
assert.ok(/quiet/i.test(date), "date night must expose quiet setting");

console.log("js_life_modes_23x: all checks passed");
