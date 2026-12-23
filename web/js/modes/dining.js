/**
 * Pocket Companion 2.3 — Dining Life Mode.
 * Original animated food, pretend eating/drinking, virtual cheers, manual meal
 * choice and an explicit, opt-in camera meal guess (never saved).
 */
(function (global) {
  "use strict";
  if (typeof document === "undefined" || !global.KPCModes) return;

  const MEALS = [
    { id: "breakfast", name: "Breakfast", icon: "🥞", food: "pancakes", hot: true, line: "Warm pancakes. A fine way to start." },
    { id: "lunch", name: "Lunch", icon: "🥗", food: "salad bowl", hot: false, line: "Fresh and crunchy. Nice choice." },
    { id: "dinner", name: "Dinner", icon: "🍝", food: "pasta", hot: true, line: "Pasta night! I can almost smell the basil." },
    { id: "snack", name: "Snack", icon: "🍎", food: "apple", hot: false, line: "A crisp snack. Good crunch." },
    { id: "drink", name: "Drink", icon: "🥤", food: "cool drink", hot: false, line: "Something cold to sip. Cheers." },
  ];
  const BITE_LINES = ["Crunch!", "Mmm, good bite.", "Nom nom.", "That looks tasty.", "Savor it!", "One more bite?"];
  const SIP_LINES = ["Sip… refreshing.", "Ahh, nicely cold.", "Small sip, big smile.", "Cheers to that."];

  let ctx = null;
  let mounted = false;
  let el = {};
  let state = { mealId: "dinner", customName: "", bites: 0, sips: 0, cheers: 0, voiceOn: true, customMeals: [], lastGuess: "" };
  let cameraOn = false;
  let cameraStatusTimer = null;
  let camPreviewCanvas = null;
  let busyGuess = false;

  function h(tag, attrs, children) {
    return ctx.el(tag, attrs, children);
  }
  function currentMeal() {
    const custom = (state.customMeals || []).find((m) => m.id === state.mealId);
    if (custom) return { id: custom.id, name: custom.name, icon: custom.icon || "🍽️", food: custom.name, hot: false, line: `Enjoy your ${custom.name}.` };
    return MEALS.find((m) => m.id === state.mealId) || MEALS[2];
  }
  const MAX_BITES = 6;
  const MAX_SIPS = 4;

  function save() {
    if (!ctx) return;
    ctx.setState("dining", state);
  }

  function reactionLine(lines) {
    return lines[Math.floor(Math.random() * lines.length)];
  }

  function renderMeal() {
    if (!el.mealName) return;
    const m = currentMeal();
    el.mealName.textContent = m.name;
    el.foodEmoji.textContent = m.icon;
    el.plate.className = "dining-plate" + (m.hot ? " hot" : "") + (state.bites >= MAX_BITES ? " empty" : "");
    el.plate.dataset.bites = String(Math.min(MAX_BITES, state.bites));
    el.biteCount.textContent = `${Math.min(state.bites, MAX_BITES)} / ${MAX_BITES} bites`;
    el.sipCount.textContent = `${Math.min(state.sips, MAX_SIPS)} / ${MAX_SIPS} sips`;
    el.glass.style.setProperty("--fill", String(Math.max(0, 1 - state.sips / MAX_SIPS) * 100) + "%");
    el.glass.classList.toggle("hot", !!m.hot);
    el.mealLine.textContent = state.bites >= MAX_BITES && state.sips >= MAX_SIPS ? "Plate cleared and glass empty. That was a good meal." : m.line;
    el.voiceBtn.setAttribute("aria-pressed", state.voiceOn ? "true" : "false");
    el.voiceBtn.textContent = state.voiceOn ? "Say reactions: ON" : "Say reactions: OFF";
    el.cheersCount.textContent = state.cheers ? `Toasts: ${state.cheers}` : "";
    // progress pips
    if (el.bitePips) {
      el.bitePips.textContent = "";
      for (let i = 0; i < MAX_BITES; i++) {
        el.bitePips.appendChild(h("span", { class: "dining-pip" + (i < state.bites ? " on" : ""), "aria-hidden": "true" }));
      }
    }
    el.finishBtn.disabled = state.bites < MAX_BITES && state.sips < MAX_SIPS ? false : true;
  }

  function replayAnim(node, cls) {
    if (!node) return;
    node.classList.remove(cls);
    try { void node.offsetWidth; } catch {}
    node.classList.add(cls);
    ctx.setTimeout(() => { try { node.classList.remove(cls); } catch {} }, 900);
  }

  function bite() {
    if (state.bites >= MAX_BITES) {
      ctx.toast("Plate is already empty — pick another meal or press Reset");
      return "Plate is empty";
    }
    state.bites += 1;
    save();
    ctx.prop("burger", { source: "dining" });
    const line = reactionLine(BITE_LINES);
    el.mealLine.textContent = line;
    replayAnim(el.plate, "bite-anim");
    if (el.crumbs) replayAnim(el.crumbs, "crumbs-anim");
    if (state.voiceOn) ctx.setTimeout(() => ctx.say(line), 420);
    renderMeal();
    return line;
  }
  function sip() {
    if (state.sips >= MAX_SIPS) {
      ctx.toast("Glass is empty — cheers with a fresh one or press Reset");
      return "Glass is empty";
    }
    state.sips += 1;
    save();
    ctx.prop("sip", { source: "dining" });
    const line = reactionLine(SIP_LINES);
    el.mealLine.textContent = line;
    replayAnim(el.glass, "sip-anim");
    if (state.voiceOn) ctx.setTimeout(() => ctx.say(line), 420);
    renderMeal();
    return line;
  }
  function raiseGlass() {
    state.cheers += 1;
    save();
    ctx.prop("cheers", { source: "dining" });
    const line = "Cheers! Clink!";
    el.mealLine.textContent = line;
    replayAnim(el.toastAnim, "clink-anim");
    ctx.toast("🥂 Cheers! Virtual clink.");
    if (state.voiceOn) ctx.setTimeout(() => ctx.say("Cheers!"), 420);
    renderMeal();
    return line;
  }
  function finishMeal() {
    state.bites = MAX_BITES;
    state.sips = MAX_SIPS;
    save();
    ctx.prop("celebrate", { source: "dining" });
    const line = "All finished. Thank you for sharing the meal.";
    el.mealLine.textContent = line;
    if (state.voiceOn) ctx.setTimeout(() => ctx.say(line), 420);
    renderMeal();
    return line;
  }
  function resetMeal() {
    state.bites = 0;
    state.sips = 0;
    save();
    renderMeal();
    ctx.status("Meal reset");
    return "Meal reset";
  }
  function selectMeal(id) {
    const custom = (state.customMeals || []).find((m) => m.id === id);
    if (!custom && !MEALS.some((m) => m.id === id)) return;
    state.mealId = id;
    state.bites = 0;
    state.sips = 0;
    save();
    renderMeals();
    renderMeal();
    const m = currentMeal();
    ctx.react("curiosity", "munch");
    ctx.sound("curious");
    ctx.status(`${m.name} selected`);
    return `${m.name} selected`;
  }
  function renderMeals() {
    if (!el.mealButtons) return;
    el.mealButtons.textContent = "";
    const all = MEALS.concat(state.customMeals || []);
    for (const m of all) {
      const active = state.mealId === m.id;
      el.mealButtons.appendChild(
        h("button", {
          type: "button",
          class: "dining-meal-btn" + (active ? " active" : ""),
          "aria-pressed": active ? "true" : "false",
          "aria-label": `${m.name} meal`,
          onclick: () => selectMeal(m.id),
        }, [h("span", { class: "dining-meal-icon", "aria-hidden": "true", text: m.icon || "🍽️" }), h("span", { text: m.name })])
      );
    }
  }
  function addCustomMeal() {
    const name = el.customInput.value.trim().slice(0, 40);
    if (!name) {
      ctx.toast("Type a meal name first");
      return;
    }
    const id = "custom-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
    if (!(state.customMeals || []).some((m) => m.id === id)) {
      state.customMeals = (state.customMeals || []).concat([{ id, name, icon: "🍽️" }]).slice(-10);
    }
    el.customInput.value = "";
    selectMeal(id);
    save();
  }

  // ---------- camera meal guess (explicit opt-in only) ----------
  function toggleCamera(on) {
    cameraOn = typeof on === "boolean" ? on : !cameraOn;
    if (cameraOn) {
      ctx.setCamera(true);
      cameraStatusText("Starting camera…");
      ctx.react("curiosity", "listening");
    } else {
      ctx.setCamera(false);
      cameraStatusText("Camera off — hardware released. No frame was saved.");
    }
    renderCameraUi();
    return "Camera " + (cameraOn ? "on" : "off");
  }
  function cameraStatusText(text) {
    if (el.camStatus) el.camStatus.textContent = text;
  }
  function renderCameraUi() {
    if (!el.camBtn) return;
    el.camBtn.setAttribute("aria-pressed", cameraOn ? "true" : "false");
    el.camBtn.textContent = cameraOn ? "Use camera for a meal guess: ON" : "Use camera for a meal guess: OFF";
    el.camBtn.classList.toggle("primary", cameraOn);
    el.guessBtn.disabled = !cameraOn || busyGuess;
    el.camBox.classList.toggle("camera-on", cameraOn);
    if (!cameraOn) cameraStatusText("Camera off. Manual meal selection always works.");
  }
  function pollCamera() {
    if (!cameraOn || !el.camStatus) return;
    const v = ctx.getVideo();
    if (v && v.videoWidth) cameraStatusText("Camera on — live preview is local. Tap “Guess my meal” to send one frame to the LAN vision worker.");
  }
  function captureFrame() {
    const video = ctx.getVideo();
    if (!video || !video.videoWidth) return Promise.resolve(null);
    const canvas = document.createElement("canvas");
    const maxW = 900;
    const scale = Math.min(1, maxW / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const c2d = canvas.getContext("2d");
    c2d.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85);
      } catch {
        resolve(null);
      }
    });
  }
  function authHeadersNoJson() {
    const hdr = {};
    const K = global.KPC || {};
    const token = K.settings && K.settings.adminToken;
    if (token) hdr["X-KPC-Token"] = token;
    return hdr;
  }
  async function sendFrame(blob) {
    const fd = new FormData();
    fd.append("file", blob, "meal.jpg");
    fd.append("question", "What food or drink is visible in this image? Answer briefly with the food name or say unsure.");
    fd.append("mode", "object");
    fd.append("source", "camera");
    fd.append("conversation_id", "");
    fd.append("device_id", String((global.KPC && global.KPC.settings && global.KPC.settings.deviceId) || ctx.deviceId()));
    fd.append("profile_id", ctx.profileId());
    fd.append("no_save", "true");
    const res = await fetch("/api/vision/analyze", { method: "POST", headers: authHeadersNoJson(), body: fd });
    const ct = res.headers.get("content-type") || "";
    const body = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text().catch(() => "");
    if (!res.ok) {
      const d = body && typeof body === "object" ? body.detail || body.error || JSON.stringify(body) : body;
      throw new Error(typeof d === "string" ? d : JSON.stringify(d));
    }
    return body || {};
  }
  function guessMealType(answer) {
    const a = String(answer || "").toLowerCase();
    if (/(pancake|waffle|egg|toast|cereal|oat|breakfast|bacon|bagel)/.test(a)) return "breakfast";
    if (/(salad|sandwich|wrap|soup|burger|taco|lunch)/.test(a)) return "lunch";
    if (/(pasta|spaghetti|rice|curry|steak|salmon|chicken|pizza|roast|dinner|casserole)/.test(a)) return "dinner";
    if (/(apple|cookie|cracker|nuts|chip|snack|fruit|banana|cake|dessert)/.test(a)) return "snack";
    if (/(drink|juice|water|coffee|tea|soda|smoothie|milk|wine|cocktail|cooler)/.test(a)) return "drink";
    return null;
  }
  async function guessMeal() {
    if (!cameraOn) {
      ctx.toast("Turn camera on first (explicit opt-in)");
      return "Camera is off";
    }
    if (busyGuess) return "Already guessing";
    busyGuess = true;
    renderCameraUi();
    el.guessResult.textContent = "Sending one frame to the LAN vision worker…";
    el.guessResult.hidden = false;
    try {
      const blob = await captureFrame();
      if (!blob) throw new Error("No camera frame yet. Wait a moment after turning the camera on.");
      const r = await sendFrame(blob);
      const answer = String(r.answer || "").trim();
      if (!answer) throw new Error("Vision worker returned no answer");
      state.lastGuess = answer;
      save();
      const type = guessMealType(answer);
      el.guessResult.textContent = "";
      el.guessResult.appendChild(h("strong", { text: "Vision guess — confirm or choose manually" }));
      el.guessResult.appendChild(h("p", { text: answer }));
      el.guessResult.appendChild(h("p", { class: "lm-muted", text: "One camera frame was analyzed in memory. It was not saved and not added to chat." + (r.blurry ? " The image looked blurry, so this guess may be wrong." : "") + (r.uncertain ? " The worker was uncertain." : "") }));
      if (type) {
        const label = (MEALS.find((m) => m.id === type) || {}).name || type;
        el.guessResult.appendChild(
          h("div", { class: "lm-row" }, [
            h("button", { type: "button", class: "primary", text: `Use suggestion: ${label}`, onclick: () => selectMeal(type) }),
            h("span", { class: "lm-muted", text: "Only you decide. Pocket does not guess individual foods reliably." }),
          ])
        );
      }
      ctx.react("curiosity", "listening");
      ctx.sound("curious");
      return "Vision guess ready";
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      el.guessResult.textContent = "Meal guess unavailable: " + msg.slice(0, 180) + " — choose your meal manually.";
      return "Meal guess unavailable";
    } finally {
      busyGuess = false;
      renderCameraUi();
    }
  }

  function handleVoice(c, clean) {
    if (/^(?:exit|close|leave|stop)\s+(?:(?:this|the)\s+)?(?:dining\s+)?mode$/.test(clean)) {
      ctx.exitMode();
      return "Leaving Dining mode";
    }
    if (/^(cheers|raise (a |the )?glass|toast|clink)$/.test(clean)) {
      const line = raiseGlass();
      ctx.say("Cheers!");
      return line;
    }
    if (/^(bite|take a bite|eat|munch)$/.test(clean)) return bite();
    if (/^(sip|drink|take a sip)$/.test(clean)) return sip();
    if (/^(finish|finish meal|i'?m done|done eating)$/.test(clean)) return finishMeal();
    if (/^(reset|reset meal|start over)$/.test(clean)) return resetMeal();
    if (/^(breakfast)$/.test(clean)) return selectMeal("breakfast");
    if (/^(lunch)$/.test(clean)) return selectMeal("lunch");
    if (/^(dinner)$/.test(clean)) return selectMeal("dinner");
    if (/^(snack)$/.test(clean)) return selectMeal("snack");
    if (/^(drink)$/.test(clean)) return selectMeal("drink");
    if (/^(camera on|turn (?:the )?camera on|use camera)$/.test(clean)) return toggleCamera(true);
    if (/^(camera off|turn (?:the )?camera off|stop camera)$/.test(clean)) return toggleCamera(false);
    if (/^(guess (?:my )?meal|what is this|identify meal)$/.test(clean)) return guessMeal();
    return null;
  }

  // Natural coupling with Smart Awareness: when awareness triggers a dining
  // prop (already rendered once), Dining updates its own meal state without
  // triggering a duplicate prop. Cooldowns/overrides stay owned by awareness.
  function onAwarenessAction(ev) {
    if (!mounted || !ctx) return;
    const d = ev && ev.detail ? ev.detail : {};
    const decision = d.decision || {};
    if (d.triggered === false) return;
    const scene = String(decision.scene || "").toLowerCase();
    const action = String(decision.action || "").toLowerCase();
    const line = typeof decision.speech === "string" ? decision.speech : "";
    let changed = false;
    let msg = "";
    if (scene === "food" || action === "burger") {
      if (state.bites < MAX_BITES) {
        state.bites += 1;
        changed = true;
        msg = line || reactionLine(BITE_LINES);
        replayAnim(el.plate, "bite-anim");
        if (el.crumbs) replayAnim(el.crumbs, "crumbs-anim");
      }
    } else if (scene === "drink" || action === "sip") {
      if (state.sips < MAX_SIPS) {
        state.sips += 1;
        changed = true;
        msg = line || reactionLine(SIP_LINES);
        replayAnim(el.glass, "sip-anim");
      }
    } else if (scene === "toast" || action === "cheers" || scene === "celebration" || action === "celebrate") {
      state.cheers += 1;
      changed = true;
      msg = line || (scene === "celebration" ? "Celebration! 🎉" : "Cheers! Clink!");
      replayAnim(el.toastAnim, "clink-anim");
    }
    if (changed) {
      save();
      renderMeal();
      if (msg) el.mealLine.textContent = msg;
      ctx.status("Awareness " + (scene || action) + " → Dining " + (scene === "drink" || action === "sip" ? "sip" : scene === "food" || action === "burger" ? "bite" : "cheers"));
    }
  }

  const mode = {
    id: "dining",
    name: "Dining",
    icon: "🍽️",
    tagline: "Full-face burger bites, sipping and a virtual cheers on Pocket's main face.",
    immersive: true,
    async activate(c) {
      ctx = c;
      mounted = true;
      el = {};
      const saved = ctx.getState("dining", null);
      if (saved && typeof saved === "object") {
        state = Object.assign({ mealId: "dinner", customName: "", bites: 0, sips: 0, cheers: 0, voiceOn: true, customMeals: [], lastGuess: "" }, saved);
      } else {
        state = { mealId: "dinner", customName: "", bites: 0, sips: 0, cheers: 0, voiceOn: true, customMeals: [], lastGuess: "" };
      }
      if (!Array.isArray(state.customMeals)) state.customMeals = [];
      cameraOn = false;

      const wrap = h("div", { class: "dining-mode lm-page" });

      // Main table scene
      const plate = h("div", { class: "dining-plate", "aria-hidden": "true" }, [
        h("div", { class: "dining-steam" }, [h("span"), h("span"), h("span")]),
        h("div", { class: "dining-food-emoji", text: currentMeal().icon }),
        h("div", { class: "dining-crumbs", text: "·  ·  ·" }),
      ]);
      const glass = h("div", { class: "dining-glass", "aria-hidden": "true", style: { "--fill": "100%" } }, [
        h("div", { class: "dining-liquid" }),
        h("div", { class: "dining-straw" }),
      ]);
      const toastAnim = h("div", { class: "dining-toast-anim", "aria-hidden": "true", text: "🥂" });
      const scene = h("div", { class: "dining-scene" }, [plate, glass, toastAnim]);

      const mealLine = h("p", { class: "dining-line", "aria-live": "polite", text: "Pick a meal, then take a bite." });
      const mealName = h("span", { class: "dining-meal-name", text: "" });
      const biteCount = h("span", { class: "lm-pill", text: "0 / 6 bites" });
      const sipCount = h("span", { class: "lm-pill", text: "0 / 4 sips" });
      const cheersCount = h("span", { class: "lm-pill", text: "" });
      const bitePips = h("div", { class: "dining-pips", "aria-hidden": "true" });
      const biteBtn = h("button", { type: "button", class: "primary dining-action", text: "Take a bite", onclick: () => bite() });
      const sipBtn = h("button", { type: "button", class: "dining-action", text: "Take a sip", onclick: () => sip() });
      const cheersBtn = h("button", { type: "button", class: "dining-action", text: "Raise a glass 🥂", onclick: () => raiseGlass() });
      const finishBtn = h("button", { type: "button", class: "dining-action", text: "Finish meal", onclick: () => finishMeal() });
      const resetBtn = h("button", { type: "button", class: "dining-action", text: "Reset", onclick: () => resetMeal() });
      const voiceBtn = h("button", { type: "button", "aria-pressed": "true", text: "Say reactions: ON", onclick: () => { state.voiceOn = !state.voiceOn; save(); renderMeal(); } });
      const mealButtons = h("div", { class: "dining-meals", role: "group", "aria-label": "Choose a meal" });
      const customInput = h("input", { type: "text", placeholder: "Custom meal name", "aria-label": "Custom meal name", maxlength: "40" });
      const customAdd = h("button", { type: "button", text: "Set custom meal", onclick: addCustomMeal });

      const tableCard = h("section", { class: "dining-card dining-table-card", "aria-label": "Virtual meal" }, [
        h("div", { class: "lm-spread" }, [
          h("h3", {}, ["Meal: ", mealName]),
          h("div", { class: "lm-row" }, [biteCount, sipCount, cheersCount]),
        ]),
        h("p", { class: "lm-muted dining-face-hint", text: "Full-face props animate on Pocket above — bites shrink the burger with crumbs, sips tilt the glass and cheers clinks two glasses." }),
        mealLine,
        bitePips,
        h("div", { class: "dining-actions" }, [biteBtn, sipBtn, cheersBtn, finishBtn, resetBtn, voiceBtn]),
        h("p", { class: "lm-muted", text: "Everything here is pretend play. No food is real and nothing is ordered. Voice: “bite”, “sip”, “cheers”." }),
      ]);

      const mealPickCard = h("section", { class: "dining-card" }, [
        h("h3", { text: "Choose a meal manually" }),
        mealButtons,
        h("div", { class: "lm-row" }, [customInput, customAdd]),
        h("p", { class: "lm-muted", text: "Manual choice always works. Camera recognition is optional and only runs during an enabled camera session." }),
      ]);

      // Camera guess
      const camBtn = h("button", { type: "button", "aria-pressed": "false", text: "Use camera for a meal guess: OFF", onclick: () => toggleCamera() });
      const guessBtn = h("button", { type: "button", class: "primary", text: "Guess my meal", disabled: true, onclick: () => guessMeal() });
      const camStatus = h("p", { class: "lm-muted", "aria-live": "polite", text: "Camera off. Manual meal selection always works." });
      const guessResult = h("div", { class: "dining-guess-result", "aria-live": "polite", hidden: true });
      const camBox = h("section", { class: "dining-card dining-cam-card" }, [
        h("h3", { text: "Optional camera meal guess" }),
        h("div", { class: "lm-row" }, [camBtn, guessBtn]),
        camStatus,
        guessResult,
        h("p", { class: "lm-muted", text: "Only active while you keep the camera toggle on. One frame is sent to the configured LAN vision worker and is not saved. If vision is unavailable, choose manually." }),
      ]);

      wrap.append(tableCard, mealPickCard, camBox);
      ctx.root.appendChild(wrap);

      el = { plate, glass, toastAnim, mealName, mealLine, biteCount, sipCount, cheersCount, bitePips, finishBtn, voiceBtn, mealButtons, customInput, camBtn, guessBtn, camStatus, guessResult, camBox, biteBtn, sipBtn, cheersBtn, resetBtn };
      el.foodEmoji = plate.querySelector(".dining-food-emoji");
      el.crumbs = plate.querySelector(".dining-crumbs");

      renderMeals();
      renderMeal();
      renderCameraUi();
      cameraStatusTimer = ctx.setInterval(pollCamera, 700);
      global.addEventListener("kpc-awareness-action", onAwarenessAction);
      ctx.onCleanup(() => { try { global.removeEventListener("kpc-awareness-action", onAwarenessAction); } catch {} });
      ctx.stateReady().then(() => {
        if (!mounted) return;
        const remote = ctx.getState("dining", null);
        if (remote && typeof remote === "object" && JSON.stringify(remote) !== JSON.stringify(state)) {
          state = Object.assign({}, state, remote);
          renderMeals();
          renderMeal();
        }
      });
      ctx.react("happiness", "appreciate");
    },
    async deactivate() {
      mounted = false;
      try { global.removeEventListener("kpc-awareness-action", onAwarenessAction); } catch {}
      if (cameraOn || (ctx && ctx.cameraInUse && ctx.cameraInUse())) {
        try { ctx.setCamera(false); } catch {}
      }
      cameraOn = false;
      if (cameraStatusTimer && ctx) {
        try { ctx.clearInterval(cameraStatusTimer); } catch {}
      }
      cameraStatusTimer = null;
      ctx = null;
    },
    handleVoice(c, clean) {
      if (!ctx || !el.plate) return null;
      return handleVoice(c, clean);
    },
  };

  global.KPCModes.register(mode);
})(typeof window !== "undefined" ? window : globalThis);
