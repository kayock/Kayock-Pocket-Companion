/* Node checks for the v2.2.2 local sound library (no browser required). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SOURCE_PATH = path.join(ROOT, "web", "js", "sound-library.js");
const SOURCE = fs.readFileSync(SOURCE_PATH, "utf8");

// Static safety: the sound library never opens the microphone or uses speech APIs.
for (const forbidden of ["getUserMedia", "mediaDevices", "SpeechRecognition", "speechSynthesis", "webkitSpeechRecognition"]) {
  assert.ok(!SOURCE.includes(forbidden), `sound library must not reference ${forbidden}`);
}
assert.ok(SOURCE.includes("/assets/sounds/"), "library must bundle assets locally");
assert.ok(!/https?:\/\/cdn\.freesound\.org/.test(SOURCE), "runtime must not stream remote audio");

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  Promise,
  Date,
  Math,
  Number,
  String,
  Object,
  Array,
  RegExp,
  JSON,
  Error,
  fetch() {
    throw new Error("fetch not configured");
  },
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(SOURCE, sandbox, { filename: "sound-library.js" });
const lib = sandbox.KPCSoundLibrary;
assert.ok(lib, "KPCSoundLibrary global exists");

// Manifest and bundled assets.
const requiredIds = [
  "giggle_soft",
  "giggle_cute",
  "giggle_chuckle",
  "robot_curious",
  "robot_happy",
  "robot_think",
  "startup_chirp",
  "startup_chirp_long",
  "disappointment",
];
for (const id of requiredIds) {
  const snd = lib.SOUND_BY_ID[id];
  assert.ok(snd, `missing sound ${id}`);
  assert.ok(/^giggle_|^robot_|^startup_|^disappointment$/.test(snd.id));
  const file = path.join(ROOT, "web", "assets", "sounds", snd.file);
  assert.ok(fs.existsSync(file), `missing bundled file ${snd.file}`);
  assert.ok(fs.statSync(file).size > 4000, `bundled file too small ${snd.file}`);
}

// Verified CC0 sources, including every requested Freesound ID.
const sourceIds = lib.CREDITS.map((c) => c.sourceId);
for (const id of ["252218", "19260", "459455", "401934", "266166", "538150"]) {
  assert.ok(sourceIds.includes(id), `missing credit for Freesound ${id}`);
}
for (const c of lib.CREDITS) {
  assert.strictEqual(c.license, "CC0 1.0");
  assert.ok(c.url.includes("freesound.org"));
  assert.ok(c.licenseUrl.includes("creativecommons.org/publicdomain/zero/1.0"));
  assert.ok(c.author && c.title);
}

// Voice-style variant selection.
assert.strictEqual(lib.resolveGiggleVariant("onyx"), "giggle_chuckle");
assert.strictEqual(lib.resolveGiggleVariant("am_onyx"), "giggle_chuckle");
assert.strictEqual(lib.resolveGiggleVariant("fenrir"), "giggle_chuckle");
assert.strictEqual(lib.resolveGiggleVariant("af_sky"), "giggle_cute");
assert.strictEqual(lib.resolveGiggleVariant("little_robot"), "giggle_cute");
assert.strictEqual(lib.resolveGiggleVariant("af_nova"), "giggle_soft");
assert.strictEqual(lib.resolveGiggleVariant(""), "giggle_soft");

function fakeAudioContext() {
  const started = [];
  const state = { value: "running" };
  const ctx = {
    get state() {
      return state.value;
    },
    destination: {},
    resume: async () => {
      state.value = "running";
    },
    createBufferSource() {
      const src = {
        buffer: null,
        onended: null,
        connect() {},
        disconnect() {},
        start() {
          started.push(src);
        },
        stop() {
          if (typeof src.onended === "function") src.onended();
        },
      };
      return src;
    },
    createGain() {
      return { gain: { value: 0 }, connect() {}, disconnect() {} };
    },
    decodeAudioData(_ab, ok) {
      const buf = { duration: 0.5 };
      if (ok) ok(buf);
      return Promise.resolve(buf);
    },
  };
  return { ctx, started, state };
}

(async () => {
  const settings = { soundEnabled: true, soundMuted: false, soundVolume: 0.7 };
  const fetchCalls = [];
  const { ctx, started, state } = fakeAudioContext();
  let speechActive = false;
  const plays = [];
  const player = lib.create({
    getSettings: () => settings,
    isSpeechActive: () => speechActive,
    AudioContext: function () {
      return ctx;
    },
    fetch: async (url) => {
      fetchCalls.push(url);
      assert.ok(url.startsWith("/assets/sounds/"), `local url expected, got ${url}`);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    },
    onPlay: (sound, info) => plays.push({ id: sound.id, info }),
  });

  // Basic local play and cooldown.
  let r = await player.play("giggle_soft");
  assert.strictEqual(r.played, true);
  assert.strictEqual(started.length, 1);
  assert.strictEqual(fetchCalls[0], "/assets/sounds/giggle_soft.mp3");
  assert.strictEqual(sandbox.KPC_LAST_SOUND.id, "giggle_soft");
  r = await player.play("giggle_soft");
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "cooldown");

  // Speech overlap is denied for every automatic sound.
  speechActive = true;
  r = await player.playForEvent("happy");
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "speech_active");
  speechActive = false;

  // Mute, disabled and zero volume blocks.
  settings.soundMuted = true;
  r = await player.play("robot_happy");
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "muted");
  settings.soundMuted = false;
  settings.soundEnabled = false;
  r = await player.play("robot_happy");
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "disabled");
  settings.soundEnabled = true;
  settings.soundVolume = 0;
  r = await player.play("robot_happy");
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "volume_zero");
  settings.soundVolume = 0.5;

  // Blocked browser audio returns "blocked" and never opens the mic.
  player.stopAll();
  state.value = "suspended";
  ctx.resume = async () => {};
  r = await player.play("robot_happy", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "blocked");
  state.value = "running";
  ctx.resume = async () => {
    state.value = "running";
  };

  // Event mapping and voice-based giggle variant.
  player.stopAll();
  r = await player.playForEvent("greeting", { voice: "onyx", bypassSpeechCheck: true, cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "giggle_chuckle");
  player.stopAll();
  r = await player.playForEvent("greeting", { voice: "af_sky", bypassSpeechCheck: true, cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "giggle_cute");
  player.stopAll();
  r = await player.playForEvent("disappointed", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "disappointment");
  player.stopAll();
  r = await player.playForEvent("startup", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "startup_chirp");

  // Preview replaces an active sound instead of overlapping.
  player.stopAll();
  const p1 = player.play("robot_curious", { preview: true });
  await p1;
  const p2 = player.play("robot_think", { preview: true, replace: true });
  const r2 = await p2;
  assert.strictEqual(r2.played, true);
  assert.strictEqual(plays.length > 0, true);
  player.stopAll();
  assert.strictEqual(player.isPlaying(), false);

  // Audition gallery previews respect mute.
  settings.soundMuted = true;
  r = await player.play("robot_happy", { preview: true });
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "muted");
  settings.soundMuted = false;

  // v2.2.2: expressive robot is the default palette when unset.
  delete settings.soundPalette;
  assert.strictEqual(player.getState().palette, "expressive_robot");
  assert.strictEqual(lib.DEFAULT_PALETTE, "expressive_robot");
  assert.deepStrictEqual([...lib.PALETTES], ["expressive_robot", "giggles_only", "off"]);

  // All nine approved sounds map from natural events (and all remain in manifest).
  const eventExpect = [
    ["greeting", { voice: "onyx" }, "giggle_chuckle"],
    ["wink", { voice: "af_sky" }, "giggle_cute"],
    ["greeting", { voice: "af_nova" }, "giggle_soft"],
    ["startup"],
    ["wake"],
    ["curious"],
    ["thinking"],
    ["happy"],
    ["disappointed"],
  ];
  const expectedIds = [
    "giggle_chuckle",
    "giggle_cute",
    "giggle_soft",
    "startup_chirp",
    "startup_chirp_long",
    "robot_curious",
    "robot_think",
    "robot_happy",
    "disappointment",
  ];
  const seenIds = [];
  for (const [ev, extra] of eventExpect) {
    player.stopAll();
    r = await player.playForEvent(ev, Object.assign({ cooldownMs: 0, minGapMs: 0 }, extra || {}));
    assert.strictEqual(r.played, true, `event ${ev} should play`);
    seenIds.push(r.id);
  }
  for (let i = 0; i < expectedIds.length; i++) assert.strictEqual(seenIds[i], expectedIds[i]);
  for (const id of expectedIds) assert.ok(lib.SOUND_BY_ID[id], `missing sound ${id}`);
  assert.strictEqual(lib.SOUNDS.length, 19);

  // Emotion-based selection keeps sounds tied to face/emotion context.
  player.stopAll();
  r = await player.playForEmotion("curiosity", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.id, "robot_curious");
  player.stopAll();
  r = await player.playForEmotion("happiness", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.id, "robot_happy");
  player.stopAll();
  r = await player.playForEmotion("thinking", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.id, "robot_think");
  player.stopAll();
  r = await player.playForEmotion("sadness", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.id, "disappointment");
  player.stopAll();
  r = await player.playForEmotion("calm", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "no_emotion_sound");

  // User overrides: palette off blocks palette sounds, but the greeting giggle survives.
  settings.soundPalette = "off";
  player.stopAll();
  r = await player.playForEvent("happy", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "palette_off");
  r = await player.playForEvent("greeting", { voice: "af_sky", ignorePalette: true, bypassSpeechCheck: true, cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "giggle_cute");
  // Audition previews still work when the palette is off.
  player.stopAll();
  r = await player.play("robot_think", { preview: true, replace: true });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "robot_think");

  // Giggles-only override blocks robot palette sounds but allows giggles.
  settings.soundPalette = "giggles_only";
  player.stopAll();
  r = await player.playForEvent("happy", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, false);
  assert.strictEqual(r.reason, "palette_filtered");
  r = await player.playForEvent("wink", { voice: "onyx", cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "giggle_chuckle");
  settings.soundPalette = "expressive_robot";

  // Expressive robot default allows all palette sounds again.
  player.stopAll();
  r = await player.playForEvent("happy", { cooldownMs: 0, minGapMs: 0 });
  assert.strictEqual(r.played, true);
  assert.strictEqual(r.id, "robot_happy");

  console.log("js_sound_library: all checks passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
