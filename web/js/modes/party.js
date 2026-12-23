/**
 * Pocket Companion 2.3 — Party Life Mode.
 * Music-reactive original animations from an explicitly enabled local audio
 * source (microphone or local file), demo beat visuals, original trivia,
 * jokes and pass-the-phone group play with scores. Audio never leaves the browser.
 */
(function (global) {
  "use strict";
  if (typeof document === "undefined" || !global.KPCModes) return;

  const TRIVIA = [
    { q: "Which planet is called the Red Planet?", options: ["Venus", "Mars", "Jupiter", "Mercury"], answer: 1 },
    { q: "What is the largest ocean on Earth?", options: ["Atlantic", "Indian", "Arctic", "Pacific"], answer: 3 },
    { q: "How many sides does a hexagon have?", options: ["5", "6", "7", "8"], answer: 1 },
    { q: "Which gas do plants take in for photosynthesis?", options: ["Oxygen", "Nitrogen", "Carbon dioxide", "Helium"], answer: 2 },
    { q: "What instrument has 88 keys?", options: ["Guitar", "Piano", "Flute", "Violin"], answer: 1 },
    { q: "Which animal is the fastest land animal?", options: ["Lion", "Horse", "Cheetah", "Ostrich"], answer: 2 },
    { q: "What is the boiling point of water at sea level in Celsius?", options: ["50°C", "80°C", "100°C", "120°C"], answer: 2 },
    { q: "Which shape has all sides equal and four right angles?", options: ["Rectangle", "Square", "Rhombus", "Trapezoid"], answer: 1 },
    { q: "Which month has 29 days in a leap year?", options: ["January", "March", "February", "April"], answer: 2 },
    { q: "What do bees make?", options: ["Silk", "Honey", "Milk", "Wax paper"], answer: 1 },
  ];
  const JOKES = [
    { setup: "Why did the robot go to the party?", punch: "It heard there would be good bytes!" },
    { setup: "What do you call a fake noodle?", punch: "An impasta!" },
    { setup: "Why did the star get invited to every party?", punch: "Because it was the life of the galaxy." },
    { setup: "How does the moon cut his hair?", punch: "Eclipse it." },
    { setup: "What did one plate say to the other plate?", punch: "Lunch is on me!" },
    { setup: "Why do bees have sticky hair?", punch: "Because they use honeycombs." },
    { setup: "What do you call a sleeping dinosaur?", punch: "A dino-snore." },
    { setup: "Why did the cookie go to the doctor?", punch: "It felt crumbly." },
    { setup: "What do you call a bear with no teeth?", punch: "A gummy bear." },
    { setup: "Why was the math book sad at the party?", punch: "It had too many problems." },
    { setup: "What do you call a fish wearing a bow tie?", punch: "So-fish-ticated." },
    { setup: "Why did the robot bring a ladder to the party?", punch: "To get to the next level!" },
  ];
  const CHALLENGES = [
    "Do your best robot dance for 5 seconds.",
    "Say three things you are grateful for.",
    "Give the player on your left a compliment.",
    "Name five animals in ten seconds.",
    "Hum a tune and let the group guess it.",
    "Make up a new dance move and teach it to the group.",
    "Tell a story in exactly three sentences.",
    "Say a tongue twister three times fast: “bright blue bubble gum”.",
    "Pretend to be a tour guide showing off this room.",
    "Name a song that always makes you smile and why.",
    "Do a dramatic movie-trailer voice for your favorite snack.",
    "Share one small win from your week.",
  ];

  let ctx = null;
  let mounted = false;
  let el = {};
  let state = {
    players: ["Player 1", "Player 2"],
    activePlayer: 0,
    scores: {},
    triviaIndex: 0,
    triviaAnswered: null,
    jokeIndex: 0,
    jokeRevealed: false,
    challengeIndex: 0,
    game: "trivia",
    cheers: 0,
  };
  let micStream = null;
  let micSource = null;
  let fileAudio = null;
  let fileUrl = null;
  let fileSource = null;
  let analyser = null;
  let audioCtx = null;
  let sourceType = "none"; // none | mic | file | demo
  let demoOn = false;
  let tick = null;
  let energy = { low: 0, mid: 0, high: 0, peak: 0 };
  let busySource = false;
  let cleanupBound = false;

  function h(tag, attrs, children) {
    return ctx.el(tag, attrs, children);
  }
  function save() {
    if (ctx) ctx.setState("party", state);
  }
  function currentPlayer() {
    const list = state.players && state.players.length ? state.players : ["Player 1"];
    const i = ((Number(state.activePlayer) || 0) % list.length + list.length) % list.length;
    state.activePlayer = i;
    return list[i];
  }
  function addScore(name, delta) {
    if (!name) return;
    state.scores = state.scores || {};
    state.scores[name] = (Number(state.scores[name]) || 0) + delta;
    save();
    renderScores();
  }

  // ---------- audio reactivity (local only) ----------
  function ensureAnalyser() {
    if (!audioCtx) audioCtx = ctx.createAudioContext();
    if (!audioCtx) return null;
    if (!analyser) {
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.7;
    }
    return analyser;
  }
  function stopSource(updateUi) {
    if (micStream) {
      try { micStream.getTracks().forEach((t) => t.stop()); } catch {}
      micStream = null;
    }
    if (micSource) {
      try { micSource.disconnect(); } catch {}
      micSource = null;
    }
    if (fileSource) {
      try { fileSource.disconnect(); } catch {}
      fileSource = null;
    }
    if (fileAudio) {
      try { fileAudio.pause(); } catch {}
      fileAudio = null;
    }
    if (fileUrl) {
      try { URL.revokeObjectURL(fileUrl); } catch {}
      fileUrl = null;
    }
    analyser = null;
    sourceType = "none";
    demoOn = false;
    energy = { low: 0, mid: 0, high: 0, peak: 0 };
    if (updateUi !== false) renderSources();
  }
  async function startMic() {
    if (busySource) return;
    busySource = true;
    try {
      stopSource();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Microphone is not available in this browser");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
      if (!mounted) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStream = ctx.trackStream(stream);
      const an = ensureAnalyser();
      if (!an) throw new Error("Web Audio is not available in this browser");
      micSource = audioCtx.createMediaStreamSource(stream);
      micSource.connect(an);
      try { if (audioCtx.state === "suspended") await audioCtx.resume(); } catch {}
      // Intentionally do not connect the analyser to speakers (no feedback).
      sourceType = "mic";
      ctx.prop("notes", { source: "party" });
      ctx.status("Party mic reactivity on — audio is analyzed locally and never recorded or uploaded");
    } catch (e) {
      stopSource();
      ctx.toast("Microphone unavailable: " + (e && e.message ? e.message : e));
    } finally {
      busySource = false;
      renderSources();
    }
  }
  async function startFile(file) {
    if (!file) return;
    if (busySource) return;
    busySource = true;
    try {
      stopSource();
      const an = ensureAnalyser();
      if (!an) throw new Error("Web Audio is not available in this browser");
      fileUrl = URL.createObjectURL(file);
      fileAudio = ctx.trackAudio(new Audio(fileUrl));
      fileAudio.loop = true;
      fileAudio.preload = "auto";
      fileSource = audioCtx.createMediaElementSource(fileAudio);
      const gain = audioCtx.createGain();
      gain.gain.value = ctx.masterVolume();
      fileSource.connect(an);
      an.connect(gain);
      gain.connect(audioCtx.destination);
      try { if (audioCtx.state === "suspended") await audioCtx.resume(); } catch {}
      await fileAudio.play();
      sourceType = "file";
      ctx.prop("notes", { source: "party" });
      ctx.status("Playing local audio file — analyzed in this browser only");
    } catch (e) {
      stopSource();
      ctx.toast("Could not play that audio file: " + (e && e.message ? e.message : e));
    } finally {
      busySource = false;
      renderSources();
    }
  }
  function startDemo() {
    stopSource(false);
    sourceType = "demo";
    demoOn = true;
    renderSources();
    ctx.prop("notes", { source: "party" });
    ctx.status("Demo beat visuals on — no microphone or file is used");
  }
  function stopAllSources() {
    stopSource();
    ctx.status("Party audio source stopped");
  }
  function readEnergy() {
    if (sourceType === "demo") {
      const t = Date.now() / 1000;
      return {
        low: 0.45 + 0.35 * Math.sin(t * 2.2),
        mid: 0.5 + 0.4 * Math.sin(t * 3.1 + 1),
        high: 0.35 + 0.35 * Math.sin(t * 4.7 + 2),
        peak: 0.8,
      };
    }
    if (!analyser || !audioCtx) return { low: 0, mid: 0, high: 0, peak: 0 };
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const n = data.length;
    const avg = (a, b) => {
      let s = 0;
      let c = 0;
      for (let i = a; i < Math.min(b, n); i++) {
        s += data[i];
        c++;
      }
      return c ? s / c / 255 : 0;
    };
    return { low: avg(1, Math.max(2, Math.floor(n * 0.18))), mid: avg(Math.floor(n * 0.18), Math.floor(n * 0.5)), high: avg(Math.floor(n * 0.5), n), peak: 1 };
  }
  function danceTick() {
    if (!mounted) return;
    const e = readEnergy();
    energy = { low: energy.low * 0.55 + e.low * 0.45, mid: energy.mid * 0.55 + e.mid * 0.45, high: energy.high * 0.55 + e.high * 0.45, peak: e.peak };
    if (el.floor) el.floor.style.setProperty("--low", energy.low.toFixed(3));
    if (el.floor) el.floor.style.setProperty("--mid", energy.mid.toFixed(3));
    if (el.floor) el.floor.style.setProperty("--high", energy.high.toFixed(3));
    if (el.dancers) {
      const items = el.dancers.querySelectorAll("[data-dance]");
      const t = Date.now() / 1000;
      items.forEach((node, i) => {
        const mode = i % 3;
        const amp = mode === 0 ? energy.low : mode === 1 ? energy.mid : energy.high;
        const bounce = amp * 24;
        const rot = (amp - 0.3) * (i % 2 ? -1 : 1) * 26 + Math.sin(t * (2 + mode) + i) * (4 + amp * 10);
        const scale = 1 + amp * 0.22;
        node.style.transform = `translateY(${(-bounce).toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      });
    }
    if (el.beatBar) el.beatBar.style.width = Math.round(Math.min(100, Math.max(0, (energy.low * 0.5 + energy.mid * 0.35 + energy.high * 0.15) * 180))) + "%";
  }

  // ---------- confetti / cheer ----------
  function cheer() {
    state.cheers = (Number(state.cheers) || 0) + 1;
    save();
    // Integrated full-face celebration: confetti, hat, streamers and popper on
    // the main face canvas (no separate preview widget).
    ctx.prop("celebrate", { source: "party" });
    ctx.toast("🎉 Cheers!");
    if (el.cheerCount) el.cheerCount.textContent = `Cheers: ${state.cheers}`;
    return "Cheers!";
  }

  function birthday() {
    ctx.prop("cake", { source: "party" });
    ctx.toast("🎂 Birthday cake on Pocket's face!");
    return "Birthday cake!";
  }

  // ---------- games ----------
  function switchGame(id) {
    state.game = id;
    save();
    for (const key of ["trivia", "jokes", "group"]) {
      if (el["tab" + key]) {
        const on = key === id;
        el["tab" + key].classList.toggle("active", on);
        el["tab" + key].setAttribute("aria-pressed", on ? "true" : "false");
      }
      if (el["panel" + key]) el["panel" + key].hidden = key !== id;
    }
  }

  function renderScores() {
    if (!el.scores) return;
    el.scores.textContent = "";
    const players = state.players || [];
    const sorted = players.slice().sort((a, b) => (Number(state.scores[b]) || 0) - (Number(state.scores[a]) || 0));
    if (!sorted.length) {
      el.scores.appendChild(h("p", { class: "lm-muted", text: "Add players to keep score." }));
      return;
    }
    let current = null;
    try { current = currentPlayer(); } catch {}
    for (const p of sorted) {
      const isTurn = p === current;
      el.scores.appendChild(
        h("div", { class: "party-score-row" + (isTurn ? " turn" : "") }, [
          h("span", { text: (isTurn ? "▶ " : "") + p }),
          h("strong", { text: String(Number(state.scores[p]) || 0) }),
          h("button", {
            type: "button",
            class: "party-mini",
            text: isTurn ? "Playing" : "Set turn",
            "aria-label": "Set turn to " + p,
            onclick: () => {
              const idx = state.players.indexOf(p);
              if (idx >= 0) {
                state.activePlayer = idx;
                save();
                renderScores();
                renderTurn();
              }
            },
          }),
        ])
      );
    }
  }
  function renderTurn() {
    if (el.turnLabel) {
      try { el.turnLabel.textContent = currentPlayer(); } catch {}
    }
  }

  function renderTrivia() {
    if (!el.triviaBox) return;
    el.triviaBox.textContent = "";
    const idx = ((Number(state.triviaIndex) || 0) % TRIVIA.length + TRIVIA.length) % TRIVIA.length;
    const item = TRIVIA[idx];
    el.triviaBox.appendChild(h("div", { class: "lm-spread" }, [
      h("span", { class: "lm-pill", text: `Question ${idx + 1} of ${TRIVIA.length}` }),
      h("span", { class: "lm-muted", text: "Turn: " + currentPlayer() }),
    ]));
    el.triviaBox.appendChild(h("h3", { class: "party-question", text: item.q }));
    const options = h("div", { class: "party-options" });
    const answered = state.triviaAnswered;
    item.options.forEach((opt, i) => {
      const isCorrect = i === item.answer;
      const chosen = answered && answered.choice === i;
      let cls = "party-option";
      if (answered) {
        if (isCorrect) cls += " correct";
        else if (chosen) cls += " wrong";
      }
      options.appendChild(
        h("button", {
          type: "button",
          class: cls,
          disabled: !!answered,
          text: (chosen ? "▶ " : "") + opt,
          "aria-label": `Answer ${opt}`,
          onclick: () => answerTrivia(i),
        })
      );
    });
    el.triviaBox.appendChild(options);
    if (answered) {
      el.triviaBox.appendChild(
        h("p", { class: answered.correct ? "party-good" : "party-bad", "aria-live": "polite", text: answered.correct ? `Correct! +1 point for ${answered.player}.` : `Not quite. The answer was “${item.options[item.answer]}”.` })
      );
    }
    el.triviaBox.appendChild(
      h("div", { class: "lm-row" }, [
        h("button", { type: "button", class: "primary", text: "Next question →", onclick: async () => nextTrivia() }),
        h("button", { type: "button", text: "Reset quiz", onclick: () => { state.triviaIndex = 0; state.triviaAnswered = null; save(); renderTrivia(); } }),
      ])
    );
  }
  async function answerTrivia(choice) {
    if (state.triviaAnswered) return;
    const idx = ((Number(state.triviaIndex) || 0) % TRIVIA.length + TRIVIA.length) % TRIVIA.length;
    const item = TRIVIA[idx];
    const player = currentPlayer();
    const correct = choice === item.answer;
    state.triviaAnswered = { choice, correct, player };
    if (correct) addScore(player, 1);
    save();
    if (correct) {
      ctx.prop("clap", { source: "party" });
      ctx.say("Correct!");
    } else {
      ctx.sound("disappointed");
      ctx.react("sadness", "disappointed");
    }
    renderTrivia();
  }
  function nextTrivia() {
    state.triviaIndex = ((Number(state.triviaIndex) || 0) + 1) % TRIVIA.length;
    state.triviaAnswered = null;
    const players = state.players || [];
    if (players.length > 1) state.activePlayer = (currentPlayerIndex() + 1) % players.length;
    save();
    renderTrivia();
    renderScores();
    renderTurn();
    return "Next trivia question";
  }
  function currentPlayerIndex() {
    const players = state.players && state.players.length ? state.players : ["Player 1"];
    return (((Number(state.activePlayer) || 0) % players.length) + players.length) % players.length;
  }

  function renderJokes() {
    if (!el.jokeBox) return;
    const idx = ((Number(state.jokeIndex) || 0) % JOKES.length + JOKES.length) % JOKES.length;
    const joke = JOKES[idx];
    el.jokeBox.textContent = "";
    el.jokeBox.appendChild(h("span", { class: "lm-pill", text: `Joke ${idx + 1} of ${JOKES.length}` }));
    el.jokeBox.appendChild(h("p", { class: "party-joke-setup", text: joke.setup }));
    if (state.jokeRevealed) {
      el.jokeBox.appendChild(h("p", { class: "party-joke-punch", text: joke.punch }));
    }
    el.jokeBox.appendChild(
      h("div", { class: "lm-row" }, [
        h("button", { type: "button", class: "primary", text: state.jokeRevealed ? "Next joke →" : "Show punchline", onclick: async () => {
          if (!state.jokeRevealed) {
            state.jokeRevealed = true;
            save();
            ctx.prop("laugh", { source: "party" });
            ctx.say(joke.punch);
          } else {
            state.jokeIndex = ((Number(state.jokeIndex) || 0) + 1) % JOKES.length;
            state.jokeRevealed = false;
            save();
          }
          renderJokes();
        } }),
        h("button", { type: "button", text: "Shuffle joke", onclick: () => { state.jokeIndex = Math.floor(Math.random() * JOKES.length); state.jokeRevealed = false; save(); renderJokes(); } }),
        h("button", { type: "button", text: "Read setup", onclick: () => ctx.say(joke.setup) }),
      ])
    );
  }

  function renderGroup() {
    if (!el.groupBox) return;
    const idx = ((Number(state.challengeIndex) || 0) % CHALLENGES.length + CHALLENGES.length) % CHALLENGES.length;
    el.groupBox.textContent = "";
    el.groupBox.appendChild(h("span", { class: "lm-pill", text: `Challenge ${idx + 1} of ${CHALLENGES.length}` }));
    el.groupBox.appendChild(h("p", { class: "party-challenge", text: CHALLENGES[idx] }));
    el.groupBox.appendChild(
      h("p", { class: "lm-muted" }, ["Turn: ", h("strong", { text: currentPlayer() })])
    );
    el.groupBox.appendChild(
      h("div", { class: "lm-row" }, [
        h("button", { type: "button", class: "primary", text: "Done ✓ (+1 point)", onclick: async () => {
          const p = currentPlayer();
          addScore(p, 1);
          ctx.prop("celebrate", { source: "party" });
          advanceGroup();
        } }),
        h("button", { type: "button", text: "Skip / next person →", onclick: () => advanceGroup() }),
        h("button", { type: "button", text: "Another challenge", onclick: () => { state.challengeIndex = (idx + 1) % CHALLENGES.length; save(); renderGroup(); } }),
      ])
    );
  }
  function advanceGroup() {
    state.challengeIndex = ((Number(state.challengeIndex) || 0) + 1) % CHALLENGES.length;
    const players = state.players && state.players.length ? state.players : ["Player 1"];
    state.activePlayer = (currentPlayerIndex() + 1) % players.length;
    save();
    renderGroup();
    renderScores();
    renderTurn();
  }

  function renderPlayers() {
    if (!el.playerChips) return;
    el.playerChips.textContent = "";
    const current = currentPlayer();
    for (const p of state.players || []) {
      el.playerChips.appendChild(
        h("span", { class: "lm-chip" + (p === current ? " active" : "") }, [
          p,
          " ",
          h("button", {
            type: "button",
            class: "party-chip-x",
            text: "×",
            "aria-label": "Remove player " + p,
            onclick: () => {
              state.players = state.players.filter((x) => x !== p);
              if (state.activePlayer >= state.players.length) state.activePlayer = 0;
              save();
              renderPlayers();
              renderScores();
              renderTurn();
            },
          }),
        ])
      );
    }
    if (!state.players.length) el.playerChips.appendChild(h("span", { class: "lm-muted", text: "No players yet — add one." }));
  }
  function addPlayer() {
    const name = (el.playerInput.value || "").trim().slice(0, 24);
    if (!name) {
      ctx.toast("Type a player name first");
      return;
    }
    if (!state.players.includes(name)) state.players.push(name);
    if (!(name in (state.scores || {}))) state.scores[name] = 0;
    el.playerInput.value = "";
    save();
    renderPlayers();
    renderScores();
    renderTurn();
  }

  function renderSources() {
    if (!el.micBtn) return;
    el.micBtn.setAttribute("aria-pressed", sourceType === "mic" ? "true" : "false");
    el.micBtn.classList.toggle("primary", sourceType === "mic");
    el.micBtn.textContent = sourceType === "mic" ? "Microphone reactivity: ON" : "Use microphone for music reactivity";
    if (el.demoBtn) {
      el.demoBtn.setAttribute("aria-pressed", sourceType === "demo" ? "true" : "false");
      el.demoBtn.classList.toggle("primary", sourceType === "demo");
    }
    if (el.stopBtn) el.stopBtn.disabled = sourceType === "none";
    if (el.sourceStatus) {
      el.sourceStatus.textContent =
        sourceType === "mic" ? "Using microphone audio for visuals. Analyzed locally; never recorded or uploaded."
          : sourceType === "file" ? "Playing your local file. Analyzed locally; never uploaded."
            : sourceType === "demo" ? "Demo beat — animations only, no audio input."
              : "No audio source. Demo beat works without a microphone; microphone and file are opt-in.";
    }
  }

  function handleVoice(c, clean) {
    if (/^(?:exit|close|leave|stop)\s+(?:(?:this|the)\s+)?(?:party\s+)?mode$/.test(clean)) {
      ctx.exitMode();
      return "Leaving Party mode";
    }
    if (/^(cheer|celebrate|party time|confetti)$/.test(clean)) return cheer();
    if (/^(birthday|birthday cake|cake)$/.test(clean)) return birthday();
    if (/^(trivia|trivia quiz|play trivia)$/.test(clean)) {
      switchGame("trivia");
      renderTrivia();
      return "Trivia ready";
    }
    if (/^(joke|tell a joke|jokes)$/.test(clean)) {
      switchGame("jokes");
      renderJokes();
      return "Joke ready";
    }
    if (/^(group|group play|challenge|most likely to)$/.test(clean)) {
      switchGame("group");
      renderGroup();
      return "Group challenge ready";
    }
    if (/^(next|next question|next prompt|next joke)$/.test(clean)) {
      if (state.game === "trivia") {
        renderTrivia();
        return nextTrivia();
      }
      if (state.game === "jokes") {
        state.jokeIndex = ((Number(state.jokeIndex) || 0) + 1) % JOKES.length;
        state.jokeRevealed = false;
        save();
        renderJokes();
        return "Next joke";
      }
      advanceGroup();
      return "Next challenge";
    }
    if (/^(start|play) (?:the )?(?:demo|party|beat|music)$/.test(clean)) {
      startDemo();
      return "Demo beat on";
    }
    if (/^(stop|pause) (?:the )?(?:music|beat|audio|sound)$/.test(clean)) {
      stopAllSources();
      return "Audio stopped";
    }
    if (/^(demo beat|demo|demo visuals)$/.test(clean)) {
      startDemo();
      return "Demo beat on";
    }
    if (/^(microphone on|use microphone|mic on)$/.test(clean)) {
      startMic();
      return "Starting microphone reactivity";
    }
    if (/^(microphone off|stop microphone|mic off)$/.test(clean)) {
      stopAllSources();
      return "Microphone stopped";
    }
    const addM = clean.match(/^add player (.+)$/);
    if (addM) {
      const name = addM[1].trim().slice(0, 24);
      if (name && !state.players.includes(name)) {
        state.players.push(name);
        state.scores[name] = state.scores[name] || 0;
        save();
        renderPlayers();
        renderScores();
      }
      return `Added ${name}`;
    }
    return null;
  }

  const mode = {
    id: "party",
    name: "Party",
    icon: "🎉",
    tagline: "Full-face music notes, confetti, cake and original party games on Pocket's main face.",
    immersive: true,
    async activate(c) {
      ctx = c;
      mounted = true;
      el = {};
      let fileInputId = "partyFileInput";
      const saved = ctx.getState("party", null);
      if (saved && typeof saved === "object") {
        state = Object.assign({
          players: ["Player 1", "Player 2"], activePlayer: 0, scores: {}, triviaIndex: 0,
          triviaAnswered: null, jokeIndex: 0, jokeRevealed: false, challengeIndex: 0, game: "trivia", cheers: 0,
        }, saved);
      } else {
        state = { players: ["Player 1", "Player 2"], activePlayer: 0, scores: {}, triviaIndex: 0, triviaAnswered: null, jokeIndex: 0, jokeRevealed: false, challengeIndex: 0, game: "trivia", cheers: 0 };
      }
      if (!Array.isArray(state.players)) state.players = ["Player 1"];
      if (!state.scores || typeof state.scores !== "object") state.scores = {};
      stopSource(false);
      demoOn = false;
      cleanupBound = true;
      ctx.onCleanup(() => {
        if (tick) { try { ctx.clearInterval(tick); } catch {} tick = null; }
        if (micStream) { try { micStream.getTracks().forEach((t) => t.stop()); } catch {} micStream = null; }
        if (fileUrl) { try { URL.revokeObjectURL(fileUrl); } catch {} fileUrl = null; }
      });

      const wrap = h("div", { class: "party-mode lm-page" });

      // Dance floor
      const dancers = h("div", { class: "party-dancers", "aria-hidden": "true" }, [
        h("span", { class: "party-dancer", "data-dance": "0", text: "🤖" }),
        h("span", { class: "party-dancer", "data-dance": "1", text: "🪩" }),
        h("span", { class: "party-dancer", "data-dance": "2", text: "🎵" }),
        h("span", { class: "party-dancer", "data-dance": "3", text: "🍕" }),
        h("span", { class: "party-dancer", "data-dance": "4", text: "🥤" }),
        h("span", { class: "party-dancer", "data-dance": "5", text: "🎈" }),
      ]);
      const confetti = h("div", { class: "party-confetti", "aria-hidden": "true" });
      const beatBar = h("div", { class: "party-beat-bar" });
      const floor = h("section", { class: "party-floor", "aria-label": "Party animations" }, [
        dancers,
        confetti,
        h("div", { class: "party-beat-meter", "aria-hidden": "true" }, [h("span", { class: "lm-muted", text: "Beat energy" }), h("div", { class: "party-beat-track" }, [beatBar])]),
      ]);
      el.floor = floor;
      el.dancers = dancers;
      el.confetti = confetti;
      el.beatBar = beatBar;

      const cheerCount = h("span", { class: "lm-pill", text: `Cheers: ${state.cheers || 0}` });
      el.cheerCount = cheerCount;
      const cheerBtn = h("button", { type: "button", class: "primary", text: "Cheer 🎉", onclick: () => cheer() });
      const cakeBtn = h("button", { type: "button", text: "Birthday cake 🎂", onclick: () => birthday() });

      // Audio source card
      const micBtn = h("button", { type: "button", "aria-pressed": "false", text: "Use microphone for music reactivity", onclick: async () => {
        if (sourceType === "mic") stopAllSources();
        else await startMic();
      } });
      fileInputId = "partyFileInput";
      const fileInput = h("input", { type: "file", accept: "audio/*", "aria-label": "Choose a local audio file", onchange: (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (f) startFile(f);
      } });
      const demoBtn = h("button", { type: "button", "aria-pressed": "false", text: "Demo beat (no audio)", onclick: () => {
        if (sourceType === "demo") stopAllSources();
        else startDemo();
      } });
      const stopBtn = h("button", { type: "button", class: "danger", text: "Stop audio source", disabled: true, onclick: () => stopAllSources() });
      const sourceStatus = h("p", { class: "lm-muted", "aria-live": "polite", text: "" });
      const audioCard = h("section", { class: "party-card" }, [
        h("h3", { text: "Music-reactive animations" }),
        h("div", { class: "lm-row" }, [micBtn, demoBtn, stopBtn]),
        h("label", { for: "partyFileInput", text: "Local audio file:" }),
        h("div", { class: "lm-row" }, [fileInput]),
        sourceStatus,
        h("p", { class: "lm-muted", text: "Privacy: audio is analyzed live in this browser only. Pocket never records, stores or uploads party audio. The microphone stays off until you turn it on." }),
      ]);
      el.micBtn = micBtn;
      el.demoBtn = demoBtn;
      el.stopBtn = stopBtn;
      el.sourceStatus = sourceStatus;
      fileInput.id = "partyFileInput";

      // Players / scoreboard
      const playerInput = h("input", { type: "text", placeholder: "Add a player name", "aria-label": "Player name", maxlength: "24" });
      const playerChips = h("div", { class: "lm-chips" });
      const scores = h("div", { class: "party-scores" });
      const turnLabel = h("strong", { text: "" });
      const playersCard = h("section", { class: "party-card" }, [
        h("h3", { text: "Players & score" }),
        h("div", { class: "lm-row" }, [playerInput, h("button", { type: "button", text: "Add player", onclick: addPlayer })]),
        playerChips,
        h("p", { class: "lm-muted" }, ["Current turn: ", turnLabel]),
        scores,
        h("div", { class: "lm-row" }, [
          h("button", { type: "button", text: "Reset scores", onclick: () => { state.scores = {}; state.triviaIndex = 0; state.triviaAnswered = null; state.challengeIndex = 0; save(); renderScores(); renderTrivia(); renderGroup(); } }),
        ]),
      ]);
      el.playerInput = playerInput;
      el.playerChips = playerChips;
      el.scores = scores;
      el.turnLabel = turnLabel;

      // Game tabs
      const tabTrivia = h("button", { type: "button", role: "tab", text: "Trivia", onclick: () => { switchGame("trivia"); renderTrivia(); } });
      const tabJokes = h("button", { type: "button", role: "tab", text: "Jokes", onclick: () => { switchGame("jokes"); renderJokes(); } });
      const tabGroup = h("button", { type: "button", role: "tab", text: "Group play", onclick: () => { switchGame("group"); renderGroup(); } });
      const triviaBox = h("div", { class: "party-game-box", role: "tabpanel", "aria-label": "Trivia" });
      const jokeBox = h("div", { class: "party-game-box", role: "tabpanel", "aria-label": "Jokes" });
      const groupBox = h("div", { class: "party-game-box", role: "tabpanel", "aria-label": "Group play" });
      const gameCard = h("section", { class: "party-card" }, [
        h("div", { class: "lm-row" }, [cheerBtn, cakeBtn, cheerCount]),
        h("p", { class: "lm-muted party-face-hint", text: "Confetti, party hat, cake candles, musical notes and laughter animate on Pocket's main face above." }),
        h("div", { class: "party-tabs", role: "tablist", "aria-label": "Party games" }, [tabTrivia, tabJokes, tabGroup]),
        triviaBox,
        jokeBox,
        groupBox,
      ]);
      el.tabtrivia = tabTrivia; // set below with proper names
      el.tabTrivia = tabTrivia;
      el.tabJokes = tabJokes;
      el.tabGroup = tabGroup;
      el.panelTrivia = triviaBox;
      el.panelJokes = jokeBox;
      el.panelGroup = groupBox;
      el.triviaBox = triviaBox;
      el.jokeBox = jokeBox;
      el.groupBox = groupBox;

      wrap.append(audioCard, gameCard, playersCard);
      ctx.root.appendChild(wrap);

      renderSources();
      renderPlayers();
      renderScores();
      renderTurn();
      renderTrivia();
      renderJokes();
      renderGroup();
      switchGame(state.game || "trivia");
      if (state.triviaAnswered) renderTrivia();
      tick = ctx.setInterval(danceTick, 60);
      ctx.stateReady().then(() => {
        if (!mounted) return;
        const remote = ctx.getState("party", null);
        if (remote && typeof remote === "object" && JSON.stringify(remote) !== JSON.stringify(state)) {
          state = Object.assign({}, state, remote);
          if (!Array.isArray(state.players)) state.players = ["Player 1", "Player 2"];
          if (!state.scores || typeof state.scores !== "object") state.scores = {};
          renderPlayers();
          renderScores();
          renderTurn();
          switchGame(state.game || "trivia");
          renderTrivia();
          renderJokes();
          renderGroup();
        }
      });
      ctx.react("excitement", "excited");
    },
    async deactivate() {
      mounted = false;
      stopSource(false);
      if (tick && ctx) {
        try { ctx.clearInterval(tick); } catch {}
        tick = null;
      }
      if (micStream) {
        try { micStream.getTracks().forEach((t) => t.stop()); } catch {}
        micStream = null;
      }
      ctx = null;
    },
    handleVoice(c, clean) {
      if (!ctx || !el.floor) return null;
      return handleVoice(c, clean);
    },
  };

  global.KPCModes.register(mode);
})(typeof window !== "undefined" ? window : globalThis);
