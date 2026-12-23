/**
 * Pocket Companion LOOI Ultra client (v2.3.0-rc4)
 * - Hands-free session with streaming transcription, barge-in and visible Stop
 * - Look at this (camera snapshot, read label, live mode, gestures)
 * - Look at my screen (native picker, explicit sharing state, instant stop)
 * - Durable memory panel, manual profile switch, cross-device conversation codes
 * - Tools & play: weather, lookup, reminders, trivia/riddles/20q, gesture game
 * - Dismissible check-ins that respect quiet hours, standby clock, availability chips
 */
(function () {
  const K = window.KPC;
  if (!K) return;
  const S = K.settings;
  const deviceId = () => S.deviceId;
  const profileId = () => S.profileId || "default";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function tokHeader(extra) {
    const h = { ...(extra || {}) };
    if (S.adminToken) h["X-KPC-Token"] = S.adminToken;
    return h;
  }
  async function uapi(path, opts = {}) {
    const isForm = opts.body instanceof FormData;
    const headers = tokHeader(opts.headers || {});
    if (!isForm && opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    const res = await fetch(path, { ...opts, headers });
    const ct = res.headers.get("content-type") || "";
    let body = null;
    if (ct.includes("application/json")) body = await res.json().catch(() => null);
    else body = await res.text().catch(() => "");
    if (!res.ok) {
      const d = body && typeof body === "object" ? body.detail || body.error || JSON.stringify(body) : body;
      const err = new Error(typeof d === "string" ? d : JSON.stringify(d));
      err.status = res.status;
      err.body = body;
      throw err;
    }
    return body;
  }
  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") n.className = v;
        else if (k === "text") n.textContent = v;
        else if (k === "html") n.innerHTML = v;
        else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
        else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
      }
    }
    for (const c of children || []) {
      if (c == null) continue;
      n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return n;
  }
  function speak(text) {
    try {
      if (text) K.speech.enqueue(text);
    } catch {}
  }
  function sourceBubble(text, label, cls) {
    K.appendTranscript("assistant", text);
    const bubbles = document.getElementById("transcript");
    const last = bubbles && bubbles.lastElementChild;
    if (last) {
      const tag = el("div", { class: "source-tag " + (cls || "local"), text: label || "Local" });
      last.appendChild(el("br"));
      last.appendChild(tag);
    }
  }

  // ---------- DOM: buttons, drawer, overlays ----------
  const controls = document.getElementById("controls");
  const stage = document.getElementById("stage");
  const btnDefs = [
    ["hfBtn", "Hands-free", "Start or stop a hands-free conversation session"],
    ["lookBtn", "Look", "Look at this — camera snapshot, read label, live mode"],
    ["screenBtn", "Screen", "Share a tab, window, or screen with the native picker"],
    ["toolsBtn", "Tools", "Weather, lookup, reminders, games"],
    ["memoryBtn", "Memory", "See, correct, forget, or turn off memory"],
    ["standbyBtn", "Clock", "Standby clock"],
  ];
  const btns = {};
  for (const [id, label, title] of btnDefs) {
    const b = el("button", { id, type: "button", title, text: label });
    controls.appendChild(b);
    btns[id] = b;
  }

  const availBox = el("div", { id: "ultraAvail", class: "ultra-avail", "aria-live": "polite" });
  stage.appendChild(availBox);

  // Panel drawer
  const drawer = el("aside", { id: "ultraDrawer", class: "ultra-drawer", hidden: true, role: "dialog", "aria-modal": "true", "aria-labelledby": "ultraDrawerTitle" });
  const drawerHead = el("div", { class: "ultra-drawer-head" }, [
    el("strong", { id: "ultraDrawerTitle", text: "Look & Screen" }),
    el("button", { type: "button", class: "ultra-close", text: "Close", onclick: () => closeDrawer() }),
  ]);
  const secLook = el("section", { id: "secLook", class: "ultra-section" });
  const secTools = el("section", { id: "secTools", class: "ultra-section", hidden: true });
  const secMemory = el("section", { id: "secMemory", class: "ultra-section", hidden: true });
  drawer.appendChild(drawerHead);
  drawer.appendChild(secLook);
  drawer.appendChild(secTools);
  drawer.appendChild(secMemory);
  stage.appendChild(drawer);

  let drawerReturnFocus = null;
  function openDrawer(which) {
    if (drawer.hidden) drawerReturnFocus = document.activeElement;
    drawer.hidden = false;
    document.body.dataset.ultraDrawer = "1";
    secLook.hidden = which !== "look";
    secTools.hidden = which !== "tools";
    secMemory.hidden = which !== "memory";
    document.getElementById("ultraDrawerTitle").textContent =
      which === "look" ? "Look & Screen" : which === "tools" ? "Tools & Play" : "Memory & Profiles";
    if (which === "look") {
      refreshVisionStatus();
      refreshGestureUiState();
    }
    if (which === "tools") {
      loadReminders();
      syncToolsSettings();
    }
    if (which === "memory") loadMemory();
    const closeBtn = drawer.querySelector(".ultra-close");
    if (closeBtn && typeof closeBtn.focus === "function") closeBtn.focus();
  }
  function closeDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true;
    document.body.dataset.ultraDrawer = "0";
    const back = drawerReturnFocus;
    drawerReturnFocus = null;
    if (back && typeof back.focus === "function" && document.contains(back)) {
      try { back.focus(); } catch {}
    }
  }
  document.addEventListener("keydown", (ev) => {
    if (drawer.hidden) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeDrawer();
      return;
    }
    if (ev.key !== "Tab") return;
    const items = Array.from(drawer.querySelectorAll("button:not([hidden]), input:not([hidden]), select:not([hidden]), a[href], textarea:not([hidden]), [tabindex]:not([tabindex='-1'])"))
      .filter((n) => !n.disabled && n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  });

  // ---------- LOOK & SCREEN ----------
  const lookState = el("div", { id: "lookState", class: "ultra-state", text: "Camera off. Voice and text still work." });
  const camPreview = el("video", { id: "ultraCamPreview", class: "ultra-preview", playsinline: true, muted: true, hidden: true });
  const screenPreview = el("video", { id: "ultraScreenPreview", class: "ultra-preview", playsinline: true, muted: true, hidden: true });
  const lookQuestion = el("input", { id: "lookQuestion", type: "text", placeholder: "Ask about this object or screen…", autocomplete: "off", "aria-label": "Question about this object or screen" });
  const lookResult = el("div", { id: "lookResult", class: "ultra-result", "aria-live": "polite" });
  const cableCard = el("div", { id: "cableCard", class: "ultra-result cable-card", hidden: true });
  const cableTestInput = el("input", { id: "cableTestInput", type: "text", placeholder: "Your test result, e.g. video worked with my travel monitor", autocomplete: "off" });
  let lastCableInfo = null;
  let cableDraft = null;
  let cableMatchedNote = null;
  let cableSavedNote = null;
  const liveLabel = el("span", { id: "liveLabel", text: "Live: off" });
  const shareLabel = el("span", { id: "shareLabel", text: "Screen: not shared" });
  let cameraOn = false;
  let liveMode = false;
  let livePausedByGesture = false;
  let liveTimer = null;
  let screenStream = null;
  let lastVisionContextKey = "";
  let keepPreview = false;
  let snapshotArmed = false;
  let snapshotContinuous = false;
  let gestureCapture = null;
  let gestureCaptureSeq = 0;
  let gestureBusy = false;
  let gestureEpoch = 0;
  let gestureActive = null;
  let gestureShotState = "off";
  let gestureShotDetail = "";
  let gestureRetryMode = "";
  let gestureAudioCtx = null;
  let shutterTimer = null;
  let gestureShotStartedAt = 0;
  let gestureShotNoticeBase = "";
  let gestureShotTimer = null;

  const snapshotBtn = el("button", { type: "button", text: "Snapshot", onclick: () => runLook("object") });
  const labelBtn = el("button", { type: "button", text: "Read label", onclick: () => runLook("label") });
  const cableBtn = el("button", { type: "button", text: "Look at this cable", onclick: () => runCableDemo() });
  const liveBtn = el("button", { type: "button", text: "Start live", onclick: () => toggleLive() });
  const shareBtn = el("button", { type: "button", text: "Share screen", onclick: () => startScreenShare() });
  const stopLookBtn = el("button", { type: "button", class: "danger", text: "Stop camera & screen", onclick: () => stopLookAll(true) });
  const askBtn = el("button", { type: "button", text: "Ask", onclick: () => askLook() });
  const gestureStatus = el("div", {
    id: "gestureStatus",
    class: "ultra-state",
    text: "Gestures: camera off — gestures wait for explicit Camera on.",
    "aria-live": "polite",
  });
  const gestureAttention = el("div", {
    id: "gestureAttention",
    class: "hint",
    text: "Attention: camera off — no tracking",
  });
  const armSnapshotBtn = el("button", {
    type: "button",
    id: "gestureArmBtn",
    text: "Arm one-shot OK snapshot",
    "aria-pressed": "false",
    onclick: () => setSnapshotMode(snapshotArmed && !snapshotContinuous ? "off" : "one"),
  });
  const continuousSnapshotBtn = el("button", {
    type: "button",
    id: "gestureContinuousBtn",
    text: "Continuous OK snapshots: off",
    "aria-pressed": "false",
    onclick: () => setSnapshotMode(snapshotContinuous ? "off" : "continuous"),
  });
  const snapshotBanner = el("div", {
    id: "gestureSnapshotBanner",
    class: "ultra-snapshot-banner",
    "data-mode": "off",
    "aria-live": "polite",
    text: "OK-SIGN SNAPSHOT: OFF — an OK sign does nothing.",
  });
  const snapshotThumbImg = el("img", {
    id: "gestureSnapshotThumb",
    class: "ultra-snapshot-thumb",
    alt: "Frozen gesture snapshot thumbnail (memory only)",
    hidden: true,
  });
  const snapshotThumbWrap = el("div", { id: "gestureSnapshotThumbWrap", class: "ultra-snapshot-thumb-wrap", hidden: true }, [
    snapshotThumbImg,
    el("div", { id: "gestureShutterFlash", class: "ultra-shutter-flash" }),
  ]);
  const snapshotStateBadge = el("div", {
    id: "gestureSnapshotState",
    class: "ultra-snapshot-state",
    "data-state": "off",
    text: "",
  });
  const snapshotNotice = el("div", { id: "gestureSnapshotNotice", class: "hint", text: "" });
  const saveCaptureBtn = el("button", {
    type: "button",
    id: "gestureSaveCaptureBtn",
    text: "Save capture…",
    hidden: true,
    onclick: () => saveGestureCapture(),
  });
  const retryCaptureBtn = el("button", {
    type: "button",
    id: "gestureRetryCaptureBtn",
    text: "Retake snapshot",
    hidden: true,
    onclick: () => retryGestureCapture(),
  });
  const discardCaptureBtn = el("button", {
    type: "button",
    id: "gestureDiscardCaptureBtn",
    text: "Discard capture",
    hidden: true,
    onclick: () => discardGestureCapture(),
  });
  const snapshotFeedback = el("div", { id: "gestureSnapshotFeedback", class: "ultra-snapshot-feedback", hidden: true }, [
    snapshotThumbWrap,
    el("div", { class: "ultra-snapshot-meta" }, [snapshotStateBadge, snapshotNotice]),
    el("div", { class: "ultra-row" }, [saveCaptureBtn, retryCaptureBtn, discardCaptureBtn]),
  ]);
  const resumeSpeechBtn = el("button", {
    type: "button",
    id: "resumeSpeechBtn",
    text: "Resume speech",
    hidden: true,
    onclick: async () => {
      let r = false;
      try {
        if (K.speech && K.speech.resumeSpeech) r = await K.speech.resumeSpeech();
      } catch {}
      if (r === "resumed") {
        setLookState("Speech resumed.");
        setStatusSafe("Speech resumed");
        try { K.face.setEmotion("neutral"); } catch {}
      } else {
        setLookState("No paused speech to resume.");
      }
      refreshGestureUiState();
    },
  });
  const gesturesToggleBtn = el("button", {
    type: "button",
    id: "gesturesToggleBtn",
    text: "Gestures: on",
    "aria-pressed": "true",
    onclick: () => {
      const next = !(S.cameraGestures !== false);
      S.cameraGestures = next;
      try { K.saveSettings && K.saveSettings(S); } catch {}
      if (K.gestures && K.gestures.setEnabled) K.gestures.setEnabled(next);
      refreshGestureUiState();
      setLookState(next ? "Local gestures on — camera must be on." : "Local gestures off — attention and gestures paused.");
    },
  });
  const gestureSection = el("div", { class: "ultra-sub", "aria-label": "Local gestures and attention" }, [
    el("h4", { text: "Local gestures & attention" }),
    snapshotBanner,
    gestureStatus,
    gestureAttention,
    el("div", { class: "ultra-row" }, [armSnapshotBtn, continuousSnapshotBtn, resumeSpeechBtn, gesturesToggleBtn]),
    snapshotFeedback,
  ]);
  const keepChk = el("input", { id: "keepPreview", type: "checkbox", "aria-label": "Keep camera preview on after Snapshot" });
  keepChk.addEventListener("change", () => {
    keepPreview = keepChk.checked;
    if (!keepPreview && cameraOn && !liveMode && !screenStream) stopCamera();
  });
  secLook.appendChild(lookState);
  secLook.appendChild(el("div", { class: "ultra-row" }, [snapshotBtn, labelBtn, liveBtn, shareBtn]));
  secLook.appendChild(el("div", { class: "ultra-row" }, [cableBtn, el("span", { class: "hint", text: "Cable demo: hold up a cable and check video evidence." })]));
  secLook.appendChild(el("div", { class: "ultra-row" }, [liveLabel, shareLabel, stopLookBtn]));
  secLook.appendChild(el("div", { class: "ultra-previews" }, [camPreview, screenPreview]));
  secLook.appendChild(el("div", { class: "ultra-row" }, [el("label", { class: "ultra-check" }, [keepChk, " Keep camera preview on after snapshot"])]));
  secLook.appendChild(el("div", { class: "ultra-row" }, [lookQuestion, askBtn]));
  secLook.appendChild(lookResult);
  secLook.appendChild(gestureSection);
  secLook.appendChild(cableCard);
  secLook.appendChild(
    el("p", {
      class: "hint",
      text: "Snapshots are sent to the local Portable vision worker and not stored (frame not saved). Opt-in gesture actions: open-palm wave → wave back; thumbs up → celebrate; thumbs down → disappointed; victory → wink; raised finger → pause speech; OK sign → capture the current frame only when one-shot or continuous snapshot mode is armed above. Captures stay transient in memory unless you tap Save capture. Camera off ends both modes. Hand positions only. No stranger identification. Never turns the camera on by itself.",
    })
  );
  secLook.appendChild(buildLookExtras());

  function cameraLiveForSnapshot() {
    try {
      return !!(K.settings && K.settings.cameraEnabled && K.presence && K.presence.hasLiveVideo && K.presence.hasLiveVideo());
    } catch {
      return false;
    }
  }
  function snapshotModeName() {
    return snapshotArmed ? (snapshotContinuous ? "continuous" : "one") : "off";
  }
  function updateSnapshotControls() {
    const has = !!gestureCapture;
    if (snapshotFeedback) snapshotFeedback.hidden = !(gestureShotState !== "off" || has);
    if (snapshotStateBadge) snapshotStateBadge.dataset.state = gestureShotState;
    if (snapshotThumbWrap) snapshotThumbWrap.hidden = !has;
    if (snapshotThumbImg) snapshotThumbImg.hidden = !has;
    if (saveCaptureBtn) saveCaptureBtn.hidden = !has;
    if (discardCaptureBtn) discardCaptureBtn.hidden = !has;
    if (retryCaptureBtn) {
      const showRetry =
        has && ((gestureShotState === "completed" && gestureRetryMode === "capture") ||
          (gestureShotState === "failed" && gestureRetryMode === "upload"));
      retryCaptureBtn.hidden = !showRetry;
      retryCaptureBtn.textContent =
        gestureShotState === "failed" ? "Retry sending captured frame" : "Retake snapshot";
    }
  }
  function stopGestureShotTimer() {
    if (gestureShotTimer) {
      clearInterval(gestureShotTimer);
      gestureShotTimer = null;
    }
  }
  function paintGestureElapsed() {
    if (!snapshotNotice) return;
    const secs = Math.max(0, Math.round((Date.now() - gestureShotStartedAt) / 1000));
    snapshotNotice.textContent = gestureShotNoticeBase + (secs >= 1 ? ` · ${secs}s elapsed` : "");
  }
  function setGestureShotState(state, text, notice) {
    gestureShotState = state || "off";
    gestureShotDetail = text || "";
    if (snapshotStateBadge) {
      snapshotStateBadge.dataset.state = gestureShotState;
      snapshotStateBadge.textContent = gestureShotDetail;
    }
    if (snapshotNotice && notice != null) {
      gestureShotNoticeBase = notice;
      snapshotNotice.textContent = notice;
    }
    const waiting = gestureShotState === "waiting" || gestureShotState === "analyzing";
    if (waiting) {
      if (!gestureShotTimer) gestureShotStartedAt = Date.now();
      stopGestureShotTimer();
      gestureShotTimer = setInterval(paintGestureElapsed, 1000);
    } else {
      stopGestureShotTimer();
    }
    updateSnapshotControls();
  }
  function clearGestureCapture() {
    gestureEpoch += 1;
    gestureCapture = null;
    gestureRetryMode = "";
    gestureShotState = "off";
    gestureShotDetail = "";
    gestureShotNoticeBase = "";
    stopGestureShotTimer();
    clearTimeout(shutterTimer);
    shutterTimer = null;
    if (snapshotThumbImg) {
      snapshotThumbImg.removeAttribute("src");
      snapshotThumbImg.hidden = true;
    }
    if (snapshotThumbWrap) {
      snapshotThumbWrap.hidden = true;
      snapshotThumbWrap.classList.remove("firing");
    }
    if (snapshotStateBadge) {
      snapshotStateBadge.dataset.state = "off";
      snapshotStateBadge.textContent = "";
    }
    if (snapshotNotice) snapshotNotice.textContent = "";
    updateSnapshotControls();
  }
  function updateArmUi() {
    const mode = snapshotModeName();
    if (snapshotBanner) {
      snapshotBanner.dataset.mode = mode;
      snapshotBanner.classList.toggle("armed", mode !== "off");
      snapshotBanner.classList.toggle("continuous", mode === "continuous");
      snapshotBanner.textContent =
        mode === "continuous"
          ? "OK-SIGN SNAPSHOT: CONTINUOUS ON — each OK sign after release captures one frame until camera off or toggle off."
          : mode === "one"
            ? "OK-SIGN SNAPSHOT: ONE-SHOT ARMED — the next OK sign captures one frame."
            : "OK-SIGN SNAPSHOT: OFF — an OK sign does nothing.";
    }
    if (armSnapshotBtn) {
      armSnapshotBtn.textContent = mode === "one" ? "Disarm one-shot OK snapshot" : "Arm one-shot OK snapshot";
      armSnapshotBtn.setAttribute("aria-pressed", mode === "one" ? "true" : "false");
      armSnapshotBtn.classList.toggle("danger", mode === "one");
    }
    if (continuousSnapshotBtn) {
      continuousSnapshotBtn.textContent = "Continuous OK snapshots: " + (snapshotContinuous ? "on" : "off");
      continuousSnapshotBtn.setAttribute("aria-pressed", snapshotContinuous ? "true" : "false");
      continuousSnapshotBtn.classList.toggle("danger", snapshotContinuous);
    }
    updateSnapshotControls();
  }
  function setSnapshotMode(mode) {
    const m = mode === "continuous" ? "continuous" : mode === "one" ? "one" : "off";
    if (m !== "off" && !cameraLiveForSnapshot()) {
      setLookState("Turn Camera on before arming OK-sign snapshots.");
      setStatusSafe("Turn Camera on first");
      return false;
    }
    ensureShutterAudio();
    snapshotArmed = m !== "off";
    snapshotContinuous = m === "continuous";
    updateArmUi();
    if (m === "continuous") {
      setLookState("Continuous OK snapshots armed for this camera session — show OK, lower your hand, then show OK again. Captures stay transient unless you tap Save capture. Camera off ends this mode.");
      setStatusSafe("Continuous OK snapshots armed");
    } else if (m === "one") {
      setLookState("One-shot OK snapshot armed — show an OK sign to capture the current frame immediately. The frame is transient and saved only if you choose Save capture.");
      setStatusSafe("One-shot OK snapshot armed");
    } else {
      setLookState("OK-sign snapshot off — an OK sign does nothing and takes no capture.");
      setStatusSafe("OK-sign snapshot off");
    }
    return true;
  }
  function setSnapshotArmed(on) {
    return setSnapshotMode(on ? "one" : "off");
  }
  function endGestureSnapshotModes(reason) {
    const was = snapshotArmed || snapshotContinuous;
    snapshotArmed = false;
    snapshotContinuous = false;
    // Camera-off / stop / hidden-tab cancels any queued or delayed snapshot work.
    gestureEpoch += 1;
    gestureBusy = false;
    gestureActive = null;
    clearGestureCapture();
    updateArmUi();
    if (was && reason === "camera_off") {
      setLookState("Camera off — gesture snapshot modes ended and transient capture cleared.");
    }
    return was;
  }
  function ensureShutterAudio() {
    try {
      if (gestureAudioCtx) {
        if (gestureAudioCtx.state === "suspended" && gestureAudioCtx.resume) {
          Promise.resolve(gestureAudioCtx.resume()).catch(() => {});
        }
        return gestureAudioCtx;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      gestureAudioCtx = new AC();
      if (gestureAudioCtx.state === "suspended" && gestureAudioCtx.resume) {
        Promise.resolve(gestureAudioCtx.resume()).catch(() => {});
      }
      return gestureAudioCtx;
    } catch {
      return null;
    }
  }
  function playShutterCue() {
    // Audible local shutter cue: two short filtered-style noise clicks, no file or network.
    const ctx = ensureShutterAudio();
    if (!ctx) return false;
    try {
      const t = ctx.currentTime + 0.005;
      const dur = 0.055;
      const buffer = ctx.createBuffer(1, Math.max(1, Math.ceil(ctx.sampleRate * dur)), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const k = i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 2.4);
      }
      for (const [offset, gainValue, rate] of [[0, 0.22, 1], [0.07, 0.13, 0.78]]) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        if (src.playbackRate) src.playbackRate.value = rate;
        const gain = ctx.createGain();
        gain.gain.value = gainValue;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(t + offset);
        src.stop(t + offset + dur + 0.02);
      }
      return true;
    } catch {
      return false;
    }
  }
  function refreshGestureUiState() {
    const g = K.gestures;
    const camPref = !!(K.settings && K.settings.cameraEnabled);
    if (!camPref && (snapshotArmed || snapshotContinuous)) {
      endGestureSnapshotModes("camera_off");
    }
    if (gestureStatus) {
      gestureStatus.textContent =
        g && g.statusText ? g.statusText() : "Gestures: camera off — gestures wait for explicit Camera on.";
    }
    const on = S.cameraGestures !== false;
    if (gesturesToggleBtn) {
      gesturesToggleBtn.textContent = "Gestures: " + (on ? "on" : "off");
      gesturesToggleBtn.setAttribute("aria-pressed", on ? "true" : "false");
    }
    if (resumeSpeechBtn) resumeSpeechBtn.hidden = !(K.speech && K.speech.isPaused);
    if (gestureAttention) {
      const st = g && g.stats ? g.stats() : null;
      if (st && st.active) {
        gestureAttention.textContent = st.handVisible
          ? "Hand glance: " +
            (st.hand ? (st.hand.x < -0.2 ? "left" : st.hand.x > 0.2 ? "right" : "center") : "tracking") +
            " — position only, no identity"
          : "Attention: watching for a person or hand (position only)";
      } else {
        gestureAttention.textContent = "Attention: camera off — no tracking";
      }
    }
  }
  function handleGestureUi(detail) {
    const d = detail || {};
    if (d.action === "pause_speech") {
      refreshGestureUiState();
      if (d.gesture && K.speech && K.speech.isPaused) {
        setLookState("Raised finger — speech paused. Tap Resume speech to continue, or Stop to end it.");
      }
    }
    if (d.action === "snapshot_focus" || d.gesture === "ok") {
      if (!(d.armedForSnapshot && snapshotArmed)) {
        setLookState("OK sign recognized — snapshot mode is off. No capture was taken or sent.");
        lookResult.textContent = "OK sign recognized. No snapshot was captured or sent because gesture snapshots are not armed.";
        if (snapshotNotice && gestureShotState !== "off") {
          snapshotNotice.textContent = "New OK sign ignored — snapshot mode is OFF. No new capture was taken.";
        }
        refreshGestureUiState();
        return;
      }
      if (gestureBusy) {
        setLookState("Portable is busy with the captured frame — no duplicate capture or upload was taken. Release your hand and wait for completion.");
        setStatusSafe("Snapshot busy — captured frame already in progress");
        refreshGestureUiState();
        return;
      }
      if (!lookQuestion.value.trim()) lookQuestion.value = "Gesture-requested snapshot: what is this?";
      captureGestureShot({ oneShot: !snapshotContinuous, simulated: !!d.simulated });
    }
    refreshGestureUiState();
  }

  // Freeze the current camera frame synchronously at the gesture moment.
  // The same canvas supplies the thumbnail, optional explicit download, and the
  // single upload blob, so lowering the hand cannot change what is analyzed.
  function freezeCameraFrame() {
    const cam = document.getElementById("camera");
    if (!cam || !cam.videoWidth || !cam.videoHeight || (typeof cam.readyState === "number" && cam.readyState < 2)) return null;
    try {
      const canvas = document.createElement("canvas");
      const maxW = 1024;
      const scale = Math.min(1, maxW / Math.max(cam.videoWidth, cam.videoHeight));
      canvas.width = Math.max(1, Math.round(cam.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(cam.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      ctx.drawImage(cam, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
      const blobPromise = new Promise((resolve) => {
        try { canvas.toBlob(resolve, "image/jpeg", 0.86); } catch { resolve(null); }
      });
      return {
        id: ++gestureCaptureSeq,
        capturedAt: Date.now(),
        width: canvas.width,
        height: canvas.height,
        dataUrl,
        blobPromise,
      };
    } catch {
      return null;
    }
  }
  function showCaptureThumb(frozen) {
    if (snapshotThumbImg) {
      snapshotThumbImg.src = frozen.dataUrl;
      snapshotThumbImg.hidden = false;
    }
    if (snapshotThumbWrap) {
      snapshotThumbWrap.hidden = false;
      snapshotThumbWrap.classList.remove("firing");
      void snapshotThumbWrap.offsetWidth;
      snapshotThumbWrap.classList.add("firing");
      clearTimeout(shutterTimer);
      shutterTimer = setTimeout(() => {
        try { snapshotThumbWrap.classList.remove("firing"); } catch {}
      }, 300);
    }
  }
  function captureGestureShot(opts = {}) {
    if (gestureBusy) return false;
    const frozen = freezeCameraFrame();
    if (!frozen) {
      setGestureShotState("failed", "FAILED — camera frame not ready; no capture was taken.", "No frame was captured or sent.");
      setLookState("Camera frame not ready — no snapshot was captured.");
      setStatusSafe("Gesture snapshot not captured");
      return false;
    }
    gestureCapture = frozen;
    gestureRetryMode = "";
    showCaptureThumb(frozen);
    const cue = playShutterCue();
    setGestureShotState(
      "captured",
      "CAPTURED — frame frozen in memory",
      "Current frame captured before the hand lowers. Portable vision next."
    );
    if (opts.oneShot) {
      snapshotArmed = false;
      snapshotContinuous = false;
      updateArmUi();
    } else {
      updateSnapshotControls();
    }
    setLookState("Captured your clear frame — frozen in memory while Portable processes it.");
    setStatusSafe("Gesture snapshot captured");
    try {
      window.dispatchEvent(new CustomEvent("kpc-gesture-shutter", {
        detail: {
          captureId: frozen.id,
          capturedAt: frozen.capturedAt,
          width: frozen.width,
          height: frozen.height,
          hasThumbnail: !!frozen.dataUrl,
          audibleCue: !!cue,
          simulated: !!opts.simulated,
        },
      }));
    } catch {}
    submitGestureCapture(frozen, opts);
    return true;
  }
  async function visionWorkerBusy() {
    try {
      const st = await uapi("/api/vision/status");
      const max = Math.max(1, Number(st && st.max_concurrent) || 1);
      const active = Number(st && st.active_jobs) || 0;
      return active >= max;
    } catch {
      return false;
    }
  }
  async function submitGestureCapture(frozen, opts = {}) {
    if (!frozen || gestureBusy) return;
    gestureBusy = true;
    gestureActive = frozen;
    const epoch = gestureEpoch;
    const stillCurrent = () => gestureCapture === frozen && gestureActive === frozen && epoch === gestureEpoch;
    updateSnapshotControls();
    const simulated = !!(opts && opts.simulated);
    try {
      const blob = await frozen.blobPromise;
      if (!blob) throw new Error("Could not encode the captured frame.");
      if (!stillCurrent()) return;
      const q = lookQuestion.value.trim() || "Gesture-requested snapshot: what is this?";
      // Wait without submitting duplicates if Portable is already busy.
      let waited = 0;
      while (waited < 90) {
        if (!stillCurrent()) return;
        if (!(await visionWorkerBusy())) break;
        if (!stillCurrent()) return;
        setGestureShotState(
          "waiting",
          "WAITING FOR PORTABLE — frame held in memory; no duplicate sent.",
          "Another vision job is running. Your captured frame is preserved; it will be sent once Portable is free."
        );
        setLookState("Portable is busy — captured frame held in memory. Waiting without sending duplicates…");
        await sleep(900);
        waited += 0.9;
      }
      if (!stillCurrent()) return;
      setGestureShotState(
        "analyzing",
        "ANALYZING — Portable vision is reading the captured frame",
        "One request sent with this exact frozen frame."
      );
      setLookState("Analyzing your captured frame on Portable…");
      let r = null;
      let busyRetries = 0;
      while (true) {
        if (!stillCurrent()) return;
        try {
          r = await sendFrame(blob, { question: q, mode: "object", source: "camera" });
          break;
        } catch (e) {
          if (!stillCurrent()) return;
          const busy = !!(e && (e.status === 429 || (e.body && e.body.error === "vision_busy")));
          if (busy && busyRetries < 3) {
            busyRetries++;
            setGestureShotState(
              "waiting",
              "WAITING FOR PORTABLE — frame held in memory; retrying the same frame.",
              "Portable reported busy. No duplicate was sent; retrying the same captured frame after a short wait."
            );
            await sleep(1200);
            continue;
          }
          throw e;
        }
      }
      // Camera-off / stop / hidden-tab after the upload started: discard late result and speech.
      if (!stillCurrent()) return;
      renderVisionResult(r);
      setGestureShotState(
        "completed",
        r.blurry ? "COMPLETED — analyzed, but the captured frame looks blurry" : "COMPLETED — description ready",
        r.blurry
          ? "The captured frame looks blurry or dim. Tap Retake snapshot for a clearer capture."
          : "Description ready and spoken. Frame stays transient unless you tap Save capture."
      );
      gestureRetryMode = r.blurry ? "capture" : "";
      try { speak(r.answer); } catch {}
      setLookState(
        r.blurry
          ? "Captured frame analyzed — image looks blurry. Retake for a clearer read."
          : "Captured frame analyzed — description ready and spoken."
      );
      setStatusSafe(r.blurry ? "Gesture snapshot completed — blurry; retake available" : "Gesture snapshot completed");
      updateSnapshotControls();
      try {
        window.dispatchEvent(new CustomEvent("kpc-gesture-snapshot", {
          detail: { state: "completed", blurry: !!r.blurry, simulated },
        }));
      } catch {}
    } catch (e) {
      if (!stillCurrent()) return;
      const detail = e && e.body && e.body.detail;
      const msg =
        (detail && typeof detail === "object" ? detail.detail || detail.error : detail) ||
        (e && e.message) || String(e);
      lookResult.textContent =
        "Gesture snapshot failed: " + msg +
        "\nThe captured frame is still held in memory. Tap Retry sending captured frame, or discard it.";
      setGestureShotState(
        "failed",
        "FAILED — snapshot could not be analyzed",
        msg + " The captured frame is preserved for retry; no duplicate was sent automatically."
      );
      gestureRetryMode = gestureCapture ? "upload" : "";
      setLookState("Snapshot failed — captured frame held for retry.");
      try { K.face.setEmotion("sadness"); } catch {}
      setStatusSafe("Gesture snapshot failed");
      updateSnapshotControls();
      try {
        window.dispatchEvent(new CustomEvent("kpc-gesture-snapshot", {
          detail: { state: "failed", error: String(msg), simulated },
        }));
      } catch {}
    } finally {
      if (gestureActive === frozen) {
        gestureActive = null;
        gestureBusy = false;
        updateSnapshotControls();
      }
    }
  }
  function retryGestureCapture() {
    if (gestureBusy) {
      setLookState("Portable is still working — wait for this captured frame to finish.");
      return;
    }
    if (gestureRetryMode === "upload" && gestureCapture) {
      gestureRetryMode = "";
      setGestureShotState("waiting", "WAITING FOR PORTABLE — retrying the same captured frame", "Retrying the preserved captured frame; no new frame was captured.");
      submitGestureCapture(gestureCapture, {});
      return;
    }
    if (gestureRetryMode === "capture") {
      if (!cameraLiveForSnapshot()) {
        setLookState("Turn Camera on to retake the snapshot.");
        return;
      }
      captureGestureShot({ oneShot: false });
      return;
    }
    setLookState("No retry is pending for the current snapshot.");
  }
  function saveGestureCapture() {
    if (!gestureCapture || !gestureCapture.dataUrl) return;
    try {
      const a = document.createElement("a");
      const stamp = new Date(gestureCapture.capturedAt).toISOString().replace(/[:.]/g, "-");
      a.href = gestureCapture.dataUrl;
      a.download = "pocket-snapshot-" + stamp + ".jpg";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setLookState("Capture saved by your explicit choice (download). No server copy was made.");
      setStatusSafe("Capture saved");
    } catch (e) {
      setLookState("Could not save capture: " + (e.message || e));
    }
  }
  function discardGestureCapture() {
    if (gestureBusy) {
      setLookState("Wait for Portable to finish before discarding this capture.");
      return;
    }
    clearGestureCapture();
    setLookState("Transient capture discarded from memory.");
    setStatusSafe("Capture discarded");
  }
  window.addEventListener("kpc-gesture-status", (ev) => {
    if (gestureStatus && ev && ev.detail && ev.detail.text) gestureStatus.textContent = ev.detail.text;
    refreshGestureUiState();
  });
  window.addEventListener("kpc-gesture-attention", (ev) => {
    const d = (ev && ev.detail) || {};
    if (!gestureAttention) return;
    if (d.handVisible) {
      const side = d.handX < -0.2 ? "left" : d.handX > 0.2 ? "right" : "center";
      const next = "Hand glance: " + side + " — position only, no identity";
      if (gestureAttention.textContent !== next) gestureAttention.textContent = next;
    } else if (gestureAttention.textContent !== "Attention: watching for a person or hand (position only)") {
      gestureAttention.textContent = "Attention: watching for a person or hand (position only)";
    }
  });
  window.addEventListener("kpc-gesture", (ev) => handleGestureUi(ev && ev.detail));

  function buildLookExtras() {
    const wrap = el("div", { class: "ultra-sub" });
    wrap.appendChild(el("h4", { text: "PC assistance (read-only by default)" }));
    const out = el("div", { id: "pcDiag", class: "ultra-result" });
    wrap.appendChild(
      el("div", { class: "ultra-row" }, [
        el("button", { type: "button", text: "Read-only diagnostics", onclick: async () => {
          try {
            const d = await uapi("/api/pc/diagnostics");
            out.textContent = `Host ${d.host} · load ${d.loadavg["1"].toFixed(2)} · free mem ${(d.memory_kb.available / 1048576).toFixed(1)} GB\n` +
              Object.entries(d.providers || {}).map(([k, v]) => `${k}: ${v.state || (v.ok ? "ok" : "down")} — ${v.detail || ""}`).join("\n");
          } catch (e) { out.textContent = "Diagnostics unavailable: " + e.message; }
        }}),
        el("button", { type: "button", text: "Samwise Bridge status", onclick: async () => {
          try {
            const d = await uapi("/api/pc/status");
            const b = d.samwise_bridge || {};
            out.textContent = `Bridge: ${b.state} — ${b.detail || ""}\n${b.action || ""}\nTasks only run with your explicit request and the Bridge's normal approvals.`;
          } catch (e) { out.textContent = "Bridge status failed: " + e.message; }
        }}),
      ])
    );
    wrap.appendChild(out);
    return wrap;
  }

  function setLookState(text) {
    lookState.textContent = text;
  }

  async function ensureCamera() {
    if (K.presence.hasLiveVideo && K.presence.hasLiveVideo()) {
      const v = document.getElementById("camera");
      if (v && v.videoWidth) {
        // Camera may have been enabled from the chrome Cam button; keep the
        // Look drawer's preview/state in sync so holdCamera works after a
        // gesture-triggered snapshot and the session stays on.
        cameraOn = true;
        camPreview.srcObject = v.srcObject;
        camPreview.hidden = false;
        camPreview.play().catch(() => {});
        return true;
      }
    }
    K.setCameraEnabled(true);
    const v = document.getElementById("camera");
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      if (v && v.videoWidth > 0 && v.readyState >= 2) {
        cameraOn = true;
        camPreview.srcObject = v.srcObject;
        camPreview.hidden = false;
        camPreview.play().catch(() => {});
        setLookState("Camera on — local preview. Nothing is sent until you tap Snapshot, Read label, or Ask.");
        return true;
      }
    }
    return false;
  }
  function stopCamera() {
    try { K.setCameraEnabled(false); } catch {}
    cameraOn = false;
    camPreview.srcObject = null;
    camPreview.hidden = true;
    stopGestureWatcher();
    endGestureSnapshotModes("camera_off");
    refreshGestureUiState();
    setLookState(screenStream ? "Screen sharing (camera off)." : "Camera off. Voice and text still work.");
  }
  function stopLookAll(fromUser) {
    gestureEpoch += 1;
    gestureBusy = false;
    gestureActive = null;
    try { if (K.speech && K.speech.isSpeaking) K.speech.clear(); } catch {}
    liveMode = false;
    livePausedByGesture = false;
    clearInterval(liveTimer);
    stopGestureWatcher();
    liveLabel.textContent = "Live: off";
    liveBtn.textContent = "Start live";
    if (screenStream) {
      try { screenStream.getTracks().forEach((t) => t.stop()); } catch {}
      screenStream = null;
      screenPreview.srcObject = null;
      screenPreview.hidden = true;
      shareLabel.textContent = "Screen: not shared";
    }
    stopCamera();
    setLookState("Stopped — camera and screen hardware released.");
    if (fromUser) setStatusSafe("Camera and screen stopped");
  }
  function setStatusSafe(t) {
    try { K.setStatus(t); } catch {}
  }

  function captureFrame(video) {
    if (!video || !video.videoWidth) return null;
    const canvas = document.createElement("canvas");
    const maxW = 1024;
    const scale = Math.min(1, maxW / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  }

  async function sendFrame(blob, { question, mode, source }) {
    if (!blob) throw new Error("No frame available. Start the camera or share a screen first.");
    const fd = new FormData();
    fd.append("file", blob, source === "screen" ? "screen.jpg" : "snapshot.jpg");
    const fallbackQ = mode === "label"
      ? "What object is this and what does the label say?"
      : mode === "cable"
        ? "Does this cable carry video?"
        : "What is this?";
    fd.append("question", question || fallbackQ);
    fd.append("mode", mode || "object");
    fd.append("source", source || "camera");
    fd.append("conversation_id", K.getConversationId());
    fd.append("device_id", deviceId());
    fd.append("profile_id", profileId());
    return await uapi("/api/vision/analyze", { method: "POST", body: fd });
  }

  function cableEvidenceBlock(title, lines) {
    const wrap = el("div", { class: "cable-block" });
    wrap.appendChild(el("div", { class: "cable-block-title", text: title }));
    for (const line of lines || []) {
      wrap.appendChild(el("div", { class: "cable-line", text: "• " + line }));
    }
    return wrap;
  }

  function paintCableCard(message) {
    const info = lastCableInfo;
    if (!info) {
      cableCard.hidden = true;
      return;
    }
    cableCard.hidden = false;
    cableCard.textContent = "";
    cableCard.appendChild(el("div", { class: "cable-title", text: "Cable check — evidence" }));
    cableCard.appendChild(cableEvidenceBlock("What Pocket can see", info.seen || []));
    cableCard.appendChild(cableEvidenceBlock("What you tested", info.tested || []));
    cableCard.appendChild(cableEvidenceBlock("Still unknown", info.unknown || []));
    const answerEl = el("div", { class: "cable-answer", text: info.answer || "" });
    cableCard.appendChild(answerEl);
    if (message) cableCard.appendChild(el("div", { class: "cable-message", text: message }));
    if (info.scope_note) cableCard.appendChild(el("div", { class: "hint", text: info.scope_note }));

    const note = cableMatchedNote || cableSavedNote;
    if (note) {
      const noteBox = el("div", { class: "cable-note-box" });
      noteBox.appendChild(el("div", { class: "cable-block-title", text: cableSavedNote ? "Saved cable note" : "Saved test note used" }));
      noteBox.appendChild(el("div", { class: "cable-line", text: note.content }));
      noteBox.appendChild(
        el("div", { class: "ultra-row" }, [
          el("button", { type: "button", text: "Correct", onclick: () => correctCableNote(note) }),
          el("button", { type: "button", class: "danger", text: "Forget", onclick: () => forgetCableNote(note) }),
        ])
      );
      cableCard.appendChild(noteBox);
    }

    if (cableDraft) {
      const draftBox = el("div", { class: "cable-draft-box" });
      draftBox.appendChild(el("div", { class: "cable-block-title", text: "Save this note?" }));
      draftBox.appendChild(el("div", { class: "cable-draft-text", text: "“" + cableDraft.content + "”" }));
      draftBox.appendChild(
        el("div", { class: "hint", text: cableDraft.scope_note || "This is your test result for that cable and setup, not every identical-looking cable." })
      );
      draftBox.appendChild(
        el("div", { class: "ultra-row" }, [
          el("button", { type: "button", text: "Save note", onclick: saveCableDraft }),
          el("button", { type: "button", text: "Cancel", onclick: () => { cableDraft = null; paintCableCard("Note not saved. Nothing was stored."); } }),
        ])
      );
      cableCard.appendChild(draftBox);
    } else {
      const testRow = el("div", { class: "cable-test-row" });
      testRow.appendChild(el("div", { class: "cable-block-title", text: "Add your own test result (asks before saving)" }));
      testRow.appendChild(
        el("div", { class: "ultra-row" }, [
          cableTestInput,
          el("button", { type: "button", text: "Prepare note", onclick: () => prepareCableDraft() }),
        ])
      );
      cableCard.appendChild(testRow);
    }
  }

  function renderCableResult(r) {
    const info = r && r.cable ? r.cable : null;
    if (!info) return;
    lastCableInfo = info;
    cableDraft = info.draft || null;
    cableMatchedNote = info.matched_note || null;
    cableSavedNote = null;
    if (!info.answer) info.answer = r.answer || "";
    if (cableDraft && !cableTestInput.value) cableTestInput.value = "";
    paintCableCard();
  }

  async function prepareCableDraft(testTextOverride) {
    const q = lookQuestion.value.trim();
    const testText = (testTextOverride != null ? testTextOverride : cableTestInput.value).trim() || q;
    if (!testText) {
      paintCableCard("Tell me what you tested, for example: video worked with my travel monitor.");
      return;
    }
    try {
      const r = await uapi("/api/cable/draft", {
        method: "POST",
        body: JSON.stringify({
          test_text: testText,
          question: q,
          descriptor_hint: lastCableInfo ? lastCableInfo.descriptor || "" : "",
          profile_id: profileId(),
        }),
      });
      cableDraft = r.draft;
      cableSavedNote = null;
      paintCableCard();
    } catch (e) {
      paintCableCard("Could not prepare the note: " + (e.message || e));
    }
  }

  async function saveCableDraft() {
    if (!cableDraft) return;
    try {
      const r = await uapi("/api/cable/notes", {
        method: "POST",
        body: JSON.stringify({
          confirmed: true,
          content: cableDraft.content,
          descriptor: cableDraft.descriptor,
          setup: cableDraft.setup,
          result: cableDraft.result,
          profile_id: profileId(),
        }),
      });
      cableSavedNote = r.note;
      cableMatchedNote = r.note;
      cableDraft = null;
      if (lastCableInfo) {
        lastCableInfo.draft = null;
        lastCableInfo.matched_note = r.note;
      }
      cableTestInput.value = "";
      paintCableCard("Saved: " + r.note.content + " This is your test result for that cable and setup, not every identical-looking cable.");
      loadMemory();
    } catch (e) {
      paintCableCard("Note was not saved: " + (e.message || e));
    }
  }

  async function correctCableNote(note) {
    const next = prompt("Correct this cable note:", note.content);
    if (next == null) return;
    try {
      const r = await uapi("/api/cable/notes/" + encodeURIComponent(note.id), {
        method: "PATCH",
        body: JSON.stringify({ content: next, profile_id: profileId() }),
      });
      cableMatchedNote = r.note;
      if (cableSavedNote) cableSavedNote = r.note;
      if (lastCableInfo) lastCableInfo.matched_note = r.note;
      paintCableCard("Cable note corrected.");
      loadMemory();
    } catch (e) {
      paintCableCard("Correction failed: " + (e.message || e));
    }
  }

  async function forgetCableNote(note) {
    try {
      await uapi("/api/cable/notes/" + encodeURIComponent(note.id), { method: "DELETE" });
      cableMatchedNote = null;
      cableSavedNote = null;
      if (lastCableInfo) lastCableInfo.matched_note = null;
      paintCableCard("Cable note forgotten. I will not use it again.");
      loadMemory();
    } catch (e) {
      paintCableCard("Forget failed: " + (e.message || e));
    }
  }

  async function runCableDemo() {
    lookQuestion.value = "Does this cable carry video?";
    await runLook("cable");
  }

  function renderVisionResult(r) {
    if (r && r.cable) {
      renderCableResult(r);
      const info = r.cable;
      lookResult.textContent = (info.answer || r.answer || "") + "\nFrame not saved.";
      const label = r.source_label || "Cable check (Portable vision + OCR)";
      sourceBubble(info.answer || r.answer || "", label, r.source || "camera");
      if (info.blurry || r.blurry) K.face.setEmotion("confusion");
      else K.face.setEmotion("happiness");
      return;
    }
    const bits = [];
    if (r.blurry) bits.push("⚠ The image looks blurry or dim. Move closer and hold steady for a better read.");
    if (r.uncertain) bits.push("⚠ The answer is uncertain — I may be missing details.");
    bits.push(r.answer || "(no answer)");
    if (r.ocr_text) bits.push("Visible text (OCR): " + r.ocr_text);
    else if (r.mode === "label" || r.source === "screen") bits.push("No legible text was found — I will not invent label text.");
    const timing = [`vision ${r.ms_vision || "?"}ms`, `OCR ${r.ms_ocr || "?"}ms`];
    if (r.ms_queue != null) timing.push(`queue ${r.ms_queue}ms`);
    if (r.ms_transport != null) timing.push(`worker ${r.ms_transport}ms`);
    if (r.total_ms != null) timing.push(`total ${r.total_ms}ms`);
    bits.push(`[${r.source_label || r.source} · ${timing.join(" · ")} · frame not saved]`);
    lookResult.textContent = bits.join("\n");
    const label = r.blurry ? "LAN vision — blurry image" : r.source_label || "LAN vision";
    sourceBubble(r.answer + (r.ocr_text ? ` (label: ${r.ocr_text})` : ""), label, r.source || "camera");
    if (r.blurry) K.face.setEmotion("confusion");
    else K.face.setEmotion("happiness");
  }

  async function runLook(mode, opts) {
    const holdCamera = !!(opts && opts.holdCamera);
    try {
      cableCard.hidden = true;
      setLookState("Waiting on Portable vision…");
      lookResult.textContent = "Waiting on Portable vision… (LAN vision on Portable; usually about 10–30 seconds)";
      let blob = null;
      let source = "camera";
      if (screenStream && screenPreview.videoWidth) {
        blob = await captureFrame(screenPreview);
        source = "screen";
      } else {
        const ok = await ensureCamera();
        if (!ok) {
          setLookState("Camera unavailable or permission denied. Voice and text still work.");
          K.face.setEmotion("sadness");
          lookResult.textContent = "Camera unavailable or permission denied. Voice and text still work.";
          return;
        }
        const cam = document.getElementById("camera");
        blob = await captureFrame(cam);
      }
      setLookState("Waiting on Portable vision…");
      const q = lookQuestion.value.trim();
      const wantsCable = mode === "cable" || (source !== "screen" && /\bcable\b/i.test(q));
      const r = await sendFrame(blob, {
        question: q,
        mode: source === "screen" ? "screen" : wantsCable ? "cable" : mode,
        source,
      });
      renderVisionResult(r);
      speak(r.answer);
      if (screenStream) setLookState("Screen shared — a frame is sent only when you ask.");
      else if ((keepPreview || holdCamera) && cameraOn)
        setLookState("Camera on — local preview. Nothing is sent until you tap Snapshot, Read label, Ask, or an armed OK sign.");
      else if (!liveMode) stopCamera();
    } catch (e) {
      const detail = e && e.body && e.body.detail;
      const cableMsg = detail && typeof detail === "object" ? detail.cable_message : "";
      const msg = cableMsg || String(e.message || e);
      lookResult.textContent =
        (cableMsg ? msg : "Vision unavailable: " + msg) +
        "\nVoice chat and text still work. Check Tools → availability.";
      K.face.setEmotion("sadness");
      setLookState("Vision worker unavailable — voice/text still work.");
    }
  }

  async function askLook() {
    const q = lookQuestion.value.trim();
    if (!q) return;
    lookQuestion.value = "";
    if (screenStream && screenPreview.videoWidth) {
      try {
        setLookState("Waiting on Portable vision…");
        lookResult.textContent = "Waiting on Portable vision for the shared screen…";
        const blob = await captureFrame(screenPreview);
        const r = await sendFrame(blob, { question: q, mode: "screen", source: "screen" });
        renderVisionResult(r);
        speak(r.answer);
        setLookState("Screen shared — a frame is sent only when you ask.");
      } catch (e) {
        lookResult.textContent = "Screen question failed: " + (e.message || e) + " — text chat still works.";
        setLookState("Screen shared — a frame is sent only when you ask.");
      }
      return;
    }
    if (liveMode && !livePausedByGesture && (K.presence.hasLiveVideo && K.presence.hasLiveVideo())) {
      try {
        setLookState("Waiting on Portable vision…");
        lookResult.textContent = "Waiting on Portable vision (live camera)…";
        const blob = await captureFrame(document.getElementById("camera"));
        const r = await sendFrame(blob, { question: q, mode: "object", source: "camera" });
        renderVisionResult(r);
        speak(r.answer);
        setLookState("Live mode on — camera stays on. Sampling happens only on Ask/Snapshot or a gesture. Stop releases the camera.");
      } catch (e) {
        lookResult.textContent = "Live question failed: " + (e.message || e) + " — voice and text still work.";
        setLookState("Live mode on — camera stays on. Sampling happens only on Ask/Snapshot or a gesture. Stop releases the camera.");
      }
      return;
    }
    // No camera frame: follow-up on the stored object context through local chat.
    try {
      const r = await uapi("/api/vision/ask", {
        method: "POST",
        body: JSON.stringify({
          question: q,
          conversation_id: K.getConversationId(),
          device_id: deviceId(),
          profile_id: profileId(),
          allow_internet: !!S.internetLookup,
        }),
      });
      const reply = r.reply || r.answer || "";
      if (r.cable) renderCableResult(r);
      lookResult.textContent = reply || "(no reply)";
      sourceBubble(reply, r.source_label || "Follow-up (local memory of object)", "local");
      speak(reply);
    } catch (e) {
      lookResult.textContent = "Follow-up failed: " + (e.message || e) + "\nTry a snapshot first, or use text chat.";
      // fall back to normal chat
      K.sendMessage(q);
    }
  }

  async function toggleLive() {
    if (liveMode) {
      liveMode = false;
      clearInterval(liveTimer);
      stopGestureWatcher();
      liveLabel.textContent = "Live: off";
      liveBtn.textContent = "Start live";
      if (!keepPreview && !screenStream) stopCamera();
      return;
    }
    const ok = await ensureCamera();
    if (!ok) {
      setLookState("Camera unavailable — live mode needs camera permission.");
      return;
    }
    liveMode = true;
    livePausedByGesture = false;
    liveLabel.textContent = "Live: on — samples only when you ask";
    liveBtn.textContent = "Stop live";
    setLookState("Live mode on — camera stays on. Sampling happens only on Ask/Snapshot or a gesture. Stop releases the camera.");
    startGestureWatcher();
  }

  // Local gesture recognition is owned by KPC.GestureController (app.js) so
  // gestures work whenever the camera is explicitly on, not only in live mode.
  // The old motion/cover heuristic is intentionally retired: no accidental
  // snapshots from covering the lens, and no duplicate wave handling.
  let gestureTimer = null;
  function stopGestureWatcher() {
    clearInterval(gestureTimer);
    gestureTimer = null;
  }
  function startGestureWatcher() {
    stopGestureWatcher();
  }

  async function startScreenShare() {
    if (screenStream) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setLookState("Screen sharing is not available in this browser (needs HTTPS and a desktop browser).");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 5, max: 10 } }, audio: false });
      if (!stream.getVideoTracks().length) throw new Error("No screen track selected");
      screenStream = stream;
      const track = stream.getVideoTracks()[0];
      screenPreview.srcObject = stream;
      screenPreview.hidden = false;
      screenPreview.play().catch(() => {});
      shareLabel.textContent = "Sharing: " + (track.label || "screen") + " — picker selection only";
      setLookState("Screen shared (" + (track.label || "selected surface") + "). A frame is sent only when you tap Ask or Snapshot. No background capture.");
      track.addEventListener("ended", () => {
        stopScreenShareOnly();
        setLookState("Screen sharing ended — transmission stopped.");
        setStatusSafe("Screen share ended — stopped");
      });
      K.face.setEmotion("curiosity");
    } catch (e) {
      if (String(e && e.name) === "NotAllowedError") setLookState("Screen share cancelled (nothing is shared).");
      else setLookState("Screen share failed: " + (e.message || e));
    }
  }
  function stopScreenShareOnly() {
    if (screenStream) {
      try { screenStream.getTracks().forEach((t) => t.stop()); } catch {}
    }
    screenStream = null;
    screenPreview.srcObject = null;
    screenPreview.hidden = true;
    shareLabel.textContent = "Screen: not shared";
  }

  // ---------- MEMORY ----------
  const memToggle = el("input", { id: "memEnabled", type: "checkbox", "aria-label": "Enable durable memory" });
  const memProfile = el("select", { id: "profileSelect", "aria-label": "Memory profile (manual switch)" });
  for (const [v, t] of [["default", "Default (manual)"], ["eric", "Eric (manual)"], ["guest", "Guest (test profile)"]]) {
    memProfile.appendChild(el("option", { value: v, text: t }));
  }
  memProfile.value = profileId();
  memProfile.addEventListener("change", () => {
    S.profileId = memProfile.value;
    K.saveSettings(S);
    setStatusSafe("Manual profile: " + memProfile.selectedOptions[0].textContent + " — not face recognition");
    loadMemory();
  });
  const memList = el("div", { id: "memList", class: "ultra-list" });
  const cableList = el("div", { id: "cableList", class: "ultra-list" });
  const convCode = el("input", { id: "convCode", type: "text", readonly: true, "aria-label": "Current conversation code" });
  const convJoin = el("input", { id: "convJoin", type: "text", placeholder: "Conversation code from another device", "aria-label": "Conversation code to continue" });
  const memNote = el("div", { class: "ultra-result", id: "memNote" });
  memToggle.addEventListener("change", async () => {
    try {
      const r = await uapi("/api/memory/enabled", { method: "POST", body: JSON.stringify({ enabled: memToggle.checked }) });
      memNote.textContent = r.enabled ? "Memory is on." : "Memory is off. New memories are not saved and none are injected.";
    } catch (e) { memNote.textContent = "Toggle failed: " + e.message; }
  });
  secMemory.append(
    el("label", { class: "ultra-check" }, [memToggle, " Durable memory on"]),
    el("p", { class: "hint", text: "Raw microphone, camera and screen input is never saved as memory. Only explicit facts and chat decisions are stored." }),
    el("div", { class: "ultra-row" }, [el("label", { text: "Profile (manual switch — not face recognition)" }), memProfile]),
    el("p", { class: "hint", text: "You choose the profile by hand. Pocket does not recognize faces or identify people automatically." }),
    memNote,
    el("h4", { text: "Remembered facts" }),
    memList,
    el("h4", { text: "Cable test notes" }),
    el("p", { class: "hint", text: "Your test results for a described cable and setup. Not a claim about every identical-looking cable. Camera frames are never saved." }),
    cableList,
    el("div", { class: "ultra-row" }, [el("button", { type: "button", text: "Refresh", onclick: loadMemory })]),
    el("h4", { text: "Conversation (continues across reloads and devices)" }),
    el("div", { class: "ultra-row" }, [convCode, el("button", { type: "button", text: "Copy code", onclick: () => { convCode.select(); navigator.clipboard && navigator.clipboard.writeText(convCode.value).catch(() => {}); } })]),
    el("div", { class: "ultra-row" }, [convJoin, el("button", { type: "button", text: "Continue", onclick: continueConversation }), el("button", { type: "button", text: "New chat", onclick: () => { K.newConversation(); convCode.value = K.getConversationId(); document.getElementById("transcript").textContent = ""; convJoin.value = ""; } })])
  );

  async function loadMemory() {
    try {
      const q = "?profile_id=" + encodeURIComponent(profileId());
      const [st, facts, cnotes] = await Promise.all([uapi("/api/memory/status" + q), uapi("/api/memory/facts" + q), uapi("/api/cable/notes" + q)]);
      memToggle.checked = !!st.enabled;
      memNote.textContent = st.enabled
        ? `Memory on · ${facts.facts.length} total facts · ${st.note}`
        : `Memory off · ${facts.facts.length} facts kept but not used · ${st.note}`;
      memList.textContent = "";
      const list = facts.facts.slice(0, 60);
      if (!list.length) memList.appendChild(el("p", { class: "hint", text: "No durable memories yet. Say “remember that …” or add one." }));
      for (const f of list) {
        const row = el("div", { class: "ultra-item" }, [
          el("div", { class: "ultra-item-text", text: f.content }),
          el("div", { class: "hint", text: `source: ${f.source || "user"} · subject: ${f.subject} · profile: ${f.profile_id || "default"} · ${new Date((f.updated_at || f.created_at) * 1000).toLocaleString()}` }),
          el("div", { class: "ultra-row" }, [
            el("button", { type: "button", text: "Correct", onclick: async () => {
              const next = prompt("Correct this memory:", f.content);
              if (next == null) return;
              try { await uapi("/api/memory/facts/" + encodeURIComponent(f.id), { method: "PATCH", body: JSON.stringify({ content: next }) }); loadMemory(); }
              catch (e) { memNote.textContent = "Edit failed: " + e.message; }
            } }),
            el("button", { type: "button", class: "danger", text: "Forget", onclick: async () => {
              try { await uapi("/api/memory/facts/" + encodeURIComponent(f.id), { method: "DELETE" }); loadMemory(); }
              catch (e) { memNote.textContent = "Forget failed: " + e.message; }
            } }),
          ]),
        ]);
        memList.appendChild(row);
      }
      cableList.textContent = "";
      const notes = cnotes.notes || [];
      if (!notes.length) cableList.appendChild(el("p", { class: "hint", text: "No saved cable test notes yet. Use Look → Look at this cable." }));
      for (const n of notes) {
        cableList.appendChild(
          el("div", { class: "ultra-item" }, [
            el("div", { class: "ultra-item-text", text: n.content }),
            el("div", { class: "hint", text: `source: ${n.source || "user-test"} · profile: ${n.profile_id || "default"} · ${new Date((n.updated_at || n.created_at) * 1000).toLocaleString()}` }),
            el("div", { class: "ultra-row" }, [
              el("button", { type: "button", text: "Correct", onclick: () => correctCableNote(n) }),
              el("button", { type: "button", class: "danger", text: "Forget", onclick: () => forgetCableNote(n) }),
            ]),
          ])
        );
      }
    } catch (e) {
      memNote.textContent = "Memory unavailable: " + e.message;
    }
    convCode.value = K.getConversationId();
  }

  async function continueConversation() {
    const id = convJoin.value.trim();
    if (!id) return;
    try {
      const r = await uapi("/api/conversation/" + encodeURIComponent(id));
      if ((r.conversation.profile_id || "default") !== profileId()) {
        memNote.textContent = "That conversation belongs to another profile and was not opened.";
        return;
      }
      K.setConversationId(id);
      const t = document.getElementById("transcript");
      t.textContent = "";
      for (const m of r.messages || []) {
        K.appendTranscript(m.role === "assistant" ? "assistant" : "user", m.content);
      }
      convCode.value = id;
      openDrawer("look");
      document.body.dataset.transcript = "1";
      setStatusSafe("Conversation continued on this device");
    } catch (e) {
      memNote.textContent = "Could not continue: " + e.message;
    }
  }

  // ---------- TOOLS & PLAY ----------
  const netChk = el("input", { id: "internetLookup", type: "checkbox", "aria-label": "Allow opt-in internet lookup" });
  const toolsOut = el("div", { id: "toolsOut", class: "ultra-result", "aria-live": "polite" });
  const weatherLoc = el("input", { id: "weatherLoc", type: "text", placeholder: "City (e.g. Denver)", "aria-label": "Weather city" });
  const lookupQ = el("input", { id: "lookupQ", type: "text", placeholder: "Look up a topic", "aria-label": "Web lookup topic" });
  const remText = el("input", { id: "remText", type: "text", placeholder: "Reminder text", "aria-label": "Reminder text" });
  const remMins = el("input", { id: "remMins", type: "number", min: "1", value: "5", class: "ultra-num", "aria-label": "Reminder minutes from now" });
  const remList = el("div", { id: "remList", class: "ultra-list" });
  const gameBox = el("div", { id: "gameBox", class: "ultra-result" });
  const gameAnswer = el("input", { id: "gameAnswer", type: "text", placeholder: "Your answer", autocomplete: "off", "aria-label": "Game answer" });
  const labJob = el("select", { id: "labJob", "aria-label": "Lab readiness job type" });
  for (const [v, t] of [["chat", "Chat / model inference"], ["vision", "Vision / OCR"], ["render", "Comic / audio rendering"]]) {
    labJob.appendChild(el("option", { value: v, text: t }));
  }
  const labOut = el("div", { id: "labOut", class: "ultra-result lab-card", "aria-live": "polite" });
  let activeGameId = null;

  netChk.addEventListener("change", () => {
    S.internetLookup = netChk.checked;
    K.saveSettings(S);
    updateAvail();
  });
  secTools.append(
    el("label", { class: "ultra-check" }, [netChk, " Allow internet lookup (weather, web search). Off = LAN only."]),
    el("h4", { text: "Weather" }),
    el("div", { class: "ultra-row" }, [weatherLoc, el("button", { type: "button", text: "Get weather", onclick: runWeather })]),
    el("h4", { text: "Web lookup (shows sources)" }),
    el("div", { class: "ultra-row" }, [lookupQ, el("button", { type: "button", text: "Look up", onclick: runLookup })]),
    toolsOut,
    el("h4", { text: "Reminders" }),
    el("div", { class: "ultra-row" }, [remText, el("span", { text: "in" }), remMins, el("span", { text: "min" }), el("button", { type: "button", text: "Add reminder", onclick: addReminder })]),
    el("div", { class: "ultra-row" }, [el("button", { type: "button", text: "Enable notifications", onclick: enableNotifications }), el("button", { type: "button", text: "Refresh", onclick: loadReminders })]),
    remList,
    el("h4", { text: "Lab readiness — Which machine should I run this on?" }),
    el("div", { class: "ultra-row" }, [labJob, el("button", { type: "button", text: "Check lab", onclick: () => loadLabReadiness() })]),
    el("p", { class: "hint", text: "Read-only: checks configured Fleet Monitor hosts only. No start, stop, model load, or job move. No Station model inference. Station is checked for non-inference jobs." }),
    labOut,
    el("h4", { text: "Play" }),
    el("div", { class: "ultra-row" }, [
      el("button", { type: "button", text: "Trivia", onclick: () => startGameUi("trivia") }),
      el("button", { type: "button", text: "Riddle", onclick: () => startGameUi("riddle") }),
      el("button", { type: "button", text: "20 Questions", onclick: () => startGameUi("20q") }),
      el("button", { type: "button", text: "Wave game (camera)", onclick: startWaveGame }),
    ]),
    el("h4", { text: "Pocket Arcade — Featured: Invisible Champ" }),
    el("div", { class: "ultra-row" }, [
      el("button", { type: "button", class: "featured", text: "Invisible Champ", onclick: () => openArcade("champ") }),
      el("button", { type: "button", text: "Eye Jump", onclick: () => openArcade("jump") }),
      el("button", { type: "button", text: "Glow Pong", onclick: () => openArcade("pong") }),
      el("button", { type: "button", text: "Echo Lights", onclick: () => openArcade("echo") }),
      el("button", { type: "button", text: "Beat the Blink", onclick: () => openArcade("blink") }),
      el("button", { type: "button", text: "Pocket Codebreaker", onclick: () => openArcade("codebreaker") }),
      el("button", { type: "button", text: "Gravity Well", onclick: () => openArcade("gravity") }),
      el("button", { type: "button", text: "Lights Out", onclick: () => openArcade("lightsout") }),
      el("button", { type: "button", text: "Memory Cards", onclick: () => openArcade("memory") }),
      el("button", { type: "button", text: "Beat Keeper", onclick: () => openArcade("beat") }),
    ]),
    gameBox,
    el("div", { class: "ultra-row" }, [gameAnswer, el("button", { type: "button", text: "Send answer", onclick: submitGameAnswer })]),
    el("p", { class: "hint", text: "Core chat, reminders, and local games work with the internet disconnected as long as the LAN is up." })
  );

  function openArcade(id) {
    if (!window.KPCArcade) { gameBox.textContent = "Pocket Arcade is not loaded."; return; }
    if (hfActive) stopHandsFree(false);
    try { if (cameraOn && !liveMode) stopCamera(); } catch {}
    try { if (screenStream) stopScreenShareOnly(); } catch {}
    try { if (K.speech && K.speech.isSpeaking) K.speech.clear(); } catch {}
    window.KPCArcade.open(id);
  }

  function syncToolsSettings() {
    netChk.checked = !!S.internetLookup;
    if (!weatherLoc.value) weatherLoc.value = S.weatherLocation || "";
  }

  async function loadLabReadiness() {
    labOut.textContent = "Checking configured Fleet Monitor hosts (read-only)…";
    try {
      const r = await uapi("/api/lab/readiness?job=" + encodeURIComponent(labJob.value));
      const job = (r.jobs || [])[0];
      labOut.textContent = "";
      if (!job) {
        labOut.textContent = r.detail || "Lab readiness is not available.";
        return;
      }
      const rec = job.recommended;
      labOut.appendChild(el("div", { class: "lab-summary", text: job.answer || "" }));
      if (rec) {
        labOut.appendChild(el("div", { class: "hint", text: "Recommended: " + rec.name + (job.fallback ? " · Fallback: " + job.fallback.name : " · Fallback: none verified") }));
      } else {
        labOut.appendChild(el("div", { class: "hint", text: "No machine verified for this job." }));
      }
      for (const e of job.machines || []) {
        labOut.appendChild(el("div", { class: "lab-line", text: "• " + e.name + " — " + e.status + ": " + (e.reason || "") }));
        if (job.id === "render") {
          const ra = e.render_activity || {};
          const wk = e.worker || {};
          labOut.appendChild(el("div", { class: "lab-fact", text: "  Render activity: " + (ra.label || ra.state || "unknown") + " — " + (ra.detail || "") }));
          labOut.appendChild(el("div", { class: "lab-fact", text: "  Worker for this render: " + (wk.status || "unknown") + " — " + (wk.detail || "") }));
        }
      }
      labOut.appendChild(el("div", { class: "hint", text: "Read-only view from Fleet Monitor. Station is checked for non-inference jobs; Ultra inference never runs on Station." }));
    } catch (e) {
      labOut.textContent = "Lab readiness unavailable: " + (e.message || e);
    }
  }
  async function runWeather() {
    const loc = weatherLoc.value.trim();
    S.weatherLocation = loc;
    K.saveSettings(S);
    toolsOut.textContent = "Checking weather…";
    try {
      const r = await uapi("/api/tools/weather", { method: "POST", body: JSON.stringify({ location: loc, allow_internet: !!S.internetLookup }) });
      if (!r.ok) { toolsOut.textContent = (r.internet === "disabled" ? "Internet lookup is off (local only). " : "") + (r.error || "Weather failed."); return; }
      toolsOut.textContent = r.answer + "\nSources: " + (r.sources || []).map((s) => s.title + " " + s.url).join(" · ") + "\nLabel: Web (Open-Meteo)";
      sourceBubble(r.answer, "Web: Open-Meteo", "web");
      speak(r.answer);
    } catch (e) { toolsOut.textContent = "Weather failed (local chat still works): " + e.message; }
  }
  async function runLookup() {
    const q = lookupQ.value.trim();
    if (!q) return;
    toolsOut.textContent = "Searching the web…";
    try {
      const r = await uapi("/api/tools/lookup", { method: "POST", body: JSON.stringify({ query: q, allow_internet: !!S.internetLookup }) });
      if (!r.ok) { toolsOut.textContent = (r.internet === "disabled" ? "Internet lookup is off (local only). " : "") + (r.error || "Lookup failed."); return; }
      const links = (r.sources || []).map((s) => s.title + ": " + s.url).join("\n");
      toolsOut.textContent = r.answer + "\n\nSources:\n" + links + "\nLabel: Web (Wikipedia)";
      sourceBubble("From the web: " + r.answer, "Web: Wikipedia", "web");
      speak(r.answer);
    } catch (e) { toolsOut.textContent = "Lookup failed (local chat still works): " + e.message; }
  }

  async function loadReminders() {
    try {
      const r = await uapi("/api/reminders?device_id=" + encodeURIComponent(deviceId()) + "&profile_id=" + encodeURIComponent(profileId()));
      remList.textContent = "";
      for (const rem of r.reminders || []) {
        const row = el("div", { class: "ultra-item" }, [
          el("div", { text: `${new Date(rem.due_at * 1000).toLocaleString()} — ${rem.text}` }),
          el("button", { type: "button", class: "danger", text: "Delete", onclick: async () => { try { await uapi("/api/reminders/" + rem.id, { method: "DELETE" }); loadReminders(); } catch (e) { toolsOut.textContent = "Reminder was not deleted: " + (e.message || e); } } }),
        ]);
        remList.appendChild(row);
      }
    } catch (e) { remList.textContent = "Reminders unavailable: " + e.message; }
  }
  async function addReminder() {
    const text = remText.value.trim();
    if (!text) return;
    const mins = Math.max(0.1, Number(remMins.value) || 5);
    try {
      const r = await uapi("/api/reminders", { method: "POST", body: JSON.stringify({ text, in_seconds: mins * 60, device_id: deviceId(), profile_id: profileId() }) });
      if (r.saved && r.reminder) {
        remText.value = "";
        toolsOut.textContent = "Reminder saved (confirmed in database): " + new Date(r.reminder.due_at * 1000).toLocaleString() + " — " + text;
        loadReminders();
      } else toolsOut.textContent = "Reminder was not saved.";
    } catch (e) { toolsOut.textContent = "Reminder not saved: " + e.message; }
  }
  async function enableNotifications() {
    try {
      if (!("Notification" in window)) { toolsOut.textContent = "Notifications are not supported here; in-app reminders still show."; return; }
      const p = await Notification.requestPermission();
      toolsOut.textContent = "Notification permission: " + p;
    } catch (e) { toolsOut.textContent = "Notification setup failed: " + e.message; }
  }
  function notify(title, text) {
    try {
      if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body: text });
    } catch {}
  }

  // Reminder polling: deliver, retry until Done, speak and show toast.
  let reminderBusy = false;
  const shownReminderIds = new Set();
  async function pollReminders() {
    if (document.hidden || document.body.dataset.arcade === "1") return;
    if (reminderBusy) return;
    reminderBusy = true;
    try {
      const r = await uapi("/api/reminders/due?device_id=" + encodeURIComponent(deviceId()) + "&profile_id=" + encodeURIComponent(profileId()));
      for (const rem of r.reminders || []) {
        // The server re-offers unacked reminders; show/speak each due reminder once per page.
        if (shownReminderIds.has(rem.id)) continue;
        shownReminderIds.add(rem.id);
        const card = showToast("⏰ Reminder: " + rem.text, "Done", async () => {
          try { await uapi("/api/reminders/" + rem.id + "/ack", { method: "POST" }); } catch {}
          shownReminderIds.delete(rem.id);
          card.remove();
          loadReminders();
        }, "Snooze 5m", async () => {
          try {
            const created = await uapi("/api/reminders", { method: "POST", body: JSON.stringify({ text: rem.text, in_seconds: 300, device_id: deviceId(), profile_id: profileId() }) });
            if (!created || !created.saved) throw new Error("Reminder was not saved");
            await uapi("/api/reminders/" + rem.id + "/ack", { method: "POST" });
            shownReminderIds.delete(rem.id);
            card.remove();
            loadReminders();
          } catch (e) {
            toolsOut.textContent = "Could not snooze reminder: " + (e.message || e) + " The reminder is still due.";
          }
        });
        notify("Pocket reminder", rem.text);
        if (!inQuietHoursClient()) speak("Reminder: " + rem.text);
      }
    } catch {}
    reminderBusy = false;
  }

  function inQuietHoursClient() {
    const h = new Date().getHours();
    const a = S.quietHoursStart | 0, b = S.quietHoursEnd | 0;
    if (a === b) return false;
    return a < b ? h >= a && h < b : h >= a || h < b;
  }

  // ---------- Games ----------
  async function startGameUi(game) {
    try {
      const r = await uapi("/api/games/start", { method: "POST", body: JSON.stringify({ game, device_id: deviceId() }) });
      if (!r.ok) { gameBox.textContent = r.error || "Could not start game."; return; }
      activeGameId = r.game_id;
      gameBox.textContent = `${(r.game || game).toUpperCase()} (local)\n${r.prompt}` + (r.score != null ? `\nScore: ${r.score}` : "") + (r.questions_left != null ? `\nQuestions left: ${r.questions_left}` : "");
      gameAnswer.value = "";
      gameAnswer.focus();
      speak(r.prompt);
    } catch (e) { gameBox.textContent = "Game failed: " + e.message; }
  }
  async function submitGameAnswer() {
    const ans = gameAnswer.value.trim();
    if (!activeGameId || !ans) return;
    gameAnswer.value = "";
    try {
      const r = await uapi("/api/games/answer", { method: "POST", body: JSON.stringify({ game_id: activeGameId, answer: ans }) });
      if (!r.ok) { gameBox.textContent = r.error || "Answer failed."; return; }
      let txt = `${r.result || ""}`;
      if (r.score != null) txt += `\nScore: ${r.score}`;
      if (r.questions_left != null) txt += `\nQuestions left: ${r.questions_left}`;
      if (r.next_prompt) txt += `\n\n${r.next_prompt}`;
      if (r.done) txt += "\n\nGame complete! Start another any time.";
      gameBox.textContent = txt;
      speak((r.result || "") + (r.next_prompt ? " " + r.next_prompt : ""));
      if (r.done) activeGameId = null;
    } catch (e) { gameBox.textContent = "Game failed: " + e.message; }
  }
  window.addEventListener("kpc-game", (ev) => {
    const g = ev.detail || {};
    if (g.game_id) {
      activeGameId = g.game_id;
      openDrawer("tools");
      gameBox.textContent = `${(g.game || "game").toUpperCase()} (local)\n${g.prompt}`;
    }
  });

  // Software-only gesture game (camera motion makes it fun)
  let waveGameTimer = null;
  let waveGameActive = false;
  let waveCue = "READY";
  let waveCueUntil = 0;
  let waveScore = 0;
  let wavePrev = null;
  let waveFreezeOk = false;
  let waveRoundEnd = 0;
  const waveOverlay = el("div", { id: "waveGame", class: "ultra-game-overlay", hidden: true }, [
    el("div", { class: "ultra-game-card" }, [
      el("strong", { text: "Wave Game (camera, local only)" }),
      el("div", { id: "waveCue", class: "wave-cue", text: "Get ready…" }),
      el("div", { id: "waveScore", class: "wave-score", text: "Score: 0 · 30s" }),
      el("p", { class: "hint", text: "Wave left or right on cue. On FREEZE, hold still. Camera frames are processed in memory only." }),
      el("button", { type: "button", class: "danger", text: "Stop game", onclick: stopWaveGame }),
    ]),
  ]);
  stage.appendChild(waveOverlay);
  async function startWaveGame() {
    const ok = await ensureCamera();
    if (!ok) { gameBox.textContent = "Wave game needs camera permission (or use Trivia/Riddle/20 Questions)."; return; }
    waveOverlay.hidden = false;
    stopGestureWatcher(); // single camera consumer for gestures during the game
    waveGameActive = true;
    waveScore = 0;
    wavePrev = null;
    waveRoundEnd = Date.now() + 30000;
    nextWaveCue();
    runWaveLoop();
  }
  function nextWaveCue() {
    const cues = ["LEFT", "RIGHT", "RIGHT", "LEFT", "FREEZE", "LEFT", "RIGHT", "FREEZE"];
    waveCue = cues[Math.floor(Math.random() * cues.length)];
    waveCueUntil = Date.now() + 2200;
    waveFreezeOk = false;
    document.getElementById("waveCue").textContent =
      waveCue === "FREEZE" ? "FREEZE!" : "Wave " + waveCue + "!";
  }
  function stopWaveGame() {
    waveGameActive = false;
    clearInterval(waveGameTimer);
    waveGameTimer = null;
    waveOverlay.hidden = true;
    if (liveMode) startGestureWatcher();
    else if (!keepPreview && !screenStream) stopCamera();
    K.face.setEmotion("happiness");
  }
  function runWaveLoop() {
    const v = document.getElementById("camera");
    const c = document.createElement("canvas");
    c.width = 48; c.height = 36;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (waveGameTimer) clearInterval(waveGameTimer);
    waveGameTimer = setInterval(() => {
      if (!waveGameActive) return;
      const now = Date.now();
      if (now >= waveRoundEnd) {
        document.getElementById("waveCue").textContent = "Done! Score: " + waveScore;
        document.getElementById("waveScore").textContent = "Game complete · Score: " + waveScore;
        waveGameActive = false;
        clearInterval(waveGameTimer);
        K.face.setEmotion("excitement");
        speak(`Wave game done. You scored ${waveScore}.`);
        return;
      }
      if (!v || !v.videoWidth) return;
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let mx = 0, my = 0, mw = 0;
      if (wavePrev) {
        for (let y = 0; y < c.height; y++) {
          for (let x = 0; x < c.width; x++) {
            const i = (y * c.width + x) * 4;
            const lum = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
            const diff = Math.abs(lum - wavePrev[y * c.width + x]);
            if (diff > 18) { mx += x * diff; my += y * diff; mw += diff; }
          }
        }
      }
      wavePrev = new Float32Array(c.width * c.height);
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          wavePrev[y * c.width + x] = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
        }
      }
      const strength = mw / (c.width * c.height);
      const nx = mw ? mx / mw / c.width : 0.5;
      document.getElementById("waveScore").textContent = `Score: ${waveScore} · ${Math.ceil((waveRoundEnd - now) / 1000)}s`;
      if (waveCue === "FREEZE") {
        if (strength < 4) waveFreezeOk = true;
        if (now > waveCueUntil) {
          if (waveFreezeOk) { waveScore++; K.face.setEmotion("happiness"); }
          nextWaveCue();
        }
      } else if (now > waveCueUntil) {
        nextWaveCue();
      } else if (strength > 6) {
        const dir = nx < 0.45 ? "LEFT" : nx > 0.55 ? "RIGHT" : "";
        if (dir === waveCue) {
          waveScore++;
          K.face.setEmotion("excitement");
          nextWaveCue();
        }
      }
    }, 160);
  }

  // ---------- HANDS-FREE ----------
  const hfBar = el("div", { id: "hfBar", class: "ultra-hf-bar", hidden: true }, [
    el("span", { id: "hfState", text: "Hands-free listening…" }),
    el("span", { id: "hfPartial", class: "hf-partial", text: "" }),
    el("button", { id: "hfStop", type: "button", class: "danger", text: "Stop hands-free", onclick: () => stopHandsFree(true) }),
  ]);
  stage.appendChild(hfBar);
  let hf = null;
  let hfActive = false;
  let hfLastSpoken = "";

  async function startHandsFree() {
    if (!window.KPCVoice || !KPCVoice.HandsFreeSession) {
      setStatusSafe("Hands-free not available in this browser");
      return;
    }
    // Hands-free owns the mic; never let classic continuous capture restart behind it.
    try { if (K.setContinuousListen) K.setContinuousListen(false); } catch {}
    try { K.localStt.stopSession(); } catch {}
    try { K.classic.stopSession(); } catch {}
    K.freeCameraForMic();
    hfLastSpoken = "";
    let savedMic = null;
    try { savedMic = localStorage.getItem("kpc.voice.micDevice") || null; } catch {}
    hf = new KPCVoice.HandsFreeSession({
      headers: K.headers,
      sttUrl: "/api/stt",
      deviceId: savedMic,
      onDeviceLost: (detail) => {
        const s = document.getElementById("hfState");
        if (s) s.textContent = "Microphone changed — recovering…";
      },
      onPartial: (t) => {
        document.getElementById("hfPartial").textContent = "“" + t + "”";
        const sub = document.getElementById("subtitle");
        if (sub && !K.speech.isSpeaking) {
          sub.textContent = t; sub.classList.add("visible");
          try { K.face.setState("listening"); } catch {}
        }
      },
      onFinal: (t) => {
        document.getElementById("hfPartial").textContent = "";
        const clean = String(t || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
        if (hfActive && /^(?:(?:please|pocket)\s+)*(?:stop|end|quit)\s+(?:hands?[- ]?free|listening)(?:\s+(?:please|pocket))*$/.test(clean)) {
          stopHandsFree(true);
          return;
        }
        if (hfActive && /^(?:(?:please|pocket)\s+)*(?:stop(?:\s+(?:it|talking|speaking|now|please|pocket))*|be quiet|quiet|shut up|enough|cancel)(?:\s+(?:please|pocket))*$/.test(clean)) {
          hfLastSpoken = "";
          const s = document.getElementById("hfState");
          if (s) s.textContent = "Stopped — listening…";
          try { K.interrupt(); } catch {}
          return;
        }
        const controlMsg = hfActive && K.runVoiceControl ? K.runVoiceControl(t) : "";
        if (controlMsg) {
          hfLastSpoken = "";
          const s = document.getElementById("hfState");
          if (s) s.textContent = controlMsg + " — listening…";
          return;
        }
        if (hfLastSpoken === t && K.speech.isSpeaking) return;
        hfLastSpoken = t;
        K.sendMessage(t);
      },
      onState: (st, detail) => {
        const s = document.getElementById("hfState");
        if (!s) return;
        if (st === "listening") {
          s.textContent = "Hands-free listening…";
          if (hfActive && !K.speech.isSpeaking) { try { K.face.setState("listening"); } catch {} }
        } else if (st === "transcribing") s.textContent = "Transcribing…";
        else if (st === "error") { s.textContent = "Hands-free error: " + (detail || "STT unavailable"); }
        else if (st === "stopped") s.textContent = "Hands-free stopped";
        if (st === "error") K.face.setEmotion("sadness");
      },
      onLevel: (lv) => {
        if (!K.speech.isSpeaking) K.face.setAudioLevel(lv);
      },
      isSpeaking: () => K.speech.isSpeaking,
      onBargeIn: () => {
        document.getElementById("hfState").textContent = "Interrupted — listening to you";
        try { K.interrupt(); } catch {}
        if (hfActive) { try { K.face.setState("listening"); } catch {} }
      },
    });
    const ok = await hf.start();
    if (!ok) {
      setStatusSafe("Hands-free could not start microphone");
      hf = null;
      return;
    }
    hfActive = true;
    hfBar.hidden = false;
    btns.hfBtn.dataset.on = "1";
    btns.hfBtn.textContent = "Hands-free ON";
    K.face.setState("listening");
    setStatusSafe("Hands-free on — speak naturally. Audio is processed locally; tap Stop any time.");
  }
  async function stopHandsFree(user) {
    hfActive = false;
    hfLastSpoken = "";
    hfBar.hidden = true;
    const partial = document.getElementById("hfPartial");
    if (partial) partial.textContent = "";
    btns.hfBtn.dataset.on = "0";
    btns.hfBtn.textContent = "Hands-free";
    const cur = hf;
    hf = null;
    // Abort any in-flight reply and stop TTS immediately, not after the mic closes.
    try { K.interrupt(); } catch {}
    if (user) setStatusSafe("Hands-free stopped");
    if (cur) {
      try { await cur.stop(); } catch {}
    }
    try { K.speech.clear(); } catch {}
    if (!K.speech.isSpeaking) K.face.setState("idle");
  }
  btns.hfBtn.addEventListener("click", () => {
    if (hfActive) stopHandsFree(true);
    else startHandsFree();
  });
  // Device unplug/default change during hands-free: stop cleanly and reopen on the
  // current default microphone (bounded; never leaves two capture streams open).
  window.addEventListener("kpc-mic-device-changed", async () => {
    if (!hfActive || document.hidden) return;
    const wasActive = hfActive;
    try {
      await stopHandsFree(false);
      await new Promise((r) => setTimeout(r, 250));
      if (wasActive && !hfActive) await startHandsFree();
    } catch {}
  });
  // PTT takes priority over hands-free without leaving two mic streams open.
  const pttBtn = document.getElementById("ptt");
  pttBtn.addEventListener("pointerdown", () => { if (hfActive) stopHandsFree(false); }, true);
  pttBtn.addEventListener("touchstart", () => { if (hfActive) stopHandsFree(false); }, true);

  // ---------- Toasts / check-ins / reminders ----------
  const toastBox = el("div", { id: "ultraToasts", class: "ultra-toasts" });
  stage.appendChild(toastBox);
  function showToast(text, btnLabel, onBtn, btn2Label, onBtn2) {
    const card = el("div", { class: "ultra-toast", role: "status" });
    card.appendChild(el("div", { text }));
    const row = el("div", { class: "ultra-row" });
    if (btnLabel) row.appendChild(el("button", { type: "button", text: btnLabel, onclick: onBtn }));
    if (btn2Label) row.appendChild(el("button", { type: "button", text: btn2Label, onclick: onBtn2 }));
    row.appendChild(el("button", { type: "button", text: "Dismiss", onclick: () => card.remove() }));
    card.appendChild(row);
    toastBox.appendChild(card);
    return card;
  }
  // Per-device check-in state: varied contextual offers, progressive backoff
  // for unanswered prompts, 1h snooze and quiet hours. The server also tracks
  // per-device backoff; localStorage keeps each device's schedule separate.
  const checkinKey = () => "kpc.checkin.v2." + (deviceId() || "device");
  function loadCheckinState() {
    try {
      const raw = JSON.parse(localStorage.getItem(checkinKey()) || "{}");
      if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
    } catch {}
    return {};
  }
  let checkinState = loadCheckinState();
  function saveCheckinState(patch) {
    checkinState = Object.assign({}, checkinState, patch || {});
    try { localStorage.setItem(checkinKey(), JSON.stringify(checkinState)); } catch {}
    return checkinState;
  }
  function checkinBaseMs() {
    return Math.max(2, Math.min(60, Number(S.spontaneousMinutes) || 8)) * 60 * 1000;
  }
  async function checkinSignal(action) {
    try {
      const r = await uapi("/api/checkin", {
        method: "POST",
        body: JSON.stringify({ device_id: deviceId(), action }),
      });
      return r;
    } catch { return null; }
  }
  async function pollCheckin() {
    if (document.body.dataset.arcade === "1") return;
    if (!S.spontaneousEnabled || document.hidden || K.speech.isSpeaking) return;
    if (inQuietHoursClient()) return;
    const now = Date.now();
    if (Number(checkinState.nextEligibleAt || 0) > now) return;
    if (Number(checkinState.snoozeUntil || 0) > now) return;
    try {
      const r = await uapi("/api/checkin", {
        method: "POST",
        body: JSON.stringify({
          device_id: deviceId(),
          spontaneous_enabled: !!S.spontaneousEnabled,
          spontaneous_minutes: Math.max(2, Math.min(60, Number(S.spontaneousMinutes) || 8)),
          quiet_hours_start: S.quietHoursStart | 0,
          quiet_hours_end: S.quietHoursEnd | 0,
          context: {
            mode: S.mode || "desktop",
            lifeMode: document.body.dataset.lifeMode || "",
            profile: profileId(),
          },
        }),
      });
      if (r && r.quiet_hours) {
        saveCheckinState({ lastQuietHours: true });
        return;
      }
      if (!r || !r.offer) {
        const wait = Number(r && r.next_in_seconds || 0);
        if (wait > 0) saveCheckinState({ nextEligibleAt: now + wait * 1000 });
        return;
      }
      const backoffMs = Number(r.next_in_seconds || (Number(r.backoff_minutes) || 8) * 60) * 1000;
      const nextAt = r.next_eligible_at ? Number(r.next_eligible_at) * 1000 : now + backoffMs;
      saveCheckinState({
        lastOfferAt: now,
        lastOfferId: r.id || "",
        lastOffer: r.offer,
        unansweredCount: Number(r.unanswered_count || 0),
        backoffMinutes: Number(r.backoff_minutes || 0),
        nextEligibleAt: nextAt,
        snoozeUntil: 0,
        lastQuietHours: false,
      });
      const respond = async () => {
        saveCheckinState({ unansweredCount: 0, nextEligibleAt: Date.now() + checkinBaseMs(), snoozeUntil: 0 });
        card.remove();
        await checkinSignal("responded");
        if (!inQuietHoursClient() && !hfActive) speak("Good to see you.");
      };
      const notNow = async () => {
        saveCheckinState({ snoozeUntil: Date.now() + 60 * 60 * 1000, nextEligibleAt: Date.now() + 60 * 60 * 1000 });
        card.remove();
        await checkinSignal("dismissed");
      };
      const card = showToast("💬 " + r.offer, "I'm here", respond, "Not now (1h)", notNow);
      K.face.setEmotion("curiosity");
      if (!inQuietHoursClient() && !hfActive) speak(r.offer);
    } catch {}
  }
  window.addEventListener("kpc-user-activity", () => {
    if (Number(checkinState.unansweredCount || 0) > 0) {
      saveCheckinState({ unansweredCount: 0, nextEligibleAt: Date.now() + checkinBaseMs(), snoozeUntil: 0 });
      checkinSignal("responded");
    }
  });

  // ---------- Standby clock ----------
  const standby = el("div", { id: "standbyClock", class: "ultra-standby", hidden: true, role: "button", tabindex: "0", "aria-label": "Standby clock — press Enter, Space or Escape to exit", onclick: () => { standby.hidden = true; document.body.dataset.standby = "0"; } }, [
    el("div", { id: "standbyTime", class: "standby-time", text: "--:--" }),
    el("div", { id: "standbyDate", class: "standby-date", text: "" }),
    el("div", { class: "hint", text: "Tap anywhere to exit standby clock" }),
  ]);
  standby.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " " || ev.key === "Escape") {
      ev.preventDefault();
      standby.hidden = true;
      document.body.dataset.standby = "0";
      try { btns.standbyBtn.focus(); } catch {}
    }
  });
  stage.appendChild(standby);
  function updateStandby() {
    const now = new Date();
    document.getElementById("standbyTime").textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    document.getElementById("standbyDate").textContent = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  }
  setInterval(() => { if (!standby.hidden) updateStandby(); }, 1000);
  btns.standbyBtn.addEventListener("click", () => {
    standby.hidden = !standby.hidden;
    document.body.dataset.standby = standby.hidden ? "0" : "1";
    if (!standby.hidden) updateStandby();
  });

  // ---------- Availability / provider honesty ----------
  function setChip(name, ok, text, cls) {
    let chip = availBox.querySelector(`[data-chip="${name}"]`);
    if (!chip) {
      chip = el("span", { class: "ultra-chip", "data-chip": name });
      availBox.appendChild(chip);
    }
    chip.textContent = text;
    chip.className = "ultra-chip " + (cls || (ok ? "ok" : "warn"));
  }
  async function updateAvail() {
    if (document.hidden || document.body.dataset.arcade === "1") return;
    setChip("internet", !!S.internetLookup, S.internetLookup ? "Internet: opt-in on" : "Internet: off (LAN)", S.internetLookup ? "ok" : "neutral");
    try {
      const v = await uapi("/api/vision/status");
      if (v.ok && (v.active_jobs || v.queued)) setChip("vision", false, "Vision: busy — waiting on Portable", "warn");
      else if (v.ok) setChip("vision", true, "Vision: ready (Portable)", "ok");
      else setChip("vision", false, "Vision: unavailable — voice/text still work", "warn");
    } catch {
      setChip("vision", false, "Vision: unavailable — voice/text still work", "warn");
    }
    try {
      const p = await uapi("/api/providers/status");
      const o = p.ollama || {}, voice = p.kayock_voice || {}, stt = p.stt || {};
      if (o.ok) setChip("llm", true, `LLM: ready (${o.remote_host || "LAN"})`, "ok");
      else setChip("llm", false, "LLM: unavailable — LAN busy/offline (no Station fallback)", "warn");
      if (voice.ok) setChip("voice", true, `Voice: ready (${voice.remote_host || "LAN"})`, "ok");
      else setChip("voice", false, "Voice: unavailable — LAN only", "warn");
      if (stt.ok) setChip("stt", true, `STT: ready (${stt.remote_host || "LAN"})`, "ok");
      else setChip("stt", false, "STT: unavailable — LAN only", "warn");
      if (o.ok && voice.ok && stt.ok) setChip("core", true, `Core: LAN LLM (${o.remote_host || "LAN"}) + voice + STT ready`, "ok");
    } catch {}
  }
  async function refreshVisionStatus() {
    try {
      const v = await uapi("/api/vision/status");
      setLookState(
        cameraOn
          ? "Camera on — local preview. Nothing is sent until you tap Snapshot, Read label, or Ask."
          : screenStream
            ? "Screen shared — a frame is sent only when you ask."
            : v.ok && (v.active_jobs || v.queued)
              ? "Camera off. Vision worker busy — waiting on Portable…"
              : v.ok
                ? "Camera off. Vision worker ready on Portable. Voice and text still work."
                : "Camera off. Vision worker unavailable — voice and text still work."
      );
    } catch {}
  }

  // Button wiring
  btns.lookBtn.addEventListener("click", () => { openDrawer("look"); refreshVisionStatus(); });
  btns.screenBtn.addEventListener("click", async () => { openDrawer("look"); await startScreenShare(); });
  btns.toolsBtn.addEventListener("click", () => openDrawer("tools"));
  btns.memoryBtn.addEventListener("click", () => openDrawer("memory"));
  document.getElementById("ultraCamPreview").addEventListener("click", () => { if (liveMode) toggleLive(); });

  // Polls
  setInterval(pollReminders, 10000);
  setTimeout(pollReminders, 3000);
  setInterval(pollCheckin, 60000);
  setInterval(updateAvail, 60000);
  setTimeout(updateAvail, 4000);
  setTimeout(() => { convCode.value = K.getConversationId(); }, 1000);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      // Never capture or transmit in background; release previews and pause gesture sampling.
      // Keep the explicit camera preference so returning to the tab resumes; app.js releases
      // hardware and resumes gesture sampling on visibilitychange.
      gestureEpoch += 1;
      gestureBusy = false;
      gestureActive = null;
      try { if (K.speech && K.speech.isSpeaking) K.speech.clear(); } catch {}
      if (screenStream) stopScreenShareOnly();
      if (K.gestures && K.gestures.stats && K.gestures.stats().wantActive) K.gestures.pause("tab_hidden");
      endGestureSnapshotModes("tab_hidden");
      if (cameraOn && !liveMode) {
        camPreview.srcObject = null;
        camPreview.hidden = true;
        cameraOn = false;
      }
      setLookState("Camera paused while tab is hidden.");
    }
  });

  window.KPCUltra = {
    openDrawer,
    runLook,
    startScreenShare,
    stopLookAll,
    startHandsFree,
    stopHandsFree,
    startGameUi,
    startWaveGame,
    snapshotArmed: () => snapshotArmed,
    snapshotContinuous: () => snapshotContinuous,
    snapshotMode: snapshotModeName,
    setSnapshotMode,
    setSnapshotArmed,
    endSnapshotModes: endGestureSnapshotModes,
    isHandsFree: () => hfActive,
    checkinState: () => ({
      ...checkinState,
      quietHours: inQuietHoursClient(),
      enabled: !!S.spontaneousEnabled,
      minutes: Math.max(2, Math.min(60, Number(S.spontaneousMinutes) || 8)),
      pending: Number(checkinState.nextEligibleAt || 0) > Date.now(),
    }),
    pollCheckin,
    snapshotState: () => ({
      mode: snapshotModeName(),
      armed: snapshotArmed,
      continuous: snapshotContinuous,
      busy: gestureBusy,
      state: gestureShotState,
      detail: gestureShotDetail,
      hasCapture: !!gestureCapture,
      retryMode: gestureRetryMode,
    }),
    version: "2.3.0-rc4",
  };
})();
