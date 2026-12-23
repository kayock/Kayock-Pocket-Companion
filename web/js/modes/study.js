/** Pocket Companion 2.3 — Study Buddy Life Mode.
 * Flashcards with spaced repetition, adaptive quizzes, explanations and progress.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.KPCModes) return;

  const GRADES = ["again", "hard", "good", "easy"];
  const ENCOURAGE_OK = ["Nice work!", "You remembered it.", "Sharp thinking.", "That is sticking.", "Great recall."];
  const ENCOURAGE_TRY = ["Close — you will get it next time.", "Good try. Look at the hint.", "One more pass and it will click."];
  let runtime = null;

  function uid() {
    return "sc-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }
  function fallbackSrs(card, grade, now) {
    const c = { ease: 2.5, interval: 0, reps: 0, lapses: 0, ...(card || {}) };
    const g = GRADES.includes(grade) ? grade : "good";
    let due;
    if (g === "again") {
      c.ease = Math.max(1.3, c.ease - 0.2);
      c.interval = 0;
      c.lapses += 1;
      due = now + 10 * 60 * 1000;
    } else if (g === "hard") {
      c.ease = Math.max(1.3, c.ease - 0.05);
      c.interval = Math.max(1, c.interval * 1.2);
      due = now + c.interval * 86400000;
    } else if (g === "good") {
      c.interval = c.reps === 0 ? 1 : c.reps === 1 ? 6 : Math.max(1, c.interval * c.ease);
      due = now + c.interval * 86400000;
    } else {
      c.ease = Math.min(3.5, c.ease + 0.15);
      c.interval = Math.max(2, (c.interval || 1) * c.ease * 1.3);
      due = now + c.interval * 86400000;
    }
    c.reps += 1;
    c.dueAt = due;
    c.lastGrade = g;
    return { ...c, ease: Math.round(c.ease * 1000) / 1000, interval: Math.round(c.interval * 1000) / 1000 };
  }
  function srs(card, grade, now) {
    const lt = window.KPCLifeTools;
    if (lt && typeof lt.srsUpdate === "function" && GRADES.every((g) => lt.grades ? lt.grades.includes(g) : true)) {
      return lt.srsUpdate(card, grade, now);
    }
    return fallbackSrs(card, grade, now);
  }
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }
  function yesterdayKey() {
    const d = new Date(Date.now() - 86400000);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }
  function normCard(c, deckDefault) {
    return {
      id: c.id || uid(),
      deck: String(c.deck || deckDefault || "default").trim() || "default",
      front: String(c.front || "").trim(),
      back: String(c.back || "").trim(),
      subject: String(c.subject || "").trim(),
      ease: Number(c.ease) || 2.5,
      interval: Number(c.interval) || 0,
      reps: Number(c.reps) || 0,
      lapses: Number(c.lapses) || 0,
      dueAt: Number(c.dueAt) || Date.now(),
      lastGrade: c.lastGrade || "",
      seen: Number(c.seen) || 0,
      correct: Number(c.correct) || 0,
      wrong: Number(c.wrong) || 0,
    };
  }
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const src = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"') {
          if (src[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { row.push(field); field = ""; }
      else if (ch === "\n") {
        row.push(field); field = "";
        if (row.some((x) => x.trim() !== "")) rows.push(row);
        row = [];
      } else field += ch;
    }
    row.push(field);
    if (row.some((x) => x.trim() !== "")) rows.push(row);
    if (rows.length && /^(front|question|term)$/i.test(rows[0][0] || "") && /^(back|answer|definition)$/i.test(rows[0][1] || "")) rows.shift();
    return rows.filter((r) => (r[0] || "").trim() && (r[1] || "").trim()).map((r) => ({
      front: r[0].trim(), back: r[1].trim(), deck: (r[2] || "").trim(),
    }));
  }
  function parseImport(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      const data = JSON.parse(trimmed);
      const list = Array.isArray(data) ? data : data.cards || [];
      const deck = !Array.isArray(data) ? data.deck || "" : "";
      return list.map((c) => ({ front: c.front || c.question || "", back: c.back || c.answer || "", deck: c.deck || deck || "" }))
        .filter((c) => String(c.front).trim() && String(c.back).trim());
    }
    return parseCsv(trimmed);
  }
  function mastery(card) {
    let score = Math.min(60, (card.reps || 0) * 14) + Math.min(25, (card.interval || 0) * 6) + Math.max(0, Math.min(15, ((card.ease || 2.5) - 1.3) * 12));
    if (card.lapses) score -= Math.min(20, card.lapses * 5);
    if (card.wrong && !card.correct) score -= 10;
    return Math.max(0, Math.min(100, Math.round(score)));
  }
  function csvEscape(v) {
    const s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  window.KPCModes.register({
    id: "study",
    name: "Study Buddy",
    icon: "📚",
    tagline: "Flashcards, spaced repetition, adaptive quizzes and progress.",
    async activate(ctx) {
      const el = ctx.el;
      const st = {
        cards: (ctx.getState("cards", []) || []).map((c) => normCard(c)),
        stats: Object.assign({ reviews: 0, correct: 0, quizTotal: 0, quizCorrect: 0, streak: 0, lastDay: "" }, ctx.getState("stats", {}) || {}),
        recent: ctx.getState("recent", []) || [],
        difficulty: Math.max(1, Math.min(3, Number(ctx.getState("difficulty", 2)) || 2)),
        voiceEncourage: !!ctx.getState("voiceEncourage", false),
        deckFilter: ctx.getState("deckFilter", ""),
      };
      if (!Array.isArray(st.recent)) st.recent = [];
      const rt = {
        st,
        reviewCard: null,
        reviewRevealed: false,
        quiz: null,
        quizDeck: "",
        hint: "",
        breakdown: "",
        editingId: null,
      };
      runtime = rt;

      const saveCards = () => ctx.setState("cards", st.cards);
      const saveStats = () => ctx.setState("stats", st.stats);
      const saveRecent = () => ctx.setState("recent", st.recent.slice(-12));

      const page = el("div", { class: "lm-page study-page" });
      ctx.root.appendChild(page);

      // ---- Hero / stats ----
      const heroStats = el("div", { class: "lm-chips study-stats", "aria-live": "polite" });
      const voiceToggle = el("button", { type: "button", "aria-pressed": st.voiceEncourage ? "true" : "false", text: "Encourage with voice" });
      voiceToggle.addEventListener("click", () => {
        st.voiceEncourage = !st.voiceEncourage;
        ctx.setState("voiceEncourage", st.voiceEncourage);
        voiceToggle.setAttribute("aria-pressed", st.voiceEncourage ? "true" : "false");
        voiceToggle.textContent = st.voiceEncourage ? "Voice encouragement on" : "Encourage with voice";
      });
      voiceToggle.setAttribute("aria-pressed", st.voiceEncourage ? "true" : "false");
      voiceToggle.textContent = st.voiceEncourage ? "Voice encouragement on" : "Encourage with voice";
      page.appendChild(el("section", { class: "lm-hero study-hero" }, [
        el("h3", { text: "Study Buddy" }),
        el("p", { class: "lm-muted", text: "Spaced repetition, adaptive quizzes and short explanations. Works offline with cards saved on this device and syncs to your Pocket server." }),
        heroStats,
        el("div", { class: "lm-row" }, [voiceToggle, el("button", { type: "button", text: "Import existing Pocket cards", onclick: importExisting }), el("button", { type: "button", text: "Ask Pocket to explain a topic", onclick: askTopic }) ]),
      ]));

      function updateHero() {
        const now = Date.now();
        const due = st.cards.filter((c) => (c.dueAt || 0) <= now).length;
        const total = st.cards.length;
        const acc = st.stats.reviews ? Math.round((st.stats.correct / st.stats.reviews) * 100) : 0;
        const qacc = st.stats.quizTotal ? Math.round((st.stats.quizCorrect / st.stats.quizTotal) * 100) : 0;
        heroStats.textContent = "";
        [
          ["Due now", String(due), due ? "ok" : ""],
          ["Cards", String(total), ""],
          ["Review accuracy", acc + "%", st.stats.reviews ? "ok" : ""],
          ["Quiz accuracy", qacc + "%", st.stats.quizTotal ? "ok" : ""],
          ["Streak", (st.stats.streak || 0) + (st.stats.streak === 1 ? " day" : " days"), st.stats.streak ? "ok" : ""],
          ["Difficulty", "Level " + st.difficulty, ""],
        ].forEach(([label, val, cls]) => {
          heroStats.appendChild(el("span", { class: "lm-pill " + cls, text: label + ": " + val }));
        });
      }

      // ---- Deck filter helper ----
      function decks() {
        return Array.from(new Set(st.cards.map((c) => c.deck || "default"))).sort();
      }
      function filteredCards(deck) {
        const d = deck === undefined ? st.deckFilter : deck;
        return d ? st.cards.filter((c) => c.deck === d) : st.cards;
      }
      function refreshAll() {
        updateHero();
        renderReview();
        renderManage();
        renderProgress();
      }

      const grid = el("div", { class: "lm-grid study-grid" });
      page.appendChild(grid);

      // ---- Review card ----
      const deckSel = el("select", { "aria-label": "Deck filter" });
      const reviewBox = el("div", { class: "study-review", "aria-live": "polite" });
      const reviewCard = el("section", { class: "lm-card study-card" }, [
        el("h3", { text: "Spaced repetition review" }),
        el("div", { class: "lm-row" }, [el("label", { for: "studyDeck", text: "Deck" }), deckSel]),
        reviewBox,
      ]);
      grid.appendChild(reviewCard);

      function renderDeckSelects() {
        const list = decks();
        [deckSel].forEach((sel) => {
          const cur = st.deckFilter || "";
          sel.textContent = "";
          sel.appendChild(el("option", { value: "", text: "All decks" }));
          for (const d of list) sel.appendChild(el("option", { value: d, text: d }));
          sel.value = list.includes(cur) ? cur : "";
        });
      }
      deckSel.addEventListener("change", () => {
        st.deckFilter = deckSel.value;
        ctx.setState("deckFilter", st.deckFilter);
        rt.reviewCard = null;
        rt.reviewRevealed = false;
        renderReview();
      });

      function nextDueCard() {
        const now = Date.now();
        const queue = filteredCards().filter((c) => (c.dueAt || 0) <= now).sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
        rt.reviewCard = queue[0] || null;
        rt.reviewRevealed = false;
        rt.hint = "";
        rt.breakdown = "";
        renderReview();
      }
      function buildHint(card) {
        const front = String(card.front || "").trim();
        const back = String(card.back || "").trim();
        const first = back.slice(0, Math.max(1, Math.ceil(back.length * 0.25)));
        return `Hint: the answer starts “${first}…” and has ${back.split(/\s+/).filter(Boolean).length} word(s). Try saying “${front}” in your own words first.`;
      }
      function buildBreakdown(card) {
        const back = String(card.back || "").trim();
        const words = back.split(/\s+/).filter(Boolean);
        const chunks = [];
        for (let i = 0; i < words.length; i += 3) chunks.push(words.slice(i, i + 3).join(" "));
        return "Break it down: " + chunks.map((c, i) => `(${i + 1}) ${c}`).join(" · ");
      }
      function explainWithPocket(card) {
        ctx.runChat(`Help me study this flashcard. Front: "${card.front}". Correct answer: "${card.back}". Explain it simply in three short steps, then ask me one quick check question.`);
      }
      function encourage(ok) {
        const line = ok ? ENCOURAGE_OK[Math.floor(Math.random() * ENCOURAGE_OK.length)] : ENCOURAGE_TRY[Math.floor(Math.random() * ENCOURAGE_TRY.length)];
        if (st.voiceEncourage) ctx.say(line);
        return line;
      }
      function gradeCard(grade) {
        const card = rt.reviewCard;
        if (!card) return;
        const now = Date.now();
        const updated = Object.assign(normCard(card), srs(card, grade, now), {
          id: card.id, deck: card.deck, front: card.front, back: card.back, subject: card.subject,
          seen: (card.seen || 0) + 1,
          correct: (card.correct || 0) + (grade === "again" ? 0 : 1),
          wrong: (card.wrong || 0) + (grade === "again" ? 1 : 0),
        });
        st.cards = st.cards.map((c) => (c.id === card.id ? updated : c));
        saveCards();
        const ok = grade === "again" ? false : true;
        st.stats.reviews += 1;
        if (ok) st.stats.correct += 1;
        const day = todayKey();
        if (st.stats.lastDay !== day) {
          const yesterday = yesterdayKey();
          st.stats.streak = st.stats.lastDay === yesterday ? (st.stats.streak || 0) + 1 : 1;
          st.stats.lastDay = day;
        }
        saveStats();
        if (ok) {
          ctx.react(grade === "easy" ? "excitement" : "happiness", grade === "easy" ? "excited" : "appreciate");
          ctx.sound(grade === "easy" ? "excited" : "happy", { event: "study_correct" });
        } else {
          ctx.react("thinking", "thinking");
          ctx.sound("curious", { event: "study_again" });
        }
        ctx.toast(encourage(ok));
        updateHero();
        renderProgress();
        nextDueCard();
      }
      function renderReview() {
        reviewBox.textContent = "";
        if (!st.cards.length) {
          reviewBox.appendChild(el("p", { class: "lm-muted", text: "No cards yet. Add cards or import existing Pocket flashcards below." }));
          return;
        }
        if (!rt.reviewCard) {
          const now = Date.now();
          const due = filteredCards().filter((c) => (c.dueAt || 0) <= now).length;
          if (due > 0) {
            reviewBox.appendChild(el("button", { type: "button", class: "primary", text: `Start review (${due} due)`, onclick: nextDueCard }));
          } else {
            reviewBox.appendChild(el("p", { class: "lm-muted", text: "All caught up for now. Next due: " + nextDueText() + "." }));
            reviewBox.appendChild(el("button", { type: "button", text: "Practice next card anyway", onclick: () => {
              const list = filteredCards().slice().sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
              rt.reviewCard = list[0] || null;
              rt.reviewRevealed = false;
              renderReview();
            } }));
          }
          return;
        }
        const c = rt.reviewCard;
        reviewBox.appendChild(el("div", { class: "lm-row study-cardmeta" }, [
          el("span", { class: "lm-pill", text: c.deck || "default" }),
          el("span", { class: "lm-pill", text: "reps " + (c.reps || 0) }),
          el("span", { class: "lm-pill", text: "mastery " + mastery(c) + "%" }),
        ]));
        reviewBox.appendChild(el("div", { class: "study-front", text: c.front }));
        if (!rt.reviewRevealed) {
          reviewBox.appendChild(el("div", { class: "lm-row" }, [
            el("button", { type: "button", class: "primary", text: "Show answer", onclick: () => { rt.reviewRevealed = true; renderReview(); } }),
            el("button", { type: "button", text: "Skip", onclick: () => {
              const idx = filteredCards().findIndex((x) => x.id === c.id);
              const others = filteredCards();
              rt.reviewCard = others[(idx + 1) % others.length] || null;
              rt.reviewRevealed = false;
              renderReview();
            } }),
          ]));
        } else {
          reviewBox.appendChild(el("div", { class: "study-back", text: c.back }));
          if (rt.hint) reviewBox.appendChild(el("p", { class: "lm-muted", text: rt.hint }));
          if (rt.breakdown) reviewBox.appendChild(el("p", { class: "lm-muted", text: rt.breakdown }));
          reviewBox.appendChild(el("div", { class: "lm-row study-hints" }, [
            el("button", { type: "button", text: "Hint", onclick: () => { rt.hint = buildHint(c); renderReview(); } }),
            el("button", { type: "button", text: "Break it down", onclick: () => { rt.breakdown = buildBreakdown(c); renderReview(); } }),
            el("button", { type: "button", text: "Explain with Pocket", onclick: () => explainWithPocket(c) }),
          ]));
          reviewBox.appendChild(el("div", { class: "lm-row study-grades" }, GRADES.map((g) =>
            el("button", {
              type: "button",
              class: g === "good" ? "primary" : g === "again" ? "danger" : "",
              text: g.charAt(0).toUpperCase() + g.slice(1),
              "data-grade": g,
              onclick: () => gradeCard(g),
            })
          )));
          reviewBox.appendChild(el("p", { class: "lm-muted", text: "Again = 10 min · Hard = short step · Good = normal step · Easy = longer step" }));
        }
      }
      function nextDueText() {
        const future = st.cards.map((c) => c.dueAt || 0).filter((t) => t > Date.now()).sort((a, b) => a - b)[0];
        if (!future) return "no upcoming reviews";
        return new Date(future).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
      }

      // ---- Quiz card ----
      const quizBox = el("div", { class: "study-quiz", "aria-live": "polite" });
      const quizDeckSel = el("select", { "aria-label": "Quiz deck" });
      const quizCard = el("section", { class: "lm-card study-card" }, [
        el("h3", { text: "Adaptive quiz" }),
        el("div", { class: "lm-row" }, [el("label", { for: "studyQuizDeck", text: "Deck" }), quizDeckSel, el("button", { type: "button", class: "primary", text: "Start quiz", onclick: startQuiz })]),
        quizBox,
      ]);
      grid.appendChild(quizCard);

      function renderQuizDecks() {
        const list = decks();
        const cur = rt.quizDeck || "";
        quizDeckSel.textContent = "";
        quizDeckSel.appendChild(el("option", { value: "", text: "All decks" }));
        for (const d of list) quizDeckSel.appendChild(el("option", { value: d, text: d }));
        quizDeckSel.value = list.includes(cur) ? cur : "";
      }
      function optionCount() {
        return st.difficulty >= 3 ? 4 : st.difficulty === 2 ? 3 : 2;
      }
      function buildQuizCard() {
        const pool = st.cards.filter((c) => (!rt.quizDeck || c.deck === rt.quizDeck));
        if (!pool.length) return null;
        const card = pool[Math.floor(Math.random() * pool.length)];
        const backs = Array.from(new Set(pool.filter((c) => c.back !== card.back).map((c) => c.back)));
        const shuffled = backs.sort(() => Math.random() - 0.5);
        const n = Math.min(optionCount(), 1 + shuffled.length);
        const options = [card.back, ...shuffled.slice(0, n - 1)].sort(() => Math.random() - 0.5);
        return { card, options, answered: false, picked: "" };
      }
      function startQuiz() {
        rt.quizDeck = quizDeckSel.value || "";
        rt.quiz = buildQuizCard();
        renderQuiz();
      }
      function adjustDifficulty(ok) {
        st.recent.push(ok ? 1 : 0);
        st.recent = st.recent.slice(-6);
        saveRecent();
        const acc = st.recent.reduce((a, b) => a + b, 0) / st.recent.length;
        if (st.recent.length >= 3) {
          if (acc >= 0.8 && st.difficulty < 3) st.difficulty += 1;
          else if (acc <= 0.4 && st.difficulty > 1) st.difficulty -= 1;
        }
        ctx.setState("difficulty", st.difficulty);
        updateHero();
      }
      function answerQuiz(opt) {
        const q = rt.quiz;
        if (!q || q.answered) return;
        q.answered = true;
        q.picked = opt;
        const ok = opt === q.card.back;
        st.stats.quizTotal += 1;
        if (ok) st.stats.quizCorrect += 1;
        saveStats();
        adjustDifficulty(ok);
        if (ok) {
          ctx.react("happiness", "appreciate");
          ctx.sound("success", { event: "study_quiz_correct" });
        } else {
          ctx.react("curiosity", "thinking");
          ctx.sound("thinking", { event: "study_quiz_wrong" });
        }
        ctx.toast(encourage(ok) + (ok ? "" : " Correct answer: " + q.card.back));
        if (st.voiceEncourage) ctx.say(ok ? "Correct!" : "Not quite. The answer is " + q.card.back);
        renderQuiz();
        renderProgress();
      }
      function renderQuiz() {
        quizBox.textContent = "";
        const q = rt.quiz;
        if (!q) {
          quizBox.appendChild(el("p", { class: "lm-muted", text: st.cards.length < 2 ? "Add at least two cards to build a multiple-choice quiz." : "Multiple choice built from your cards. Difficulty adapts to your recent answers." }));
          return;
        }
        quizBox.appendChild(el("div", { class: "lm-row" }, [el("span", { class: "lm-pill", text: "Difficulty " + st.difficulty }), el("span", { class: "lm-pill", text: (st.recent.length ? Math.round((st.recent.reduce((a, b) => a + b, 0) / st.recent.length) * 100) : 0) + "% recent" })]));
        quizBox.appendChild(el("div", { class: "study-front", text: q.card.front }));
        const opts = el("div", { class: "study-options", role: "group", "aria-label": "Quiz answers" });
        q.options.forEach((opt, idx) => {
          const isCorrect = opt === q.card.back;
          const isPicked = q.answered && q.picked === opt;
          let cls = "study-option";
          if (q.answered && isCorrect) cls += " correct";
          if (isPicked && !isCorrect) cls += " wrong";
          const b = el("button", { type: "button", class: cls, text: opt, disabled: q.answered ? true : null });
          b.addEventListener("click", () => answerQuiz(opt));
          opts.appendChild(b);
        });
        quizBox.appendChild(opts);
        if (q.answered) {
          quizBox.appendChild(el("div", { class: "lm-row" }, [
            el("button", { type: "button", class: "primary", text: "Next question", onclick: () => { rt.quiz = buildQuizCard(); renderQuiz(); } }),
            el("button", { type: "button", text: "Explain with Pocket", onclick: () => explainWithPocket(q.card) }),
          ]));
          if (q.picked !== q.card.back) {
            quizBox.appendChild(el("p", { class: "lm-muted", text: "Correct answer: " + q.card.back }));
          }
        }
      }

      // ---- Manage cards ----
      const mDeck = el("input", { type: "text", placeholder: "Deck (e.g. Biology)", "aria-label": "New card deck", class: "study-deckinput" });
      const mFront = el("input", { type: "text", placeholder: "Front / question", "aria-label": "New card front", class: "study-grow" });
      const mBack = el("input", { type: "text", placeholder: "Back / answer", "aria-label": "New card back", class: "study-grow" });
      const mAdd = el("button", { type: "button", class: "primary", text: "Add card" });
      const mList = el("ul", { class: "lm-list study-cardlist" });
      const mCount = el("span", { class: "lm-pill", text: "0 cards" });
      const manageCard = el("section", { class: "lm-card study-card" }, [
        el("div", { class: "lm-spread" }, [el("h3", { text: "My cards" }), mCount]),
        el("div", { class: "lm-row" }, [mDeck, mFront, mBack, mAdd]),
        mList,
      ]);
      grid.appendChild(manageCard);

      function addCard(front, back, deck) {
        const f = String(front || "").trim();
        const b = String(back || "").trim();
        if (!f || !b) return false;
        const d = String(deck || "default").trim() || "default";
        st.cards.unshift(normCard({ front: f, back: b, deck: d, dueAt: Date.now() }));
        saveCards();
        refreshAll();
        renderDeckSelects();
        renderQuizDecks();
        return true;
      }
      function mergeCards(list, defaultDeck, sourceLabel) {
        const seen = new Set(st.cards.map((c) => (c.front + "|" + c.back).toLowerCase()));
        let added = 0;
        for (const raw of list) {
          const f = String(raw.front || "").trim();
          const b = String(raw.back || "").trim();
          if (!f || !b) continue;
          const key = (f + "|" + b).toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          st.cards.push(normCard({ front: f, back: b, deck: String(raw.deck || defaultDeck || "default").trim() || "default", dueAt: Date.now() }));
          added += 1;
        }
        saveCards();
        refreshAll();
        renderDeckSelects();
        renderQuizDecks();
        ctx.toast(added ? `Imported ${added} card(s) from ${sourceLabel}` : `No new cards found in ${sourceLabel}`);
        return added;
      }
      mAdd.addEventListener("click", () => {
        if (addCard(mFront.value, mBack.value, mDeck.value)) {
          mFront.value = "";
          mBack.value = "";
          mFront.focus();
        } else ctx.toast("Enter both a front and a back");
      });
      mBack.addEventListener("keydown", (ev) => { if (ev.key === "Enter") mAdd.click(); });

      function renderManage() {
        mCount.textContent = st.cards.length + (st.cards.length === 1 ? " card" : " cards");
        mList.textContent = "";
        if (!st.cards.length) {
          mList.appendChild(el("li", { class: "lm-list-item lm-muted", text: "No cards yet. Add one above or import a deck." }));
          return;
        }
        const list = filteredCards();
        if (!list.length) {
          mList.appendChild(el("li", { class: "lm-list-item lm-muted", text: "No cards in this deck." }));
          return;
        }
        list.slice(0, 200).forEach((c) => {
          const editing = rt.editingId === c.id;
          const row = el("li", { class: "lm-list-item study-item" });
          if (editing) {
            const fIn = el("input", { type: "text", value: c.front, "aria-label": "Edit front", class: "study-grow" });
            const bIn = el("input", { type: "text", value: c.back, "aria-label": "Edit back", class: "study-grow" });
            const dIn = el("input", { type: "text", value: c.deck, "aria-label": "Edit deck", class: "study-deckinput" });
            row.appendChild(el("div", { class: "lm-col" }, [
              dIn, fIn, bIn,
              el("div", { class: "lm-row" }, [
                el("button", { type: "button", class: "primary", text: "Save", onclick: () => {
                  const f = fIn.value.trim(), b = bIn.value.trim();
                  if (!f || !b) { ctx.toast("Front and back are required"); return; }
                  c.front = f; c.back = b; c.deck = dIn.value.trim() || "default";
                  saveCards();
                  rt.editingId = null;
                  refreshAll();
                  renderDeckSelects();
                  renderQuizDecks();
                } }),
                el("button", { type: "button", text: "Cancel", onclick: () => { rt.editingId = null; renderManage(); } }),
              ]),
            ]));
          } else {
            row.appendChild(el("div", { class: "study-itemtext" }, [
              el("div", { class: "study-itemfront", text: c.front }),
              el("div", { class: "lm-muted", text: c.back }),
              el("div", { class: "lm-muted", text: `${c.deck || "default"} · mastery ${mastery(c)}% · reps ${c.reps || 0}` }),
            ]));
            row.appendChild(el("div", { class: "lm-row" }, [
              el("button", { type: "button", text: "Edit", "aria-label": "Edit card " + c.front, onclick: () => { rt.editingId = c.id; renderManage(); } }),
              el("button", { type: "button", class: "danger", text: "Delete", "aria-label": "Delete card " + c.front, onclick: () => {
                st.cards = st.cards.filter((x) => x.id !== c.id);
                saveCards();
                refreshAll();
                renderDeckSelects();
                renderQuizDecks();
              } }),
            ]));
          }
          mList.appendChild(row);
        });
      }

      // ---- Import / export ----
      const ioArea = el("textarea", { rows: "4", placeholder: "CSV: front,back,deck — or JSON: {\"deck\":\"Spanish\",\"cards\":[{\"front\":\"hola\",\"back\":\"hello\"}]}", "aria-label": "Import deck text", class: "study-io" });
      const ioDeck = el("input", { type: "text", placeholder: "Default deck for CSV", "aria-label": "Default import deck", class: "study-deckinput" });
      const fileIn = el("input", { type: "file", accept: ".csv,.json,text/csv,application/json", "aria-label": "Import deck file" });
      const ioNote = el("span", { class: "lm-muted", "aria-live": "polite" });
      const importBtn = el("button", { type: "button", class: "primary", text: "Import text" });
      importBtn.addEventListener("click", () => {
        try {
          const list = parseImport(ioArea.value);
          if (!list.length) { ctx.toast("No cards found in the import text"); return; }
          mergeCards(list, ioDeck.value || "imported", "pasted text");
          ioArea.value = "";
        } catch (e) { ctx.toast("Import failed: " + e.message); }
      });
      fileIn.addEventListener("change", () => {
        const f = fileIn.files && fileIn.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const list = parseImport(String(reader.result || ""));
            mergeCards(list, ioDeck.value || f.name.replace(/\.[^.]+$/, "") || "imported", f.name);
          } catch (e) { ctx.toast("Import failed: " + e.message); }
          fileIn.value = "";
        };
        reader.onerror = () => ctx.toast("Could not read that file");
        reader.readAsText(f);
      });
      function exportCards(kind) {
        const list = filteredCards();
        let text, mime, ext;
        if (kind === "json") {
          text = JSON.stringify({ format: "kpc-flashcards-v1", deck: st.deckFilter || "all", exportedAt: Date.now(), cards: list.map((c) => ({ front: c.front, back: c.back, deck: c.deck, subject: c.subject || "" })) }, null, 2);
          mime = "application/json"; ext = "json";
        } else {
          text = "front,back,deck\n" + list.map((c) => [c.front, c.back, c.deck].map(csvEscape).join(",")).join("\n") + "\n";
          mime = "text/csv"; ext = "csv";
        }
        try {
          const blob = new Blob([text], { type: mime });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `pocket-study-${st.deckFilter || "all"}.${ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          ioNote.textContent = `Exported ${list.length} card(s) as ${ext.toUpperCase()}.`;
        } catch (e) {
          ioNote.textContent = "Export failed: " + e.message;
        }
      }
      grid.appendChild(el("section", { class: "lm-card study-card study-wide" }, [
        el("h3", { text: "Import and export" }),
        el("div", { class: "lm-row" }, [ioDeck, fileIn]),
        ioArea,
        el("div", { class: "lm-row" }, [
          importBtn,
          el("button", { type: "button", text: "Export CSV", onclick: () => exportCards("csv") }),
          el("button", { type: "button", text: "Export JSON", onclick: () => exportCards("json") }),
          ioNote,
        ]),
        el("p", { class: "lm-muted", text: "Import accepts CSV (front, back, optional deck) or the Pocket flashcard JSON format. Cards are stored locally and on your Pocket server." }),
      ]));

      function importExisting() {
        let raw = [];
        try {
          raw = JSON.parse(localStorage.getItem("kpc.life.cards.v1") || "[]");
        } catch { raw = []; }
        if (!Array.isArray(raw) || !raw.length) {
          ctx.toast("No existing Pocket flashcards found on this device");
          return;
        }
        mergeCards(raw.map((c) => ({ front: c.front, back: c.back, deck: c.deck || "default" })), "default", "existing Pocket flashcards");
      }

      // ---- Progress ----
      const progressBox = el("div", { class: "study-progress" });
      grid.appendChild(el("section", { class: "lm-card study-card study-wide" }, [
        el("h3", { text: "Progress" }),
        progressBox,
        el("div", { class: "lm-row" }, [
          el("button", { type: "button", text: "Reset stats", onclick: () => {
            st.stats = { reviews: 0, correct: 0, quizTotal: 0, quizCorrect: 0, streak: 0, lastDay: "" };
            st.recent = [];
            saveStats(); saveRecent();
            refreshAll();
            ctx.toast("Study stats reset");
          } }),
        ]),
      ]));
      function renderProgress() {
        progressBox.textContent = "";
        const avg = st.cards.length ? Math.round(st.cards.reduce((a, c) => a + mastery(c), 0) / st.cards.length) : 0;
        const acc = st.stats.reviews ? Math.round((st.stats.correct / st.stats.reviews) * 100) : 0;
        const qacc = st.stats.quizTotal ? Math.round((st.stats.quizCorrect / st.stats.quizTotal) * 100) : 0;
        progressBox.appendChild(el("div", { class: "lm-chips" }, [
          el("span", { class: "lm-pill", text: "Total cards: " + st.cards.length }),
          el("span", { class: "lm-pill", text: "Reviews: " + st.stats.reviews }),
          el("span", { class: "lm-pill ok", text: "Review accuracy: " + acc + "%" }),
          el("span", { class: "lm-pill", text: "Quiz: " + st.stats.quizCorrect + "/" + st.stats.quizTotal + " (" + qacc + "%)" }),
          el("span", { class: "lm-pill ok", text: "Average mastery: " + avg + "%" }),
          el("span", { class: "lm-pill", text: "Streak: " + (st.stats.streak || 0) + " day(s)" }),
          el("span", { class: "lm-pill", text: "Adaptive level: " + st.difficulty + " of 3" }),
        ]));
        const tough = st.cards.filter((c) => (c.lapses || 0) > 0).sort((a, b) => (b.lapses || 0) - (a.lapses || 0)).slice(0, 6);
        if (tough.length) {
          progressBox.appendChild(el("h4", { text: "Cards to revisit" }));
          const ul = el("ul", { class: "lm-list" });
          tough.forEach((c) => ul.appendChild(el("li", { class: "lm-list-item", text: `${c.front} — ${c.back} (lapses: ${c.lapses})` })));
          progressBox.appendChild(ul);
        }
      }

      function askTopic() {
        ctx.runChat("Help me study. Ask me which topic I want to learn, then explain it with one short analogy and three key facts.");
      }

      // ---- Runtime voice helpers ----
      rt.rerender = { review: renderReview, quiz: renderQuiz, manage: renderManage, progress: renderProgress, hero: updateHero };
      rt.voiceGrade = gradeCard;
      rt.voiceShowAnswer = () => { if (rt.reviewCard) { rt.reviewRevealed = true; renderReview(); } };
      rt.voiceStartQuiz = startQuiz;

      renderDeckSelects();
      renderQuizDecks();
      refreshAll();
      renderQuiz();

      ctx.stateReady().then(() => {
        const remoteCards = ctx.getState("cards", null);
        if (Array.isArray(remoteCards) && remoteCards.length && st.cards.length === 0) {
          st.cards = remoteCards.map((c) => normCard(c));
          renderDeckSelects();
          renderQuizDecks();
          refreshAll();
        }
      }).catch(() => {});
      ctx.onCleanup(() => { runtime = null; });
      ctx.react("curiosity", "listening");
    },
    async deactivate() {
      runtime = null;
    },
    handleVoice(ctx, clean) {
      if (!runtime) return null;
      const rt = runtime;
      if (/^(start )?quiz$/.test(clean)) {
        rt.voiceStartQuiz();
        return "Quiz started";
      }
      if (/^(start )?(review|study|card)$/.test(clean)) {
        rt.reviewCard = null;
        rt.rerender.review();
        return "Review ready. Tap Start review.";
      }
      if (/^(show|reveal) answer$/.test(clean)) {
        rt.voiceShowAnswer();
        return "Answer shown";
      }
      const g = clean.match(/^(again|hard|good|easy)$/);
      if (g) {
        if (!rt.reviewCard) return "No card is open. Say review first.";
        if (!rt.reviewRevealed) return "Say show answer first.";
        rt.voiceGrade(g[1]);
        return "Marked " + g[1];
      }
      if (/^(progress|stats|how am i doing)$/.test(clean)) {
        const s = rt.st.stats;
        const acc = s.reviews ? Math.round((s.correct / s.reviews) * 100) : 0;
        return `Reviewed ${s.reviews} cards with ${acc}% accuracy. Streak ${s.streak || 0} days.`;
      }
      return null;
    },
  });
})();
