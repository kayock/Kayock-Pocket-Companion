/**
 * Pocket Companion 2.3.0-rc4 — Echo Show / Silk and small-landscape support.
 *
 * Adds capability detection, comfortable large touch UI, configurable
 * auto-hide chrome, a compact always-available dock (recipe step, timers,
 * mic/camera/awareness indicators, Stop actions), audio unlock on the first
 * user gesture, and wake/reconnect recovery. Normal desktop/phone behavior is
 * unchanged when auto-hide is off.
 */
(function (global) {
  "use strict";
  const VERSION = "2.3.0-rc4";

  function detectEnvironment(win) {
    win = win || global;
    const nav = win.navigator || {};
    const ua = String(nav.userAgent || "");
    let forced = false;
    try { forced = win.localStorage && win.localStorage.getItem("kpc.forceSilk") === "1"; } catch {}
    const silkUA = /(?:Silk|Amazon|AFT[A-Z0-9]|FireTV|EchoShow|Alexa)/i.test(ua);
    const silk = !!(silkUA || forced);
    const touch = !!(nav.maxTouchPoints > 0 || "ontouchstart" in win || (win.matchMedia && win.matchMedia("(pointer: coarse)").matches));
    const width = Number(win.innerWidth) || 1280;
    const height = Number(win.innerHeight) || 720;
    const landscape = width > height;
    const smallLandscape = landscape && ((height <= 650) || width <= 1100);
    const touchLandscape = touch && landscape && (height <= 800 || width <= 1180);
    const coarse = !!(win.matchMedia && win.matchMedia("(pointer: coarse)").matches);
    const hasSpeech = !!(win.SpeechRecognition || win.webkitSpeechRecognition);
    const hasMedia = !!(nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === "function");
    const hasAudio = !!(win.AudioContext || win.webkitAudioContext);
    return {
      uaKind: silkUA ? "silk" : touch ? "touch" : "desktop",
      silk,
      touch,
      coarse,
      landscape,
      smallLandscape,
      touchLandscape,
      effectiveSmallLandscape: !!(silk || (touch && landscape) || (coarse && height <= 650) || smallLandscape),
      capabilities: {
        speechRecognition: hasSpeech,
        getUserMedia: hasMedia,
        webAudio: hasAudio,
        serviceWorker: !!(nav.serviceWorker),
        pointerEvents: "PointerEvent" in win,
        visibility: typeof win.document !== "undefined" && "visibilityState" in win.document,
        online: typeof nav.onLine === "boolean" ? nav.onLine : true,
      },
    };
  }

  function createController(opts) {
    opts = opts || {};
    const win = opts.window || global;
    const doc = win.document;
    let env = detectEnvironment(win);
    const getK = () => (win.KPC || null);
    const getSettings = () => {
      const k = getK();
      return (k && k.settings) || {};
    };
    let timer = null;
    let dockTimer = null;
    let started = false;
    let hidden = false;
    let lastWakeAt = 0;
    let bindings = [];

    function effectiveMode() {
      const s = getSettings();
      const mode = String(s.autoHideControls || "auto").toLowerCase();
      if (mode === "off" || mode === "false" || mode === "0") return "off";
      if (mode === "on" || mode === "true" || mode === "1") return "on";
      return env.silk || env.effectiveSmallLandscape ? "on" : "off";
    }

    function timeoutMs() {
      const s = getSettings();
      const sec = Number(s.autoHideSeconds);
      const val = Number.isFinite(sec) && sec > 0 ? sec : 9;
      return Math.max(3000, Math.min(60000, val * 1000));
    }

    function hasBlockingOverlay() {
      if (!doc) return false;
      const sel = [
        "#transcriptPanel",
        "#micDiag",
        "#samwiseTalkReview",
        "#awarenessPanel",
      ];
      for (const q of sel) {
        const el = doc.querySelector(q);
        if (!el) continue;
        if (el.hidden) continue;
        const hiddenByAria = el.getAttribute("aria-hidden") === "true";
        const visible = !hiddenByAria && (el.offsetWidth > 0 || el.offsetHeight > 0);
        if (visible) return true;
      }
      const active = doc.activeElement;
      if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName || "")) {
        // Typing / selecting should not vanish under the user's finger.
        return true;
      }
      return false;
    }

    function bind(target, type, fn, options) {
      if (!target || !target.addEventListener) return;
      try {
        target.addEventListener(type, fn, options);
        bindings.push({ target, type, fn, options });
      } catch {}
    }

    function setHidden(next) {
      hidden = !!next;
      if (!doc || !doc.body) return;
      doc.body.classList.toggle("controls-hidden", hidden);
      doc.body.dataset.controls = hidden ? "hidden" : "shown";
      const dock = doc.getElementById("autoHideDock");
      if (dock) {
        dock.hidden = !hidden;
        dock.setAttribute("aria-hidden", hidden ? "false" : "true");
      }
      if (hidden) {
        clearTimeout(timer);
        timer = null;
        updateDock();
        if (typeof opts.onHide === "function") { try { opts.onHide(); } catch {} }
      } else {
        if (typeof opts.onShow === "function") { try { opts.onShow(); } catch {} }
        schedule();
      }
    }

    function hideNow() {
      if (!started || hidden) return false;
      if (effectiveMode() === "off") return false;
      if (doc && doc.visibilityState === "hidden") return false;
      if (hasBlockingOverlay()) {
        schedule();
        return false;
      }
      setHidden(true);
      return true;
    }

    function showControls() {
      if (!doc) return;
      if (hidden) setHidden(false);
      else schedule();
      updateDock();
    }

    function activity() {
      if (!started) return;
      if (hidden) {
        // A tap anywhere on the screen restores controls (unless dock handles it).
        showControls();
        return;
      }
      schedule();
    }

    function schedule() {
      clearTimeout(timer);
      timer = null;
      if (!started || hidden) return;
      if (effectiveMode() === "off") return;
      timer = setTimeout(() => { timer = null; hideNow(); }, timeoutMs());
    }

    function pctText(on) {
      return on ? "on" : "off";
    }

    function updateDock() {
      if (!doc) return;
      const dock = doc.getElementById("autoHideDock");
      if (!dock) return;
      const k = getK();
      const mode = doc.body.dataset.lifeMode || "";
      const modeTitle = doc.getElementById("lifeModeTitle");
      const modeEl = doc.getElementById("ahMode");
      if (modeEl) {
        modeEl.textContent = mode ? (modeTitle && modeTitle.textContent ? modeTitle.textContent : mode) : "Pocket";
      }
      const stepEl = doc.getElementById("ahStep");
      if (stepEl) {
        const st = doc.querySelector("#lifeModeContent .kitchen-step-text");
        const t = st && st.textContent ? st.textContent.trim() : "";
        stepEl.textContent = t ? t.slice(0, 180) : "";
        stepEl.hidden = !t;
      }
      const timerEl = doc.getElementById("ahTimer");
      if (timerEl) {
        const rows = doc.querySelectorAll("#lifeModeContent .kitchen-timer:not(.done)");
        const bits = [];
        rows.forEach((r, i) => {
          if (i > 1) return;
          const name = r.querySelector("strong");
          const time = r.querySelector(".kitchen-timer-time");
          if (time) bits.push((name && name.textContent ? name.textContent + " " : "") + time.textContent);
        });
        const txt = bits.length ? "⏱ " + bits.join(" · ") : "";
        timerEl.textContent = txt;
        timerEl.hidden = !txt;
      }
      const micOn = !!(doc.getElementById("micInd") && doc.getElementById("micInd").dataset.on === "1");
      const camOn = !!(doc.getElementById("camInd") && doc.getElementById("camInd").dataset.on === "1");
      const awOn = !!(doc.body.dataset.awareness === "1" || doc.body.classList.contains("awareness-on") || (k && k.awareness && k.awareness.getState && (k.awareness.getState().enabled || k.awareness.getState().cameraLive)));
      const micEl = doc.getElementById("ahMic");
      const camEl = doc.getElementById("ahCam");
      const awEl = doc.getElementById("ahAware");
      if (micEl) {
        micEl.textContent = "Mic " + pctText(micOn);
        micEl.dataset.on = micOn ? "1" : "0";
      }
      if (camEl) {
        camEl.textContent = "Cam " + pctText(camOn);
        camEl.dataset.on = camOn ? "1" : "0";
      }
      if (awEl) {
        awEl.textContent = "Awareness " + pctText(awOn);
        awEl.dataset.on = awOn ? "1" : "0";
        awEl.hidden = !awOn;
      }
      const stopMic = doc.getElementById("ahStopMic");
      const stopCam = doc.getElementById("ahStopCam");
      const stopAw = doc.getElementById("ahStopAware");
      if (stopMic) stopMic.hidden = !micOn;
      if (stopCam) stopCam.hidden = !camOn;
      if (stopAw) stopAw.hidden = !awOn;
      const hint = doc.getElementById("ahTapHint");
      if (hint) hint.textContent = "Tap the screen for controls";
    }

    function unlockAudio() {
      const k = getK();
      if (!k) return false;
      let any = false;
      try {
        if (k.speech && typeof k.speech.unlockAudio === "function") { k.speech.unlockAudio(); any = true; }
        if (k.soundLibrary && typeof k.soundLibrary.unlockAudio === "function") { k.soundLibrary.unlockAudio(); any = true; }
      } catch {}
      // Resume any suspended AudioContext exposed by helpers.
      try {
        const AC = win.AudioContext || win.webkitAudioContext;
        if (AC && k.speech && k.speech.audioCtx && k.speech.audioCtx.state === "suspended") {
          k.speech.audioCtx.resume().catch(() => {});
        }
      } catch {}
      return any;
    }

    function wireDock() {
      const stopMic = doc.getElementById("ahStopMic");
      if (stopMic) {
        bind(stopMic, "click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const k = getK();
          try { if (k && typeof k.interrupt === "function") k.interrupt(); } catch {}
          try { if (k && typeof k.setContinuousListen === "function") k.setContinuousListen(false); } catch {}
          try { if (win.KPCUltra && typeof win.KPCUltra.setHandsFree === "function") win.KPCUltra.setHandsFree(false); } catch {}
          try { win.dispatchEvent(new CustomEvent("kpc-stop-capture", { detail: { source: "silk_dock" } })); } catch {}
          showControls();
        });
      }
      const stopCam = doc.getElementById("ahStopCam");
      if (stopCam) {
        bind(stopCam, "click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const k = getK();
          try { if (k && typeof k.setCameraEnabled === "function") k.setCameraEnabled(false); } catch {}
          updateDock();
        });
      }
      const stopAw = doc.getElementById("ahStopAware");
      if (stopAw) {
        bind(stopAw, "click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          try { win.dispatchEvent(new CustomEvent("kpc-awareness-command", { detail: { action: "stop" } })); } catch {}
          try {
            const k = getK();
            if (k && k.awareness && typeof k.awareness.stopAll === "function") k.awareness.stopAll();
          } catch {}
          updateDock();
        });
      }
      const show = doc.getElementById("ahShowControls");
      if (show) {
        bind(show, "click", (ev) => { ev.preventDefault(); ev.stopPropagation(); showControls(); });
      }
    }

    function start() {
      if (started || !doc || !doc.body) return;
      started = true;
      const root = doc.documentElement;
      root.dataset.silk = env.silk ? "1" : "0";
      root.dataset.touch = env.touch ? "1" : "0";
      root.dataset.smallLandscape = env.effectiveSmallLandscape ? "1" : "0";
      doc.body.classList.toggle("silk-ui", env.silk);
      doc.body.classList.toggle("small-landscape", env.effectiveSmallLandscape);
      doc.body.classList.toggle("compact-landscape", env.effectiveSmallLandscape);
      // Touch gestures unlock audio once and keep controls awake.
      const fromDock = (ev) => !!(ev && ev.target && typeof ev.target.closest === "function" && ev.target.closest("#autoHideDock"));
      const onGesture = (ev) => {
        if (fromDock(ev)) return;
        unlockAudio();
        if (hidden) {
          // Wake on the first tap, but swallow that same tap so it cannot
          // activate a control that just appeared under the finger.
          const swallow = (ce) => {
            try { ce.preventDefault(); ce.stopPropagation(); } catch {}
            doc.removeEventListener("click", swallow, true);
          };
          doc.addEventListener("click", swallow, true);
          setTimeout(() => { try { doc.removeEventListener("click", swallow, true); } catch {} }, 600);
        }
        activity();
      };
      bind(doc, "pointerdown", onGesture, { passive: true });
      bind(doc, "touchstart", (ev) => { if (fromDock(ev)) return; unlockAudio(); if (!hidden) activity(); }, { passive: true });
      bind(doc, "keydown", () => { unlockAudio(); activity(); }, { passive: true });
      bind(doc, "mousemove", (ev) => { if (!fromDock(ev)) activity(); }, { passive: true });
      // Do not accidentally restore controls when the dock's own buttons are tapped:
      // dock buttons stopPropagation above; this capture listener only tracks activity.
      // Rotation and viewport changes recompute layout + auto-hide immediately,
      // without a reload. Mode, timers and conversation state are untouched.
      let refreshQueued = false;
      const queueRefresh = () => {
        if (refreshQueued) return;
        refreshQueued = true;
        const run = () => { refreshQueued = false; refresh(); };
        try { win.requestAnimationFrame(run); } catch { setTimeout(run, 16); }
      };
      bind(win, "resize", queueRefresh);
      bind(win, "orientationchange", queueRefresh);
      try {
        if (win.visualViewport && win.visualViewport.addEventListener) bind(win.visualViewport, "resize", queueRefresh);
      } catch {}
      try {
        if (win.screen && win.screen.orientation && win.screen.orientation.addEventListener) bind(win.screen.orientation, "change", queueRefresh);
      } catch {}
      bind(doc, "visibilitychange", () => {
        if (doc.visibilityState === "hidden") {
          clearTimeout(timer); timer = null;
        } else {
          // Wake from sleep / return to tab: restore controls, re-check timers,
          // and let the app recover camera/connection state through its own hooks.
          lastWakeAt = Date.now();
          showControls();
          try { win.dispatchEvent(new CustomEvent("kpc-silk-wake", { detail: { at: lastWakeAt } })); } catch {}
        }
      });
      bind(win, "pageshow", () => { showControls(); });
      bind(win, "online", () => {
        showControls();
        try { win.dispatchEvent(new CustomEvent("kpc-reconnect", { detail: { online: true } })); } catch {}
      });
      bind(win, "offline", () => {
        updateDock();
        try { win.dispatchEvent(new CustomEvent("kpc-reconnect", { detail: { online: false } })); } catch {}
      });
      wireDock();
      dockTimer = setInterval(updateDock, 500);
      updateDock();
      schedule();
    }

    function stop() {
      started = false;
      clearTimeout(timer); timer = null;
      clearInterval(dockTimer); dockTimer = null;
      for (const b of bindings) {
        try { b.target.removeEventListener(b.type, b.fn, b.options); } catch {}
      }
      bindings = [];
      setHidden(false);
    }

    function refresh() {
      env = detectEnvironment(win);
      if (doc && doc.body) {
        doc.body.classList.toggle("silk-ui", env.silk);
        doc.body.classList.toggle("small-landscape", env.effectiveSmallLandscape);
        doc.body.classList.toggle("compact-landscape", env.effectiveSmallLandscape);
        doc.documentElement.dataset.silk = env.silk ? "1" : "0";
        doc.documentElement.dataset.touch = env.touch ? "1" : "0";
        doc.documentElement.dataset.smallLandscape = env.effectiveSmallLandscape ? "1" : "0";
      }
      // Preserve hidden state when auto-hide still applies; show controls and
      // cancel the timer when the new orientation/mode no longer auto-hides.
      if (effectiveMode() === "off") {
        if (hidden) setHidden(false);
      } else if (hidden) {
        updateDock();
      } else {
        schedule();
      }
      return getState();
    }

    function getState() {
      return {
        version: VERSION,
        started,
        hidden,
        effectiveMode: effectiveMode(),
        timeoutMs: timeoutMs(),
        environment: env,
        lastWakeAt,
      };
    }

    return {
      version: VERSION,
      start,
      stop,
      refresh,
      activity,
      showControls,
      hideNow,
      unlockAudio,
      updateDock,
      getState,
      detectEnvironment: () => detectEnvironment(win),
    };
  }

  global.KPCSilk = { VERSION, detectEnvironment, createController, create: createController };
})(typeof window !== "undefined" ? window : globalThis);
