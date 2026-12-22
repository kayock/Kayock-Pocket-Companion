#!/usr/bin/env node
/* Synthetic voice/audio benchmark for Pocket Companion 2.1.
 *
 * NOT a hardware latency measurement. It uses mocked fetch/decode/playback
 * timings in Node to compare the v2.0.1 serial TTS path against the bounded
 * lookahead prefetch path, and to time echo calibration / mic recovery logic.
 * Run: node scripts/benchmark_voice_2_1.mjs
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const enhance = require(path.join(ROOT, "web/js/voice-enhance.js"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TTS_NET_MS = 90;      // synthetic fetch+decode latency per sentence
const SENTENCE_PLAY_MS = 120; // synthetic compressed playback per sentence
const SENTENCES = [
  "The lantern is in the blue toolbox.",
  "The spare battery pack is in the garage shelf.",
  "Your next timer finishes in five minutes.",
  "I saved that note for you.",
];

function loadVoice(fetchLatencyMs) {
  let fetches = 0;
  let sourcesStarted = 0;
  const startedAt = [];
  let t0 = 0;
  class FakeAnalyser {
    constructor() { this.frequencyBinCount = 128; }
    connect() {}
    getByteTimeDomainData(a) { a.fill(128); }
  }
  class FakeGain { constructor() { this.gain = { value: 1 }; } connect() {} disconnect() {} }
  class FakeSource {
    constructor() { this.onended = null; this._stopped = false; }
    connect() {} disconnect() {}
    start() {
      sourcesStarted++;
      startedAt.push(Date.now() - t0);
      this._timer = setTimeout(() => { if (!this._stopped && this.onended) this.onended(); }, SENTENCE_PLAY_MS);
    }
    stop() { this._stopped = true; clearTimeout(this._timer); }
  }
  class FakeCtx {
    constructor() { this.state = "running"; this.destination = {}; }
    createBufferSource() { return new FakeSource(); }
    createGain() { return new FakeGain(); }
    createAnalyser() { return new FakeAnalyser(); }
    async decodeAudioData() { return { duration: SENTENCE_PLAY_MS / 1000 }; }
    async resume() {}
    async close() {}
  }
  const storage = new Map();
  const sandbox = {
    window: null, setTimeout, clearTimeout, Date, Math, JSON, Uint8Array, Float32Array, Promise,
    AbortController, console,
    performance: { now: () => Date.now() },
    navigator: { userAgent: "node", platform: "Linux", maxTouchPoints: 0 },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    speechSynthesis: { cancel() {}, speak() {} },
    SpeechSynthesisUtterance: class {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    AudioContext: FakeCtx,
    webkitAudioContext: FakeCtx,
  };
  sandbox.window = sandbox;
  sandbox.fetch = async (url, opts) => {
    if (url === "/api/speak") {
      fetches++;
      const body = opts && opts.body ? JSON.parse(opts.body) : null;
      // The response body is unique per request; mark text in bytes for debug.
      await sleep(fetchLatencyMs);
      const enc = new TextEncoder().encode(body && body.text ? body.text : "");
      return { ok: true, status: 200, arrayBuffer: async () => enc.buffer };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web/js/voice.js"), "utf8"), sandbox);
  return { KPCVoice: sandbox.KPCVoice, stats: () => ({ fetches, sourcesStarted, startedAt }), begin: () => { t0 = Date.now(); } };
}

async function runPath(label, lookahead) {
  const m = loadVoice(TTS_NET_MS);
  const q = new m.KPCVoice.SpeechQueue({
    headers: () => ({}), voice: "onyx", speed: 1, volume: 1,
    onState: () => {}, onLevel: () => {}, onSubtitle: () => {}, onEchoMute: () => {}, onTiming: () => {},
  });
  q._prefetchLimit = lookahead;
  m.begin();
  const start = Date.now();
  q.beginReply();
  q.enqueue(SENTENCES.join(" "), { reply: true });
  while (q.isSpeaking || q.queue.length) await sleep(4);
  const totalMs = Date.now() - start;
  const s = m.stats();
  const firstAudibleMs = s.startedAt[0] ?? null;
  const sentenceStarts = s.startedAt;
  const gaps = sentenceStarts.slice(1).map((ms, i) => ms - sentenceStarts[i] - SENTENCE_PLAY_MS);
  const p = q.getPrefetchStats();
  return {
    label,
    lookahead,
    sentences: SENTENCES.length,
    total_ms: totalMs,
    first_audible_ms: firstAudibleMs,
    inter_sentence_gap_ms: gaps,
    max_gap_ms: gaps.length ? Math.max(...gaps) : 0,
    tts_requests: s.fetches,
    prefetch_hits: p.hits,
    prefetch_misses: p.misses,
    buffered_bytes_max_bound: p.bounded_bytes,
  };
}

function benchCalibration() {
  const storage = new Map();
  const ls = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
  const cal = new enhance.EchoCalibration({ storage: ls, deviceId: "bench-mic" });
  const samples = Array.from({ length: 300 }, (_, i) => 0.004 + (i % 7) * 0.0015);
  const runs = 50;
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) cal.calibrate(samples);
  const ms = (performance.now() - t0) / runs;
  return { avg_calibration_ms_synthetic: Number(ms.toFixed(3)), samples: samples.length, last: cal.load() };
}

function benchScheduler() {
  const s = new enhance.StreamSttScheduler({ minIntervalMs: 10 });
  let runs = 0;
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) {
    s.schedule(async () => { runs++; await sleep(1); });
  }
  return { scheduled_calls: 100, accepted_immediately: runs, note: "bounded: one in flight + one pending, extras dropped" };
}

const baseline = await runPath("v2.0.1 serial TTS (no prefetch)", 0);
const prefetch = await runPath("2.1 bounded lookahead=1", 1);
const result = {
  note: "SYNTHETIC Node benchmark with mocked network/playback; not real device audio latency.",
  synthetic: {
    tts_network_ms_per_request: TTS_NET_MS,
    playback_ms_per_sentence: SENTENCE_PLAY_MS,
    sentences: SENTENCES.length,
  },
  tts_serial: baseline,
  tts_prefetch: prefetch,
  delta: {
    max_inter_sentence_gap_ms_saved: Number((baseline.max_gap_ms - prefetch.max_gap_ms).toFixed(1)),
    total_ms_saved: baseline.total_ms - prefetch.total_ms,
    extra_tts_requests: prefetch.tts_requests - baseline.tts_requests,
  },
  echo_calibration: benchCalibration(),
  stream_scheduler: benchScheduler(),
  limits: [
    "Real iPhone/Windows/Android audio latency, echo and wake accuracy were not measured here.",
    "WakeWordScout relies on browser SpeechRecognition and is experimental and opt-in only.",
    "Calibration thresholds keep safe lower bounds so Stop barge-in stays sensitive.",
  ],
};
console.log(JSON.stringify(result, null, 2));
