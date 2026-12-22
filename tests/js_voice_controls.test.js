/* Node regression test for instant voice controls and spoken stop barge-in. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
global.navigator = { userAgent: "node", platform: "Linux", maxTouchPoints: 0 };
global.localStorage = { getItem: () => null };
global.speechSynthesis = { cancel() {}, speak() {} };
global.SpeechSynthesisUtterance = class {};
global.requestAnimationFrame = () => 0;
global.cancelAnimationFrame = () => {};

let started = 0;
let stopped = 0;
let closed = 0;
let suspends = 0;
let resumes = 0;
let decodeCalls = 0;
const gains = [];
const fetchCalls = [];

class FakeAnalyser {
  constructor() { this.fftSize = 0; this.frequencyBinCount = 128; }
  connect() {}
  getByteTimeDomainData(a) { a.fill(128); }
}
class FakeGain {
  constructor() { this.gain = { value: 1 }; }
  connect() {}
  disconnect() {}
}
class FakeSource {
  constructor() { this.buffer = null; this.onended = null; this._stopped = false; }
  connect() {}
  disconnect() {}
  start() {
    started++;
    this._timer = setTimeout(() => {
      if (!this._stopped && this.onended) this.onended();
    }, 20);
  }
  stop() {
    stopped++;
    this._stopped = true;
    clearTimeout(this._timer);
  }
}
class FakeCtx {
  constructor() { this.state = "running"; this.destination = {}; }
  createBufferSource() { return new FakeSource(); }
  createGain() { const g = new FakeGain(); gains.push(g); return g; }
  createAnalyser() { return new FakeAnalyser(); }
  async decodeAudioData(buf) { decodeCalls++; return { bytes: Array.from(new Uint8Array(buf)) }; }
  async resume() { this.state = "running"; resumes++; }
  async suspend() { this.state = "suspended"; suspends++; }
  async close() { closed++; }
}
global.AudioContext = FakeCtx;
global.webkitAudioContext = FakeCtx;
global.fetch = async (url, opts) => {
  fetchCalls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
  if (url === "/api/speak") {
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer };
  }
  throw new Error("Unexpected fetch: " + url);
};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "voice.js"), "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntil(fn, label, ms = 1200) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (fn()) return;
    await sleep(5);
  }
  throw new Error("Timed out waiting for " + label);
}

function makeQueue() {
  return new KPCVoice.SpeechQueue({
    headers: () => ({}),
    voice: "onyx",
    speed: 1,
    volume: 1,
    onState: () => {},
    onLevel: () => {},
    onSubtitle: () => {},
    onEchoMute: () => {},
    onTiming: () => {},
  });
}

(async () => {
  // 1. Whole-command matching only; optional Pocket/please; questions go to chat.
  const matches = {
    "repeat that": "repeat that",
    "Pocket, repeat that.": "repeat that",
    "please repeat that": "repeat that",
    "Pocket, please repeat that.": "repeat that",
    "RepEat That Please, Pocket!": "repeat that",
    louder: "louder",
    "Pocket louder": "louder",
    "Pocket, louder please.": "louder",
    "please quieter": "quieter",
    "quieter, please": "quieter",
    faster: "faster",
    "Pocket, faster, please.": "faster",
    slower: "slower",
    "Pocket please slower": "slower",
  };
  for (const [text, expected] of Object.entries(matches)) {
    assert.strictEqual(KPCVoice.matchVoiceControl(text), expected, text);
  }
  for (const text of [
    "why are you speaking slower?",
    "Pocket why are you speaking slower",
    "repeat that story",
    "louder than that",
    "faster car",
    "stop",
    "stop talking",
    "",
    "Pocket",
  ]) {
    assert.strictEqual(KPCVoice.matchVoiceControl(text), null, text);
  }

  // 2. Last spoken reply audio is cached; repeat replays it with zero new /api/speak calls.
  const q = makeQueue();
  q.beginReply();
  q.enqueue("Hello there. Second sentence.", { reply: true });
  await waitUntil(() => fetchCalls.length === 2 && !q.isSpeaking, "initial reply playback");
  assert.strictEqual(fetchCalls[0].url, "/api/speak");
  assert.strictEqual(fetchCalls[0].body.voice, "onyx");
  assert.strictEqual(fetchCalls[0].body.speed, 1);
  assert.strictEqual(q._lastReplyAudio.length, 2, "two reply phrases cached");
  const fetchCountAfterSeed = fetchCalls.length;
  const startsAfterSeed = started;

  const r1 = q.repeatLastReply();
  assert.strictEqual(r1, "started");
  const queueLenAtStart = q.queue.length;
  const r2 = q.repeatLastReply();
  assert.strictEqual(r2, "already", "second repeat is not queued");
  assert.strictEqual(q.queue.length, queueLenAtStart, "no duplicate playback queued");
  assert.strictEqual(fetchCalls.length, fetchCountAfterSeed, "repeat makes no TTS request");
  await waitUntil(() => !q.isSpeaking && !q._replayActive, "replay playback finished");
  assert.strictEqual(fetchCalls.length, fetchCountAfterSeed, "repeat stayed offline");
  assert.strictEqual(started, startsAfterSeed + 2, "both cached phrases played once");

  // 3. Clear (stop) preserves cached audio for repeat; no TTS/chat request.
  q.clear();
  const r3 = q.repeatLastReply();
  assert.strictEqual(r3, "started");
  await waitUntil(() => !q.isSpeaking && !q._replayActive, "repeat after clear");
  assert.strictEqual(fetchCalls.length, fetchCountAfterSeed, "repeat after clear made no request");

  // 4. New reply replaces repeat cache only when its audio arrives; old reply stays until then.
  q.beginReply();
  assert.strictEqual(q._lastReplyAudio.length, 2, "old reply stays cached while new reply loads");
  q.enqueue("Fresh reply.", { reply: true });
  await waitUntil(() => fetchCalls.length === fetchCountAfterSeed + 1 && !q.isSpeaking, "new reply");
  assert.strictEqual(q._lastReplyAudio.length, 1);
  assert.strictEqual(q._lastReplyAudio[0].text, "Fresh reply.");

  // 5. Playback controls clamp, persist caller-side values, preserve voice, and apply gain.
  assert.strictEqual(q.setSpeed(9), 1.4);
  assert.strictEqual(q.setSpeed(0), 0.7);
  assert.strictEqual(q.setSpeed(1.1), 1.1);
  assert.strictEqual(q.setVolume(9), 1.3);
  assert.strictEqual(q.setVolume(0), 0.25);
  assert.strictEqual(q.setVolume(0.85), 0.85);
  assert.strictEqual(q.voice, "onyx", "voice setting preserved");
  q.beginReply();
  q.enqueue("Speed check.", { reply: true });
  await waitUntil(() => !q.isSpeaking && fetchCalls.length === fetchCountAfterSeed + 2, "speed check playback");
  const lastBody = fetchCalls[fetchCalls.length - 1].body;
  assert.strictEqual(lastBody.speed, 1.1);
  assert.strictEqual(lastBody.voice, "onyx");
  assert.strictEqual(gains[gains.length - 1].gain.value, 0.85);
  // Live volume control updates the active playback gain.
  q.repeatLastReply();
  await sleep(8);
  q.setVolume(1.15);
  assert.strictEqual(q._currentGain.gain.value, 1.15);
  await waitUntil(() => !q.isSpeaking && !q._replayActive, "volume replay finished");

  // 5b. Raised-finger pause/resume suspends the audio context in place (queue/position kept).
  const q2 = makeQueue();
  q2.beginReply();
  q2.enqueue("Pause me please.", { reply: true });
  await waitUntil(() => q2.audioCtx && q2._currentSource && q2.isSpeaking, "active playback for pause");
  assert.strictEqual(q2.isPaused, false);
  assert.strictEqual(await q2.pauseSpeech(), "paused");
  assert.strictEqual(q2.isPaused, true);
  assert.strictEqual(q2.audioCtx.state, "suspended");
  assert.ok(suspends >= 1, "audio context suspended");
  assert.strictEqual(await q2.pauseSpeech(), "already");
  assert.strictEqual(await q2.resumeSpeech(), "resumed");
  assert.strictEqual(q2.isPaused, false);
  assert.strictEqual(q2.audioCtx.state, "running");
  assert.ok(resumes >= 1, "audio context resumed");
  q2.clear();
  assert.strictEqual(q2.isPaused, false);

  // 6. Spoken "stop" while TTS plays still triggers one barge-in with default settings.
  let speaking = true;
  let bargeCount = 0;
  const finals = [];
  const hf = new KPCVoice.HandsFreeSession({
    headers: () => ({}),
    onPartial: () => {},
    onFinal: (t) => finals.push(t),
    onState: () => {},
    onLevel: () => {},
    isSpeaking: () => speaking,
    onBargeIn: () => { bargeCount++; speaking = false; },
  });
  assert.ok(hf.bargeThreshold <= 0.045, "stop barge threshold stays sensitive (no calibration)");
  assert.ok(hf.bargeMs <= 140, "stop barge wait stays short (no calibration)");
  hf.running = true;
  hf.session = 1;
  hf.inputRate = 48000;
  hf._postStt = async () => "Stop.";
  hf._uploadPartial = async () => {};
  const frame = (amp) => {
    const a = new Float32Array(4096);
    for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin(i * 0.1);
    return a;
  };
  for (let i = 0; i < 5; i++) hf._onAudio(frame(0.001));
  hf._onAudio(frame(0.2));
  assert.strictEqual(bargeCount, 0, "one frame is not yet a barge");
  hf._onAudio(frame(0.2));
  assert.strictEqual(bargeCount, 1, "spoken word triggers barge-in once");
  assert.ok(hf.speechSamples / hf.inputRate >= 0.35, "pre-roll keeps short word long enough");
  hf._onAudio(frame(0.2));
  for (let i = 0; i < 12; i++) hf._onAudio(frame(0.001));
  await waitUntil(() => finals.length === 1, "stop transcript finalized");
  assert.strictEqual(finals[0], "Stop.");
  assert.strictEqual(bargeCount, 1, "stop barge runs once");

  console.log(JSON.stringify({
    ok: true,
    match_cases: Object.keys(matches).length + 9,
    cached_phrases: q._lastReplyAudio.length,
    api_speak_calls: fetchCalls.length,
    replay_api_speak_calls: 0,
    barge_count: bargeCount,
  }));
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
