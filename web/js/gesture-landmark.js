/*
 * Optional on-device hand-landmark gesture path for Pocket Companion 2.1.
 *
 * Uses the bundled MediaPipe Tasks Vision Hand Landmarker (Apache-2.0,
 * @mediapipe/tasks-vision 1.5.0) and the hand_landmarker.task model. Assets are
 * served locally from web/vendor/mediapipe; nothing is downloaded at runtime,
 * nothing is uploaded, and no frames are stored. The existing contour detector
 * in gesture-engine.js stays the default and remains selectable.
 *
 * This module is opt-in: call KPCGestureLandmark.load() only after the user
 * enables the landmark detector. It never opens the camera itself.
 */
(function (global) {
  "use strict";

  const STORAGE = Object.freeze({
    calibration: "kpc.gesture.calibration.v1",
    mapping: "kpc.gesture.mapping.v1",
    settings: "kpc.gesture.settings.v1",
  });
  const DETECTOR_MODES = Object.freeze(["contour", "landmark"]);
  const BUILTIN_ACTIONS = Object.freeze([
    "wave_back",
    "celebrate",
    "disappointed",
    "wink",
    "pause_speech",
    "snapshot_focus",
    "none",
  ]);
  const CUSTOM_GESTURE_RE = /^custom_[a-z0-9_]{1,24}$/;

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }
  function mean(arr) {
    return arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;
  }
  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // ---------------------------------------------------------------------------
  // Landmark feature vector (translation + scale invariant, z dropped)
  // ---------------------------------------------------------------------------
  function normalizePoints(raw) {
    if (!Array.isArray(raw) || raw.length < 21) return null;
    const pts = raw.slice(0, 21).map((p) => {
      if (Array.isArray(p)) return { x: Number(p[0]), y: Number(p[1]) };
      return { x: Number(p && p.x), y: Number(p && p.y) };
    });
    if (pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
    return pts;
  }

  function featureVector(raw) {
    const pts = normalizePoints(raw);
    if (!pts) return null;
    const wrist = pts[0];
    const middleMcp = pts[9];
    const indexMcp = pts[5];
    const pinkyMcp = pts[17];
    const scale = Math.max(0.02, dist(wrist, middleMcp), dist(indexMcp, pinkyMcp));
    const out = [];
    for (let i = 1; i < 21; i++) {
      out.push((pts[i].x - wrist.x) / scale);
      out.push((pts[i].y - wrist.y) / scale);
    }
    return out;
  }

  function l2(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      s += d * d;
    }
    return Math.sqrt(s);
  }

  function centroid(vectors) {
    const dim = vectors[0].length;
    const out = new Array(dim).fill(0);
    for (const v of vectors) {
      for (let i = 0; i < dim; i++) out[i] += v[i];
    }
    for (let i = 0; i < dim; i++) out[i] /= vectors.length;
    return out;
  }

  /** Build a calibration record from sample feature vectors. */
  function buildCalibration(gestureId, samples, opts = {}) {
    const vectors = (samples || []).map((s) => (Array.isArray(s) ? s : featureVector(s))).filter(Boolean);
    if (!vectors.length) throw new Error("calibration needs at least one valid landmark sample");
    const c = centroid(vectors);
    const dists = vectors.map((v) => l2(v, c));
    const m = mean(dists);
    const variance = mean(dists.map((d) => (d - m) * (d - m)));
    const sd = Math.sqrt(variance);
    const k = opts.sigma != null ? Number(opts.sigma) : 2.5;
    // Threshold covers observed spread with margin; bounded so one bad sample
    // cannot make a custom gesture match everything.
    const threshold = clamp(Math.max(m + k * sd, m * 1.6, 0.18), 0.18, 1.4);
    return {
      gesture: gestureId,
      samples: vectors.length,
      centroid: c.map((x) => Math.round(x * 10000) / 10000),
      threshold: Math.round(threshold * 10000) / 10000,
      mean_distance: Math.round(m * 10000) / 10000,
      updated_at: new Date().toISOString(),
    };
  }

  function classifyCustom(landmarks, calibrations, opts = {}) {
    const v = featureVector(landmarks);
    if (!v) return null;
    const margin = opts.margin != null ? Number(opts.margin) : 1.2;
    const scored = [];
    for (const rec of calibrations || []) {
      if (!rec || !Array.isArray(rec.centroid)) continue;
      let best = Infinity;
      for (const c of rec.centroids || [rec.centroid]) {
        const d = l2(v, c);
        if (d < best) best = d;
      }
      scored.push({ gesture: rec.gesture, distance: best, threshold: Number(rec.threshold) || 0.3 });
    }
    if (!scored.length) return null;
    scored.sort((a, b) => a.distance - b.distance);
    const top = scored[0];
    const second = scored[1];
    if (top.distance > top.threshold) return { gesture: null, matched: false, distance: top.distance, threshold: top.threshold, reason: "custom_out_of_range" };
    // A second calibrated gesture that is nearly as close makes it ambiguous.
    if (second && second.distance < top.threshold * margin && second.distance - top.distance < top.threshold * 0.25) {
      return { gesture: null, matched: false, distance: top.distance, threshold: top.threshold, reason: "custom_ambiguous" };
    }
    const confidence = clamp(1 - top.distance / (top.threshold * 2), 0.55, 0.99);
    return { gesture: top.gesture, matched: true, confidence, distance: top.distance, threshold: top.threshold, reason: "custom_confident" };
  }

  // ---------------------------------------------------------------------------
  // Persistent stores (localStorage by default; injectable for tests)
  // ---------------------------------------------------------------------------
  function readJson(storage, key, fallback) {
    try {
      if (!storage) return fallback;
      const raw = storage.getItem(key);
      if (!raw) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch {
      return fallback;
    }
  }
  function writeJson(storage, key, value) {
    try {
      if (storage) storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function defaultStorage() {
    try {
      return global.localStorage || null;
    } catch {
      return null;
    }
  }

  function createStore(storage) {
    const st = storage || defaultStorage();
    function getSettings() {
      const s = readJson(st, STORAGE.settings, {});
      return {
        detector: DETECTOR_MODES.includes(s.detector) ? s.detector : "contour",
        enabled: !!s.enabled,
        numHands: 1,
      };
    }
    function setSettings(patch) {
      const next = { ...getSettings(), ...(patch || {}) };
      if (!DETECTOR_MODES.includes(next.detector)) next.detector = "contour";
      next.enabled = !!next.enabled;
      writeJson(st, STORAGE.settings, next);
      return next;
    }
    function getCalibrations() {
      const list = readJson(st, STORAGE.calibration, []);
      return Array.isArray(list) ? list.filter((c) => c && CUSTOM_GESTURE_RE.test(c.gesture)) : [];
    }
    function saveCalibration(rec) {
      if (!rec || !CUSTOM_GESTURE_RE.test(rec.gesture)) throw new Error("invalid custom gesture id");
      const list = getCalibrations().filter((c) => c.gesture !== rec.gesture);
      list.push(rec);
      writeJson(st, STORAGE.calibration, list);
      return rec;
    }
    function removeCalibration(gestureId) {
      const list = getCalibrations().filter((c) => c.gesture !== gestureId);
      writeJson(st, STORAGE.calibration, list);
      const map = getMapping();
      if (map[gestureId] != null) {
        delete map[gestureId];
        writeJson(st, STORAGE.mapping, map);
      }
      return list;
    }
    function getMapping() {
      const m = readJson(st, STORAGE.mapping, {});
      return m && typeof m === "object" && !Array.isArray(m) ? m : {};
    }
    function setMapping(gestureId, actionId, opts = {}) {
      if (!/^[a-z0-9_]{2,32}$/.test(String(gestureId || ""))) throw new Error("invalid gesture id");
      if (!BUILTIN_ACTIONS.includes(actionId)) throw new Error("action not allowed: " + actionId);
      const previous = getMapping();
      const next = { ...previous, [gestureId]: actionId };
      if (opts.label) next[gestureId + "__label"] = String(opts.label).slice(0, 40);
      writeJson(st, STORAGE.mapping, next);
      return { gesture: gestureId, action: actionId, label: opts.label || previous[gestureId + "__label"] || "" };
    }
    function clearMapping(gestureId) {
      const next = getMapping();
      delete next[gestureId];
      delete next[gestureId + "__label"];
      writeJson(st, STORAGE.mapping, next);
      return next;
    }
    function resolveAction(gestureId, defaults) {
      const map = getMapping();
      if (Object.prototype.hasOwnProperty.call(map, gestureId) && BUILTIN_ACTIONS.includes(map[gestureId])) return map[gestureId];
      return (defaults || {})[gestureId] || "none";
    }
    return {
      storage: st,
      getSettings,
      setSettings,
      getCalibrations,
      saveCalibration,
      removeCalibration,
      getMapping,
      setMapping,
      clearMapping,
      resolveAction,
    };
  }

  // ---------------------------------------------------------------------------
  // Calibration session
  // ---------------------------------------------------------------------------
  function createCalibrationSession(store) {
    let active = null;
    return {
      start(gestureId, opts = {}) {
        const id = String(gestureId || "");
        const slug = id.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 16);
        const custom = id.startsWith("custom_") ? id : "custom_" + slug;
        if (!CUSTOM_GESTURE_RE.test(custom)) throw new Error("invalid gesture id");
        active = {
          gesture: custom,
          target: clamp(Number(opts.samples) || 5, 2, 20),
          samples: [],
          started_at: Date.now(),
        };
        return { gesture: active.gesture, target: active.target, collected: 0 };
      },
      status() {
        if (!active) return null;
        return { gesture: active.gesture, target: active.target, collected: active.samples.length };
      },
      addSample(landmarks) {
        if (!active) throw new Error("calibration not started");
        const v = featureVector(landmarks);
        if (!v) throw new Error("invalid landmarks");
        if (active.samples.length < active.target) active.samples.push(v);
        return {
          gesture: active.gesture,
          collected: active.samples.length,
          target: active.target,
          complete: active.samples.length >= active.target,
        };
      },
      finish(opts = {}) {
        if (!active) throw new Error("calibration not started");
        if (active.samples.length < 2) throw new Error("need at least 2 samples");
        const rec = buildCalibration(active.gesture, active.samples, opts);
        store.saveCalibration(rec);
        const session = { ...active };
        active = null;
        return rec;
      },
      cancel() {
        active = null;
      },
    };
  }

  // ---------------------------------------------------------------------------
  // MediaPipe Hand Landmarker loader (explicit opt-in, local assets only)
  // ---------------------------------------------------------------------------
  let scriptBase = null;
  try {
    if (typeof document !== "undefined" && document.currentScript && document.currentScript.src) {
      scriptBase = new URL(".", document.currentScript.src).href;
    }
  } catch {
    scriptBase = null;
  }

  function assetUrls(base) {
    const root = new URL("../vendor/mediapipe/", base || (typeof location !== "undefined" ? location.href : "http://invalid/")).href;
    return {
      bundle: root + "vision_bundle.mjs",
      model: root + "hand_landmarker.task",
      wasm: root + "wasm",
    };
  }

  let _activeStore = null;
  function setActiveStore(store) {
    _activeStore = store || null;
    return _activeStore;
  }
  function getActiveStore() {
    return _activeStore || createStore();
  }

  const state = {
    landmarker: null,
    loadInfo: null,
    loading: null,
    lastError: null,
    inferenceCount: 0,
  };

  async function load(opts = {}) {
    if (state.landmarker && !opts.force) return { ...state.loadInfo, reused: true };
    if (state.loading && !opts.force) return state.loading;
    const base = opts.base || scriptBase;
    const urls = assetUrls(base);
    const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    state.loading = (async () => {
      try {
        const lib = await import(/* webpackIgnore: true */ urls.bundle);
        const fileset = await lib.FilesetResolver.forVisionTasks(opts.wasmDir || urls.wasm);
        const landmarker = await lib.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: opts.modelPath || urls.model,
            delegate: opts.delegate || "CPU",
          },
          runningMode: "IMAGE",
          numHands: Math.max(1, Number(opts.numHands) || 1),
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        const t1 = (typeof performance !== "undefined" ? performance.now() : Date.now());
        state.landmarker = landmarker;
        state.lastError = null;
        state.loadInfo = {
          ok: true,
          library: "@mediapipe/tasks-vision",
          version: "1.5.0",
          delegate: opts.delegate || "CPU",
          model: "hand_landmarker.task (float16, v1)",
          load_ms: Math.round(t1 - t0),
          reused: false,
          network_used: false,
        };
        return state.loadInfo;
      } catch (e) {
        state.lastError = String((e && e.message) || e);
        throw e;
      } finally {
        state.loading = null;
      }
    })();
    return state.loading;
  }

  /**
   * Run one frame through the loaded Hand Landmarker. The input may be an
   * HTMLImageElement, HTMLVideoElement frame, HTMLCanvasElement or ImageBitmap.
   * Returns normalized landmarks and a ready-to-use gesture reading.
   */
  function detect(input, opts = {}) {
    if (!state.landmarker) throw new Error("landmark model is not loaded (call load() after opt-in)");
    if (!opts.store && !opts.storage && _activeStore) opts = { ...opts, store: _activeStore };
    const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const res = state.landmarker.detect(input);
    const t1 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    state.inferenceCount++;
    const hands = (res && Array.isArray(res.landmarks) && res.landmarks.length) ? res.landmarks : [];
    if (!hands.length) {
      return { hand: false, landmarks: [], gesture: null, confidence: 0, reason: "no_hand", infer_ms: +(t1 - t0).toFixed(2) };
    }
    const landmarks = hands[0].map((p) => ({ x: p.x, y: p.y, z: p.z }));
    const handed = (res.handednesses && res.handednesses[0] && res.handednesses[0][0]) || {};
    const reading = classify(landmarks, opts);
    return {
      hand: true,
      landmarks,
      handedness: handed.categoryName || null,
      score: handed.score != null ? handed.score : null,
      ...reading,
      infer_ms: +(t1 - t0).toFixed(2),
    };
  }

  function close() {
    try {
      if (state.landmarker && typeof state.landmarker.close === "function") state.landmarker.close();
    } catch {}
    state.landmarker = null;
    state.loadInfo = null;
  }

  // ---------------------------------------------------------------------------
  // Classification (custom calibrated gestures first, then built-in classifier)
  // ---------------------------------------------------------------------------
  function classify(landmarks, opts = {}) {
    const store = opts.store || _activeStore || createStore(opts.storage);
    const custom = classifyCustom(landmarks, store.getCalibrations(), opts);
    if (custom && custom.matched) {
      return {
        gesture: custom.gesture,
        confidence: custom.confidence,
        reason: "custom_confident",
        source: "landmark_custom",
        custom: true,
        distance: custom.distance,
        threshold: custom.threshold,
        hand: true,
      };
    }
    const base = (opts.engine || global.KPCGestures);
    if (!base || typeof base.classifyLandmarks !== "function") {
      return { gesture: null, confidence: 0, reason: "no_engine", source: "landmarks", hand: true };
    }
    const r = base.classifyLandmarks(landmarks, { minConfidence: opts.minConfidence });
    // Optional mapping: a calibrated custom gesture that was close enough but
    // rejected as ambiguous must not fire a built-in gesture by accident.
    if (custom && custom.reason === "custom_ambiguous" && custom.distance <= custom.threshold * 1.6) {
      return { ...r, gesture: null, confidence: Math.min(r.confidence || 0, 0.4), reason: "custom_ambiguous", source: "landmark_custom" };
    }
    return { ...r, source: "landmark_mediapipe", hand: true };
  }

  /** Convert a landmark result into the reading shape GestureController expects. */
  function toReading(result) {
    if (!result) return { gesture: null, confidence: 0, reason: "no_hand", hand: false, center: { x: 0.5, y: 0.5 } };
    const pts = result.landmarks && result.landmarks.length >= 21 ? result.landmarks : null;
    let center = { x: 0.5, y: 0.5 };
    if (pts) {
      const xs = [5, 9, 13, 17].map((i) => pts[i].x);
      const ys = [0, 5, 9, 13, 17].map((i) => pts[i].y);
      center = { x: clamp(mean(xs), 0, 1), y: clamp(mean(ys), 0, 1) };
    }
    return {
      gesture: result.gesture || null,
      confidence: Number(result.confidence) || 0,
      reason: result.reason || (result.hand ? "no_gesture" : "no_hand"),
      source: result.gesture ? result.source || "landmark_mediapipe" : "landmarks",
      hand: !!result.hand,
      center,
    };
  }

  function status() {
    return {
      loaded: !!state.landmarker,
      load_info: state.loadInfo,
      last_error: state.lastError,
      inferences: state.inferenceCount,
      default_detector: "contour",
      detector_modes: DETECTOR_MODES.slice(),
    };
  }

  const api = {
    STORAGE,
    DETECTOR_MODES,
    setActiveStore,
    getActiveStore,
    BUILTIN_ACTIONS,
    assetUrls,
    featureVector,
    buildCalibration,
    classifyCustom,
    createStore,
    createCalibrationSession,
    load,
    detect,
    close,
    classify,
    toReading,
    status,
  };
  global.KPCGestureLandmark = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
