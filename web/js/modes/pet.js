/**
 * Pocket Companion 2.3 — Pet Companion Life Mode.
 *
 * Playful original cat/dog animations, gentle care interactions and an
 * explicit opt-in camera guess of "cat or dog". Pocket never claims to
 * recognize an individual animal, and pet names are user-confirmed only.
 */
(function (global) {
  "use strict";

  const ACTIONS = [
    { id: "pet", label: "Pet", cooldown: 1800 },
    { id: "play", label: "Play", cooldown: 3500 },
    { id: "treat", label: "Treat", cooldown: 2800 },
    { id: "feed", label: "Feed a meal", cooldown: 4200 },
    { id: "nap", label: "Nap", cooldown: 6000 },
  ];
  const CAT_LINES = {
    pet: ["Purrrr… that is the spot.", "Mrow! More chin scratches, please.", "Prrrp. I approve of this human."],
    play: ["Pounce! I caught the ribbon!", "Zoomies engaged!", "Again, again, again!"],
    treat: ["Crunch crunch. Best treat.", "A tiny snack! Thank you.", "Nom nom nom."],
    feed: ["Dinner time is my favorite time.", "Munch. This bowl is perfect.", "A full tummy and a happy cat."],
    nap: ["A little cat nap… zzz.", "Curled up in a warm sunbeam.", "Wake me for treats."],
  };
  const DOG_LINES = {
    pet: ["Woof! Belly rubs are the best.", "Tail wagging at maximum speed!", "You are my favorite person."],
    play: ["Fetch! Toss it again!", "Zoomies around the room!", "Best game ever!"],
    treat: ["A biscuit! Crunch crunch!", "Treat acquired. Tail wags.", "Good dog gets a snack."],
    feed: ["Dinner! I have been waiting all day.", "Munch munch. Bowl empty soon.", "Full tummy, happy pup."],
    nap: ["Time for a cozy dog nap… zzz.", "Head on paws, eyes closing.", "A short snooze, then play."],
  };

  function defaultState() {
    const now = Date.now();
    return {
      petType: "cat",
      name: "",
      nameConfirmed: false,
      stats: { affection: 62, energy: 72, fullness: 58 },
      lastUpdated: now,
      lastActions: {},
      nappingUntil: 0,
      speak: false,
      cameraUsed: false,
      lastGuess: null,
      interactions: 0,
    };
  }

  function clampStat(v) {
    return Math.max(5, Math.min(100, Math.round(v)));
  }

  function applyDecay(st, now) {
    const t = now || Date.now();
    const hours = Math.max(0, Math.min(72, (t - (st.lastUpdated || t)) / 3600000));
    if (hours < 0.01) return st;
    st.stats.affection = clampStat(st.stats.affection - hours * 2);
    st.stats.energy = clampStat(st.stats.energy - hours * 1.5);
    st.stats.fullness = clampStat(st.stats.fullness - hours * 4);
    st.lastUpdated = t;
    return st;
  }

  function moodOf(st, now) {
    const t = now || Date.now();
    if (st.nappingUntil && st.nappingUntil > t) return "sleeping";
    if (st.stats.energy <= 25) return "sleepy";
    if (st.stats.fullness <= 25) return "hungry";
    if (st.stats.affection >= 78) return "happy";
    if (st.stats.energy >= 75 && st.stats.affection >= 55) return "playful";
    return "content";
  }
  const MOOD_LABEL = { sleeping: "Sleeping", sleepy: "Sleepy", hungry: "Hungry", happy: "Very happy", playful: "Playful", content: "Content" };

  function petSvg(type) {
    if (type === "dog") {
      return (
        '<svg class="pet-svg" viewBox="0 0 260 230" role="img" aria-label="Original animated dog">' +
        '<ellipse class="pet-shadow" cx="130" cy="205" rx="72" ry="12"/>' +
        '<g class="pet-tail"><path d="M186 158 Q236 140 226 94 Q222 84 214 96 Q220 132 182 146 Z" fill="url(#dogFur)"/></g>' +
        '<ellipse class="pet-body" cx="130" cy="162" rx="62" ry="48" fill="url(#dogFur)"/>' +
        '<ellipse class="pet-belly" cx="130" cy="174" rx="34" ry="28" fill="#f3ddb8"/>' +
        '<g class="pet-head">' +
        '<path class="pet-ear-l" d="M84 100 Q52 104 56 144 Q60 166 86 148 Z" fill="#9a6a3c"/>' +
        '<path class="pet-ear-r" d="M176 100 Q208 104 204 144 Q200 166 174 148 Z" fill="#9a6a3c"/>' +
        '<circle class="pet-face" cx="130" cy="112" r="52" fill="url(#dogFur)"/>' +
        '<ellipse class="pet-snout" cx="130" cy="130" rx="27" ry="19" fill="#f3ddb8"/>' +
        '<g class="pet-eyes-open"><ellipse cx="108" cy="102" rx="8" ry="10" fill="#221a12"/><ellipse cx="152" cy="102" rx="8" ry="10" fill="#221a12"/><circle cx="110" cy="99" r="2.8" fill="#fff"/><circle cx="154" cy="99" r="2.8" fill="#fff"/></g>' +
        '<g class="pet-eyes-closed"><path d="M98 102 Q108 111 118 102" fill="none" stroke="#221a12" stroke-width="4" stroke-linecap="round"/><path d="M142 102 Q152 111 162 102" fill="none" stroke="#221a12" stroke-width="4" stroke-linecap="round"/></g>' +
        '<ellipse class="pet-nose" cx="130" cy="122" rx="8" ry="6" fill="#2a1c12"/>' +
        '<path class="pet-mouth" d="M130 128 Q121 139 111 132 M130 128 Q139 139 149 132" fill="none" stroke="#3a2618" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path class="pet-tongue" d="M124 136 Q130 152 136 136 Z" fill="#ff8fa3"/>' +
        '</g>' +
        '<g class="pet-bowl"><ellipse cx="130" cy="206" rx="34" ry="10" fill="#3e6b8f"/><path d="M98 196 Q130 214 162 196 L158 206 Q130 220 102 206 Z" fill="#5b93bd"/><circle cx="116" cy="197" r="4" fill="#c98a4b"/><circle cx="130" cy="195" r="4.5" fill="#a96832"/><circle cx="144" cy="197" r="4" fill="#c98a4b"/></g>' +
        '<g class="pet-zzz" fill="#cfe6ff" font-family="Segoe UI, sans-serif" font-weight="700"><text x="184" y="58" font-size="20">z</text><text x="200" y="40" font-size="15">z</text><text x="214" y="26" font-size="11">z</text></g>' +
        '<g class="pet-heart"><path d="M196 74 C196 64 210 64 210 74 C210 84 196 92 196 92 C196 92 182 84 182 74 C182 64 196 64 196 74 Z" fill="#ff7f9c"/></g>' +
        '<defs><linearGradient id="dogFur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9a562"/><stop offset="1" stop-color="#b07d43"/></linearGradient></defs>' +
        '</svg>'
      );
    }
    return (
      '<svg class="pet-svg" viewBox="0 0 260 230" role="img" aria-label="Original animated cat">' +
      '<ellipse class="pet-shadow" cx="130" cy="205" rx="68" ry="12"/>' +
      '<g class="pet-tail"><path d="M184 164 Q236 160 224 108 Q220 96 211 108 Q218 144 180 150 Z" fill="url(#catFur)"/></g>' +
      '<ellipse class="pet-body" cx="130" cy="162" rx="60" ry="47" fill="url(#catFur)"/>' +
      '<ellipse class="pet-belly" cx="130" cy="174" rx="33" ry="27" fill="#fff0dc"/>' +
      '<g class="pet-head">' +
      '<path class="pet-ear-l" d="M86 94 L76 46 L116 76 Z" fill="#e59b4f"/><path class="pet-ear-l-inner" d="M88 87 L83 59 L105 74 Z" fill="#ffc9b0"/>' +
      '<path class="pet-ear-r" d="M174 94 L184 46 L144 76 Z" fill="#e59b4f"/><path class="pet-ear-r-inner" d="M172 87 L177 59 L155 74 Z" fill="#ffc9b0"/>' +
      '<circle class="pet-face" cx="130" cy="112" r="52" fill="url(#catFur)"/>' +
      '<g class="pet-eyes-open"><ellipse cx="108" cy="104" rx="8" ry="11" fill="#1c2a22"/><ellipse cx="152" cy="104" rx="8" ry="11" fill="#1c2a22"/><circle cx="110" cy="101" r="2.8" fill="#fff"/><circle cx="154" cy="101" r="2.8" fill="#fff"/></g>' +
      '<g class="pet-eyes-closed"><path d="M98 104 Q108 113 118 104" fill="none" stroke="#1c2a22" stroke-width="4" stroke-linecap="round"/><path d="M142 104 Q152 113 162 104" fill="none" stroke="#1c2a22" stroke-width="4" stroke-linecap="round"/></g>' +
      '<path class="pet-nose" d="M125 121 L135 121 L130 128 Z" fill="#ff8fa3"/>' +
      '<path class="pet-mouth" d="M130 128 Q122 138 113 132 M130 128 Q138 138 147 132" fill="none" stroke="#5a3320" stroke-width="2.4" stroke-linecap="round"/>' +
      '<g class="pet-whiskers" stroke="#fff5e8" stroke-width="2" stroke-linecap="round" opacity="0.85"><path d="M82 122 L54 116 M82 130 L54 134 M178 122 L206 116 M178 130 L206 134"/></g>' +
      '</g>' +
      '<g class="pet-bowl"><ellipse cx="130" cy="206" rx="33" ry="10" fill="#4b7d6a"/><path d="M99 196 Q130 214 161 196 L157 206 Q130 220 103 206 Z" fill="#6fa98f"/><circle cx="117" cy="197" r="4" fill="#d79a58"/><circle cx="130" cy="195" r="4.5" fill="#b8773a"/><circle cx="143" cy="197" r="4" fill="#d79a58"/></g>' +
      '<g class="pet-zzz" fill="#cfe6ff" font-family="Segoe UI, sans-serif" font-weight="700"><text x="184" y="58" font-size="20">z</text><text x="200" y="40" font-size="15">z</text><text x="214" y="26" font-size="11">z</text></g>' +
      '<g class="pet-heart"><path d="M196 74 C196 64 210 64 210 74 C210 84 196 92 196 92 C196 92 182 84 182 74 C182 64 196 64 196 74 Z" fill="#ff7f9c"/></g>' +
      '<defs><linearGradient id="catFur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0ab61"/><stop offset="1" stop-color="#cf8440"/></linearGradient></defs>' +
      '</svg>'
    );
  }

  function parseSpecies(answer) {
    const a = String(answer || "").toLowerCase();
    const hasCat = /\b(cat|kitten|kittens|feline)\b/.test(a);
    const hasDog = /\b(dog|puppy|puppies|canine|pup)\b/.test(a);
    if (hasCat && !hasDog) return "cat";
    if (hasDog && !hasCat) return "dog";
    return "unsure";
  }

  async function activate(ctx) {
    await ctx.stateReady();
    const st = Object.assign(defaultState(), ctx.getState("pet", {}));
    st.stats = Object.assign({ affection: 62, energy: 72, fullness: 58 }, st.stats || {});
    st.lastActions = st.lastActions || {};
    applyDecay(st, Date.now());

    function persist() {
      ctx.setState("pet", st);
    }

    const el = ctx.el;
    ctx.root.textContent = "";
    const page = el("div", { class: "pet-page lm-page" });

    page.appendChild(el("section", { class: "pet-hero lm-hero" }, [
      el("h3", { text: "Pet Companion" }),
      el("p", { class: "lm-muted", text: "A tiny original companion who lives in Pocket. Pet, play, feed and nap together. Pocket does not recognize individual animals; a camera guess only suggests cat or dog." }),
    ]));

    // Pet type selector
    const typeRow = el("div", { class: "pet-type-row lm-row" });
    const catBtn = el("button", { type: "button", id: "petBtnCat", text: "🐱 Cat" });
    const dogBtn = el("button", { type: "button", id: "petDogBtn", text: "🐶 Dog" });
    typeRow.append(catBtn, dogBtn);

    // Pet SVG stage
    const svgHost = el("div", { id: "petSvgHost", class: "pet-svg-host" });
    const reactionBubble = el("div", { id: "petBubble", class: "pet-bubble", "aria-live": "polite" });
    const moodLine = el("div", { id: "petMoodLine", class: "pet-mood-line", "aria-live": "polite" });
    const stageCard = el("section", { class: "lm-card pet-stage-card" }, [
      typeRow,
      svgHost,
      reactionBubble,
      moodLine,
    ]);

    // Stats
    const bars = {};
    function bar(id, label) {
      const fill = el("div", { class: "pet-bar-fill", id: "petBar-" + id });
      const val = el("span", { class: "pet-bar-val", id: "petBarVal-" + id, text: "0%" });
      const row = el("div", { class: "pet-stat-row" }, [
        el("span", { class: "pet-stat-label", text: label }),
        el("div", { class: "pet-bar", role: "progressbar", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": "100" }, [fill]),
        val,
      ]);
      bars[id] = { row, fill, val };
      return row;
    }
    const statsCard = el("section", { class: "lm-card" }, [
      el("h4", { text: "How they feel" }),
      bar("affection", "Affection"),
      bar("energy", "Energy"),
      bar("fullness", "Fullness"),
      el("div", { class: "lm-muted", id: "petStatsNote", text: "Stats drift gently over time. Come back later to check in." }),
    ]);

    // Actions
    const actionBox = el("div", { class: "pet-actions" });
    const actionBtns = {};
    for (const a of ACTIONS) {
      const b = el("button", { type: "button", class: "pet-action", id: "petAct-" + a.id, text: a.label });
      actionBtns[a.id] = { def: a, btn: b };
      actionBox.appendChild(b);
    }
    const actionCard = el("section", { class: "lm-card" }, [
      el("h4", { text: "Spend a moment together" }),
      actionBox,
      el("label", { class: "pet-check" }, [el("input", { type: "checkbox", id: "petSpeakChk" }), " Speak short reactions aloud with my selected voice"]),
      el("p", { class: "lm-muted", text: "Care actions have short cooldowns so the pet can enjoy each one. Reactions respect your sound settings." }),
    ]);
    const speakChk = actionCard.querySelector("#petSpeakChk");
    speakChk.checked = !!st.speak;
    speakChk.addEventListener("change", () => {
      st.speak = !!speakChk.checked;
      persist();
    });

    // Name
    const nameIn = el("input", { type: "text", id: "petNameInput", placeholder: "Pet's name (only if you want)", maxlength: "32", value: st.nameConfirmed ? st.name : "", "aria-label": "Pet name" });
    const nameBtn = el("button", { type: "button", id: "petNameBtn", class: "primary", text: "Confirm name" });
    const clearNameBtn = el("button", { type: "button", id: "petClearNameBtn", text: "Remove name" });
    const nameOut = el("div", { id: "petNameOut", class: "lm-muted", "aria-live": "polite" });
    const nameCard = el("section", { class: "lm-card" }, [
      el("h4", { text: "Your pet's name (optional)" }),
      el("div", { class: "lm-row" }, [nameIn, nameBtn, clearNameBtn]),
      nameOut,
      el("p", { class: "lm-muted", text: "Pocket only uses the name you confirm here. It never claims to recognize your individual pet or remember their face." }),
    ]);

    // Camera guess
    const camStatus = el("div", { id: "petCamStatus", class: "pet-cam-status", "aria-live": "polite", text: "Camera is off. Manual cat/dog choice always works." });
    const camStartBtn = el("button", { type: "button", id: "petCamStartBtn", text: "Start camera session" });
    const camGuessBtn = el("button", { type: "button", id: "petCamGuessBtn", class: "primary", text: "Guess from camera", disabled: true });
    const camConfirmBox = el("div", { id: "petGuessBox", class: "pet-guess-box", "aria-live": "polite" });
    const camCard = el("section", { class: "lm-card pet-cam-card" }, [
      el("h4", { text: "Camera guess (opt-in)" }),
      el("p", { class: "lm-muted", text: "Only when you start this session and tap Guess, Pocket captures one frame from the local camera, sends it to the configured LAN vision worker, and asks only whether it looks more like a cat or a dog. The frame is not saved. This is a best guess, not individual pet identification." }),
      el("div", { class: "lm-row" }, [camStartBtn, camGuessBtn]),
      camStatus,
      camConfirmBox,
    ]);

    page.appendChild(el("div", { class: "pet-grid" }, [stageCard, el("div", { class: "lm-col" }, [statsCard, actionCard, nameCard])]));
    page.appendChild(camCard);
    ctx.root.appendChild(page);

    let cameraOn = false;
    let reactTimer = null;

    function petDisplayName() {
      if (st.nameConfirmed && st.name) return st.name;
      return st.petType === "dog" ? "Your dog" : "Your cat";
    }

    function renderPetSvg() {
      const mood = moodOf(st, Date.now());
      svgHost.innerHTML = petSvg(st.petType);
      svgHost.dataset.pet = st.petType;
      svgHost.dataset.mood = mood;
      moodLine.textContent = petDisplayName() + " feels " + MOOD_LABEL[mood].toLowerCase() + ".";
      catBtn.setAttribute("aria-pressed", st.petType === "cat" ? "true" : "false");
      dogBtn.setAttribute("aria-pressed", st.petType === "dog" ? "true" : "false");
    }

    function renderStats() {
      const s = st.stats;
      for (const key of ["affection", "energy", "fullness"]) {
        const v = clampStat(s[key]);
        bars[key].fill.style.width = v + "%";
        bars[key].fill.dataset.level = v >= 65 ? "good" : v >= 35 ? "mid" : "low";
        bars[key].val.textContent = v + "%";
        bars[key].row.querySelector(".pet-bar").setAttribute("aria-valuenow", String(v));
      }
      const mood = moodOf(st, Date.now());
      moodLine.textContent = petDisplayName() + " feels " + MOOD_LABEL[mood].toLowerCase() + ".";
      svgHost.dataset.mood = mood;
    }

    function updateActionButtons() {
      const now = Date.now();
      for (const a of ACTIONS) {
        const info = actionBtns[a.id];
        const next = (st.lastActions[a.id] || 0) + a.cooldown;
        const left = Math.max(0, Math.ceil((next - now) / 1000));
        info.btn.disabled = left > 0;
        info.btn.textContent = left > 0 ? a.label + " (" + left + "s)" : a.label;
      }
    }

    function flashReaction(cls) {
      svgHost.classList.remove("pet-react-happy", "pet-react-play", "pet-react-eat", "pet-react-sleep");
      void svgHost.offsetWidth;
      svgHost.classList.add(cls);
      clearTimeout(reactTimer);
      ctx.setTimeout(() => svgHost.classList.remove(cls), 1800);
    }

    function bubble(text) {
      reactionBubble.textContent = text;
      reactionBubble.classList.remove("show");
      void reactionBubble.offsetWidth;
      reactionBubble.classList.add("show");
    }

    function speakLine(line) {
      if (st.speak) ctx.say(line);
    }

    function pickLine(action) {
      const lines = st.petType === "dog" ? DOG_LINES[action] : CAT_LINES[action];
      return lines[Math.floor(Math.random() * lines.length)];
    }

    function doAction(actionId) {
      const def = ACTIONS.find((a) => a.id === actionId);
      if (!def) return false;
      applyDecay(st, Date.now());
      const now = Date.now();
      if (now < (st.lastActions[actionId] || 0) + def.cooldown) return false;
      if (actionId === "play" && st.stats.energy < 15) {
        bubble(petDisplayName() + " is too sleepy to play right now. Try a nap first.");
        ctx.toast("Too sleepy to play — a nap will help.");
        return false;
      }
      let cls = "pet-react-happy";
      if (actionId === "pet") {
        st.stats.affection = clampStat(st.stats.affection + 8);
        st.stats.energy = clampStat(st.stats.energy - 1);
        ctx.sound("appreciate", { event: "pet_pet" });
        ctx.react("happiness", "appreciate");
      } else if (actionId === "play") {
        st.stats.affection = clampStat(st.stats.affection + 10);
        st.stats.energy = clampStat(st.stats.energy - 12);
        st.stats.fullness = clampStat(st.stats.fullness - 4);
        ctx.sound("excited", { event: "pet_play" });
        ctx.react("excitement", "excited");
        cls = "pet-react-play";
      } else if (actionId === "treat") {
        st.stats.fullness = clampStat(st.stats.fullness + 12);
        st.stats.affection = clampStat(st.stats.affection + 5);
        st.stats.energy = clampStat(st.stats.energy + 3);
        ctx.sound("appreciate", { event: "pet_treat" });
        ctx.react("happiness", "munch");
        cls = "pet-react-eat";
      } else if (actionId === "feed") {
        st.stats.fullness = clampStat(st.stats.fullness + 22);
        st.stats.affection = clampStat(st.stats.affection + 3);
        ctx.sound("eat", { event: "pet_feed" });
        ctx.react("happiness", "munch");
        cls = "pet-react-eat";
      } else if (actionId === "nap") {
        st.stats.energy = clampStat(st.stats.energy + 25);
        st.stats.affection = clampStat(st.stats.affection + 3);
        st.nappingUntil = now + 9000;
        ctx.sound("sleepy", { event: "pet_nap" });
        ctx.react("sleep", "sleepy");
        cls = "pet-react-sleep";
        ctx.setTimeout(() => {
          renderStats();
          renderPetSvg();
          updateActionButtons();
        }, 9300);
      }
      st.lastActions[actionId] = now;
      st.interactions = (st.interactions || 0) + 1;
      st.lastUpdated = now;
      const line = pickLine(actionId);
      bubble(line);
      speakLine(line);
      flashReaction(cls);
      persist();
      renderStats();
      updateActionButtons();
      ctx.status(petDisplayName() + ": " + line);
      return true;
    }

    for (const a of ACTIONS) {
      actionBtns[a.id].btn.addEventListener("click", () => doAction(a.id));
    }

    catBtn.addEventListener("click", () => setPetType("cat"));
    dogBtn.addEventListener("click", () => setPetType("dog"));
    function setPetType(type) {
      if (type !== "cat" && type !== "dog") return;
      st.petType = type;
      st.lastActions = {};
      persist();
      renderPetSvg();
      renderStats();
      updateActionButtons();
      bubble(type === "dog" ? "Hello! A playful puppy appears." : "Hello! A curious kitten appears.");
      ctx.sound("happy", { event: "pet_switch" });
      ctx.react("happiness", "delighted_greeting");
    }

    function confirmName(rawName) {
      const name = String(rawName == null ? nameIn.value : rawName).trim().replace(/\s+/g, " ").slice(0, 32);
      if (!name) {
        nameOut.textContent = "Type a name first, or leave it blank to keep the generic name.";
        return false;
      }
      st.name = name;
      st.nameConfirmed = true;
      nameIn.value = name;
      persist();
      renderPetSvg();
      renderStats();
      nameOut.textContent = "Name confirmed by you: " + name + ". Pocket will use it, but still does not recognize an individual animal.";
      bubble("I'm " + name + "! Nice to meet you.");
      ctx.status("Pet name confirmed: " + name);
      return true;
    }
    nameBtn.addEventListener("click", () => confirmName());
    clearNameBtn.addEventListener("click", () => {
      st.name = "";
      st.nameConfirmed = false;
      nameIn.value = "";
      persist();
      renderPetSvg();
      renderStats();
      nameOut.textContent = "Name removed. Pocket will use the generic cat/dog name.";
    });

    // ---------- camera guess ----------
    function setCameraUi() {
      camStartBtn.textContent = cameraOn ? "Stop camera session" : "Start camera session";
      camStartBtn.setAttribute("aria-pressed", cameraOn ? "true" : "false");
      camGuessBtn.disabled = !cameraOn;
      camStatus.textContent = cameraOn
        ? "Camera session on — local preview only. Nothing is sent until you tap Guess from camera. Tap Stop to release the camera."
        : "Camera is off. Manual cat/dog choice always works.";
    }
    function stopCamera() {
      if (cameraOn) ctx.setCamera(false);
      cameraOn = false;
      setCameraUi();
    }
    camStartBtn.addEventListener("click", () => {
      if (cameraOn) {
        stopCamera();
        return;
      }
      st.cameraUsed = true;
      persist();
      cameraOn = true;
      ctx.setCamera(true);
      setCameraUi();
    });
    ctx.onCleanup(() => {
      if (cameraOn) {
        try { ctx.setCamera(false); } catch {}
        cameraOn = false;
      }
    });

    function captureFrame() {
      const video = ctx.getVideo();
      if (!video) return null;
      const c = document.createElement("canvas");
      const w = video.videoWidth || 320;
      const h = video.videoHeight || 240;
      const scale = Math.min(1, 480 / Math.max(w, h));
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      const g = c.getContext("2d");
      g.drawImage(video, 0, 0, c.width, c.height);
      return new Promise((resolve) => {
        try {
          c.toBlob((blob) => resolve(blob), "image/jpeg", 0.82);
        } catch {
          resolve(null);
        }
      });
    }

    async function waitForVideo() {
      const video = ctx.getVideo();
      if (!video) return false;
      for (let i = 0; i < 15; i++) {
        if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) return true;
        await new Promise((resolve) => ctx.setTimeout(resolve, 200));
      }
      return video.videoWidth > 0;
    }

    function renderGuessButtons(guess, answerText) {
      camConfirmBox.textContent = "";
      camConfirmBox.appendChild(el("div", { class: "pet-guess-result", text: answerText }));
      const other = guess === "cat" ? "dog" : guess === "dog" ? "cat" : null;
      if (other) {
        camConfirmBox.appendChild(el("div", { class: "lm-row" }, [
          el("button", { type: "button", class: "primary", text: "Yes, it's a " + guess, onclick: () => {
            setPetType(guess);
            st.lastGuess = { guess, confirmed: true, at: Date.now() };
            persist();
            camConfirmBox.textContent = "Confirmed by you: " + guess + ". This is still a species label, not individual recognition.";
          } }),
          el("button", { type: "button", text: "No, it's a " + other, onclick: () => {
            setPetType(other);
            st.lastGuess = { guess, confirmed: false, at: Date.now() };
            persist();
            camConfirmBox.textContent = "You chose " + other + " instead. Manual choice is always the source of truth.";
          } }),
        ]));
      }
      camConfirmBox.appendChild(el("p", { class: "lm-muted", text: "Pocket only guesses cat, dog or unsure from one frame. It cannot identify your individual pet. Confirm or pick manually above." }));
    }

    camGuessBtn.addEventListener("click", async () => {
      if (!cameraOn) return;
      camGuessBtn.disabled = true;
      camStatus.textContent = "Waiting for the camera preview…";
      ctx.status("Pet Companion: preparing one frame for a cat/dog guess");
      try {
        const ready = await waitForVideo();
        if (!ready) {
          camStatus.textContent = "Camera preview is not ready. Allow camera access in the browser, or pick cat/dog manually.";
          camGuessBtn.disabled = false;
          return;
        }
        const blob = await captureFrame();
        if (!blob) {
          camStatus.textContent = "Could not capture a frame. Try again or pick manually.";
          camGuessBtn.disabled = false;
          return;
        }
        camStatus.textContent = "Asking the vision worker for a cat or dog guess…";
        const fd = new FormData();
        fd.append("file", blob, "pet-frame.jpg");
        fd.append("question", "Look at the animal in this photo. Reply with only one word: cat, dog, other, or unsure. Do not name a breed or identify a specific pet.");
        fd.append("mode", "object");
        fd.append("source", "camera");
        fd.append("no_save", "true");
        fd.append("profile_id", ctx.profileId());
        const res = await ctx.api("/api/vision/analyze", { method: "POST", body: fd });
        const answer = (res && res.answer) || "";
        const species = parseSpecies(answer);
        st.lastGuess = { guess: species, confirmed: false, at: Date.now() };
        persist();
        if (species === "unsure") {
          renderGuessButtons("unsure", "Best guess from one frame: unsure. The photo may be unclear or not a cat or dog. Pick manually below.");
          camStatus.textContent = "Guess finished — no confident cat or dog answer. Manual choice still works.";
        } else {
          renderGuessButtons(species, "Best guess from one frame: " + species + ". This could be wrong — confirm below.");
          camStatus.textContent = "Guess finished: looks more like a " + species + ". Please confirm or choose manually.";
          ctx.sound("curious", { event: "pet_guess" });
          ctx.react("curiosity", "listening");
        }
      } catch (e) {
        camStatus.textContent = "Vision worker unavailable right now — manual cat or dog choice still works.";
        camConfirmBox.textContent = "";
        camConfirmBox.appendChild(el("p", { class: "lm-muted", text: "No guess was made. (" + (e && e.message ? e.message : "vision unavailable") + ")" }));
      } finally {
        camGuessBtn.disabled = !cameraOn;
      }
    });

    renderPetSvg();
    renderStats();
    updateActionButtons();
    setCameraUi();
    nameOut.textContent = st.nameConfirmed && st.name
      ? "Name confirmed by you: " + st.name + "."
      : "No confirmed name yet. Add one above if you like.";

    ctx.setInterval(() => {
      applyDecay(st, Date.now());
      persist();
      renderStats();
      updateActionButtons();
      if (svgHost.dataset.mood !== moodOf(st, Date.now())) renderPetSvg();
    }, 30000);
    ctx.setInterval(updateActionButtons, 500);
    // refresh nap state after its timeout; also ensure initial nap cleanup
    ctx.setTimeout(() => { renderStats(); renderPetSvg(); }, 250);

    ctx._pet = {
      action: doAction,
      setPetType,
      setName: confirmName,
      stopCamera,
      summary() {
        const mood = moodOf(st, Date.now());
        return petDisplayName() + " feels " + MOOD_LABEL[mood].toLowerCase() + ". Affection " + st.stats.affection + " percent, energy " + st.stats.energy + " percent, fullness " + st.stats.fullness + " percent.";
      },
    };
  }

  function handleVoice(ctx, clean, raw) {
    const api = ctx._pet;
    if (!api) return null;
    if (/^(pet|pet the cat|pet the dog|stroke|pat)$/.test(clean)) {
      const ok = api.action("pet");
      return ok ? "Pocket gives your pet a gentle pat" : "Your pet needs a moment before another pat";
    }
    if (/^(play|play with pet|play with the cat|play with the dog|fetch|toss)$/.test(clean)) {
      const ok = api.action("play");
      return ok ? "Play time!" : "Your pet is resting or cooling down";
    }
    if (/^(treat|give a treat|give treat|snack)$/.test(clean)) {
      const ok = api.action("treat");
      return ok ? "A little treat appears" : "Your pet is still enjoying the last treat";
    }
    if (/^(feed|feed the cat|feed the dog|dinner|meal)$/.test(clean)) {
      const ok = api.action("feed");
      return ok ? "Dinner is served" : "Your pet is still eating or cooling down";
    }
    if (/^(nap|sleep|take a nap|rest)$/.test(clean)) {
      const ok = api.action("nap");
      return ok ? "Your pet curls up for a nap" : "Your pet is not ready for another nap";
    }
    if (/^(switch to cat|make it a cat|choose cat|cat)$/.test(clean)) {
      api.setPetType("cat");
      return "Cat selected";
    }
    if (/^(switch to dog|make it a dog|choose dog|dog)$/.test(clean)) {
      api.setPetType("dog");
      return "Dog selected";
    }
    const nameMatch = String(raw || "").match(/^(?:name|call (?:it|them|the pet))\s+(.+)$/i);
    if (nameMatch) {
      const name = nameMatch[1].trim();
      if (api.setName(name)) return "Pet name set to " + name;
      return "Please say a name";
    }
    if (/^(stop camera|camera off|turn off camera)$/.test(clean)) {
      api.stopCamera();
      return "Camera session stopped";
    }
    if (/^(how is|status|mood|how are you|pet status)$/.test(clean)) return api.summary();
    return null;
  }

  const MODES = typeof window !== "undefined" ? window.KPCModes : null;
  if (MODES && typeof MODES.register === "function") {
    MODES.register({
      id: "pet",
      name: "Pet Companion",
      icon: "🐾",
      tagline: "A playful cat or dog with gentle care moments",
      activate,
      handleVoice,
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
