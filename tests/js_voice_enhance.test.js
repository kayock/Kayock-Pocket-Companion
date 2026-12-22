/* Node behavioral tests for voice-enhance.js and bounded TTS prefetch in voice.js. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const enhance = require(path.join(ROOT, "web/js/voice-enhance.js"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntil(fn, label, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (fn()) return;
    await sleep(5);
  }
  throw new Error("timeout waiting for " + label);
}

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

async function testPrefetch() {
  let started = 0;
  let stopped = 0;
  const gains = [];
  const fetchLog = [];
  let decodeCalls = 0;
  const pendingResolvers = [];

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
      const dur = this.buffer && this.buffer.duration != null ? this.buffer.duration : 2;
      this._timer = setTimeout(() => { if (!this._stopped && this.onended) this.onended(); }, dur);
    }
    stop() { stopped++; this._stopped = true; clearTimeout(this._timer); }
  }
  class FakeCtx {
    constructor() { this.state = "running"; this.destination = {}; }
    createBufferSource() { return new FakeSource(); }
    createGain() { const g = new FakeGain(); gains.push(g); return g; }
    createAnalyser() { return new FakeAnalyser(); }
    async decodeAudioData(buf) { decodeCalls++; return { bytes: Array.from(new Uint8Array(buf)), duration: 120 }; }
    async resume() { this.state = "running"; }
    async suspend() { this.state = "suspended"; }
    async close() {}
  }

  const sandbox = {
    window: null,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Uint8Array,
    Float32Array,
    Promise,
    AbortController,
    performance: { now: () => Date.now() },
    navigator: { userAgent: "node", platform: "Linux", maxTouchPoints: 0 },
    localStorage: makeStorage(),
    speechSynthesis: { cancel() {}, speak() {} },
    SpeechSynthesisUtterance: class {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    AudioContext: FakeCtx,
    webkitAudioContext: FakeCtx,
    console,
  };
  sandbox.window = sandbox;
  sandbox.fetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    fetchLog.push({ url, text: body && body.text, signal: opts && opts.signal });
    if (url === "/api/speak") {
      // Simulate TTS network time; first request slightly slower.
      await sleep(body && body.text && body.text.includes("First") ? 25 : 5);
      if (opts && opts.signal && opts.signal.aborted) {
        const e = new Error("aborted");
        e.name = "AbortError";
        throw e;
      }
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web/js/voice.js"), "utf8"), sandbox);
  const KPCVoice = sandbox.KPCVoice;

  const makeQueue = (ref) => new KPCVoice.SpeechQueue({
    headers: () => ({ "X-KPC-Token": "t" }),
    voice: "onyx",
    speed: 1,
    volume: 1,
    onState: () => {},
    onLevel: () => {},
    onSubtitle: () => {},
    onEchoMute: () => {},
    onTiming: (ev, d) => { ref.events.push([ev, d]); },
  });

  // 1. Prefetch next sentence while first plays; all sentences spoken exactly once.
  const events = [];
  const q = makeQueue({ events });
  q.beginReply();
  q.enqueue("First sentence here. Second sentence here. Third sentence here.", { reply: true });
  await waitUntil(() => events.some((e) => e[0] === "tts_prefetch_ready"), "prefetch fetch+decode ready");
  // Prefetch must happen while playback is active, before the first finishes.
  assert.ok(q.isSpeaking, "still speaking while next sentence prefetches");
  const prefetchReady = events.filter((e) => e[0] === "tts_prefetch_ready");
  assert.strictEqual(prefetchReady.length, 1, "one bounded prefetched sentence");
  assert.strictEqual(prefetchReady[0][1].text, "Second sentence here.");
  await waitUntil(() => !q.isSpeaking && !q.queue.length, "all sentences played");
  const speakCalls = fetchLog.filter((f) => f.url === "/api/speak");
  assert.strictEqual(speakCalls.length, 3, "each sentence fetched once (prefetch reused)");
  assert.strictEqual(speakCalls.filter((f) => f.text === "Second sentence here.").length, 1, "prefetch reused, not refetched");
  const stats = q.getPrefetchStats();
  assert.strictEqual(stats.lookahead, 1);
  assert.ok(stats.hits >= 1, "prefetch hit counted");
  assert.ok(stats.buffered_bytes <= stats.bounded_bytes, "buffered bytes bounded");
  assert.strictEqual(q._lastReplyAudio.length, 3, "reply cache intact");

  // 2. Stop/clear cancels pending prefetch and stops current playback; no leaked audio.
  fetchLog.length = 0;
  started = 0;
  stopped = 0;
  const q2 = makeQueue({ events: [] });
  q2.enqueue("Alpha sentence. Beta sentence. Gamma sentence.");
  await waitUntil(() => fetchLog.filter((f) => f.url === "/api/speak").length >= 2, "q2 prefetch starts");
  q2.clear();
  assert.strictEqual(q2.isSpeaking, false, "clear stops playback");
  assert.ok(stopped >= 1, "current source stopped");
  const afterClear = fetchLog.length;
  await sleep(60);
  assert.strictEqual(fetchLog.length, afterClear, "no fetch after clear");
  assert.strictEqual(started, 1, "no queued sentence started after clear");
  assert.strictEqual(q2.getPrefetchStats().inflight, 0, "prefetch inflight reset");
  assert.ok(q2.getPrefetchStats().buffered_bytes <= q2._maxPrefetchBytes, "prefetch buffer bounded");

  // 3. Aborting prefetch signal on clear (for slow network).
  let abortedPrefetch = false;
  const slowFetches = [];
  sandbox.fetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    slowFetches.push(body && body.text);
    if (opts && opts.signal) {
      opts.signal.addEventListener("abort", () => { abortedPrefetch = true; });
    }
    await sleep(80);
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([9]).buffer };
  };
  const q3 = makeQueue({ events: [] });
  q3.enqueue("One sentence. Two sentence.");
  await waitUntil(() => q3.isSpeaking && slowFetches.length >= 1, "q3 speaking");
  // wait until prefetch request issued (second fetch)
  await waitUntil(() => slowFetches.length >= 2, "q3 prefetch request");
  q3.clear();
  assert.strictEqual(abortedPrefetch, true, "prefetch abort signal fired");
  assert.strictEqual(q3.getPrefetchStats().lookahead, 1, "lookahead remains bounded to 1");
}

async function testMicRecovery() {
  const storage = makeStorage();
  const statuses = [];
  const changes = [];
  let gumAttempts = [];
  let failExact = true;
  let seq = 0;
  const mkStream = (label) => {
    const track = {
      label,
      readyState: "live",
      stop() { this.readyState = "ended"; this.stopped = true; },
    };
    return {
      label,
      getTracks: () => [track],
      _track: track,
    };
  };
  let listeners = {};
  const mediaDevices = {
    addEventListener: (ev, fn) => { listeners[ev] = fn; },
    removeEventListener: (ev, fn) => { if (listeners[ev] === fn) delete listeners[ev]; },
    getUserMedia: async (constraints) => {
      gumAttempts.push(constraints);
      seq += 1;
      const isExact = constraints.audio && constraints.audio.deviceId;
      if (isExact && failExact) {
        const e = new Error("Could not start audio source");
        e.name = "NotFoundError";
        throw e;
      }
      return mkStream(isExact ? "exact-mic" : "default-mic-" + seq);
    },
  };
  const md = new enhance.MicDeviceRecovery({
    mediaDevices,
    navigatorRef: {},
    storage,
    retryDelayMs: 5,
    maxRetries: 2,
    onStatus: (s, d) => statuses.push([s, d]),
    onChange: (stream, meta) => changes.push({ stream, meta }),
  });
  md.deviceId = "old-usb-mic";
  const stream = await md.start();
  assert.ok(stream, "fallback stream acquired");
  assert.strictEqual(md.deviceId, null, "stale device id forgotten after fallback");
  assert.strictEqual(gumAttempts.length, 2, "exact tried then default fallback");
  assert.strictEqual(statuses[statuses.length - 1][0], "mic_fallback");
  assert.ok(listeners.devicechange, "devicechange listener bound");

  // Unplug: track ends -> recovery re-acquires a new stream.
  failExact = false;
  stream._track.readyState = "ended";
  assert.strictEqual(typeof stream._track.onended, "function", "track ended handler installed");
  stream._track.onended();
  await waitUntil(() => md.stream && md.stream !== stream, "device recovered after unplug");
  assert.strictEqual(md.stream.label, "default-mic-3");
  const evNames = statuses.map((s) => s[0]);
  assert.ok(evNames.includes("mic_lost"), "mic_lost reported");
  assert.ok(evNames.includes("mic_fallback"), "recovered with fallback reported");
  assert.strictEqual(stream._track.stopped, true, "old track stopped");

  // Stop releases tracks and removes listener.
  const live = md.stream;
  md.stop();
  assert.strictEqual(live._track.stopped, true, "stop releases mic track");
  assert.ok(!listeners.devicechange, "devicechange listener removed");
  assert.strictEqual(md.active, false);

  // Explicit fallback helper order.
  const attempts = [];
  const res = await enhance.acquireMicWithFallback({
    getUserMedia: async (c) => {
      attempts.push(c);
      if (attempts.length < 3) { const e = new Error("no"); e.name = "OverconstrainedError"; throw e; }
      return mkStream("basic");
    },
  }, "missing-id");
  assert.strictEqual(attempts.length, 3);
  assert.deepStrictEqual(attempts[2], { audio: true, video: false });
  assert.strictEqual(res.kind, "basic");
}

function testEchoCalibration() {
  const storage = makeStorage();
  const cal = new enhance.EchoCalibration({ storage, deviceId: "mic/usb 1" });
  assert.strictEqual(cal.key, "kpc.voice.echoCal.mic_usb_1", "per-device key sanitized");
  const uncal = cal.load();
  assert.strictEqual(uncal.calibrated, false);
  assert.strictEqual(uncal.vadThreshold, enhance.DEFAULT_CALIBRATION.vadThreshold);

  // Quiet room: keeps safe defaults, never more sensitive than baseline.
  const quiet = Array.from({ length: 40 }, (_, i) => 0.001 + (i % 3) * 0.0002);
  const cQuiet = cal.calibrate(quiet);
  assert.strictEqual(cQuiet.calibrated, true);
  assert.ok(cQuiet.vadThreshold >= enhance.DEFAULT_CALIBRATION.vadThreshold, "quiet room not over-sensitive");
  assert.ok(cQuiet.bargeThreshold >= enhance.DEFAULT_CALIBRATION.bargeThreshold, "barge threshold safe");
  assert.ok(cQuiet.bargeMs <= 220 && cQuiet.bargeMs >= 120);
  assert.ok(cQuiet.echoMuteMs >= 450 && cQuiet.echoMuteMs <= 900);

  // Noisy room: thresholds rise, still bounded for short "stop".
  const noisy = Array.from({ length: 60 }, (_, i) => 0.02 + (i % 10) * 0.004);
  const cNoisy = cal.calibrate(noisy);
  assert.ok(cNoisy.vadThreshold > cQuiet.vadThreshold, "noisy room raises VAD");
  assert.ok(cNoisy.bargeThreshold > cQuiet.bargeThreshold, "noisy room raises barge");
  assert.ok(cNoisy.bargeThreshold <= 0.2, "barge remains bounded");
  assert.ok(cNoisy.vadThreshold <= 0.09, "vad remains bounded");
  assert.ok(cNoisy.noiseFloor > cQuiet.noiseFloor);

  // Needs enough samples.
  assert.throws(() => enhance.EchoCalibration.compute([0.1, 0.2]), /at least 8/);
  // Non-finite/out-of-range inputs are clamped and never destabilize.
  const weird = [NaN, 5, -2, ...Array(8).fill(0.02)];
  const cw = enhance.EchoCalibration.compute(weird);
  assert.ok(cw.vadThreshold <= 0.09 && cw.bargeThreshold <= 0.2);

  // Persistence and apply to session/speech.
  const cal2 = new enhance.EchoCalibration({ storage, deviceId: "mic/usb 1" });
  const loaded = cal2.load();
  assert.strictEqual(loaded.calibrated, true);
  assert.strictEqual(loaded.vadThreshold, cNoisy.vadThreshold);
  const session = { vadThreshold: 0.022, bargeThreshold: 0.045, bargeMs: 140 };
  const speech = { echoMuteMs: 450 };
  const applied = cal2.applyToSession(session, speech);
  assert.strictEqual(applied.calibrated, true);
  assert.strictEqual(session.vadThreshold, cNoisy.vadThreshold);
  assert.strictEqual(session.bargeThreshold, cNoisy.bargeThreshold);
  assert.strictEqual(speech.echoMuteMs, cNoisy.echoMuteMs);

  // Other device is isolated.
  const other = new enhance.EchoCalibration({ storage, deviceId: "other" });
  assert.strictEqual(other.load().calibrated, false, "calibration is per device");
  // Corrupt storage falls back to safe defaults.
  storage.setItem(other.key, "{bad json");
  assert.strictEqual(other.load().calibrated, false);
  storage.setItem(other.key, JSON.stringify({ calibrated: true, vadThreshold: 99, bargeThreshold: -5, bargeMs: 9999 }));
  const clamped = other.load();
  assert.ok(clamped.vadThreshold <= 0.1 && clamped.bargeThreshold >= 0.035 && clamped.bargeMs <= 240);

  // Reset removes calibration.
  cal2.reset();
  assert.strictEqual(cal2.load().calibrated, false);
}

async function testStreamingScheduler() {
  const errors = [];
  const sched = new enhance.StreamSttScheduler({ minIntervalMs: 20, onError: (e) => errors.push(e) });
  let runs = 0;
  let release = null;
  const first = new Promise((r) => { release = r; });
  sched.schedule(async () => { runs++; await first; });
  assert.strictEqual(sched.inFlight, 1);
  // Busy: keeps only one pending (newest wins), bounded memory.
  sched.schedule(async () => { runs += 100; });
  sched.schedule(async () => { runs += 1; });
  assert.strictEqual(sched.dropped, 1, "older pending dropped");
  release();
  await waitUntil(() => sched.completed === 2 && sched.inFlight === 0 && sched.pending === null, "scheduler drained");
  assert.strictEqual(sched.completed, 2, "first + newest pending completed");
  assert.strictEqual(runs, 2, "only bounded work executed");

  // stop cancels pending and ignores in-flight completions.
  let resolveSlow = null;
  const slow = new Promise((r) => { resolveSlow = r; });
  sched.schedule(async () => { await slow; });
  sched.schedule(async () => { runs += 50; });
  sched.stop();
  resolveSlow();
  await sleep(30);
  assert.strictEqual(sched.pending, null);
  assert.strictEqual(runs, 2, "no work after stop");
  assert.strictEqual(sched.completed, 2, "aborted in-flight not counted");
  assert.strictEqual(sched.schedule(async () => {}), false, "no schedule after stop");
  sched.reset();
  assert.strictEqual(sched.schedule(async () => { runs += 1; }, { now: Date.now() + 1000 }), true);
  await waitUntil(() => sched.completed === 3, "reset works");
}

function testWakeScout() {
  const statuses = [];
  const wakes = [];
  let aborts = 0;
  let starts = 0;
  const recognizers = [];
  class FakeSR {
    constructor() { this.continuous = false; this.interimResults = false; this.lang = ""; recognizers.push(this); }
    start() { starts++; this.started = true; }
    abort() { aborts++; if (this.onend) this.onend(); }
    stop() {}
  }
  const scout = new enhance.WakeWordScout({
    optIn: false,
    SpeechRecognitionCtor: FakeSR,
    onWake: (rem, meta) => wakes.push({ rem, meta }),
    onStatus: (s, d) => statuses.push({ s, d }),
    cooldownMs: 0,
    canStart: () => true,
  });
  assert.strictEqual(scout.available, true);
  // Opt-in required; default off sends no speech recognition.
  assert.strictEqual(scout.setEnabled(true), false, "cannot enable without explicit opt-in");
  assert.strictEqual(starts, 0);
  assert.strictEqual(statuses[0].s, "wake_disabled_needs_opt_in");
  assert.strictEqual(statuses[0].d.experimental, true);

  scout.setOptIn(true);
  assert.strictEqual(scout.setEnabled(true), true);
  assert.strictEqual(starts, 1);
  assert.strictEqual(recognizers.length, 1);
  assert.strictEqual(recognizers[0].continuous, true);
  assert.strictEqual(recognizers[0].interimResults, true);
  assert.ok(statuses.some((x) => x.s === "wake_scout_listening" && x.d.experimental === true));

  // Local phrase match on interim result with remainder passed, nothing sent to network.
  recognizers[0].onresult({
    results: [[{ transcript: "Hey Samwise, what is the weather" }]],
  });
  assert.strictEqual(wakes.length, 1, "wake phrase matched locally");
  assert.strictEqual(wakes[0].rem, "what is the weather");
  assert.strictEqual(wakes[0].meta.matched.toLowerCase().includes("samwise"), true);
  assert.strictEqual(wakes[0].meta.experimental, true);
  // Non-matching speech is ignored.
  recognizers[0].onresult({ results: [[{ transcript: "just talking about pocket things" }]] });
  assert.strictEqual(wakes.length, 1);

  // Stop releases the recognition (abort) and clears timers.
  scout.stop();
  assert.strictEqual(aborts, 1, "scout releases mic via abort");
  assert.strictEqual(scout.enabled, false);
  assert.strictEqual(scout.running, false);

  // Busy capture owner defers instead of starting a second mic consumer.
  let canStart = false;
  const scout2 = new enhance.WakeWordScout({
    optIn: true,
    SpeechRecognitionCtor: FakeSR,
    canStart: () => canStart,
    onStatus: (s) => statuses.push({ s }),
  });
  const before = starts;
  scout2.setEnabled(true);
  assert.strictEqual(starts, before, "deferred while another capture owner is active");
  assert.ok(statuses.some((x) => x.s === "wake_deferred"));
  scout2.setEnabled(false);

  // Unsupported browser is reported honestly.
  const scout3 = new enhance.WakeWordScout({ optIn: true, SpeechRecognitionCtor: null, onStatus: (s) => statuses.push({ s }) });
  // Force no browser ctor for this check.
  scout3._Ctor = null;
  scout3.optIn = true;
  assert.strictEqual(scout3.setEnabled(true), false);
  assert.ok(statuses.some((x) => x.s === "wake_unsupported"));

  // No opt-in turn-off implicitly stops.
  const scout4 = new enhance.WakeWordScout({ optIn: true, SpeechRecognitionCtor: FakeSR, cooldownMs: 0 });
  scout4.setEnabled(true);
  scout4.setOptIn(false);
  assert.strictEqual(scout4.enabled, false, "dropping opt-in stops the scout");
}

(async () => {
  await testPrefetch();
  await testMicRecovery();
  testEchoCalibration();
  await testStreamingScheduler();
  testWakeScout();
  console.log(JSON.stringify({
    ok: true,
    prefetch_bounded: true,
    mic_recovery: true,
    echo_calibration: true,
    stream_scheduler: true,
    wake_opt_in: true,
  }));
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
