/**
 * Pocket Companion 2.3 — Smart Awareness runtime (opt-in).
 *
 * Uses the existing camera stream (#camera) and gesture events only while the
 * user enables Smart Awareness AND the camera is on. Local lightweight cues are
 * computed transiently from tiny frame samples; deeper scene reading uses the
 * existing LAN vision worker via /api/awareness/scene (never Station inference).
 * No recording, no frame retention, no cloud upload, no person identification.
 */
(function (global) {
  "use strict";

  const VERSION = "2.3.0-rc3";
  const STORAGE_PANEL_HINT = "kpc.awareness.hint";

  function ensureCore() {
    return global.KPCAwarenessCore || null;
  }
  function ensureProps() {
    return global.KPCFaceProps || null;
  }

  function defaultSettings(s) {
    return {
      awarenessEnabled: false,
      awarenessDeep: true,
      awarenessSpeech: false,
      ...(s || {}),
    };
  }

  function inQuietHours(now, start, end) {
    const h = new Date(now).getHours();
    const a = start | 0;
    const b = end | 0;
    if (a === b) return false;
    if (a < b) return h >= a && h < b;
    return h >= a || h < b;
  }

  function create(options) {
    const Core = ensureCore();
    if (!Core) {
      console.warn("KPCAwareness: KPCAwarenessCore missing");
      return null;
    }
    const opts = options || {};
    const getKPC = typeof opts.getKPC === "function" ? opts.getKPC : () => global.KPC || null;
    const engine = Core.createEngine();
    let cameraLive = false;
    let cameraIntent = false;
    let localTimer = null;
    let busy = false;
    let deepBackoffUntil = 0;
    let lastDeepAt = 0;
    let tickCount = 0;
    let prevLuma = null;
    let rooms = [];
    let pendingSample = null;
    let mismatchRoomIds = new Set();
    let lastStatusText = "Awareness off";
    let recentLog = [];
    let panelOpen = false;
    let els = {};
    let disposed = false;

    function kpc() {
      return getKPC() || {};
    }
    function settings() {
      const k = kpc();
      if (!k.settings) k.settings = {};
      if (k.settings.awarenessEnabled == null) k.settings.awarenessEnabled = false;
      if (k.settings.awarenessDeep == null) k.settings.awarenessDeep = true;
      if (k.settings.awarenessSpeech == null) k.settings.awarenessSpeech = false;
      return k.settings;
    }
    function saveSettings() {
      const k = kpc();
      try {
        if (typeof k.saveSettings === "function") k.saveSettings(k.settings);
      } catch {}
      try {
        global.localStorage.setItem("kpc.v1", JSON.stringify(k.settings || {}));
      } catch {}
    }
    function profileId() {
      return String(settings().profileId || "default") || "default";
    }
    function deviceId() {
      return String(settings().deviceId || "desktop") || "desktop";
    }
    function enabled() {
      return !!settings().awarenessEnabled;
    }
    function video() {
      const k = kpc();
      try {
        if (typeof k.getVideo === "function") return k.getVideo();
      } catch {}
      return document.getElementById("camera");
    }
    function cameraUsable() {
      const v = video();
      if (!v) return false;
      if (cameraLive) return true;
      return !!(v.videoWidth && v.videoHeight && v.readyState >= 2 && v.srcObject);
    }
    function setStatusText(text) {
      lastStatusText = String(text || "");
      if (els.status) els.status.textContent = lastStatusText;
      if (els.hudText) els.hudText.textContent = lastStatusText;
    }
    function log(text, kind) {
      const entry = { at: Date.now(), text: String(text || ""), kind: kind || "info" };
      recentLog.push(entry);
      if (recentLog.length > 30) recentLog.shift();
      renderLog();
    }
    function emit(name, detail) {
      try {
        global.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
      } catch {}
    }

    // ---------- UI ----------
    function h(tag, attrs, children) {
      const n = document.createElement(tag);
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === "class") n.className = v;
          else if (k === "text") n.textContent = v;
          else if (k === "html") n.innerHTML = v;
          else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2).toLowerCase(), v);
          else if (k === "checked" || k === "disabled" || k === "hidden") n[k] = !!v;
          else n.setAttribute(k, v === true ? "" : String(v));
        }
      }
      if (children != null) {
        (Array.isArray(children) ? children : [children]).forEach((c) => {
          if (c == null || c === false) return;
          n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
        });
      }
      return n;
    }

    function buildUi() {
      if (document.getElementById("awarenessHud")) return;
      const s = settings();
      const hud = h("div", { id: "awarenessHud", class: "aw-hud", hidden: true, role: "status", "aria-live": "polite" }, [
        h("span", { class: "aw-dot", "aria-hidden": "true" }),
        h("span", { class: "aw-hud-text", id: "awarenessHudText", text: lastStatusText }),
        h("button", { type: "button", id: "awarenessHudStop", class: "aw-hud-stop", text: "Stop", title: "Stop awareness and release the camera", onclick: () => stopAll() }),
      ]);
      document.body.appendChild(hud);

      const toggle = h("input", { type: "checkbox", id: "awEnabled", checked: enabled() });
      const deepToggle = h("input", { type: "checkbox", id: "awDeep", checked: s.awarenessDeep !== false });
      const speechToggle = h("input", { type: "checkbox", id: "awSpeech", checked: !!s.awarenessSpeech });
      const status = h("p", { id: "awarenessStatus", class: "aw-status", role: "status", "aria-live": "polite", text: lastStatusText });
      const camBtn = h("button", { type: "button", id: "awCameraBtn", text: "Turn camera on", onclick: () => toggleCamera() });
      const stopBtn = h("button", { type: "button", id: "awStopBtn", class: "aw-danger", text: "Stop awareness + camera", onclick: () => stopAll() });
      const captureBtn = h("button", { type: "button", id: "awCaptureBtn", class: "aw-primary", text: "1. Capture visual example", onclick: () => captureRoomSample() });
      const roomName = h("input", { type: "input", id: "awRoomName", type: "text", maxlength: "48", placeholder: "Room name (e.g. Kitchen)" });
      const roomTags = h("input", { type: "text", id: "awRoomTags", maxlength: "80", placeholder: "Tags (optional: kitchen, quiet)" });
      const confirmBtn = h("button", { type: "button", id: "awRoomConfirm", text: "2. Confirm & save room", disabled: true, onclick: () => confirmRoomSample() });
      const sampleStatus = h("p", { id: "awSampleStatus", class: "aw-muted", text: "No sample yet. Camera must be on; the frame is analyzed transiently and never stored." });
      const roomList = h("div", { id: "awRoomList", class: "aw-room-list", "aria-live": "polite" });
      const matchStatus = h("p", { id: "awRoomMatch", class: "aw-muted", text: "Room: not checked yet. Unfamiliar rooms stay unnamed." });
      const wrongRoomBtn = h("button", { type: "button", id: "awWrongRoom", text: "That's not this room", disabled: true, onclick: () => wrongRoom() });
      const overrideSel = h("select", { id: "awOverride", "aria-label": "Override activity" }, [
        h("option", { value: "auto", text: "Override: automatic" }),
        h("option", { value: "none", text: "Mute automatic actions" }),
        ...["food", "drink", "toast", "popcorn", "workspace", "book", "instrument", "pet", "celebration"].map((sc) =>
          h("option", { value: sc, text: "Only treat as: " + ((Core.SCENES[sc] && Core.SCENES[sc].label) || sc) })
        ),
      ]);
      const applyOverrideBtn = h("button", { type: "button", id: "awApplyOverride", text: "Apply override", onclick: () => applyOverride() });
      const notNowBtn = h("button", { type: "button", id: "awNotNow", text: "Not now (10 min)", onclick: () => notNow() });
      const logList = h("div", { id: "awLog", class: "aw-log", "aria-live": "polite" });
      const props = ensureProps();
      const propGrid = h("div", { id: "awPropGrid", class: "aw-prop-grid", role: "group", "aria-label": "Face prop triggers on the main face" });
      if (props && props.listProps) {
        for (const p of props.listProps()) {
          propGrid.appendChild(h("button", { type: "button", class: "aw-prop-btn", "data-prop": p.id, text: p.label, title: "Animate " + p.label + " on the main face", onclick: () => triggerPropFromPanel(p.id) }));
        }
      }

      const panel = h("aside", { id: "awarenessPanel", class: "aw-panel", role: "dialog", "aria-modal": "false", "aria-labelledby": "awTitle", hidden: true }, [
        h("div", { class: "aw-panel-head" }, [
          h("div", {}, [
            h("h2", { id: "awTitle", text: "Smart Awareness" }),
            h("p", { class: "aw-muted", text: "Opt-in context behaviors on Pocket's main face. Local cues + LAN vision only. No recording, no cloud, no person ID, never Station inference." }),
          ]),
          h("button", { type: "button", id: "awClose", text: "Close", onclick: () => setPanelOpen(false) }),
        ]),
        h("div", { class: "aw-section" }, [
          h("label", { class: "aw-check" }, [toggle, " Smart Awareness (opt-in; only samples while camera is on)"]),
          h("label", { class: "aw-check" }, [deepToggle, " Use LAN vision worker for deeper scene reading"]),
          h("label", { class: "aw-check" }, [speechToggle, " Add short spoken reactions (never during speech, quiet hours or focus)"]),
          status,
          h("div", { class: "aw-row" }, [camBtn, stopBtn]),
        ]),
        h("div", { class: "aw-section" }, [
          h("h3", { text: "Face props — animate on the main face" }),
          h("p", { class: "aw-muted", text: "These buttons trigger the same original canvas props used by Dining, Party, Pet and awareness. Props never open a preview widget." }),
          propGrid,
        ]),
        h("div", { class: "aw-section" }, [
          h("h3", { text: "Learn a room from confirmed examples" }),
          h("p", { class: "aw-muted", text: "Confirm two or more examples for a room. Saved records contain only a small numeric color/light signature, the room name and your tags — never camera images or footage. Tag a room “quiet” to pause automatic actions there." }),
          h("div", { class: "aw-row" }, [captureBtn]),
          sampleStatus,
          h("div", { class: "aw-row" }, [roomName, roomTags, confirmBtn]),
          roomList,
          matchStatus,
          h("div", { class: "aw-row" }, [wrongRoomBtn]),
        ]),
        h("div", { class: "aw-section" }, [
          h("h3", { text: "Override activity" }),
          h("p", { class: "aw-muted", text: "Mistaken activity? Mute automatic actions, choose the activity you intend, or pause for 10 minutes. Overrides expire automatically." }),
          h("div", { class: "aw-row" }, [overrideSel, applyOverrideBtn, notNowBtn]),
        ]),
        h("div", { class: "aw-section" }, [
          h("h3", { text: "Recent awareness" }),
          logList,
        ]),
      ]);
      document.body.appendChild(panel);

      els = { hud, hudText: hud.querySelector(".aw-hud-text"), status, toggle, deepToggle, speechToggle, camBtn, stopBtn, captureBtn, roomName, roomTags, confirmBtn, sampleStatus, roomList, matchStatus, wrongRoomBtn, overrideSel, applyOverrideBtn, notNowBtn, logList, panel };

      toggle.addEventListener("change", () => setEnabled(toggle.checked));
      deepToggle.addEventListener("change", () => {
        settings().awarenessDeep = deepToggle.checked;
        saveSettings();
        syncUi();
      });
      speechToggle.addEventListener("change", () => {
        settings().awarenessSpeech = speechToggle.checked;
        saveSettings();
      });
      const btn = document.getElementById("awarenessBtn");
      if (btn) btn.addEventListener("click", () => setPanelOpen(!panelOpen));
      document.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape" && panelOpen) setPanelOpen(false);
      });
      syncUi();
      renderRooms();
      renderLog();
    }

    function renderLog() {
      if (!els.logList) return;
      els.logList.textContent = "";
      const items = recentLog.slice(-6).reverse();
      if (!items.length) {
        els.logList.appendChild(h("p", { class: "aw-muted", text: "No awareness events yet." }));
        return;
      }
      for (const item of items) {
        const time = new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        els.logList.appendChild(h("div", { class: "aw-log-row aw-log-" + item.kind }, [h("span", { class: "aw-log-time", text: time }), " ", h("span", { text: item.text })]));
      }
    }

    function setPanelOpen(open) {
      panelOpen = !!open;
      if (!els.panel) return;
      els.panel.hidden = !panelOpen;
      const btn = document.getElementById("awarenessBtn");
      if (btn) btn.setAttribute("aria-expanded", panelOpen ? "true" : "false");
      if (panelOpen) {
        refreshRooms();
        syncUi();
        renderLog();
      }
    }

    function syncUi() {
      const s = settings();
      const live = cameraUsable();
      const on = !!s.awarenessEnabled;
      if (!els.hud) return;
      els.hud.hidden = !on;
      els.hud.dataset.state = on ? (live ? "live" : "ready") : "off";
      els.hud.dataset.camera = live ? "on" : "off";
      if (on) {
        const text = live
          ? "Awareness on · camera live · local only"
          : "Awareness on · camera off (tap Camera)";
        if (!lastStatusText || /^Awareness (off|on|ready|waiting)/i.test(lastStatusText) || lastStatusText.indexOf("Awareness on") === 0) {
          // Keep detailed status from the last tick when it is informative.
        }
        els.hudText.textContent = live ? "Awareness on · camera live" : "Awareness on · camera off";
        els.hud.title = text + ". No recording or upload; tap Stop to stop instantly.";
      }
      if (els.toggle) els.toggle.checked = on;
      if (els.deepToggle) els.deepToggle.checked = s.awarenessDeep !== false;
      if (els.speechToggle) els.speechToggle.checked = !!s.awarenessSpeech;
      if (els.camBtn) {
        els.camBtn.textContent = live ? "Turn camera off" : "Turn camera on";
        els.camBtn.classList.toggle("aw-primary", !live);
      }
      if (els.status) els.status.textContent = lastStatusText;
      if (els.captureBtn) els.captureBtn.disabled = !live;
      if (els.wrongRoomBtn) {
        const has = !!(engine.room && engine.roomMatch && engine.roomMatch.reason === "matched");
        els.wrongRoomBtn.disabled = !has;
      }
    }

    function updateHudState() {
      // Never overwrite detailed text with a generic label while active.
      syncUi();
    }

    // ---------- settings / enable / stop ----------
    function setEnabled(on) {
      const s = settings();
      s.awarenessEnabled = !!on;
      saveSettings();
      if (!on) {
        engine.reset();
        prevLuma = null;
        pendingSample = null;
        stopTimer();
        setStatusText("Awareness off");
        log("Awareness off", "info");
      } else {
        startTimer();
        setStatusText(cameraUsable() ? "Awareness on — watching local cues" : "Awareness on — turn camera on to begin");
        log("Awareness on (opt-in)", "info");
      }
      syncUi();
      emit("kpc-awareness-state", { enabled: enabled(), cameraLive: cameraUsable() });
    }

    function toggleCamera() {
      const k = kpc();
      const live = cameraUsable();
      if (typeof k.setCameraEnabled === "function") k.setCameraEnabled(!live);
      else if (cameraLive) {
        cameraLive = false;
        syncUi();
      }
    }

    function stopAll() {
      setEnabled(false);
      const k = kpc();
      try {
        if (typeof k.setCameraEnabled === "function") k.setCameraEnabled(false);
      } catch {}
      try {
        const activeProp = typeof k.facePropActive === "function" ? k.facePropActive() : null;
        if (activeProp && activeProp.source && String(activeProp.source).indexOf("awareness") === 0 && typeof k.cancelFaceProp === "function") {
          k.cancelFaceProp();
        }
      } catch {}
      cameraLive = false;
      cameraIntent = false;
      engine.reset();
      prevLuma = null;
      pendingSample = null;
      stopTimer();
      setStatusText("Awareness stopped — camera off");
      log("Stopped instantly (camera released)", "stop");
      syncUi();
    }

    function onCameraState(on, live) {
      cameraIntent = !!on;
      cameraLive = !!(on && live);
      if (!cameraLive) {
        prevLuma = null;
        pendingSample = null;
        if (els.confirmBtn) els.confirmBtn.disabled = true;
      }
      if (enabled() && on && !live) {
        setStatusText("Camera starting…");
      } else if (cameraLive && enabled()) {
        setStatusText("Awareness on — camera live; sampling local cues only");
        startTimer();
      } else if (!cameraLive && enabled()) {
        setStatusText("Awareness on — camera off (tap Camera)");
        stopTimer();
      }
      syncUi();
      emit("kpc-awareness-camera", { cameraLive });
    }

    // ---------- timers ----------
    function startTimer() {
      if (localTimer || disposed) return;
      localTimer = global.setInterval(() => {
        if (!enabled() || !cameraUsable() || document.visibilityState === "hidden") return;
        tickOnce().catch(() => {});
      }, 5000);
    }
    function stopTimer() {
      if (localTimer) {
        global.clearInterval(localTimer);
        localTimer = null;
      }
    }

    // ---------- sampling ----------
    function captureLocal() {
      const v = video();
      if (!v || !v.videoWidth || !v.videoHeight || v.readyState < 2) return null;
      const W = 48;
      const H = 36;
      const c = captureLocal._canvas || (captureLocal._canvas = document.createElement("canvas"));
      c.width = W;
      c.height = H;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return null;
      try {
        g.drawImage(v, 0, 0, W, H);
      } catch {
        return null;
      }
      const img = g.getImageData(0, 0, W, H);
      const feats = Core.extractFeaturesFromPixels(img.data, W, H);
      // coarse luma sample for motion (no pixel retention)
      const cur = [];
      for (let i = 0; i < img.data.length; i += 4 * 7) {
        cur.push((0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2]) / 255);
      }
      const motion = Core.frameMotion(prevLuma, cur);
      prevLuma = cur;
      const noisy = motion > 0.22;
      return {
        features: feats.features,
        luma: feats.luma,
        saturation: feats.saturation,
        warmRatio: feats.warmRatio,
        coolRatio: feats.coolRatio,
        lowLight: feats.lowLight,
        motion: Math.round(motion * 1000) / 1000,
        noisy,
        quality: feats.lowLight ? "low_light" : noisy ? "motion_noise" : "ok",
      };
    }

    function captureBlob(maxDim) {
      const v = video();
      if (!v || !v.videoWidth || !v.videoHeight || v.readyState < 2) return Promise.resolve(null);
      const scale = Math.min(1, (maxDim || 480) / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const g = c.getContext("2d");
      if (!g) return Promise.resolve(null);
      try {
        g.drawImage(v, 0, 0, c.width, c.height);
      } catch {
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        try {
          c.toBlob((b) => {
            // Clear the transient canvas reference immediately after encoding.
            try {
              g.clearRect(0, 0, c.width, c.height);
            } catch {}
            resolve(b);
          }, "image/jpeg", 0.8);
        } catch {
          resolve(null);
        }
      });
    }

    function authHeaders() {
      const k = kpc();
      const hdr = {};
      const token = k.settings && k.settings.adminToken;
      if (token) hdr["X-KPC-Token"] = token;
      return hdr;
    }

    async function deepObserve(local) {
      const k = kpc();
      if (!settings().awarenessDeep) return { obs: null, reason: "deep_off" };
      if (k.navigator === false || (global.navigator && global.navigator.onLine === false)) return { obs: null, reason: "offline" };
      if (Date.now() < deepBackoffUntil) return { obs: null, reason: "worker_backoff" };
      const blob = await captureBlob(480);
      if (!blob) return { obs: null, reason: "no_frame" };
      const fd = new FormData();
      fd.append("file", blob, "awareness.jpg");
      fd.append("profile_id", profileId());
      fd.append("device_id", deviceId());
      fd.append("no_save", "true");
      if (local) {
        fd.append("local_json", JSON.stringify({
          low_light: !!local.lowLight,
          noisy: !!local.noisy,
          luma: local.luma,
          motion: local.motion,
          quality: local.quality,
        }));
      }
      try {
        const res = await fetch("/api/awareness/scene", { method: "POST", headers: authHeaders(), body: fd });
        const ct = res.headers.get("content-type") || "";
        const body = ct.includes("application/json") ? await res.json().catch(() => null) : null;
        if (!res.ok) {
          const msg = body && (body.detail || body.error) ? body.detail || body.error : "HTTP " + res.status;
          if (res.status === 503 || res.status === 429) deepBackoffUntil = Date.now() + 20000;
          throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
        }
        if (!body || body.ok === false) throw new Error("scene worker returned no observation");
        return { obs: body, reason: "ok" };
      } catch (e) {
        deepBackoffUntil = Date.now() + 15000;
        return { obs: null, reason: "worker_unavailable", detail: e && e.message ? e.message : String(e) };
      }
    }

    function gatingNow() {
      const k = kpc();
      const s = settings();
      const now = Date.now();
      const activeMode = global.KPCModes && typeof global.KPCModes.activeMode === "function" ? global.KPCModes.activeMode() : null;
      const social = { dining: 1, party: 1, pet: 1 };
      const manualMode = activeMode && !social[activeMode] ? activeMode : null;
      const speech = k.speech || {};
      const face = k.face || {};
      const kState = face.state || "";
      const listeningActive = !!(
        (k.classic && (k.classic.running || k.classic.listeningVoice)) ||
        (k.localStt && (k.localStt.running || k.localStt.recording))
      );
      const speaking = !!(speech.isSpeaking || speech.echoMuted || kState === "speaking" || kState === "listening" || listeningActive);
      const quietHours = inQuietHours(now, s.quietHoursStart != null ? s.quietHoursStart : 22, s.quietHoursEnd != null ? s.quietHoursEnd : 7);
      const qState = k.getQuietState ? k.getQuietState() : null;
      const quietMode = !!(qState && qState.active);
      const inCall = !!(qState && qState.inCall);
      const quiet = !!quietHours || quietMode || inCall;
      const hour = new Date(now).getHours();
      const propActive = typeof k.facePropActive === "function" ? k.facePropActive() : null;
      return {
        awarenessEnabled: !!s.awarenessEnabled,
        cameraOn: cameraUsable(),
        quietHours: quiet,
        quietMode,
        inCall,
        focusMode: !!s.focusMode || activeMode === "desk" || activeMode === "study" || activeMode === "thinking",
        sleep: s.mode === "bedside" || kState === "sleep",
        speaking,
        manualMode,
        allowDuringManualMode: !!(activeMode && social[activeMode]),
        lateEvening: hour >= 20 || hour < 6,
        speechAllowed: !!s.awarenessSpeech && !quiet && !speaking,
        propActive,
      };
    }

    function roomForLocal(local, scene) {
      if (!rooms || !rooms.length) return { room: null, score: 0, reason: "no_rooms", threshold: Core.DEFAULT_CONFIG.roomMinSimilarity };
      const candidates = rooms.filter((r) => !mismatchRoomIds.has(r.id));
      const res = Core.matchRoom(candidates, local.features, scene || "unknown", local);
      if (res.room && mismatchRoomIds.has(res.room.id)) return { room: null, score: res.score, reason: "user_override" };
      return res;
    }

    function applyRoomUi(res, local) {
      if (!els.matchStatus) return;
      if (res && res.room) {
        const conf = Math.round((res.score || 0) * 100) + "%";
        const count = res.room.examples_count != null ? res.room.examples_count : (res.examples_count != null ? res.examples_count : 0);
        els.matchStatus.textContent = `Room: ${res.room.name} (learned, ${count} examples, match ${conf})`;
        engine.setRoom(res.room, res);
      } else {
        const reason = res && res.reason === "too_few_examples" ? "needs another confirmed example" : res && res.reason === "user_override" ? "overridden by you" : res && res.reason === "room_quiet" ? "quiet room" : "unfamiliar room (not guessed)";
        els.matchStatus.textContent = `Room: ${reason}`;
        engine.setRoom(null, res || null);
      }
      if (els.wrongRoomBtn) els.wrongRoomBtn.disabled = !(res && res.room);
    }

    /**
     * Run one awareness step. Used by the 5s timer and by tests.
     * opts.forceDeep: run deep observation even if interval not elapsed.
     * opts.observation: inject a scripted normalized observation (skips camera).
     */
    async function tickOnce(optsIn) {
      if (busy) return { skipped: "busy" };
      if (!enabled()) return { skipped: "disabled" };
      const o = optsIn || {};
      const injected = o.observation != null;
      if (!injected && !cameraUsable()) {
        setStatusText("Awareness on — camera off (tap Camera)");
        syncUi();
        return { skipped: "camera_off" };
      }
      if (!injected && document.visibilityState === "hidden") return { skipped: "hidden" };
      busy = true;
      try {
        const local = o.local || (injected ? {} : captureLocal() || {});
        let obs = null;
        let deep = { reason: "not_requested" };
        const wantDeep = injected ? !!o.observation && o.observation.fromDeep !== false : (settings().awarenessDeep !== false && (o.forceDeep || tickCount % 3 === 0 || Date.now() - lastDeepAt > 14000));
        if (!injected && wantDeep && Core && cameraUsable()) {
          deep = await deepObserve(local);
          lastDeepAt = Date.now();
          obs = deep.obs;
          if (deep.obs && deep.obs.low_light) local.lowLight = true;
        } else if (injected) {
          obs = o.observation;
        }
        tickCount += 1;
        let normObs = null;
        if (obs) {
          // Server returns raw_confidence; core applies local low-light/noise/blur
          // penalties once so multi-frame gating stays consistent.
          const raw = {
            scene: obs.scene,
            confidence: obs.raw_confidence != null ? obs.raw_confidence : obs.confidence,
            evidence: obs.evidence,
            blurry: obs.blurry,
            uncertain: obs.uncertain,
            model: obs.model,
            worker: obs.worker,
            source: obs.source || "lan_vision_worker",
          };
          normObs = Core.normalizeObservation(raw, local, engine.cfg);
          if (obs.blurry && local) local.noisy = local.noisy || false;
          engine.observe(normObs, local, { now: Date.now() });
          if (local.lowLight) engine.observeLocal(local, { now: Date.now() });
        } else if (!injected) {
          engine.observeLocal(local, { now: Date.now() });
        }
        const sceneForRoom = normObs ? normObs.scene : "unknown";
        const roomRes = local && local.features ? roomForLocal(local, sceneForRoom) : { room: null, score: 0, reason: "no_features" };
        applyRoomUi(roomRes, local);
        const gating = gatingNow();
        // Wait for room quiet/tags check using engine's room.
        const decision = engine.evaluate(gating, local, { now: Date.now() });
        if (decision.action) {
          const k = kpc();
          const trigger = typeof k.triggerFaceProp === "function" ? k.triggerFaceProp(decision.action, { source: "awareness", priority: decision.priority }) : false;
          if (trigger && decision.speech && gating.speechAllowed && k.speech && typeof k.speech.enqueue === "function") {
            try {
              k.speech.enqueue(decision.speech);
            } catch {}
          }
          const roomName = decision.room ? " in " + decision.room.name : "";
          log(`Triggered “${decision.action}” from ${decision.scene}${roomName}${trigger ? "" : " (face prop busy)"}`, "trigger");
          setStatusText(`Awareness: ${decision.scene} → ${decision.action}${trigger ? "" : " (busy)"}`);
          emit("kpc-awareness-action", { decision, triggered: trigger });
        } else {
          const reason = decision.reason;
          if (normObs && normObs.qualifies) {
            const c = engine.candidates.get(normObs.scene);
            const count = c ? c.count : 0;
            setStatusText(`Awareness: ${normObs.scene} evidence ${count}/${engine.cfg.minSamples}${reason === "speaking" ? "" : ""}`);
            if (reason === "conversation") setStatusText("Awareness paused — conversation in progress");
            else if (reason === "quiet_hours") setStatusText("Awareness quiet — quiet hours");
            else if (reason === "focus_mode" || reason === "manual_mode") setStatusText("Awareness paused — focus/manual mode");
            else if (reason === "cooldown" || reason === "repeated_same_object") setStatusText(`Awareness: noticed ${normObs.scene}, holding back (${reason.replace(/_/g, " ")})`);
            else if (reason === "override_none") setStatusText("Awareness muted by your override");
          } else if (obs) {
            setStatusText(`Awareness: ${obs.scene} not confident enough — no action`);
            if (reason === "conversation") setStatusText("Awareness paused — conversation in progress");
          } else if (local.lowLight) {
            setStatusText("Awareness: dim room (local cue only)");
            if (reason === "quiet_hours") setStatusText("Awareness quiet — quiet hours");
            else if (reason === "conversation") setStatusText("Awareness paused — conversation in progress");
          } else if (deep.reason === "worker_unavailable") {
            setStatusText("Awareness: LAN vision offline — local cues only, no guessing");
          } else if (deep.reason === "offline") {
            setStatusText("Awareness: offline — local cues only");
          } else if (!injected) {
            setStatusText(local.lowLight ? "Awareness: dim room (local cue only)" : "Awareness on — watching local cues");
          }
        }
        syncUi();
        return { decision, observation: normObs, local, room: roomRes, gating, deep: deep.reason };
      } finally {
        busy = false;
      }
    }

    /** Public test/debug helper: process a scripted observation without camera. */
    async function processObservation(observation, local, meta) {
      const now = meta && meta.now != null ? meta.now : Date.now();
      const lo = local || {};
      return tickOnce({ observation, local: lo });
    }

    function ingestGesture(gesture) {
      if (!enabled() || !cameraUsable()) return null;
      const now = Date.now();
      const res = engine.observeGesture(gesture && (gesture.gesture || gesture), { now });
      if (!res.scene) return null;
      const decision = engine.evaluate(gatingNow(), {}, { now });
      if (decision.action) {
        const k = kpc();
        const triggered = typeof k.triggerFaceProp === "function" ? k.triggerFaceProp(decision.action, { source: "awareness_gesture", priority: decision.priority }) : false;
        log(`Gesture ${gesture.gesture || gesture} → ${decision.action}${triggered ? "" : " (busy)"}`, "trigger");
        emit("kpc-awareness-action", { decision, triggered, source: "gesture" });
      } else {
        log(`Gesture ${gesture.gesture || gesture} ignored (${decision.reason.replace(/_/g, " ")})`, "info");
      }
      return decision;
    }

    // ---------- manual props ----------
    function triggerPropFromPanel(id) {
      const k = kpc();
      if (typeof k.triggerFaceProp === "function") {
        const ok = k.triggerFaceProp(id, { source: "panel", force: true });
        if (ok) log(`Manual face prop: ${id}`, "trigger");
      }
    }

    // ---------- rooms ----------
    async function refreshRooms() {
      const k = kpc();
      try {
        const path = "/api/awareness/rooms?profile_id=" + encodeURIComponent(profileId());
        const res = typeof k.api === "function" ? await k.api(path) : await (await fetch(path)).json();
        rooms = (res && res.rooms) || [];
        renderRooms();
      } catch (e) {
        if (els.roomList) els.roomList.textContent = "Saved rooms are unavailable right now.";
      }
    }

    function renderRooms() {
      if (!els.roomList) return;
      els.roomList.textContent = "";
      if (!rooms.length) {
        els.roomList.appendChild(h("p", { class: "aw-muted", text: "No learned rooms yet. Confirm two examples to teach a room." }));
        return;
      }
      for (const r of rooms) {
        const tags = (r.tags || []).join(", ");
        const meta = `${r.examples_count} confirmed example${r.examples_count === 1 ? "" : "s"} · no images stored${tags ? " · " + tags : ""}`;
        const renameBtn = h("button", { type: "button", text: "Rename", onclick: () => renameRoom(r) });
        const forgetBtn = h("button", { type: "button", class: "aw-danger", text: "Forget", onclick: () => forgetRoom(r) });
        const clearBtn = h("button", { type: "button", text: "Clear examples", onclick: () => clearExamples(r) });
        els.roomList.appendChild(
          h("div", { class: "aw-room-row", "data-room-id": r.id }, [
            h("div", {}, [h("strong", { text: r.name }), h("div", { class: "aw-muted", text: meta })]),
            h("div", { class: "aw-row" }, [renameBtn, clearBtn, forgetBtn]),
          ])
        );
      }
    }

    async function captureRoomSample() {
      if (!cameraUsable()) {
        if (els.sampleStatus) els.sampleStatus.textContent = "Turn the camera on first (explicit opt-in). Nothing was captured.";
        return null;
      }
      if (els.sampleStatus) els.sampleStatus.textContent = "Capturing one transient sample…";
      const local = captureLocal();
      if (!local) {
        if (els.sampleStatus) els.sampleStatus.textContent = "Camera preview is not ready yet. Try again in a moment.";
        return null;
      }
      let obs = null;
      const d = await deepObserve(local);
      if (d.obs) obs = d.obs;
      pendingSample = {
        features: local.features,
        low_light: !!local.lowLight,
        scene: obs ? obs.scene : "unknown",
        confidence: obs ? obs.confidence : 0,
        local,
        at: Date.now(),
      };
      if (els.confirmBtn) els.confirmBtn.disabled = false;
      if (els.sampleStatus) {
        const sceneTxt = pendingSample.scene === "unknown" ? "no confident scene (fine — local signature only)" : `looks like ${pendingSample.scene} (${Math.round((pendingSample.confidence || 0) * 100)}%)`;
        els.sampleStatus.textContent = `Sample ready — ${sceneTxt}. Name the room and confirm. The frame was discarded; only the numeric signature will be saved.`;
      }
      if (els.roomName) els.roomName.focus();
      return pendingSample;
    }

    async function confirmRoomSample() {
      if (!pendingSample) {
        if (els.sampleStatus) els.sampleStatus.textContent = "Capture a sample first.";
        return null;
      }
      const name = (els.roomName && els.roomName.value || "").trim();
      if (!name) {
        if (els.sampleStatus) els.sampleStatus.textContent = "Type a room name first (for example Kitchen).";
        if (els.roomName) els.roomName.focus();
        return null;
      }
      const tags = (els.roomTags && els.roomTags.value || "").split(/[,;]/).map((t) => t.trim()).filter(Boolean);
      const k = kpc();
      try {
        const res = await k.api("/api/awareness/rooms", {
          method: "POST",
          body: JSON.stringify({
            profile_id: profileId(),
            name,
            features: pendingSample.features,
            scene: pendingSample.scene,
            confidence: pendingSample.confidence,
            tags,
            low_light: pendingSample.low_light,
          }),
        });
        const count = res && res.room ? res.room.examples_count : 1;
        if (els.sampleStatus) els.sampleStatus.textContent = `Saved “${name}” (${count} confirmed example${count === 1 ? "" : "s"}). No camera frame was stored.`;
        if (els.roomName) els.roomName.value = "";
        if (els.roomTags) els.roomTags.value = "";
        pendingSample = null;
        if (els.confirmBtn) els.confirmBtn.disabled = true;
        mismatchRoomIds.delete(res && res.room ? res.room.id : "");
        await refreshRooms();
        log(`Confirmed room example for “${name}” (${count})`, "info");
        return res;
      } catch (e) {
        if (els.sampleStatus) els.sampleStatus.textContent = "Could not save room: " + (e && e.message ? e.message : String(e));
        return null;
      }
    }

    async function renameRoom(room) {
      const k = kpc();
      const name = global.prompt ? global.prompt("Rename room", room.name) : null;
      if (name == null) return;
      const next = String(name).trim();
      if (!next) return;
      try {
        await k.api("/api/awareness/rooms/" + encodeURIComponent(room.id), {
          method: "PATCH",
          body: JSON.stringify({ profile_id: profileId(), name: next }),
        });
        log(`Renamed room “${room.name}” → “${next}”`, "info");
        await refreshRooms();
      } catch (e) {
        log("Rename failed: " + (e && e.message ? e.message : String(e)), "info");
      }
    }

    async function forgetRoom(room) {
      const k = kpc();
      const ok = global.confirm ? global.confirm(`Forget room “${room.name}” and all of its confirmed examples?`) : true;
      if (!ok) return;
      try {
        await k.api("/api/awareness/rooms/" + encodeURIComponent(room.id) + "?profile_id=" + encodeURIComponent(profileId()), { method: "DELETE" });
        mismatchRoomIds.delete(room.id);
        if (engine.room && engine.room.id === room.id) engine.setRoom(null, null);
        log(`Forgot room “${room.name}”`, "info");
        await refreshRooms();
      } catch (e) {
        log("Forget failed: " + (e && e.message ? e.message : String(e)), "info");
      }
    }

    async function clearExamples(room) {
      const k = kpc();
      const ok = global.confirm ? global.confirm(`Clear confirmed examples for “${room.name}”? The room record stays.`) : true;
      if (!ok) return;
      try {
        await k.api("/api/awareness/rooms/" + encodeURIComponent(room.id) + "/examples?profile_id=" + encodeURIComponent(profileId()), { method: "DELETE" });
        log(`Cleared examples for “${room.name}”`, "info");
        await refreshRooms();
      } catch (e) {
        log("Clear failed: " + (e && e.message ? e.message : String(e)), "info");
      }
    }

    function wrongRoom() {
      if (!engine.room) return;
      mismatchRoomIds.add(engine.room.id);
      log(`Room “${engine.room.name}” marked wrong for this session — will not assume it`, "info");
      engine.setRoom(null, { room: null, score: 0, reason: "user_override" });
      if (els.matchStatus) els.matchStatus.textContent = "Room: overridden by you — unfamiliar until corrected";
      if (els.wrongRoomBtn) els.wrongRoomBtn.disabled = true;
    }

    // ---------- overrides ----------
    function applyOverride() {
      const val = els.overrideSel ? els.overrideSel.value : "auto";
      if (val === "auto") {
        engine.clearOverride();
        log("Activity override cleared (automatic)", "info");
        setStatusText("Awareness: automatic actions restored");
      } else {
        engine.setOverride({ activity: val, ttlMs: Core.DEFAULT_CONFIG.overrideDefaultMs });
        log(val === "none" ? "Automatic actions muted by override (30 min)" : `Activity override: only “${val}” for 30 min`, "info");
        setStatusText(val === "none" ? "Awareness: automatic actions muted by your override" : `Awareness: override active — only ${val}`);
      }
      syncUi();
    }
    function notNow() {
      engine.suppress(Core.DEFAULT_CONFIG.suppressDefaultMs);
      log("Not now — automatic actions paused for 10 minutes", "info");
      setStatusText("Awareness paused for 10 minutes — no automatic actions");
      syncUi();
    }

    // ---------- lifecycle ----------
    function onVisibility() {
      if (document.visibilityState === "hidden") {
        // Drop ephemeral state; the camera hardware release is handled by the
        // existing presence tracker / app visibility handler.
        prevLuma = null;
        pendingSample = null;
        if (els.confirmBtn) els.confirmBtn.disabled = true;
      } else if (enabled() && cameraUsable()) {
        setStatusText("Awareness on — camera live; sampling local cues only");
        startTimer();
        syncUi();
      }
    }
    function onGestureEvent(ev) {
      try {
        ingestGesture(ev && ev.detail);
      } catch {}
    }
    function onAwarenessStateRequest(ev) {
      // Example: window.dispatchEvent(new CustomEvent("kpc-awareness-command",{detail:{action:"stop"}}))
      const action = ev && ev.detail && ev.detail.action;
      if (action === "stop") stopAll();
      else if (action === "on") setEnabled(true);
      else if (action === "off") setEnabled(false);
    }

    function mount() {
      buildUi();
      const s = settings();
      if (s.awarenessEnabled) {
        startTimer();
        setStatusText(cameraUsable() ? "Awareness on — watching local cues" : "Awareness on — turn camera on to begin");
      }
      global.addEventListener("kpc-gesture", onGestureEvent);
      global.addEventListener("kpc-awareness-command", onAwarenessStateRequest);
      document.addEventListener("visibilitychange", onVisibility);
      refreshRooms().catch(() => {});
      syncUi();
    }

    function dispose() {
      disposed = true;
      stopTimer();
      global.removeEventListener("kpc-gesture", onGestureEvent);
      global.removeEventListener("kpc-awareness-command", onAwarenessStateRequest);
      document.removeEventListener("visibilitychange", onVisibility);
      if (els.hud) els.hud.remove();
      if (els.panel) els.panel.remove();
    }

    const api = {
      version: VERSION,
      engine,
      isEnabled: enabled,
      isCameraLive: cameraUsable,
      setEnabled,
      setPanelOpen,
      toggleCamera,
      stopAll,
      stop: stopAll,
      onCameraState,
      tickOnce,
      processObservation,
      ingestGesture,
      refreshRooms,
      captureRoomSample,
      confirmRoomSample,
      triggerPropFromPanel,
      applyOverride,
      notNow,
      getRooms: () => rooms.slice(),
      getStatus: () => ({
        enabled: enabled(),
        cameraLive: cameraUsable(),
        statusText: lastStatusText,
        rooms: rooms.length,
        pendingSample: !!pendingSample,
        mismatchRoomIds: Array.from(mismatchRoomIds),
        recentLog: recentLog.slice(-10),
        engine: engine.snapshot(),
        visibility: document.visibilityState,
        storesImages: false,
        recordsFrames: false,
        cloudUpload: false,
        stationInference: false,
      }),
      _core: Core,
      _debug: () => ({ engine, rooms, prevLumaExists: !!prevLuma, timer: !!localTimer, panelOpen }),
    };
    mount();
    return api;
  }

  const api = { VERSION, create, inQuietHours };
  global.KPCAwareness = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
