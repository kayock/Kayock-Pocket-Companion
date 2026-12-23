/**
 * Pocket Companion 2.3 — Life Modes engine.
 *
 * One shared engine for all Life Modes:
 * - launcher (touch button, floating launcher, keyboard shortcut, voice)
 * - mode lifecycle with automatic resource cleanup (timers, streams, audio,
 *   camera, speech, sounds, stylesheets)
 * - per-profile/device preferences and mode state (local-first + server sync)
 * - corner companion while a mode panel is open, instant full-face return
 *
 * Mode modules call KPCModes.register({...}). They only own their own files.
 */
(function (global) {
  "use strict";

  const VERSION = "2.3.0-rc4";
  const STORAGE_PREFS = "kpc.lifeModes.prefs";
  const STORAGE_STATE_PREFIX = "kpc.lifeModes.state";
  const MODE_ORDER = [
    "bedtime",
    "desk",
    "thinking",
    "kitchen",
    "dining",
    "party",
    "movie",
    "study",
    "stargazer",
    "adventure",
    "pet",
    "date",
  ];
  const MODE_ALIASES = {
    bedtime: ["bedtime", "sleep", "night", "bed time"],
    desk: ["desk", "work", "office", "focus"],
    thinking: ["thinking", "think", "brainstorm", "ideas"],
    kitchen: ["kitchen", "cooking", "cook", "recipe", "recipes"],
    dining: ["dining", "dinner", "meal", "eat", "eating"],
    party: ["party", "celebration", "games night"],
    movie: ["movie", "movie night", "cinema", "film"],
    study: ["study", "study buddy", "homework", "flashcards", "learning"],
    stargazer: ["stargazer", "stars", "stargazing", "sky", "astronomy"],
    adventure: ["adventure", "rpg", "dungeon", "quest"],
    pet: ["pet", "pet companion", "cat", "dog", "pets"],
    date: ["date", "date night", "romance"],
  };

  const registry = new Map();
  const registrationOrder = [];
  let active = null;
  let busy = false;
  let launcherOpen = false;
  let view = "face"; // face | panel
  let launcherReturnFocus = null;
  let panelReturnFocus = null;
  let stylesLoaded = {};
  let prefsCache = null;
  let prefsProfile = null;
  const stateCache = {};
  const stateReadyPromises = {};
  const syncTimers = {};
  const launcherEls = {};

  function K() {
    return global.KPC || null;
  }
  function settings() {
    const k = K();
    return (k && k.settings) || {};
  }
  function profileId() {
    const s = settings();
    return String(s.profileId || "default") || "default";
  }
  function deviceId() {
    const s = settings();
    return String(s.deviceId || "desktop") || "desktop";
  }
  function apiBase(path) {
    const sep = path.includes("?") ? "&" : "?";
    return path + sep + "profile_id=" + encodeURIComponent(profileId());
  }

  function clone(v) {
    try {
      return v == null ? v : JSON.parse(JSON.stringify(v));
    } catch {
      return v;
    }
  }
  function readJson(key, fallback) {
    try {
      const raw = global.localStorage && global.localStorage.getItem(key);
      if (!raw) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch {
      return fallback;
    }
  }
  function writeJson(key, value) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  // ---------- preferences (per profile + device) ----------
  function prefsKey(profile) {
    return STORAGE_PREFS + "." + (profile || profileId());
  }
  function loadPrefs() {
    const p = profileId();
    if (prefsCache && prefsProfile === p) return prefsCache;
    const raw = readJson(prefsKey(p), {});
    prefsCache = {
      version: 1,
      lastMode: raw.lastMode || null,
      devices: raw.devices && typeof raw.devices === "object" ? raw.devices : {},
    };
    prefsProfile = p;
    return prefsCache;
  }
  function savePrefs() {
    if (!prefsCache) return;
    writeJson(prefsKey(profileId()), prefsCache);
    if (prefsSyncTimer) clearTimeout(prefsSyncTimer);
    prefsSyncTimer = setTimeout(() => {
      prefsSyncTimer = null;
      const k = K();
      if (!k || typeof k.api !== "function") return;
      k.api("/api/life/prefs", {
        method: "POST",
        body: JSON.stringify({
          profile_id: profileId(),
          device_id: deviceId(),
          prefs: prefsCache,
        }),
      }).catch(() => {});
    }, 400);
  }
  let prefsSyncTimer = null;
  function devicePrefs() {
    const pr = loadPrefs();
    const d = deviceId();
    if (!pr.devices[d] || typeof pr.devices[d] !== "object") pr.devices[d] = { lastMode: null, prefs: {} };
    if (!pr.devices[d].prefs || typeof pr.devices[d].prefs !== "object") pr.devices[d].prefs = {};
    return pr.devices[d];
  }
  function getPref(key, fallback) {
    const dp = devicePrefs().prefs;
    return key in dp ? clone(dp[key]) : fallback;
  }
  function setPref(key, value) {
    devicePrefs().prefs[key] = clone(value);
    savePrefs();
    return value;
  }

  // ---------- per-mode state (local-first, server synced) ----------
  function stateKey(modeId) {
    return STORAGE_STATE_PREFIX + "." + profileId() + "." + modeId;
  }
  function localState(modeId) {
    if (!stateCache[modeId]) {
      const v = readJson(stateKey(modeId), {});
      stateCache[modeId] = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    }
    return stateCache[modeId];
  }
  function persistStateLocal(modeId) {
    writeJson(stateKey(modeId), localState(modeId));
  }
  async function syncStateFromServer(modeId) {
    const k = K();
    if (!k || typeof k.api !== "function") return;
    try {
      const r = await k.api(apiBase("/api/life/state?mode_id=" + encodeURIComponent(modeId)));
      const values = (r && r.values) || {};
      const local = localState(modeId);
      let changed = false;
      for (const key of Object.keys(values)) {
        if (!(key in local)) {
          local[key] = values[key];
          changed = true;
        }
      }
      if (changed) persistStateLocal(modeId);
      // Push local-only keys the server does not have yet.
      for (const key of Object.keys(local)) {
        if (!(key in values)) queueStatePush(modeId, key);
      }
    } catch {
      // Offline or server unavailable: local state still works.
    }
  }
  function queueStatePush(modeId, key) {
    const k = K();
    if (!k || typeof k.api !== "function" || !global.navigator || global.navigator.onLine === false) return;
    const id = modeId + "::" + key;
    if (syncTimers[id]) clearTimeout(syncTimers[id]);
    syncTimers[id] = setTimeout(() => {
      delete syncTimers[id];
      const value = localState(modeId)[key];
      k.api("/api/life/state", {
        method: "POST",
        body: JSON.stringify({
          profile_id: profileId(),
          device_id: deviceId(),
          mode_id: modeId,
          key,
          value,
        }),
      }).catch(() => {});
    }, 450);
  }
  function stateReady(modeId) {
    if (!stateReadyPromises[modeId]) {
      stateReadyPromises[modeId] = syncStateFromServer(modeId).catch(() => {});
    }
    return stateReadyPromises[modeId];
  }

  // ---------- styles ----------
  function ensureStylesheet(modeId) {
    if (typeof document === "undefined") return;
    if (stylesLoaded[modeId]) return;
    stylesLoaded[modeId] = true;
    if (document.querySelector('link[data-life-mode-css="' + modeId + '"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/css/modes/" + modeId + ".css?v=" + VERSION;
    link.dataset.lifeModeCss = modeId;
    document.head.appendChild(link);
  }

  // ---------- context for a mode ----------
  function makeCtx(mode) {
    const modeId = mode.id;
    const reg = { cleanups: [], timeouts: new Set(), intervals: new Set(), streams: [], audioEls: [], audioCtxs: [], usedCamera: false };
    const k = K() || {};
    const ctx = {
      modeId,
      profileId: () => profileId(),
      deviceId: () => deviceId(),
      version: VERSION,
      root: null,
      panel: null,
      // element helper
      el(tag, attrs, children) {
        return makeEl(tag, attrs, children);
      },
      api(path, opts) {
        const kk = K();
        const o = Object.assign({}, opts || {});
        const isForm = typeof FormData !== "undefined" && o.body instanceof FormData;
        if (isForm) {
          // Multipart uploads (explicit camera/photo analysis): never force a
          // JSON content type, or the browser cannot add the multipart boundary.
          const h = Object.assign({}, o.headers || {});
          const st = settings();
          if (st.adminToken && !h["X-KPC-Token"]) h["X-KPC-Token"] = st.adminToken;
          delete h["Content-Type"];
          return global.fetch(path, Object.assign({}, o, { headers: h })).then(async (res) => {
            const ct = res.headers.get("content-type") || "";
            const body = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text().catch(() => "");
            if (!res.ok) {
              const d = body && typeof body === "object" ? (body.detail != null ? body.detail : (body.error != null ? body.error : body)) : body;
              let msg = "Request failed";
              if (typeof d === "string") msg = d;
              else if (d && typeof d === "object") msg = d.detail || d.error || JSON.stringify(d);
              else if (d != null) msg = String(d);
              const err = new Error(msg);
              err.status = res.status;
              err.body = body;
              throw err;
            }
            return body;
          });
        }
        if (!kk || typeof kk.api !== "function") return Promise.reject(new Error("Server API unavailable"));
        if (o.body && typeof o.body !== "string") o.body = JSON.stringify(o.body);
        return kk.api(path, o);
      },
      lifeApi(path, opts) {
        return ctx.api(apiBase(path), opts);
      },
      stateReady() {
        return stateReady(modeId);
      },
      getState(key, fallback) {
        const s = localState(modeId);
        return key in s ? clone(s[key]) : clone(fallback);
      },
      setState(key, value) {
        localState(modeId)[key] = clone(value);
        persistStateLocal(modeId);
        queueStatePush(modeId, key);
        return value;
      },
      deleteState(key) {
        delete localState(modeId)[key];
        persistStateLocal(modeId);
        queueStatePush(modeId, key);
      },
      getPref,
      setPref,
      // timers (tracked + auto-cleared on deactivate)
      setTimeout(fn, ms) {
        const id = global.setTimeout(() => {
          reg.timeouts.delete(id);
          if (active && active.ctx === ctx) {
            try { fn(); } catch (e) { console.error(e); }
          }
        }, ms);
        reg.timeouts.add(id);
        return id;
      },
      clearTimeout(id) {
        reg.timeouts.delete(id);
        global.clearTimeout(id);
      },
      setInterval(fn, ms) {
        const id = global.setInterval(() => {
          if (active && active.ctx === ctx) {
            try { fn(); } catch (e) { console.error(e); }
          }
        }, ms);
        reg.intervals.add(id);
        return id;
      },
      clearInterval(id) {
        reg.intervals.delete(id);
        global.clearInterval(id);
      },
      onCleanup(fn) {
        if (typeof fn === "function") reg.cleanups.push(fn);
      },
      trackStream(stream) {
        if (stream) reg.streams.push(stream);
        return stream;
      },
      trackAudioContext(ac) {
        if (ac) reg.audioCtxs.push(ac);
        return ac;
      },
      trackAudio(el) {
        if (el) reg.audioEls.push(el);
        return el;
      },
      createAudioContext() {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        try {
          const ac = new AC();
          reg.audioCtxs.push(ac);
          return ac;
        } catch {
          return null;
        }
      },
      masterVolume() {
        const s = settings();
        if (s.soundMuted || s.soundEnabled === false) return 0;
        const v = Number(s.soundVolume != null ? s.soundVolume : 0.7);
        return Math.max(0, Math.min(1, isFinite(v) ? v : 0.7));
      },
      setCamera(on) {
        const kk = K();
        if (!kk || typeof kk.setCameraEnabled !== "function") return false;
        if (on) reg.usedCamera = true;
        kk.setCameraEnabled(!!on);
        return !!on;
      },
      cameraInUse() {
        return reg.usedCamera;
      },
      getVideo() {
        const kk = K();
        return kk && typeof kk.getVideo === "function" ? kk.getVideo() : null;
      },
      // feedback helpers
      status(text) {
        const kk = K();
        if (kk && typeof kk.setStatus === "function") kk.setStatus(String(text || ""));
      },
      toast(text) {
        const box = document.getElementById("lifeModesToast");
        if (!box) return;
        box.textContent = String(text || "");
        box.hidden = false;
        clearTimeout(ctx._toastTimer);
        ctx._toastTimer = setTimeout(() => {
          box.hidden = true;
        }, 3800);
      },
      react(emotion, reaction) {
        const kk = K();
        try {
          if (emotion && kk && kk.face && kk.face.setEmotion) kk.face.setEmotion(emotion);
          if (reaction && kk && kk.expressions && kk.expressions.trigger) kk.expressions.trigger(reaction);
        } catch {}
      },
      /** Animate an original full-face prop on the main face canvas. */
      prop(id, opts) {
        const kk = K();
        if (!kk || typeof kk.triggerFaceProp !== "function") return false;
        try {
          return !!kk.triggerFaceProp(id, opts || {});
        } catch {
          return false;
        }
      },
      isQuietMode() {
        const kk = K();
        if (kk && kk.quiet && typeof kk.quiet.getState === "function") return !!kk.quiet.getState().active;
        return false;
      },
      isCallActive() {
        const kk = K();
        if (kk && kk.quiet && typeof kk.quiet.getState === "function") return !!kk.quiet.getState().inCall;
        return false;
      },
      quietState() {
        const kk = K();
        if (kk && kk.quiet && typeof kk.quiet.getState === "function") return kk.quiet.getState();
        return { active: false, inCall: false, meeting: false, manualCall: false, callHint: false };
      },
      sound(eventOrId, opts) {
        const kk = K();
        if (!kk || !kk.sound) return Promise.resolve({ ok: false, played: false, reason: "unavailable" });
        const o = Object.assign({}, opts || {});
        if (kk.quiet && typeof kk.quiet.shouldSuppressSound === "function" && kk.quiet.shouldSuppressSound() && !o.force) {
          return Promise.resolve({ ok: false, played: false, reason: "quiet_mode" });
        }
        if (kk.soundLibrary && kk.soundLibrary.SOUND_BY_ID && kk.soundLibrary.SOUND_BY_ID[eventOrId]) {
          return kk.sound.play(eventOrId, o);
        }
        if (typeof kk.sound.playForEvent === "function") return kk.sound.playForEvent(eventOrId, o);
        return kk.sound.play(eventOrId, o);
      },
      say(text, opts) {
        const kk = K();
        if (!kk || !kk.speech || !text) return false;
        try {
          const res = kk.speech.enqueue(String(text), opts || {});
          return res !== false;
        } catch {
          return false;
        }
      },
      sayAs(text, voice, opts) {
        const kk = K();
        if (!kk || !kk.speech || !text) return false;
        const sp = kk.speech;
        const prev = sp.voice;
        try {
          if (voice && typeof sp.setVoice === "function") sp.setVoice(voice);
          sp.enqueue(String(text), Object.assign({}, opts || {}, {
            onDone: () => {
              try { if (typeof sp.setVoice === "function") sp.setVoice(prev); } catch {}
              if (opts && typeof opts.onDone === "function") {
                try { opts.onDone(); } catch {}
              }
            },
          }));
          return true;
        } catch {
          return false;
        }
      },
      stopSpeech() {
        const kk = K();
        try { if (kk && kk.speech && kk.speech.clear) kk.speech.clear(); } catch {}
      },
      stopSounds() {
        const kk = K();
        try { if (kk && kk.sound && kk.sound.stopAll) kk.sound.stopAll(); } catch {}
      },
      async runChat(text) {
        const kk = K();
        if (kk && typeof kk.sendMessage === "function") {
          ctx.fullFace();
          kk.sendMessage(text);
          return true;
        }
        return false;
      },
      openLauncher,
      closeLauncher,
      switchTo,
      exitMode,
      fullFace,
      returnToMode,
      activeMode: () => (active ? active.id : null),
      _reg: reg,
      _stateReadyPromise: null,
    };
    return ctx;
  }

  function makeEl(tag, attrs, children) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "class") n.className = v;
        else if (k === "text") n.textContent = v;
        else if (k === "html") n.innerHTML = v;
        else if (k === "style" && typeof v === "object") Object.assign(n.style, v);
        else if (k === "dataset" && typeof v === "object") Object.assign(n.dataset, v);
        else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
        else if (v === true) n.setAttribute(k, "");
        else n.setAttribute(k, v);
      }
    }
    for (const c of children || []) {
      if (c == null || c === false) continue;
      n.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
    return n;
  }

  // ---------- cleanup ----------
  async function deactivateCurrent(reason) {
    if (!active) return;
    const cur = active;
    active = null;
    const mod = cur.mode;
    const ctx = cur.ctx;
    const reg = ctx._reg;
    try {
      if (typeof mod.deactivate === "function") await mod.deactivate(ctx, reason || "switch");
    } catch (e) {
      console.error("Life mode deactivate error", e);
    }
    for (const id of reg.intervals) global.clearInterval(id);
    reg.intervals.clear();
    for (const id of reg.timeouts) global.clearTimeout(id);
    reg.timeouts.clear();
    if (cur.ctx._toastTimer) global.clearTimeout(cur.ctx._toastTimer);
    for (const fn of reg.cleanups.reverse()) {
      try { await fn(reason || "switch"); } catch (e) { console.error("Life mode cleanup error", e); }
    }
    for (const stream of reg.streams) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}
    }
    reg.streams.length = 0;
    for (const el of reg.audioEls) {
      try {
        el.pause();
        el.removeAttribute("src");
        el.load();
      } catch {}
    }
    reg.audioEls.length = 0;
    for (const ac of reg.audioCtxs) {
      try { if (ac.state !== "closed") ac.close(); } catch {}
    }
    reg.audioCtxs.length = 0;
    ctx.stopSpeech();
    ctx.stopSounds();
    // v2.3.0-rc4: never let a prop from the previous mode bleed into the next
    // screen after a switch/exit, and clear the mode toast.
    try {
      const kk = K();
      if (kk && typeof kk.cancelFaceProp === "function") kk.cancelFaceProp();
    } catch {}
    try {
      const toast = document.getElementById("lifeModesToast");
      if (toast) toast.hidden = true;
    } catch {}
    if (reg.usedCamera) {
      try { const kk = K(); if (kk && kk.setCameraEnabled) kk.setCameraEnabled(false); } catch {}
    }
  }

  // ---------- DOM: panel + launcher + corner companion ----------
  function buildUi() {
    if (document.getElementById("lifeModePanel")) return;
    const stage = document.getElementById("stage") || document.body;

    const panel = makeEl("section", {
      id: "lifeModePanel",
      class: "lm-panel life-mode-panel",
      role: "region",
      "aria-label": "Life mode",
      hidden: true,
    }, [
      makeEl("header", { class: "lm-panel-head" }, [
        makeEl("div", { class: "lm-panel-title-wrap" }, [
          makeEl("span", { id: "lifeModeIcon", class: "lm-panel-icon", "aria-hidden": "true" }),
          makeEl("div", {}, [
            makeEl("h2", { id: "lifeModeTitle", class: "lm-panel-title" }),
            makeEl("div", { id: "lifeModeSub", class: "lm-panel-sub" }),
          ]),
        ]),
        makeEl("div", { class: "lm-panel-actions" }, [
          makeEl("button", { type: "button", id: "lifeModesPanelLauncher", text: "Modes", title: "Open Life Modes launcher" }),
          makeEl("button", { type: "button", id: "lifeFullFaceBtn", text: "Full face", title: "Return to the full-screen face (F)" }),
          makeEl("button", { type: "button", id: "lifeExitModeBtn", class: "danger", text: "Exit mode", title: "Leave this mode and release its resources" }),
        ]),
      ]),
      makeEl("main", { id: "lifeModeContent", class: "lm-panel-content", tabindex: "-1" }),
    ]);
    stage.appendChild(panel);

    const corner = makeEl("button", {
      type: "button",
      id: "lifeCompanionBtn",
      class: "lm-corner-btn",
      hidden: true,
      title: "Pocket — return to full face",
      "aria-label": "Pocket companion. Return to full face.",
    }, [
      makeEl("span", { class: "lm-corner-label", text: "Face" }),
    ]);
    stage.appendChild(corner);

    const chip = makeEl("button", {
      type: "button",
      id: "lifeReturnChip",
      class: "lm-return-chip",
      hidden: true,
      title: "Return to the active Life Mode",
    });
    stage.appendChild(chip);

    const launcher = makeEl("div", {
      id: "lifeModesLauncher",
      class: "lm-launcher",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "lifeModesTitle",
      hidden: true,
    }, [
      makeEl("div", { class: "lm-launcher-sheet" }, [
        makeEl("header", { class: "lm-launcher-head" }, [
          makeEl("div", {}, [
            makeEl("h2", { id: "lifeModesTitle", text: "Life Modes" }),
            makeEl("p", { class: "lm-launcher-sub", text: "Choose a mode for this moment. Pocket stays in the corner, or tap Full face any time." }),
          ]),
          makeEl("div", { class: "lm-launcher-actions" }, [
            makeEl("button", { type: "button", id: "lifeLauncherFullFace", text: "Full face" }),
            makeEl("button", { type: "button", id: "lifeLauncherClose", text: "Close" }),
          ]),
        ]),
        makeEl("div", { id: "lifeModesGrid", class: "lm-modes-grid", role: "list" }),
        makeEl("p", { class: "lm-launcher-hint", text: "Keyboard: M opens Life Modes, F toggles full face, 1–9 pick a card. Voice: “open kitchen mode” or “open life modes”." }),
      ]),
    ]);
    document.body.appendChild(launcher);

    const toast = makeEl("div", { id: "lifeModesToast", class: "lm-toast", role: "status", "aria-live": "polite", hidden: true });
    document.body.appendChild(toast);

    launcherEls.panel = panel;
    launcherEls.corner = corner;
    launcherEls.chip = chip;
    launcherEls.launcher = launcher;
    launcherEls.toast = toast;

    document.getElementById("lifeModesPanelLauncher").addEventListener("click", () => openLauncher());
    document.getElementById("lifeFullFaceBtn").addEventListener("click", () => fullFace());
    document.getElementById("lifeExitModeBtn").addEventListener("click", () => exitMode());
    document.getElementById("lifeLauncherClose").addEventListener("click", () => closeLauncher());
    document.getElementById("lifeLauncherFullFace").addEventListener("click", () => {
      closeLauncher();
      if (active) fullFace();
    });
    corner.addEventListener("click", () => fullFace());
    chip.addEventListener("click", () => returnToMode());
    launcher.addEventListener("click", (ev) => {
      if (ev.target === launcher) closeLauncher();
    });

    const modesBtn = document.getElementById("modesBtn");
    if (modesBtn) {
      modesBtn.addEventListener("click", () => {
        if (active) openLauncher();
        else openLauncher();
      });
    }
    // Floating launcher on the main face screen (touch-friendly, always available).
    const fab = makeEl("button", {
      type: "button",
      id: "lifeModesFab",
      class: "lm-fab",
      title: "Life Modes (M)",
      "aria-label": "Open Life Modes",
    }, [
      makeEl("span", { class: "lm-fab-icon", "aria-hidden": "true", text: "✦" }),
      makeEl("span", { class: "lm-fab-label", text: "Modes" }),
    ]);
    fab.addEventListener("click", () => openLauncher());
    stage.appendChild(fab);

    document.addEventListener("keydown", onKeyDown);
  }

  function renderLauncher() {
    const grid = document.getElementById("lifeModesGrid");
    if (!grid) return;
    grid.textContent = "";
    const lastMode = loadPrefs().lastMode;
    const ids = MODE_ORDER.filter((id) => registry.has(id));
    for (const id of ids) {
      const m = registry.get(id);
      const isLast = lastMode === id;
      const card = makeEl("button", {
        type: "button",
        class: "lm-mode-card" + (active && active.id === id ? " active" : "") + (isLast ? " last" : ""),
        role: "listitem",
        "data-mode-id": id,
        "aria-label": m.name + " mode" + (m.tagline ? ": " + m.tagline : ""),
      }, [
        makeEl("span", { class: "lm-mode-icon", "aria-hidden": "true", text: m.icon || "•" }),
        makeEl("span", { class: "lm-mode-name", text: m.name }),
        makeEl("span", { class: "lm-mode-tag", text: m.tagline || "" }),
        isLast ? makeEl("span", { class: "lm-mode-badge", text: "Last used" }) : null,
        active && active.id === id ? makeEl("span", { class: "lm-mode-badge live", text: "Active" }) : null,
      ]);
      card.addEventListener("click", () => {
        closeLauncher(false);
        switchTo(id);
      });
      grid.appendChild(card);
    }
  }

  function openLauncher() {
    if (busy) return;
    buildUi();
    launcherOpen = true;
    launcherReturnFocus = document.activeElement;
    const launcher = document.getElementById("lifeModesLauncher");
    if (!launcher) return;
    renderLauncher();
    launcher.hidden = false;
    document.body.dataset.lifeModesLauncher = "1";
    const first = launcher.querySelector(".lm-mode-card");
    if (first && typeof first.focus === "function") {
      try { first.focus(); } catch {}
    }
  }
  function closeLauncher(restoreFocus) {
    if (!launcherOpen) return;
    launcherOpen = false;
    const launcher = document.getElementById("lifeModesLauncher");
    if (launcher) launcher.hidden = true;
    document.body.dataset.lifeModesLauncher = "0";
    const back = launcherReturnFocus;
    launcherReturnFocus = null;
    if (restoreFocus !== false && back && document.contains(back) && typeof back.focus === "function") {
      try { back.focus(); } catch {}
    }
  }

  function applyBodyState() {
    const body = document.body;
    if (!active) {
      delete body.dataset.lifeMode;
      delete body.dataset.lifeModeView;
      delete body.dataset.lifeModeStage;
      const panel = document.getElementById("lifeModePanel");
      if (panel) panel.hidden = true;
      const corner = document.getElementById("lifeCompanionBtn");
      if (corner) corner.hidden = true;
              const chip = document.getElementById("lifeReturnChip");
        if (chip) chip.hidden = true;
        delete body.dataset.lifeModeStage;
      const fab = document.getElementById("lifeModesFab");
      if (fab) fab.hidden = false;
      return;
    }
    body.dataset.lifeMode = active.id;
    body.dataset.lifeModeView = view;
    body.dataset.lifeModeStage = active.mode.immersive ? "immersive" : "corner";
    const panel = document.getElementById("lifeModePanel");
    if (panel) panel.hidden = view !== "panel";
    const corner = document.getElementById("lifeCompanionBtn");
    if (corner) corner.hidden = view !== "panel" || !!active.mode.immersive;
    const chip = document.getElementById("lifeReturnChip");
    if (chip) {
      chip.hidden = view !== "face";
      chip.textContent = "↩ Return to " + active.mode.name + " mode";
    }
    const fab = document.getElementById("lifeModesFab");
    if (fab) fab.hidden = view === "panel";
  }

  function fullFace() {
    if (!active) return;
    view = "face";
    closeLauncher(false);
    applyBodyState();
    const kk = K();
    if (kk && typeof kk.status === "function") kk.status(active.mode.name + " mode is still on — use the return chip to reopen it");
  }
  function returnToMode() {
    if (!active) return;
    view = "panel";
    applyBodyState();
    applyFaceThemeForMode(active.mode);
  }
  function applyFaceThemeForMode(mode) {
    const kk = K();
    if (!kk || !kk.face) return;
    try {
      if (mode && typeof mode.faceOnEnter === "function") mode.faceOnEnter(kk);
    } catch {}
  }

  async function switchTo(id, opts) {
    if (busy) return false;
    const mod = registry.get(id);
    if (!mod) {
      const msg = "Unknown Life Mode: " + id;
      if (K() && K().setStatus) K().setStatus(msg);
      return false;
    }
    busy = true;
    try {
      closeLauncher(false);
      if (active) await deactivateCurrent("switch");
      buildUi();
      ensureStylesheet(id);
      const ctx = makeCtx(mod);
      ctx.root = document.getElementById("lifeModeContent");
      ctx.panel = document.getElementById("lifeModePanel");
      ctx.root.textContent = "";
      ctx.root.scrollTop = 0;
      document.getElementById("lifeModeIcon").textContent = mod.icon || "•";
      document.getElementById("lifeModeTitle").textContent = mod.name;
      document.getElementById("lifeModeSub").textContent = mod.tagline || "";
      active = { id, mode: mod, ctx };
      view = (opts && opts.view) || "panel";
      const pr = loadPrefs();
      pr.lastMode = id;
      devicePrefs().lastMode = id;
      savePrefs();
      stateReady(id);
      applyBodyState();
      applyFaceThemeForMode(mod);
      try {
        await mod.activate(ctx);
      } catch (e) {
        console.error("Life mode activate error", e);
        ctx.root.appendChild(
          makeEl("p", { class: "lm-error", role: "alert", text: mod.name + " could not start: " + (e && e.message ? e.message : String(e)) })
        );
      }
      return true;
    } finally {
      busy = false;
    }
  }

  async function exitMode() {
    if (busy) return;
    if (!active) return;
    busy = true;
    try {
      const name = active.mode.name;
      await deactivateCurrent("exit");
      view = "face";
      applyBodyState();
      delete document.body.dataset.lifeMode;
      delete document.body.dataset.lifeModeView;
      const panel = document.getElementById("lifeModePanel");
      if (panel) panel.hidden = true;
      const kk = K();
      if (kk && typeof kk.setStatus === "function") kk.setStatus("Left " + name + " mode — all mode resources released");
      if (kk && kk.face && kk.face.setEmotion) kk.face.setEmotion("neutral");
      const fab = document.getElementById("lifeModesFab");
      if (fab) {
        fab.hidden = false;
        try { fab.focus(); } catch {}
      }
    } finally {
      busy = false;
    }
  }

  // ---------- keyboard ----------
  function isTypingTarget(t) {
    if (!t) return false;
    const tag = (t.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || t.isContentEditable;
  }
  function onKeyDown(ev) {
    if (ev.defaultPrevented) return;
    if (isTypingTarget(ev.target)) return;
    const key = String(ev.key || "").toLowerCase();
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (key === "escape") {
      if (launcherOpen) {
        ev.preventDefault();
        closeLauncher();
        return;
      }
      if (active && view === "panel") {
        ev.preventDefault();
        fullFace();
      }
      return;
    }
    if (key === "m") {
      ev.preventDefault();
      if (launcherOpen) closeLauncher();
      else openLauncher();
      return;
    }
    if (key === "f" && active) {
      ev.preventDefault();
      if (view === "panel") fullFace();
      else returnToMode();
      return;
    }
    if (launcherOpen && /^[1-9]$/.test(key)) {
      const ids = MODE_ORDER.filter((id) => registry.has(id));
      const target = ids[Number(key) - 1];
      if (target) {
        ev.preventDefault();
        closeLauncher(false);
        switchTo(target);
      }
    }
  }

  // ---------- voice commands ----------
  function cleanText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  function findModeInText(clean) {
    for (const id of MODE_ORDER) {
      const aliases = MODE_ALIASES[id] || [id];
      for (const a of aliases) {
        const re = new RegExp("(?:^|\\s)" + a.replace(/\s+/g, "\\s+") + "(?:\\s+mode)?(?:$|\\s)");
        if (re.test(clean)) return id;
      }
    }
    return null;
  }
  /**
   * Voice / hands-free command router. Returns a short reply string when the
   * command was handled, or null when it should go to normal chat.
   */
  function handleVoice(text) {
    const raw = String(text || "").trim();
    const clean = cleanText(raw);
    if (!clean) return null;
    if (active && typeof active.mode.handleVoice === "function") {
      try {
        const r = active.mode.handleVoice(active.ctx, clean, raw);
        if (r) return typeof r === "string" ? r : "Done";
      } catch (e) {
        console.error("Life mode voice handler error", e);
      }
    }
    if (/^(open |show |start )?(the )?(life modes?|modes)( launcher| menu)?$/.test(clean)) {
      openLauncher();
      return "Life Modes open";
    }
    if (/^(full face|back to face|show face|main face)$/.test(clean)) {
      if (active) {
        fullFace();
        return "Full face";
      }
      return null;
    }
    if (/^(return to |back to |resume )(my )?(mode|it)$/.test(clean)) {
      if (active) {
        returnToMode();
        return active.mode.name + " mode";
      }
      return null;
    }
    if (/^(exit|close|leave|stop) (this )?(life )?mode$/.test(clean)) {
      if (!active) return "No mode is on";
      const name = active.mode.name;
      exitMode();
      return "Left " + name + " mode";
    }
    const openMatch = clean.match(/^(?:open|start|switch to|go to|launch|use)\s+(.+?)(?:\s+mode)?$/);
    if (openMatch) {
      const target = findModeInText(openMatch[1] + " mode");
      if (target) {
        if (active && active.id === target) {
          returnToMode();
          return registry.get(target).name + " mode is already on";
        }
        switchTo(target);
        return registry.get(target).name + " mode on";
      }
    }
    const bare = findModeInText(clean + " mode");
    if (bare && /mode$/.test(clean)) {
      if (!active || active.id !== bare) switchTo(bare);
      return registry.get(bare).name + " mode on";
    }
    return null;
  }

  // ---------- registration + init ----------
  function register(mod) {
    if (!mod || !mod.id || !mod.name || typeof mod.activate !== "function") {
      console.error("Invalid Life Mode registration", mod);
      return false;
    }
    registry.set(mod.id, mod);
    if (!registrationOrder.includes(mod.id)) registrationOrder.push(mod.id);
    if (launcherOpen) renderLauncher();
    return true;
  }

  function init() {
    buildUi();
    const kk = K();
    if (!kk) {
      // App failed to start (for example a TLS problem). Keep the engine idle.
      console.warn("Life Modes: KPC app object is not ready yet; will retry");
      setTimeout(init, 600);
      return;
    }
    // Restore last active mode for this device/profile (restart persistence).
    const pr = loadPrefs();
    const last = pr.lastMode;
    if (last && registry.has(last) && !active && !busy) {
      setTimeout(() => {
        if (!active && !busy) switchTo(last, { view: "panel" });
      }, 120);
    }
    // Sync preferences from server (best effort) without overwriting newer local choice.
    try {
      kk.api(apiBase("/api/life/prefs?device_id=" + encodeURIComponent(deviceId())))
        .then((r) => {
          if (!r || !r.prefs) return;
          const local = loadPrefs();
          const remote = r.prefs;
          const localAt = Number(local.updatedAt || 0);
          if (remote && Number(remote.updatedAt || 0) > localAt) {
            prefsCache = {
              version: 1,
              lastMode: local.lastMode || remote.lastMode || null,
              devices: Object.assign({}, remote.devices || {}, local.devices || {}),
              updatedAt: remote.updatedAt,
            };
            writeJson(prefsKey(profileId()), prefsCache);
          }
        })
        .catch(() => {});
    } catch {}
  }

  const api = {
    VERSION,
    MODE_ORDER,
    MODE_ALIASES,
    register,
    openLauncher,
    closeLauncher,
    switchTo,
    exitMode,
    fullFace,
    returnToMode,
    handleVoice,
    findModeInText,
    listModes: () =>
      MODE_ORDER.filter((id) => registry.has(id)).map((id) => {
        const m = registry.get(id);
        return { id: m.id, name: m.name, icon: m.icon || "", tagline: m.tagline || "" };
      }),
    activeMode: () => (active ? active.id : null),
    activeContext: () => (active ? active.ctx : null),
    isLauncherOpen: () => launcherOpen,
    getView: () => view,
    getPref,
    setPref,
    version: VERSION,
    _registry: registry,
  };
  global.KPCModes = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})(typeof window !== "undefined" ? window : globalThis);
