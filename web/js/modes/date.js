/**
 * Pocket Companion 2.3 — Date Night Life Mode.
 * Candlelight theme, original instrumental loops, conversation cards, a
 * two-player game, shared activity timer and a quiet setting.
 * All music and prompts are original to this project (CC0).
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.KPCModes) return;

  const MIN = 60000;

  const FALLBACK_MEALS = [
    { title: "Lemon Garlic Salmon", description: "Sheet-pan salmon with green beans and lemon. About 24 minutes.", source: "Pocket example" },
    { title: "Cozy Tomato Soup", description: "Smooth pantry tomato soup with garlic and a little cream. About 30 minutes.", source: "Pocket example" },
    { title: "Golden Rice Bowl", description: "Turmeric rice with roasted sweet potato and chickpeas. About 35 minutes.", source: "Pocket example" },
    { title: "Garden Chickpea Wrap", description: "No-cook lunch or light dinner with lemon and herby yogurt. 10 minutes.", source: "Pocket example" },
  ];

  const CARD_QUESTIONS = [
    "What is a small thing I do that makes your day better?",
    "If we could take a trip next month, where would we go first?",
    "What song always reminds you of us?",
    "What is one thing you want to try together this year?",
    "What was the first thing you noticed about me?",
    "What is your favorite ordinary evening we have shared?",
    "What is a skill you would love to learn together?",
    "What is the best meal you remember us eating?",
    "If we had a whole free Saturday, how would you spend it?",
    "What is something you are proud of that you rarely talk about?",
    "What movie or show would you happily watch again with me?",
    "What is a tiny ritual we should start at home?",
    "What makes you feel most appreciated?",
    "What is a place from your childhood you would like to show me?",
    "If you wrote a one-line motto for our week, what would it be?",
    "What is something new you learned about me recently?",
    "What is your favorite way to relax after a long day?",
    "What is a promise you would like us to keep this month?",
    "If we planted something together, what would it be and why?",
    "What is the funniest thing that has happened to us?",
    "What is one dream you want to say out loud tonight?",
    "What is your favorite smell in the kitchen?",
    "What is a compliment you have been saving for someone?",
    "When did you last feel completely at home?",
  ];

  const GAME_PROMPTS = [
    { a: "Sunrise walk", b: "Late-night drive", talk: "What would make each one special?" },
    { a: "Cook at home", b: "Try a new restaurant", talk: "What sounds cozier tonight?" },
    { a: "Beach day", b: "Mountain cabin", talk: "Plan the first afternoon of each trip." },
    { a: "Movie marathon", b: "Board game night", talk: "Which title or game would you pick?" },
    { a: "Sweet breakfast", b: "Savory breakfast", talk: "Describe your perfect plate." },
    { a: "Plan a surprise", b: "Plan it together", talk: "What is one surprise you would love?" },
    { a: "Dance in the kitchen", b: "Sing in the car", talk: "Pick the song." },
    { a: "Read quietly side by side", b: "Talk for an hour", talk: "What is one question you could ask forever?" },
  ];

  const ACTIVITIES = [
    "Cook a meal together",
    "Dessert and slow conversation",
    "Plan a tiny weekend trip",
    "Dance to one song",
    "Look at old photos",
    "Step outside and find the moon",
  ];

  // Original instrumental loops (semitone offsets from C4). No known melodies.
  const TUNES = [
    {
      id: "waltz",
      label: "Candlelight Waltz",
      tempo: 84,
      beatsPerBar: 3,
      bass: [-24, -17, -19, -22],
      melody: [0, 4, 7, 4, 2, 5, 9, 5, 4, 7, 11, 7, 2, 5, 9, 5, 0, 4, 7, 12, 11, 7, 4, 0],
      chords: [[0, 4, 7], [-5, 0, 4], [-3, 2, 5], [-7, -3, 0]],
    },
    {
      id: "embers",
      label: "Slow Embers",
      tempo: 60,
      beatsPerBar: 4,
      bass: [-24, -20, -22, -17],
      melody: [7, 4, 2, 0, 2, 4, 7, 9, 12, 9, 7, 4, 2, 0, -3, 0, 4, 7, 9, 7, 4, 2, 0, -3],
      chords: [[0, 3, 7], [-4, 0, 3], [-5, 0, 4], [-2, 2, 5]],
    },
  ];

  const NOTE = (semis) => 261.63 * Math.pow(2, semis / 12);
  function fmt(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  }

  window.KPCModes.register({
    id: "date",
    name: "Date Night",
    icon: "🕯️",
    tagline: "Candlelight, music, cards and a game for two",

    async activate(ctx) {
      const saved = {
        quiet: ctx.getState("quiet", false),
        music: ctx.getState("music", "waltz"),
        musicOn: ctx.getState("musicOn", false),
        volume: ctx.getState("volume", 0.45),
        cardIndex: ctx.getState("cardIndex", 0),
        seenCards: ctx.getState("seenCards", []),
        timerEndAt: ctx.getState("timerEndAt", null),
        timerMinutes: ctx.getState("timerMinutes", 15),
        activity: ctx.getState("activity", ACTIVITIES[1]),
        game: ctx.getState("game", null),
        meal: ctx.getState("meal", null),
        playerA: ctx.getState("playerA", "Partner A"),
        playerB: ctx.getState("playerB", "Partner B"),
      };

      let quiet = !!saved.quiet;
      let audioCtx = null;
      let musicOn = false;
      let musicStep = 0;
      let musicNextAt = 0;
      let musicSched = null;
      let selectedTune = TUNES.some((t) => t.id === saved.music) ? saved.music : "waltz";
      let volume = Math.max(0, Math.min(1, Number(saved.volume) || 0.45));
      let cardIndex = ((Number(saved.cardIndex) || 0) % CARD_QUESTIONS.length + CARD_QUESTIONS.length) % CARD_QUESTIONS.length;
      let seenCards = Array.isArray(saved.seenCards) ? saved.seenCards.filter((n) => Number.isInteger(n) && n >= 0 && n < CARD_QUESTIONS.length) : [];
      let timerEndAt = saved.timerEndAt && saved.timerEndAt > Date.now() ? saved.timerEndAt : null;
      let timerMinutes = Math.max(1, Math.min(180, Number(saved.timerMinutes) || 15));
      let activity = ACTIVITIES.includes(saved.activity) ? saved.activity : ACTIVITIES[1];
      let tickId = null;
      let timerFinished = false;
      let meal = saved.meal && typeof saved.meal === "object" ? saved.meal : null;
      let playerA = String(saved.playerA || "Partner A").slice(0, 20);
      let playerB = String(saved.playerB || "Partner B").slice(0, 20);
      let game = sanitizeGame(saved.game);

      function sanitizeGame(g) {
        if (!g || typeof g !== "object") return null;
        const idx = Number(g.index) || 0;
        return {
          active: !!g.active,
          index: Math.max(0, Math.min(GAME_PROMPTS.length, idx)),
          turn: g.turn === "b" ? "b" : "a",
          pickA: g.pickA === 0 || g.pickA === 1 ? g.pickA : null,
          pickB: g.pickB === 0 || g.pickB === 1 ? g.pickB : null,
          agreements: Math.max(0, Number(g.agreements) || 0),
          rounds: Math.max(0, Number(g.rounds) || 0),
          revealed: !!g.revealed,
          done: !!g.done,
        };
      }

      function applyQuiet() {
        document.body.classList.toggle("date-quiet", quiet);
      }
      applyQuiet();
      ctx.onCleanup(() => document.body.classList.remove("date-quiet"));

      function ensureAudio() {
        if (!audioCtx) audioCtx = ctx.createAudioContext();
        if (!audioCtx) {
          ctx.toast("Audio is not available in this browser");
          return null;
        }
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        return audioCtx;
      }
      function musicGain() {
        return volume * ctx.masterVolume() * 0.42;
      }

      function scheduleMusic() {
        if (!musicOn || !audioCtx) return;
        const tune = TUNES.find((t) => t.id === selectedTune) || TUNES[0];
        const beat = 60 / tune.tempo;
        const now = audioCtx.currentTime;
        if (musicNextAt < now) musicNextAt = now + 0.05;
        while (musicNextAt < now + 0.7) {
          const peak = Math.max(0.0001, musicGain());
          const mSemis = tune.melody[musicStep % tune.melody.length];
          const bar = Math.floor(musicStep / tune.beatsPerBar) % tune.chords.length;
          // Melody note
          {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = selectedTune === "waltz" ? "triangle" : "sine";
            osc.frequency.value = NOTE(mSemis + 12);
            gain.gain.setValueAtTime(0.0001, musicNextAt);
            gain.gain.linearRampToValueAtTime(peak * 0.55, musicNextAt + 0.05);
            gain.gain.exponentialRampToValueAtTime(0.0001, musicNextAt + beat * 1.9);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(musicNextAt);
            osc.stop(musicNextAt + beat * 2 + 0.05);
          }
          // Bass note on the bar
          if (musicStep % tune.beatsPerBar === 0) {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = "sine";
            osc.frequency.value = NOTE(tune.bass[bar % tune.bass.length]);
            const dur = beat * tune.beatsPerBar;
            gain.gain.setValueAtTime(0.0001, musicNextAt);
            gain.gain.linearRampToValueAtTime(peak * 0.45, musicNextAt + 0.12);
            gain.gain.exponentialRampToValueAtTime(0.0001, musicNextAt + dur * 1.1);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(musicNextAt);
            osc.stop(musicNextAt + dur * 1.15 + 0.05);
          }
          // Soft chord pad on the bar
          if (musicStep % tune.beatsPerBar === 0) {
            const chord = tune.chords[bar % tune.chords.length];
            chord.forEach((semi) => {
              const osc = audioCtx.createOscillator();
              const gain = audioCtx.createGain();
              osc.type = "sine";
              osc.frequency.value = NOTE(semi);
              const dur = beat * tune.beatsPerBar;
              gain.gain.setValueAtTime(0.0001, musicNextAt);
              gain.gain.linearRampToValueAtTime(peak * 0.13, musicNextAt + 0.35);
              gain.gain.exponentialRampToValueAtTime(0.0001, musicNextAt + dur);
              osc.connect(gain);
              gain.connect(audioCtx.destination);
              osc.start(musicNextAt);
              osc.stop(musicNextAt + dur + 0.05);
            });
          }
          musicNextAt += beat;
          musicStep++;
        }
      }

      function startMusic() {
        const ac = ensureAudio();
        if (!ac) return;
        if (musicGain() <= 0) {
          ctx.toast("Sound is muted or at zero volume in Settings — music will stay silent");
        }
        musicOn = true;
        musicStep = 0;
        musicNextAt = ac.currentTime + 0.1;
        ctx.setState("musicOn", true);
        ctx.setState("music", selectedTune);
        if (musicSched) clearInterval(musicSched);
        musicSched = ctx.setInterval(scheduleMusic, 200);
        scheduleMusic();
        syncMusicButtons();
        ctx.react("happiness", "appreciate");
      }
      function stopMusic() {
        musicOn = false;
        ctx.setState("musicOn", false);
        if (musicSched) {
          clearInterval(musicSched);
          musicSched = null;
        }
        syncMusicButtons();
      }
      function syncMusicButtons() {
        const b = document.getElementById("dtMusicToggle");
        if (b) b.textContent = musicOn ? "Pause music" : "Play music";
      }

      // ---- UI ----
      const page = ctx.el("div", { class: "lm-page dt-page" });

      const hero = ctx.el("section", { class: "lm-hero dt-hero" }, [
        ctx.el("div", { class: "dt-candles", "aria-hidden": "true" }, [
          ctx.el("div", { class: "dt-candle" }, [ctx.el("span", { class: "dt-flame" }), ctx.el("span", { class: "dt-wax" })]),
          ctx.el("div", { class: "dt-candle short" }, [ctx.el("span", { class: "dt-flame" }), ctx.el("span", { class: "dt-wax" })]),
          ctx.el("div", { class: "dt-candle tall" }, [ctx.el("span", { class: "dt-flame" }), ctx.el("span", { class: "dt-wax" })]),
        ]),
        ctx.el("h3", { text: "A quiet table for two" }),
        ctx.el("p", { class: "lm-muted", text: "Original music, conversation cards and a little game. Pocket stays out of the way while you are together." }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", {
            type: "button",
            id: "dtQuietBtn",
            "aria-pressed": "false",
            text: "Quiet setting: off",
            onclick: () => toggleQuiet(),
          }),
          ctx.el("button", { type: "button", id: "dtExitBtn", text: "Leave Date Night", onclick: () => ctx.exitMode() }),
        ]),
        ctx.el("p", { class: "lm-muted", id: "dtStatus", "aria-live": "polite", text: "Pick a card, start some music, or just talk." }),
      ]);
      page.appendChild(hero);

      // Music
      const musicCard = ctx.el("section", { class: "lm-card dt-card" }, [
        ctx.el("h3", { text: "Instrumental music" }),
        ctx.el("p", { class: "lm-muted", text: "Two original loops made for Date Night. Music follows your volume setting and stops when you leave." }),
        ctx.el("div", { class: "lm-chips", id: "dtTunePicker" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", { type: "button", id: "dtMusicToggle", class: "primary", text: "Play music", onclick: () => (musicOn ? stopMusic() : startMusic()) }),
          ctx.el("label", { for: "dtVolume", text: "Music volume" }),
          ctx.el("input", {
            id: "dtVolume",
            type: "range",
            min: "0",
            max: "1",
            step: "0.05",
            value: String(volume),
            class: "dt-range",
            "aria-label": "Date Night music volume",
            oninput: (ev) => {
              volume = Number(ev.target.value);
              ctx.setState("volume", volume);
              document.getElementById("dtVolumeVal").textContent = Math.round(volume * 100) + "%";
            },
          }),
          ctx.el("span", { id: "dtVolumeVal", class: "lm-muted", text: Math.round(volume * 100) + "%" }),
        ]),
      ]);
      page.appendChild(musicCard);

      // Conversation cards
      const cardBox = ctx.el("section", { class: "lm-card dt-card dt-conv" }, [
        ctx.el("h3", { text: "Conversation cards" }),
        ctx.el("p", { class: "lm-muted", id: "dtCardMeta" }),
        ctx.el("p", { class: "dt-question", id: "dtQuestion", "aria-live": "polite" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", { type: "button", class: "primary", text: "Next card", onclick: () => nextCard(1) }),
          ctx.el("button", { type: "button", text: "Shuffle", onclick: () => shuffleCard() }),
          ctx.el("button", { type: "button", text: "Read aloud", onclick: () => ctx.say(CARD_QUESTIONS[cardIndex]) }),
        ]),
      ]);
      page.appendChild(cardBox);

      // Game for two
      const gameBox = ctx.el("section", { class: "lm-card dt-card dt-game" }, [
        ctx.el("h3", { text: "This or That — a game for two" }),
        ctx.el("p", { class: "lm-muted", text: "Take turns on one device. Each of you picks privately, then compare. Every match earns a point; every difference starts a conversation." }),
        ctx.el("div", { class: "lm-row dt-players" }, [
          ctx.el("label", { for: "dtPlayerA", text: "Player 1" }),
          ctx.el("input", {
            id: "dtPlayerA",
            type: "text",
            value: playerA,
            maxlength: "20",
            "aria-label": "Player 1 name",
            onchange: (ev) => { playerA = ev.target.value.trim().slice(0, 20) || "Partner A"; ctx.setState("playerA", playerA); renderGame(); },
          }),
          ctx.el("label", { for: "dtPlayerB", text: "Player 2" }),
          ctx.el("input", {
            id: "dtPlayerB",
            type: "text",
            value: playerB,
            maxlength: "20",
            "aria-label": "Player 2 name",
            onchange: (ev) => { playerB = ev.target.value.trim().slice(0, 20) || "Partner B"; ctx.setState("playerB", playerB); renderGame(); },
          }),
        ]),
        ctx.el("div", { id: "dtGameBody", class: "dt-game-body", "aria-live": "polite" }),
      ]);
      page.appendChild(gameBox);

      // Shared timer/activity
      const timerBox = ctx.el("section", { class: "lm-card dt-card" }, [
        ctx.el("h3", { text: "Shared activity timer" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("label", { for: "dtActivity", text: "Activity" }),
          ctx.el("select", {
            id: "dtActivity",
            "aria-label": "Shared activity",
            onchange: (ev) => {
              activity = ev.target.value;
              ctx.setState("activity", activity);
            },
          }, ACTIVITIES.map((a) => ctx.el("option", { value: a, text: a }))),
          ctx.el("label", { for: "dtMinutes", text: "Minutes" }),
          ctx.el("input", { id: "dtMinutes", type: "number", min: "1", max: "180", step: "1", value: String(timerMinutes), class: "dt-num", "aria-label": "Shared timer minutes" }),
          ctx.el("button", { type: "button", id: "dtTimerStart", class: "primary", text: "Start", onclick: () => startSharedTimer(Number(document.getElementById("dtMinutes").value) || 15) }),
          ctx.el("button", { type: "button", id: "dtTimerPause", text: "Pause", onclick: () => pauseSharedTimer() }),
          ctx.el("button", { type: "button", text: "Reset", onclick: () => resetSharedTimer() }),
        ]),
        ctx.el("div", { class: "dt-countdown", id: "dtCountdown", "aria-live": "polite", text: fmt(timerMinutes * MIN) }),
        ctx.el("p", { class: "lm-muted", id: "dtTimerNote" }),
      ]);
      page.appendChild(timerBox);

      // Meal suggestions
      const mealBox = ctx.el("section", { class: "lm-card dt-card" }, [
        ctx.el("h3", { text: "Meal suggestion" }),
        ctx.el("div", { id: "dtMeal", class: "dt-meal", "aria-live": "polite" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", { type: "button", class: "primary", text: "Surprise me", onclick: () => pickMeal(true) }),
          ctx.el("button", { type: "button", text: "Open Kitchen recipes", onclick: () => ctx.switchTo("kitchen") }),
        ]),
      ]);
      page.appendChild(mealBox);

      ctx.root.appendChild(page);

      // Music UI
      function renderTunePicker() {
        const box = document.getElementById("dtTunePicker");
        box.textContent = "";
        TUNES.forEach((t) => {
          box.appendChild(
            ctx.el("button", {
              type: "button",
              class: "lm-chip" + (t.id === selectedTune ? " active" : ""),
              text: t.label,
              "aria-pressed": t.id === selectedTune ? "true" : "false",
              onclick: () => {
                selectedTune = t.id;
                ctx.setState("music", selectedTune);
                renderTunePicker();
                if (musicOn) {
                  stopMusic();
                  startMusic();
                }
              },
            })
          );
        });
      }
      renderTunePicker();

      function syncQuietButton() {
        const b = document.getElementById("dtQuietBtn");
        if (!b) return;
        b.textContent = "Quiet setting: " + (quiet ? "on" : "off");
        b.setAttribute("aria-pressed", quiet ? "true" : "false");
        const note = document.getElementById("dtTimerNote");
        if (note) note.textContent = quiet ? "Quiet setting is on: no automatic voice or chimes, and Pocket is dimmed." : "When the timer ends, Pocket gives a soft chime and a warm reaction.";
      }
      function toggleQuiet() {
        quiet = !quiet;
        ctx.setState("quiet", quiet);
        applyQuiet();
        syncQuietButton();
        if (quiet) {
          ctx.stopSpeech();
          ctx.stopSounds();
          ctx.toast("Quiet setting on — Pocket stays out of the way");
        } else {
          ctx.toast("Quiet setting off");
        }
      }

      // Cards
      function markSeen(idx) {
        if (!seenCards.includes(idx)) {
          seenCards.push(idx);
          ctx.setState("seenCards", seenCards);
        }
      }
      function renderCard() {
        const q = CARD_QUESTIONS[cardIndex];
        const qEl = document.getElementById("dtQuestion");
        if (qEl) qEl.textContent = q;
        const meta = document.getElementById("dtCardMeta");
        if (meta) meta.textContent = "Card " + (cardIndex + 1) + " of " + CARD_QUESTIONS.length + " · " + seenCards.length + " seen";
        markSeen(cardIndex);
        ctx.setState("cardIndex", cardIndex);
      }
      function nextCard(step) {
        cardIndex = (cardIndex + (step || 1) + CARD_QUESTIONS.length) % CARD_QUESTIONS.length;
        renderCard();
      }
      function shuffleCard() {
        let next = cardIndex;
        for (let i = 0; i < 12 && next === cardIndex; i++) next = Math.floor(Math.random() * CARD_QUESTIONS.length);
        cardIndex = next;
        renderCard();
        ctx.react("curiosity", "listening");
      }
      renderCard();

      // Game
      function persistGame() {
        ctx.setState("game", game);
      }
      function newGame() {
        game = { active: true, index: 0, turn: "a", pickA: null, pickB: null, agreements: 0, rounds: 0, revealed: false, done: false };
        persistGame();
        renderGame();
        ctx.react("excitement", "excited");
        ctx.sound("excited");
      }
      function pick(choice) {
        if (!game || !game.active || game.done || game.revealed) return;
        if (game.turn === "a") {
          game.pickA = choice;
          game.turn = "b";
          persistGame();
          renderGame();
          return;
        }
        if (game.turn === "b") {
          game.pickB = choice;
          game.rounds += 1;
          const same = game.pickA === game.pickB;
          if (same) game.agreements += 1;
          game.revealed = true;
          persistGame();
          renderGame();
          if (same) {
            ctx.react("happiness", "cheers");
            if (!quiet) ctx.sound("appreciate");
          } else {
            ctx.react("curiosity", "listening");
            if (!quiet) ctx.sound("chime");
          }
        }
      }
      function nextGameRound() {
        if (!game) return;
        game.index += 1;
        if (game.index >= GAME_PROMPTS.length) {
          game.done = true;
          game.active = false;
          game.revealed = false;
          persistGame();
          renderGame();
          ctx.react("happiness", "celebrate");
          if (!quiet) ctx.sound("celebrate");
          return;
        }
        game.turn = "a";
        game.pickA = null;
        game.pickB = null;
        game.revealed = false;
        persistGame();
        renderGame();
      }
      function renderGame() {
        const box = document.getElementById("dtGameBody");
        if (!box) return;
        box.textContent = "";
        if (!game || !game.active) {
          if (game && game.done) {
            box.appendChild(
              ctx.el("p", {
                class: "dt-game-summary",
                text: `${playerA} and ${playerB} matched on ${game.agreements} of ${game.rounds} questions. Keep the conversation going!`,
              })
            );
          } else {
            box.appendChild(ctx.el("p", { class: "lm-muted", text: "Press start when you are ready. Pass the device between turns." }));
          }
          box.appendChild(ctx.el("button", { type: "button", class: "primary", text: game && game.done ? "Play again" : "Start game", onclick: newGame }));
          return;
        }
        const prompt = GAME_PROMPTS[game.index];
        const turnName = game.turn === "a" ? playerA : playerB;
        box.appendChild(
          ctx.el("p", {
            class: "lm-muted",
            text: `Question ${game.index + 1} of ${GAME_PROMPTS.length} · Matches: ${game.agreements} · Pass to ${turnName}`,
          })
        );
        if (game.revealed) {
          const choiceText = (pick) => (pick === 0 ? prompt.a : prompt.b);
          const same = game.pickA === game.pickB;
          box.appendChild(
            ctx.el("p", {
              class: "dt-game-result",
              text: same
                ? `Both picked ${choiceText(game.pickA)} — match! +1`
                : `${playerA}: ${choiceText(game.pickA)} · ${playerB}: ${choiceText(game.pickB)}`,
            })
          );
          box.appendChild(ctx.el("p", { class: "lm-muted", text: "Talk about it: " + prompt.talk }));
          box.appendChild(ctx.el("button", { type: "button", class: "primary", text: "Next question", onclick: nextGameRound }));
          return;
        }
        if (game.turn === "b") {
          box.appendChild(ctx.el("p", { class: "lm-muted", text: playerA + " picked. Hand the device to " + playerB + "." }));
        }
        box.appendChild(
          ctx.el("div", { class: "lm-row dt-game-choices" }, [
            ctx.el("button", { type: "button", class: "primary", text: prompt.a, onclick: () => pick(0) }),
            ctx.el("button", { type: "button", class: "primary", text: prompt.b, onclick: () => pick(1) }),
          ])
        );
      }
      renderGame();

      // Shared timer
      const activitySel = document.getElementById("dtActivity");
      if (activitySel) activitySel.value = activity;

      function persistTimer() {
        ctx.setState("timerEndAt", timerEndAt);
        ctx.setState("timerMinutes", timerMinutes);
        ctx.setState("activity", activity);
      }
      function updateCountdown() {
        const el = document.getElementById("dtCountdown");
        if (!el) return;
        if (!timerEndAt) {
          el.textContent = fmt(timerMinutes * MIN);
          return;
        }
        const left = Math.max(0, timerEndAt - Date.now());
        if (left <= 0) {
          finishSharedTimer();
          return;
        }
        el.textContent = fmt(left);
      }
      function startSharedTimer(mins) {
        timerMinutes = Math.max(1, Math.min(180, Math.round(Number(mins) || 15)));
        timerEndAt = Date.now() + timerMinutes * MIN;
        timerFinished = false;
        persistTimer();
        updateCountdown();
        setStatus("Shared timer started for " + timerMinutes + " minutes: " + activity);
      }
      function pauseSharedTimer() {
        if (!timerEndAt) return;
        const left = Math.max(0, timerEndAt - Date.now());
        timerEndAt = null;
        timerMinutes = Math.max(1, Math.ceil(left / MIN));
        persistTimer();
        updateCountdown();
        setStatus("Shared timer paused");
      }
      function resetSharedTimer() {
        timerEndAt = null;
        timerFinished = false;
        persistTimer();
        updateCountdown();
        setStatus("Shared timer reset");
      }
      function finishSharedTimer() {
        if (timerFinished) return;
        timerFinished = true;
        timerEndAt = null;
        ctx.setState("timerEndAt", null);
        const el = document.getElementById("dtCountdown");
        if (el) el.textContent = "Time's up";
        ctx.react("happiness", "appreciate");
        if (!quiet) {
          ctx.sound("timer_done");
          ctx.say("Time is up for " + activity + ".");
        }
        ctx.toast("Activity timer done — " + activity);
        setStatus("Activity timer done");
      }
      if (timerEndAt) {
        tickId = ctx.setInterval(() => {
          updateCountdown();
          timerEndAt = timerEndAt || null;
        }, 1000);
        const sel = document.getElementById("dtActivity");
        if (sel) sel.value = activity;
        const note = document.getElementById("dtTimerNote");
        if (note) note.textContent = "Resuming: " + activity;
      }
      // Always tick so a restored timer counts down.
      if (!tickId) tickId = ctx.setInterval(updateCountdown, 1000);
      updateCountdown();

      function setStatus(text) {
        const el = document.getElementById("dtStatus");
        if (el) el.textContent = text;
        ctx.status(text);
      }
      syncQuietButton();

      // Meals
      let meals = FALLBACK_MEALS.slice();
      let mealsLoaded = false;
      function renderMeal() {
        const box = document.getElementById("dtMeal");
        if (!box) return;
        box.textContent = "";
        if (!meal) {
          box.appendChild(ctx.el("p", { class: "lm-muted", text: "Tap Surprise me for a dinner idea." }));
          return;
        }
        box.appendChild(ctx.el("strong", { text: meal.title }));
        if (meal.description) box.appendChild(ctx.el("p", { class: "lm-muted", text: meal.description }));
        if (meal.source) box.appendChild(ctx.el("p", { class: "lm-muted", text: "Source: " + meal.source }));
      }
      function pickMeal(random) {
        if (!meals.length) meals = FALLBACK_MEALS.slice();
        if (random || !meal) {
          let idx = Math.floor(Math.random() * meals.length);
          if (meals.length > 1 && meal && meals[idx].title === meal.title) idx = (idx + 1) % meals.length;
          meal = meals[idx];
          ctx.setState("meal", meal);
          ctx.react("curiosity", "appreciate");
          if (!quiet) ctx.sound("appreciate");
        }
        renderMeal();
      }
      async function loadMeals() {
        if (mealsLoaded) return;
        mealsLoaded = true;
        try {
          const r = await ctx.lifeApi("/api/life/recipes?tag=dinner");
          const rows = (r && r.recipes) || [];
          if (rows.length) {
            meals = rows.map((rec) => ({
              title: rec.title,
              description: (rec.description || "") + (rec.total_minutes ? " · " + rec.total_minutes + " min" : ""),
              source: rec.attribution || (rec.source === "original" ? "Pocket original recipe" : "Local recipe library"),
            }));
            if (meal && !meals.some((m) => m.title === meal.title)) meal = meals[0];
          }
        } catch {
          // Offline: built-in suggestions stay available.
        }
      }
      renderMeal();
      loadMeals().then(() => {
        if (!meal) pickMeal(false);
        else if (meal && meals.length) renderMeal();
      });

      ctx._dtApi = {
        startMusic,
        stopMusic,
        nextCard,
        newGame,
        toggleQuiet,
        startSharedTimer,
        pauseSharedTimer,
        resetSharedTimer,
        pickMeal,
      };
      ctx.onCleanup(() => {
        if (musicSched) clearInterval(musicSched);
        if (tickId) clearInterval(tickId);
      });
    },

    handleVoice(ctx, clean) {
      const api = ctx._dtApi;
      if (!api) return null;
      if (/^(start|play|begin)( music)?$/.test(clean)) {
        api.startMusic();
        return "Date Night music playing";
      }
      if (/^(stop|pause)( music)?$/.test(clean) && /music/.test(clean)) {
        api.stopMusic();
        return "Music paused";
      }
      if (/^(next card|next question|next prompt|new card)$/.test(clean)) {
        api.nextCard(1);
        return "Next conversation card";
      }
      if (/^(start|play|begin)( the)?( game| this or that)$/.test(clean)) {
        api.newGame();
        return "This or That started";
      }
      if (/^(start|play|begin)( the)?( shared )?(timer|activity)$/.test(clean)) {
        api.startSharedTimer(15);
        return "Shared activity timer started";
      }
      if (/^(pause|stop)( the)?( shared )?(timer|activity)$/.test(clean)) {
        api.pauseSharedTimer();
        return "Shared timer paused";
      }
      if (/^quiet (setting )?(on|off)$/.test(clean)) {
        const want = /on$/.test(clean);
        const isOn = document.getElementById("dtQuietBtn")?.getAttribute("aria-pressed") === "true";
        if (want !== isOn) api.toggleQuiet();
        return "Quiet setting " + (want ? "on" : "off");
      }
      if (/^(meal|dinner|suggest|surprise me)/.test(clean)) {
        api.pickMeal(true);
        return "New meal suggestion";
      }
      if (/^(quit|exit|leave)( date| date night)?$/.test(clean)) {
        ctx.exitMode();
        return "Left Date Night mode";
      }
      return null;
    },

    async deactivate(ctx) {
      ctx.stopSpeech();
      ctx.stopSounds();
      document.body.classList.remove("date-quiet");
      try {
        if (ctx._dtApi) ctx._dtApi.stopMusic();
      } catch {}
    },
  });
})();
