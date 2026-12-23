/**
 * Pocket Companion 2.3 — Smart Awareness core (pure logic, no DOM, no camera).
 *
 * - Local lightweight pixel features (privacy-safe numeric signatures only;
 *   pixels are never stored or uploaded by this module).
 * - Temporal evidence, confidence thresholds, scene changes, low light,
 *   cooldowns, priority, manual overrides, quiet hours / focus / sleep /
 *   conversation / manual-mode gating.
 * - Conservative room matching from confirmed visual examples (numeric
 *   features + tags only, never raw frames).
 * - No person identification, no face recognition, no cloud, no Station
 *   inference.
 */
(function (global) {
  "use strict";

  const VERSION = "2.3.0-rc2";

  const SCENES = {
    food: {
      label: "Food",
      prop: "burger",
      reaction: "munch",
      emotion: "happiness",
      sound: "eat",
      priority: 6,
      minConfidence: 0.72,
      cooldownMs: 45000,
      lines: ["That looks tasty!", "A good bite right there.", "Mmm. Enjoy your meal."],
    },
    drink: {
      label: "Drink",
      prop: "sip",
      reaction: "sip",
      emotion: "happiness",
      sound: "sip",
      priority: 6,
      minConfidence: 0.72,
      cooldownMs: 40000,
      lines: ["A refreshing sip.", "Stay hydrated.", "Cheers with that drink."],
    },
    toast: {
      label: "Raised glass",
      prop: "cheers",
      reaction: "cheers",
      emotion: "excitement",
      sound: "cheers",
      priority: 8,
      minConfidence: 0.78,
      cooldownMs: 65000,
      lines: ["Cheers!", "Clink!", "To good company."],
    },
    popcorn: {
      label: "Popcorn",
      prop: "popcorn",
      reaction: "munch",
      emotion: "excitement",
      sound: "eat",
      priority: 7,
      minConfidence: 0.76,
      cooldownMs: 60000,
      lines: ["Popcorn night!", "Pass the bowl!", "Extra crunchy."],
    },
    workspace: {
      label: "Workspace",
      prop: "focus",
      reaction: "ok_focus",
      emotion: "thinking",
      sound: "focus",
      priority: 3,
      minConfidence: 0.74,
      cooldownMs: 120000,
      lines: ["Looks like focus time. You've got this.", "One step at a time."],
    },
    book: {
      label: "Book",
      prop: "read",
      reaction: "listening",
      emotion: "curiosity",
      sound: "curious",
      priority: 4,
      minConfidence: 0.74,
      cooldownMs: 90000,
      lines: ["Ooh, what are you reading?", "A good story?"],
    },
    instrument: {
      label: "Instrument / music",
      prop: "notes",
      reaction: "appreciate",
      emotion: "happiness",
      sound: "appreciate",
      priority: 5,
      minConfidence: 0.76,
      cooldownMs: 60000,
      lines: ["I hear music in the air.", "Nice groove!"],
    },
    pet: {
      label: "Pet",
      prop: "pet",
      reaction: "appreciate",
      emotion: "happiness",
      sound: "appreciate",
      priority: 5,
      minConfidence: 0.76,
      cooldownMs: 60000,
      lines: ["Hello, furry friend!", "Aww, look at that paw."],
    },
    celebration: {
      label: "Celebration",
      prop: "celebrate",
      reaction: "celebrate",
      emotion: "excitement",
      sound: "excited",
      priority: 10,
      minConfidence: 0.8,
      cooldownMs: 100000,
      lines: ["Celebrate!", "Woo! What's the occasion?", "Confetti time!"],
    },
    low_light: {
      label: "Dim room",
      prop: "yawn",
      reaction: "sleepy",
      emotion: "boredom",
      sound: "sleepy",
      priority: 2,
      minConfidence: 0.0,
      cooldownMs: 180000,
      lines: ["Getting cozy and dim in here.", "A little yawn..."],
    },
  };

  const SCENE_ALIASES = {
    food: "food", eating: "food", meal: "food", hamburger: "food", burger: "food", snack: "food", fruit: "food", cooking: "food",
    drink: "drink", drinking: "drink", beverage: "drink", coffee: "drink", tea: "drink", water: "drink", cup: "drink",
    toast: "toast", raised_glass: "toast", "raised glass": "toast", glass: "toast", cheers: "toast", wine: "toast",
    popcorn: "popcorn", "popcorn bowl": "popcorn",
    workspace: "workspace", desk: "workspace", computer: "workspace", laptop: "workspace", office: "workspace", working: "workspace", study: "workspace",
    book: "book", reading: "book", notebook: "book", magazine: "book",
    instrument: "instrument", music: "instrument", guitar: "instrument", piano: "instrument", violin: "instrument", ukulele: "instrument",
    pet: "pet", cat: "pet", dog: "pet", animal: "pet", puppy: "pet", kitten: "pet",
    celebration: "celebration", party: "celebration", birthday: "celebration", cake: "celebration", "birthday cake": "celebration", festive: "celebration",
    unknown: "unknown", unsure: "unknown", none: "unknown", "": "unknown",
  };

  const DEFAULT_CONFIG = {
    minSamples: 2,
    minStableMs: 1200,
    evidenceWindowMs: 18000,
    staleMs: 14000,
    globalGapMs: 6000,
    forgetObjectMs: 45000,
    sceneGoneMs: 14000,
    roomMinSamples: 2,
    roomMinSimilarity: 0.84,
    roomLowLightSimilarity: 0.9,
    lowLightThreshold: 0.16,
    lowLightConfidencePenalty: 0.65,
    overrideDefaultMs: 30 * 60 * 1000,
    suppressDefaultMs: 10 * 60 * 1000,
    lowLightMinSamples: 2,
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function toNum(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  // ---------- local pixel features (no semantic claims, no pixels kept) ----------
  function extractFeaturesFromPixels(rgba, width, height) {
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    const data = rgba || [];
    const gridX = 4;
    const gridY = 3;
    const cells = new Array(gridX * gridY).fill(0);
    const counts = new Array(gridX * gridY).fill(0);
    let sumLuma = 0;
    let sumSat = 0;
    let warm = 0;
    let cool = 0;
    let n = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = (data[i] || 0) / 255;
        const g = (data[i + 1] || 0) / 255;
        const b = (data[i + 2] || 0) / 255;
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max <= 0 ? 0 : (max - min) / max;
        sumLuma += luma;
        sumSat += sat;
        if (r > b * 1.08 && r >= g * 0.9 && luma > 0.12) warm += 1;
        if (b > r * 1.08 && luma > 0.12) cool += 1;
        const gx = Math.min(gridX - 1, Math.floor((x / w) * gridX));
        const gy = Math.min(gridY - 1, Math.floor((y / h) * gridY));
        const gi = gy * gridX + gx;
        cells[gi] += luma;
        counts[gi] += 1;
        n += 1;
      }
    }
    const safeN = Math.max(1, n);
    const luma = sumLuma / safeN;
    const saturation = sumSat / safeN;
    const grid = cells.map((v, i) => (counts[i] ? v / counts[i] : 0));
    // Fix vector length with luma + saturation + warm ratio + cool ratio + 12 grid cells = 16
    const features = [luma, saturation, warm / safeN, cool / safeN].concat(grid).map((v) => Math.round(clamp(v, 0, 1) * 1000) / 1000);
    const lowLight = luma < DEFAULT_CONFIG.lowLightThreshold;
    return {
      features,
      luma: Math.round(luma * 1000) / 1000,
      saturation: Math.round(saturation * 1000) / 1000,
      warmRatio: Math.round((warm / safeN) * 1000) / 1000,
      coolRatio: Math.round((cool / safeN) * 1000) / 1000,
      lowLight,
      featureLength: features.length,
    };
  }

  function lumaFromPixels(rgba, step) {
    const arr = rgba || [];
    const stride = Math.max(4, (step || 1) * 4);
    let s = 0;
    let c = 0;
    for (let i = 0; i + 2 < arr.length; i += stride) {
      s += (0.2126 * arr[i] + 0.7152 * arr[i + 1] + 0.0722 * arr[i + 2]) / 255;
      c += 1;
    }
    return c ? s / c : 0;
  }

  function frameMotion(prevLuma, curLuma, samples) {
    if (!prevLuma || !curLuma || prevLuma.length !== curLuma.length) return 0;
    const n = Math.min(prevLuma.length, curLuma.length, samples || prevLuma.length);
    if (!n) return 0;
    let d = 0;
    for (let i = 0; i < n; i++) d += Math.abs(prevLuma[i] - curLuma[i]);
    return clamp(d / n, 0, 1);
  }

  // ---------- observation normalization ----------
  function normalizeSceneName(raw) {
    if (raw == null) return "unknown";
    const key = String(raw).toLowerCase().trim().replace(/[-_]+/g, "_");
    if (SCENE_ALIASES[key]) return SCENE_ALIASES[key];
    const key2 = key.replace(/_/g, " ");
    if (SCENE_ALIASES[key2]) return SCENE_ALIASES[key2];
    // substring fallback only for explicit clear words
    for (const [alias, scene] of Object.entries(SCENE_ALIASES)) {
      if (!alias || alias === "none" || alias === "unknown") continue;
      if (key.includes(alias)) return scene;
    }
    return "unknown";
  }

  function normalizeObservation(raw, local, cfgIn) {
    const cfg = cfgIn || DEFAULT_CONFIG;
    const r = raw && typeof raw === "object" ? raw : {};
    const lo = local || {};
    // Discard any identity-shaped fields. Room/activity only; never people.
    const scene = normalizeSceneName(r.scene != null ? r.scene : r.activity);
    let confidence = clamp(toNum(r.confidence, 0), 0, 1);
    const evidence = String(r.evidence || r.detail || "").slice(0, 160);
    let lowLight = !!(lo.lowLight || r.low_light);
    let blurry = !!r.blurry;
    let uncertain = !!r.uncertain || scene === "unknown";
    if (scene === "unknown") confidence = Math.min(confidence, 0.25);
    // Low light and noisy backgrounds reduce effective confidence. Local cues
    // cannot invent a semantic scene.
    if (lowLight) confidence *= cfg.lowLightConfidencePenalty;
    if (lo.noisy) confidence *= 0.9;
    if (r.blurry) confidence *= 0.72;
    if (r.uncertain) confidence *= 0.8;
    confidence = Math.round(clamp(confidence, 0, 1) * 1000) / 1000;
    const min = scene !== "unknown" && SCENES[scene] ? SCENES[scene].minConfidence : 1;
    return {
      scene,
      confidence,
      rawConfidence: Math.round(clamp(toNum(r.confidence, 0), 0, 1) * 1000) / 1000,
      evidence,
      lowLight,
      blurry,
      uncertain,
      qualifies: scene !== "unknown" && confidence >= min,
      minConfidence: min,
      model: String(r.model || "").slice(0, 80),
      worker: String(r.worker || "").slice(0, 80),
      source: r.source || "lan_vision_worker",
      frameRetained: false,
      at: toNum(r.at, 0) || 0,
    };
  }

  // ---------- room matching (numeric features + confirmed examples only) ----------
  function featureSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const av = toNum(a[i], 0);
      const bv = toNum(b[i], 0);
      if (Math.abs(av - bv) > 1.5) return 0;
      const d = av - bv;
      sum += d * d;
    }
    const rms = Math.sqrt(sum / a.length);
    // Features live mostly in 0..1 (normalized pixels); allow moderate drift.
    return clamp(1 - rms * 1.6, 0, 1);
  }

  function cosineLike(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
      const x = toNum(a[i], 0);
      const y = toNum(b[i], 0);
      dot += x * y;
      na += x * x;
      nb += y * y;
    }
    if (na <= 0 || nb <= 0) return 0;
    return clamp(dot / Math.sqrt(na * nb), 0, 1);
  }

  function matchRoom(rooms, features, scene, local, cfgIn) {
    const cfg = cfgIn || DEFAULT_CONFIG;
    const list = Array.isArray(rooms) ? rooms : [];
    if (!list.length) return { room: null, score: 0, reason: "no_rooms" };
    if (!Array.isArray(features) || features.length < 4) return { room: null, score: 0, reason: "no_features" };
    const lo = local || {};
    const threshold = lo.lowLight ? cfg.roomLowLightSimilarity : cfg.roomMinSimilarity;
    const sc = scene || "unknown";
    let best = null;
    let bestScore = 0;
    let sawFew = false;
    let sawSceneMismatch = false;
    let bestReason = "low_similarity";
    for (const r of list) {
      if (!r || !Array.isArray(r.features) || r.features.length !== features.length) continue;
      const count = Number(r.examples_count != null ? r.examples_count : r.sample_count != null ? r.sample_count : r.examples || 0);
      if (count < cfg.roomMinSamples) {
        sawFew = true;
        continue;
      }
      const sceneTags = Array.isArray(r.scene_tags) ? r.scene_tags : [];
      const sceneOk = !sceneTags.length || sc === "unknown" || sceneTags.includes(sc);
      if (!sceneOk) {
        // Confirmed examples for this room were tagged to a different scene;
        // never assume the room without scene support.
        sawSceneMismatch = true;
        continue;
      }
      const simRms = featureSimilarity(r.features, features);
      const simCos = cosineLike(r.features, features);
      const sim = (simRms + simCos) / 2;
      if (sim > bestScore) bestScore = sim;
      if (sim >= threshold && (!best || sim > best.score)) {
        best = { room: r, score: Math.round(sim * 1000) / 1000, reason: "matched" };
      }
    }
    if (best && best.score >= threshold) {
      return { room: best.room, score: best.score, reason: "matched", threshold };
    }
    if (sawFew && !best) bestReason = "too_few_examples";
    else if (sawSceneMismatch && bestScore < threshold) bestReason = "scene_mismatch";
    return { room: null, score: Math.round(bestScore * 1000) / 1000, reason: bestReason, threshold };
  }

  // ---------- behavior engine ----------
  class BehaviorEngine {
    constructor(options) {
      const o = options || {};
      this.cfg = Object.assign({}, DEFAULT_CONFIG, o.config || {});
      this.now = typeof o.now === "function" ? o.now : () => Date.now();
      this.reset();
    }

    reset() {
      this.candidates = new Map();
      this.cooldowns = new Map();
      this.lastTriggerAt = 0;
      this.lastTrigger = null;
      this.recent = [];
      this.override = null; // {activity: "none"|scene, until}
      this.suppressUntil = 0;
      this.room = null;
      this.roomMatch = null;
      this.lastDecision = null;
      this.goneAt = new Map(); // scene -> first absent timestamp (object forget)
      this.lastGoneDuration = new Map(); // scene -> measured absence before returning
      this.lastScene = null;
      this.events = [];
      this._candidateConsumed = false;
    }

    _log(event, extra) {
      const entry = Object.assign({ type: event, at: this.now() }, extra || {});
      this.events.push(entry);
      if (this.events.length > 80) this.events.shift();
      return entry;
    }

    setOverride(input, nowIn) {
      const now = nowIn != null ? nowIn : this.now();
      if (!input || !input.activity || input.activity === "auto") {
        this.override = null;
        this._log("override_cleared");
        return null;
      }
      const activity = input.activity === "none" ? "none" : normalizeSceneName(input.activity);
      const until = input.until != null ? input.until : now + (input.ttlMs != null ? input.ttlMs : this.cfg.overrideDefaultMs);
      this.override = { activity, until, at: now };
      // A manual override resets pending evidence; do not fire immediately.
      this.candidates.clear();
      this._log("override_set", { activity });
      return this.override;
    }

    clearOverride() {
      this.override = null;
    }

    suppress(ms, nowIn) {
      const now = nowIn != null ? nowIn : this.now();
      this.suppressUntil = now + (ms != null ? ms : this.cfg.suppressDefaultMs);
      this.candidates.clear();
      this._log("suppressed_temporarily", { until: this.suppressUntil });
      return this.suppressUntil;
    }

    forgetRoom() {
      this.room = null;
      this.roomMatch = null;
    }

    setRoom(room, match) {
      this.room = room || null;
      this.roomMatch = match || null;
    }

    noteAbsence(scene, now) {
      if (scene && !this.goneAt.has(scene)) this.goneAt.set(scene, now);
    }

    _markPresent(scene, now) {
      if (this.goneAt.has(scene)) {
        this.lastGoneDuration.set(scene, Math.max(0, now - this.goneAt.get(scene)));
        this.goneAt.delete(scene);
      }
    }

    _expireOverrides(now) {
      if (this.override && now >= this.override.until) {
        this._log("override_expired", { activity: this.override.activity });
        this.override = null;
      }
    }

    _prune(now) {
      for (const [scene, c] of this.candidates) {
        if (now - c.lastAt > this.cfg.staleMs) this.candidates.delete(scene);
      }
    }

    /**
     * Feed one observation (raw or normalized) + local cues.
     * Returns candidate info; never triggers a behavior by itself.
     */
    observe(observation, local, meta) {
      const now = meta && meta.now != null ? meta.now : this.now();
      const lo = local || {};
      const obs = observation && observation.scene && typeof observation.qualifies === "boolean"
        ? observation
        : normalizeObservation(observation, lo, this.cfg);
      const effConf = obs.qualifies ? obs.confidence : 0;
      this._prune(now);
      if (obs.scene === "unknown" || !obs.qualifies) {
        if (this.lastScene) this.noteAbsence(this.lastScene, now);
        // confidence failure: decay semantic candidates instead of guessing.
        // The local-only low_light cue is tracked separately by observeLocal.
        for (const [scene, c] of this.candidates) {
          if (scene === "low_light") continue;
          c.score *= 0.5;
          c.count = Math.max(0, c.count - 1);
          if (c.count <= 0 || now - c.firstAt > this.cfg.evidenceWindowMs) this.candidates.delete(scene);
        }
        this._log("observation_rejected", { scene: obs.scene, confidence: obs.confidence, lowLight: obs.lowLight });
        return { scene: obs.scene, stable: false, candidate: null, observation: obs, reason: "low_confidence" };
      }
      // Scene changed: forget absence marker for the new scene and clear old
      // evidence so two different scenes never combine.
      for (const [scene, c] of this.candidates) {
        if (scene !== obs.scene) {
          this.noteAbsence(scene, now);
          this.candidates.delete(scene);
        }
      }
      if (this.lastScene && this.lastScene !== obs.scene) this.noteAbsence(this.lastScene, now);
      this._markPresent(obs.scene, now);
      const metaScene = SCENES[obs.scene];
      let c = this.candidates.get(obs.scene);
      const evidence = Math.max(0.05, obs.confidence - metaScene.minConfidence + 0.2);
      if (!c || now - c.lastAt > this.cfg.evidenceWindowMs) {
        c = { scene: obs.scene, count: 1, score: evidence, firstAt: now, lastAt: now, confidences: [obs.confidence] };
        this.candidates.set(obs.scene, c);
      } else {
        c.count += 1;
        c.score += evidence;
        c.lastAt = now;
        c.confidences.push(obs.confidence);
        if (c.confidences.length > 12) c.confidences.shift();
      }
      const avgConf = c.confidences.reduce((a, b) => a + b, 0) / c.confidences.length;
      const stable = c.count >= this.cfg.minSamples && avgConf >= metaScene.minConfidence && now - c.firstAt >= this.cfg.minStableMs;
      this.lastScene = obs.scene;
      this._candidateConsumed = false;
      this._log("observation_accepted", { scene: obs.scene, confidence: obs.confidence, count: c.count, stable });
      return { scene: obs.scene, stable, candidate: { ...c, avgConfidence: Math.round(avgConf * 1000) / 1000 }, observation: obs, reason: stable ? "stable" : "accumulating" };
    }

    /** Local-only sustained low light candidate. Never invents a semantic scene. */
    observeLocal(local, meta) {
      const now = meta && meta.now != null ? meta.now : this.now();
      const lo = local || {};
      if (lo.lowLight) {
        if (this.lastScene && this.lastScene !== "low_light") this.noteAbsence(this.lastScene, now);
        this._markPresent("low_light", now);
        // If there is no active semantic candidate, the dim room itself is the
        // current local context. Never invent a semantic scene from it.
        if (!this.lastScene || this.lastScene === "low_light" || !this.candidates.has(this.lastScene)) {
          this.lastScene = "low_light";
        }
        let c = this.candidates.get("low_light");
        if (!c || now - c.lastAt > this.cfg.evidenceWindowMs) {
          c = { scene: "low_light", count: 1, score: 0.25, firstAt: now, lastAt: now, confidences: [0.5 + (1 - clamp(toNum(lo.luma, 0.1), 0, 1)) * 0.4] };
          this.candidates.set("low_light", c);
        } else {
          c.count += 1;
          c.score += 0.25;
          c.lastAt = now;
        }
        return { scene: "low_light", stable: c.count >= this.cfg.lowLightMinSamples, candidate: { ...c } };
      }
      if (this.candidates.has("low_light")) {
        this.candidates.delete("low_light");
        this.noteAbsence("low_light", now);
      }
      return { scene: "low_light", stable: false, candidate: null };
    }

    /** Gesture path: a direct, high-confidence cue from the local gesture engine. */
    observeGesture(gesture, meta) {
      const g = String(gesture || "").toLowerCase();
      const now = meta && meta.now != null ? meta.now : this.now();
      const map = { thumbs_up: "celebration", victory: "celebration" };
      const scene = map[g];
      if (!scene) return { scene: null, stable: false, reason: "gesture_unmapped" };
      const obs = {
        scene,
        confidence: 0.95,
        rawConfidence: 0.95,
        evidence: "gesture:" + g,
        lowLight: false,
        blurry: false,
        uncertain: false,
        qualifies: true,
        minConfidence: SCENES[scene].minConfidence,
        source: "gesture",
        frameRetained: false,
        at: now,
      };
      // A direct gesture reading is already high-confidence: treat it as stable
      // immediately (temporal stability still applies to camera observations).
      const c = { scene, count: 2, score: 1, firstAt: now - this.cfg.minStableMs, lastAt: now, confidences: [0.95, 0.95] };
      this.candidates.set(scene, c);
      this.lastScene = scene;
      this._markPresent(scene, now);
      return { scene, stable: true, candidate: { ...c, avgConfidence: 0.95 }, observation: obs, reason: "gesture" };
    }

    /**
     * Choose an action (or no action) from stable candidates + gating.
     * gating: { awarenessEnabled, cameraOn, quietHours, focusMode, sleep,
     *           speaking, manualMode, lateEvening, speechAllowed, propActive }
     */
    evaluate(gating, local, meta) {
      const now = meta && meta.now != null ? meta.now : this.now();
      const g = gating || {};
      const lo = local || {};
      const base = { action: null, scene: null, priority: 0, speech: null, room: null };
      this._prune(now);
      this._expireOverrides(now);
      const deny = (reason, extra) => {
        const d = Object.assign({}, base, { reason }, extra || {});
        this.lastDecision = d;
        return d;
      };
      if (g.awarenessEnabled === false) return deny("disabled");
      if (g.cameraOn === false) return deny("camera_off");
      if (g.sleep) return deny("sleep");
      if (g.quietHours) return deny("quiet_hours");
      if (g.focusMode) return deny("focus_mode");
      if (g.speaking) return deny("conversation");
      if (g.manualMode && !g.allowDuringManualMode) {
        // Manual Life Mode selection wins. Social modes explicitly allow props.
        return deny("manual_mode", { manualMode: g.manualMode });
      }
      if (now < this.suppressUntil) return deny("suppressed");
      if (this.override) {
        if (this.override.activity === "none") return deny("override_none");
        if (this.room && Array.isArray(this.room.tags) && this.room.tags.includes("quiet")) return deny("room_quiet");
      }
      if (this.room && Array.isArray(this.room.tags) && this.room.tags.includes("quiet")) return deny("room_quiet");

      // Remove expired candidates (stale context).
      const fresh = [];
      for (const [scene, c] of this.candidates) {
        if (now - c.lastAt > this.cfg.staleMs) {
          this.candidates.delete(scene);
          this.noteAbsence(scene, now);
          continue;
        }
        const metaScene = SCENES[scene];
        if (!metaScene) continue;
        const avgConf = c.confidences.reduce((a, b) => a + b, 0) / c.confidences.length;
        const stable = c.count >= (scene === "low_light" ? this.cfg.lowLightMinSamples : this.cfg.minSamples) && (scene === "low_light" || avgConf >= metaScene.minConfidence) && now - c.firstAt >= (scene === "low_light" ? 0 : this.cfg.minStableMs);
        if (!stable) continue;
        // Dedicated confidence re-check for the stored candidate (low light penalty already applied on each obs).
        if (scene !== "low_light" && avgConf < metaScene.minConfidence) continue;
        if (scene === "low_light") {
          if (this.lastScene !== "low_light") continue;
          if (!(g.lateEvening || g.allowLowLightYawn)) continue;
        }
        if (this.override && this.override.activity !== scene) continue;
        fresh.push({ scene, c, avgConf, meta: metaScene });
      }
      if (!fresh.length) return deny("no_confident_candidate");
      fresh.sort((a, b) => b.meta.priority - a.meta.priority || b.avgConf - a.avgConf);
      const top = fresh[0];
      const scene = top.scene;
      const metaScene = top.meta;
      const behavior = metaScene.prop;

      if (this.lastTrigger && this.lastTrigger.scene === scene) {
        const goneFor = this.lastGoneDuration.get(scene) || 0;
        const forgotten = goneFor >= Math.min(this.cfg.sceneGoneMs, this.cfg.forgetObjectMs);
        const overrideChanged = this.override && this.override.activity === scene;
        if (!forgotten && !overrideChanged) {
          return deny("repeated_same_object", { scene });
        }
      }
      const cdKey = scene + ":" + behavior;
      const lastCd = this.cooldowns.get(cdKey);
      if (lastCd != null && now - lastCd < metaScene.cooldownMs) return deny("cooldown", { scene, retryInMs: metaScene.cooldownMs - (now - lastCd) });
      if (this.lastTriggerAt && now - this.lastTriggerAt < this.cfg.globalGapMs) return deny("global_gap", { scene });
      if (g.propActive && g.propActive.remainingMs > 120) {
        if (metaScene.priority < g.propActive.priority) return deny("prop_busy", { scene, activeProp: g.propActive.id });
      }

      // Trigger! Consume evidence for this object so repeated frames do not spam.
      this.cooldowns.set(cdKey, now);
      this.lastTriggerAt = now;
      this.lastTrigger = { scene, behavior, at: now, roomId: this.room ? this.room.id : null, objectKey: scene + "|" + (this.room ? this.room.id : "unknown") };
      this.lastGoneDuration.delete(scene);
      this.candidates.delete(scene);
      const lines = metaScene.lines || [];
      const speech = g.speechAllowed && lines.length ? lines[Math.floor((now / 1000 + scene.length) % lines.length)] : null;
      const decision = {
        action: behavior,
        scene,
        priority: metaScene.priority,
        reaction: metaScene.reaction,
        emotion: metaScene.emotion,
        sound: metaScene.sound,
        evidence: top.c ? top.c.confidences : [],
        confidence: Math.round(top.avgConf * 1000) / 1000,
        speech,
        room: this.room ? { id: this.room.id, name: this.room.name, score: this.roomMatch ? this.roomMatch.score : null } : null,
        roomUnknown: !this.room,
        reason: "triggered",
      };
      this.recent.push({ at: now, scene, action: behavior, room: decision.room ? decision.room.name : null });
      if (this.recent.length > 24) this.recent.shift();
      this.lastDecision = decision;
      this._log("triggered", { scene, action: behavior });
      // Start absence tracking for the triggered scene so it must leave view
      // before it can trigger again on the "same object".
      this.noteAbsence(scene, now);
      return decision;
    }

    /** Convenience pipeline used by tests and the runtime loop. */
    process(input) {
      const i = input || {};
      const now = i.now != null ? i.now : this.now();
      let obs = i.observation;
      let local = i.local || {};
      let roomInfo = null;
      if (i.roomResult) {
        roomInfo = i.roomResult;
        this.setRoom(roomInfo.room, roomInfo);
      }
      let gestureInfo = null;
      if (i.gesture) {
        gestureInfo = this.observeGesture(i.gesture, { now });
        local = {};
        if (!gestureInfo.scene) {
          // Unmapped gesture: leave it to the existing greeting/expression path
          // and do not evaluate unrelated camera candidates.
          const d = { action: null, scene: null, priority: 0, speech: null, room: null, reason: "no_confident_candidate" };
          this.lastDecision = d;
          return { decision: d, observation: null, room: null, roomMatch: null };
        }
      } else if (obs) {
        const norm = normalizeObservation(obs, local, this.cfg);
        obs = norm;
        this.observe(norm, local, { now });
        if (norm.lowLight) this.observeLocal(local.lowLight ? local : Object.assign({}, local, { lowLight: true }), { now });
      } else if (i.localOnly) {
        this.observeLocal(local, { now });
      }
      const decision = this.evaluate(i.gating || {}, local, { now });
      return { decision, observation: obs, room: this.room ? { id: this.room.id, name: this.room.name, score: roomInfo ? roomInfo.score : null } : null, roomMatch: roomInfo };
    }

    snapshot(nowIn) {
      const now = nowIn != null ? nowIn : this.now();
      const candidates = [];
      for (const [scene, c] of this.candidates) {
        const avgConf = c.confidences.reduce((a, b) => a + b, 0) / c.confidences.length;
        candidates.push({ scene, count: c.count, avgConfidence: Math.round(avgConf * 1000) / 1000, ageMs: now - c.firstAt });
      }
      return {
        candidates,
        override: this.override ? { ...this.override } : null,
        suppressUntil: this.suppressUntil,
        lastTrigger: this.lastTrigger ? { ...this.lastTrigger } : null,
        room: this.room ? { id: this.room.id, name: this.room.name } : null,
        roomMatch: this.roomMatch ? { score: this.roomMatch.score, reason: this.roomMatch.reason } : null,
        lastDecision: this.lastDecision ? { ...this.lastDecision } : null,
        recent: this.recent.slice(-6),
      };
    }
  }

  function createEngine(options) {
    return new BehaviorEngine(options);
  }

  const api = {
    VERSION,
    SCENES,
    SCENE_ALIASES,
    DEFAULT_CONFIG,
    extractFeaturesFromPixels,
    lumaFromPixels,
    frameMotion,
    normalizeSceneName,
    normalizeObservation,
    featureSimilarity,
    cosineLike,
    matchRoom,
    createEngine,
    BehaviorEngine,
  };
  global.KPCAwarenessCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
