/** Pocket Companion 2.3 — Thinking Life Mode.
 * Brainstorming prompts, sticky-note idea board, questions, notes and export.
 * All data persists locally + on the Pocket server state endpoint.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.KPCModes) return;

  const PROMPTS = {
    free: [
      "What is the simplest version of this idea that could work this week?",
      "Who would love this most, and why?",
      "What would make this idea ten times easier to start?",
      "What is one thing you are assuming that you could test today?",
      "What would you do if you had half the time and the same goal?",
      "What is the most surprising version of this idea?",
    ],
    scamper: [
      "Substitute: What part could be swapped for something simpler or cheaper?",
      "Combine: What two parts could be merged into one?",
      "Adapt: What from another field could you borrow?",
      "Modify: What happens if you change size, shape, speed or tone?",
      "Put to another use: Who else could use this?",
      "Eliminate: What could you remove and still keep the value?",
      "Reverse: What if you did the steps in the opposite order?",
    ],
    five_whys: [
      "Why is this a problem right now? (Ask it five times, one level deeper each time.)",
      "What would need to be true for this problem to disappear?",
      "Where does this problem first appear in the process?",
      "What is the root cause that would change two or more symptoms?",
    ],
    reverse: [
      "How could we make this problem much worse? (Then invert each answer.)",
      "What would guarantee this idea fails?",
      "What would make people avoid this?",
      "What could we remove to make things harder? (Then keep it.)",
    ],
  };
  const COLORS = ["amber", "mint", "sky", "violet", "rose"];
  let runtime = null;

  function uid() {
    return "n-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function buildSummary(state_) {
    const lines = [];
    lines.push("# " + (state_.title || "Idea Board"));
    lines.push("");
    lines.push("Technique: " + (state_.technique || "free"));
    lines.push("Exported: " + new Date().toLocaleString());
    lines.push("");
    lines.push("## Ideas (" + state_.ideas.length + ")");
    state_.ideas.forEach((idea, i) => {
      lines.push(`${i + 1}. ${idea.text || "(empty note)"}`);
    });
    if (!state_.ideas.length) lines.push("_No ideas yet._");
    lines.push("");
    lines.push("## Questions (" + state_.questions.length + ")");
    state_.questions.forEach((q) => {
      lines.push(`- [${q.done ? "x" : " "}] ${q.text}`);
    });
    if (!state_.questions.length) lines.push("_No questions yet._");
    lines.push("");
    lines.push("## Notes");
    lines.push(state_.notes || "_No notes._");
    lines.push("");
    return lines.join("\n");
  }

  window.KPCModes.register({
    id: "thinking",
    name: "Thinking",
    icon: "💡",
    tagline: "Brainstorm, idea board, questions and exportable notes.",
    async activate(ctx) {
      const el = ctx.el;
      const st = {
        title: ctx.getState("title", ""),
        technique: ctx.getState("technique", "free"),
        ideas: ctx.getState("ideas", []),
        questions: ctx.getState("questions", []),
        notes: ctx.getState("notes", ""),
        prompt: ctx.getState("prompt", ""),
      };
      if (!Array.isArray(st.ideas)) st.ideas = [];
      if (!Array.isArray(st.questions)) st.questions = [];
      const rt = { dragId: null, confirmClear: false, st };
      runtime = rt;

      const save = (key) => ctx.setState(key, st[key]);

      const page = el("div", { class: "lm-page think-page" });
      ctx.root.appendChild(page);

      // ---- Header / project ----
      const titleInput = el("input", { type: "text", placeholder: "Project or question title", "aria-label": "Project title", value: st.title, class: "think-title" });
      titleInput.addEventListener("input", () => { st.title = titleInput.value; save("title"); renderSummary(); });
      const techSel = el("select", { "aria-label": "Brainstorming technique" }, [
        el("option", { value: "free", text: "Free list" }),
        el("option", { value: "scamper", text: "SCAMPER" }),
        el("option", { value: "five_whys", text: "5 Whys" }),
        el("option", { value: "reverse", text: "Reverse brainstorming" }),
      ]);
      techSel.value = st.technique in PROMPTS ? st.technique : "free";
      const promptBox = el("div", { class: "think-prompt", "aria-live": "polite" });
      function showPrompt() {
        if (!st.prompt) {
          const pool = PROMPTS[st.technique] || PROMPTS.free;
          st.prompt = pool[0];
        }
        promptBox.textContent = "💬 " + st.prompt;
      }
      function newPrompt() {
        const pool = PROMPTS[st.technique] || PROMPTS.free;
        const others = pool.filter((p) => p !== st.prompt);
        st.prompt = others.length ? others[Math.floor(Math.random() * others.length)] : pool[0];
        save("prompt");
        showPrompt();
      }
      techSel.addEventListener("change", () => {
        st.technique = techSel.value;
        st.prompt = PROMPTS[st.technique][0];
        save("technique");
        save("prompt");
        showPrompt();
        renderSummary();
      });
      const askPromptBtn = el("button", { type: "button", text: "New question" });
      askPromptBtn.addEventListener("click", newPrompt);
      const askPocketBtn = el("button", { type: "button", text: "Ask Pocket", title: "Send this project to Pocket chat for a longer brainstorm" });
      askPocketBtn.addEventListener("click", () => {
        const ideas = st.ideas.map((i) => "- " + i.text).filter((x) => x.length > 2).slice(0, 12).join("\n");
        const prompt = `Help me brainstorm "${st.title || "this project"}". Technique: ${st.technique}. Prompt: ${st.prompt}. ${ideas ? "Current ideas:\n" + ideas : ""} Ask me three sharp follow-up questions and offer original suggestions.`;
        ctx.runChat(prompt);
      });
      page.appendChild(el("section", { class: "lm-hero think-hero" }, [
        el("h3", { text: "Brainstorm" }),
        titleInput,
        el("div", { class: "lm-row" }, [
          el("label", { for: "thinkTech", text: "Technique" }),
          techSel,
          askPromptBtn,
          askPocketBtn,
        ]),
        promptBox,
        el("p", { class: "lm-muted", text: "Core brainstorming, idea board, notes and export work fully offline." }),
      ]));

      // ---- Add idea & board ----
      const ideaInput = el("input", { type: "text", placeholder: "Add an idea…", "aria-label": "New idea", class: "think-grow", autocomplete: "off" });
      const ideaAdd = el("button", { type: "button", class: "primary", text: "Add idea" });
      const board = el("div", { class: "think-board", role: "list", "aria-label": "Idea board" });
      const boardCount = el("span", { class: "lm-pill", text: "0 ideas" });
      const boardCard = el("section", { class: "lm-card think-card" }, [
        el("div", { class: "lm-spread" }, [el("h3", { text: "Idea board" }), boardCount]),
        el("div", { class: "lm-row" }, [ideaInput, ideaAdd]),
        el("p", { class: "lm-muted", text: "Drag a note on desktop, or use ◀ ▶ to move it. Click ✎ to change its color." }),
        board,
      ]);
      page.appendChild(boardCard);

      function addIdea(text) {
        const t = String(text || "").trim();
        if (!t) return false;
        st.ideas.push({ id: uid(), text: t, color: COLORS[st.ideas.length % COLORS.length] });
        save("ideas");
        renderBoard();
        renderSummary();
        ctx.sound("curious", { event: "idea" });
        return true;
      }
      function moveIdea(id, dir) {
        const i = st.ideas.findIndex((x) => x.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= st.ideas.length) return;
        const [it] = st.ideas.splice(i, 1);
        st.ideas.splice(j, 0, it);
        save("ideas");
        renderBoard();
      }
      function renderBoard() {
        board.textContent = "";
        boardCount.textContent = st.ideas.length + (st.ideas.length === 1 ? " idea" : " ideas");
        if (!st.ideas.length) {
          board.appendChild(el("p", { class: "lm-muted think-empty", text: "No ideas yet. Add one above, or use “New question” for a nudge." }));
          return;
        }
        st.ideas.forEach((idea, idx) => {
          const note = el("article", {
            class: "think-note think-" + (COLORS.includes(idea.color) ? idea.color : "amber"),
            role: "listitem",
            draggable: "true",
            "data-id": idea.id,
          });
          note.addEventListener("dragstart", (ev) => {
            rt.dragId = idea.id;
            try { ev.dataTransfer.setData("text/plain", idea.id); } catch {}
          });
          note.addEventListener("dragover", (ev) => {
            if (rt.dragId && rt.dragId !== idea.id) ev.preventDefault();
          });
          note.addEventListener("drop", (ev) => {
            ev.preventDefault();
            const fromId = rt.dragId || (ev.dataTransfer && ev.dataTransfer.getData("text/plain"));
            rt.dragId = null;
            if (!fromId || fromId === idea.id) return;
            const from = st.ideas.findIndex((x) => x.id === fromId);
            const to = st.ideas.findIndex((x) => x.id === idea.id);
            if (from < 0 || to < 0) return;
            const [moved] = st.ideas.splice(from, 1);
            st.ideas.splice(to, 0, moved);
            save("ideas");
            renderBoard();
          });
          note.addEventListener("dragend", () => { rt.dragId = null; });
          const ta = el("textarea", { "aria-label": "Idea " + (idx + 1) + " text", rows: "2", class: "think-note-text" });
          ta.value = idea.text || "";
          ta.addEventListener("input", () => { idea.text = ta.value; save("ideas"); renderSummary(); });
          note.appendChild(ta);
          const tools = el("div", { class: "think-note-tools" }, [
            el("button", { type: "button", title: "Move earlier", "aria-label": "Move idea " + (idx + 1) + " earlier", text: "◀", onclick: () => moveIdea(idea.id, -1) }),
            el("button", { type: "button", title: "Change color", "aria-label": "Change color of idea " + (idx + 1), text: "✎", onclick: () => {
              idea.color = COLORS[(COLORS.indexOf(idea.color) + 1) % COLORS.length];
              save("ideas");
              renderBoard();
            } }),
            el("button", { type: "button", title: "Move later", "aria-label": "Move idea " + (idx + 1) + " later", text: "▶", onclick: () => moveIdea(idea.id, 1) }),
            el("button", { type: "button", class: "danger", title: "Delete idea", "aria-label": "Delete idea " + (idx + 1), text: "✕", onclick: () => {
              st.ideas = st.ideas.filter((x) => x.id !== idea.id);
              save("ideas");
              renderBoard();
              renderSummary();
            } }),
          ]);
          note.appendChild(tools);
          board.appendChild(note);
        });
      }
      ideaAdd.addEventListener("click", () => {
        if (addIdea(ideaInput.value)) ideaInput.value = "";
      });
      ideaInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          if (addIdea(ideaInput.value)) ideaInput.value = "";
        }
      });

      // ---- Questions + notes ----
      const grid = el("div", { class: "lm-grid think-grid" });
      page.appendChild(grid);
      const qInput = el("input", { type: "text", placeholder: "Open question…", "aria-label": "New question", class: "think-grow", autocomplete: "off" });
      const qAdd = el("button", { type: "button", text: "Add question" });
      const qList = el("ul", { class: "lm-list think-qlist" });
      const qCard = el("section", { class: "lm-card think-card" }, [
        el("h3", { text: "Questions" }),
        el("div", { class: "lm-row" }, [qInput, qAdd]),
        qList,
      ]);
      grid.appendChild(qCard);

      function addQuestion(text) {
        const t = String(text || "").trim();
        if (!t) return false;
        st.questions.push({ id: uid(), text: t, done: false });
        save("questions");
        renderQuestions();
        renderSummary();
        return true;
      }
      function renderQuestions() {
        qList.textContent = "";
        if (!st.questions.length) {
          qList.appendChild(el("li", { class: "lm-list-item lm-muted", text: "No questions yet." }));
        }
        st.questions.forEach((q, idx) => {
          const cb = el("input", { type: "checkbox", "aria-label": "Mark question " + (idx + 1) + " answered" });
          cb.checked = !!q.done;
          cb.addEventListener("change", () => { q.done = cb.checked; save("questions"); renderSummary(); });
          const input = el("input", { type: "text", value: q.text, "aria-label": "Question " + (idx + 1), class: "think-qtext" });
          input.addEventListener("input", () => { q.text = input.value; save("questions"); renderSummary(); });
          const del = el("button", { type: "button", class: "danger", "aria-label": "Delete question " + (idx + 1), text: "✕", onclick: () => {
            st.questions = st.questions.filter((x) => x.id !== q.id);
            save("questions");
            renderQuestions();
            renderSummary();
          } });
          qList.appendChild(el("li", { class: "lm-list-item think-q" + (q.done ? " done" : "") }, [cb, input, del]));
        });
      }
      qAdd.addEventListener("click", () => { if (addQuestion(qInput.value)) qInput.value = ""; });
      qInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          if (addQuestion(qInput.value)) qInput.value = "";
        }
      });

      const notesArea = el("textarea", { rows: "6", placeholder: "Notes — autosaved as you type", "aria-label": "Notes", class: "think-notes" });
      notesArea.value = st.notes || "";
      notesArea.addEventListener("input", () => { st.notes = notesArea.value; save("notes"); renderSummary(); });
      grid.appendChild(el("section", { class: "lm-card think-card" }, [
        el("h3", { text: "Notes" }),
        notesArea,
        el("p", { class: "lm-muted", text: "Autosaved locally and synced to your Pocket server when available." }),
      ]));

      // ---- Export ----
      const summaryOut = el("textarea", { rows: "8", readonly: "readonly", "aria-label": "Exported summary preview", class: "think-summary" });
      const copyBtn = el("button", { type: "button", class: "primary", text: "Copy summary" });
      const dlBtn = el("button", { type: "button", text: "Download .md" });
      const clearBtn = el("button", { type: "button", class: "danger", text: "Clear board" });
      const exportNote = el("span", { class: "lm-muted", "aria-live": "polite" });
      const exportCard = el("section", { class: "lm-card think-card" }, [
        el("h3", { text: "Export summary" }),
        summaryOut,
        el("div", { class: "lm-row" }, [copyBtn, dlBtn, clearBtn, exportNote]),
      ]);
      page.appendChild(exportCard);

      function renderSummary() {
        const text = buildSummary(st);
        if (summaryOut.value !== text) summaryOut.value = text;
      }
      function copySummary() {
        const text = buildSummary(st);
        const done = () => { exportNote.textContent = "Summary copied."; ctx.toast("Summary copied"); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(() => {
            summaryOut.focus();
            summaryOut.select();
            exportNote.textContent = "Copy unavailable — select the summary text to copy.";
          });
        } else {
          summaryOut.focus();
          summaryOut.select();
          exportNote.textContent = "Copy unavailable — select the summary text to copy.";
        }
      }
      copyBtn.addEventListener("click", copySummary);
      dlBtn.addEventListener("click", () => {
        try {
          const blob = new Blob([buildSummary(st)], { type: "text/markdown" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          const slug = (st.title || "idea-board").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "idea-board";
          a.href = url;
          a.download = `pocket-thinking-${slug}.md`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          exportNote.textContent = "Downloaded Markdown summary.";
        } catch (e) {
          exportNote.textContent = "Download failed — use Copy summary.";
        }
      });
      clearBtn.addEventListener("click", () => {
        if (!rt.confirmClear) {
          rt.confirmClear = true;
          clearBtn.textContent = "Tap again to confirm clear";
          ctx.setTimeout(() => {
            rt.confirmClear = false;
            clearBtn.textContent = "Clear board";
          }, 4000);
          return;
        }
        rt.confirmClear = false;
        clearBtn.textContent = "Clear board";
        st.ideas = [];
        st.questions = [];
        st.notes = "";
        save("ideas");
        save("questions");
        save("notes");
        notesArea.value = "";
        renderBoard();
        renderQuestions();
        renderSummary();
        ctx.toast("Board cleared");
      });

      rt.rerender = () => { renderBoard(); renderQuestions(); renderSummary(); };
      showPrompt();
      renderBoard();
      renderQuestions();
      renderSummary();

      // Merge any server state that arrived after first render.
      ctx.stateReady().then(() => {
        const freshIdeas = ctx.getState("ideas", null);
        if (Array.isArray(freshIdeas) && freshIdeas.length && !st.ideas.length) {
          st.ideas = freshIdeas;
          const freshQ = ctx.getState("questions", []);
          if (Array.isArray(freshQ) && freshQ.length && !st.questions.length) st.questions = freshQ;
          const freshNotes = ctx.getState("notes", "");
          if (freshNotes && !st.notes) { st.notes = freshNotes; notesArea.value = freshNotes; }
          const freshTitle = ctx.getState("title", "");
          if (freshTitle && !st.title) { st.title = freshTitle; titleInput.value = freshTitle; }
          renderBoard();
          renderQuestions();
          renderSummary();
        }
      }).catch(() => {});
      ctx.onCleanup(() => { runtime = null; });
      ctx.react("thinking", "thinking");
    },
    async deactivate() {
      runtime = null;
    },
    handleVoice(ctx, clean) {
      if (!runtime) return null;
      const st = runtime.st;
      let m = clean.match(/^(?:add )?idea (.+)$/);
      if (m) {
        st.ideas.push({ id: uid(), text: m[1].trim(), color: COLORS[st.ideas.length % COLORS.length] });
        ctx.setState("ideas", st.ideas);
        if (runtime.rerender) runtime.rerender();
        ctx.toast("Idea added");
        return "Idea added: " + m[1].trim();
      }
      m = clean.match(/^(?:add )?question (.+)$/);
      if (m) {
        st.questions.push({ id: uid(), text: m[1].trim(), done: false });
        ctx.setState("questions", st.questions);
        if (runtime.rerender) runtime.rerender();
        return "Question added: " + m[1].trim();
      }
      if (/^export( summary)?$/.test(clean)) {
        const text = buildSummary(st);
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(() => {});
        ctx.toast("Summary copied to clipboard");
        return "Summary copied";
      }
      return null;
    },
  });
})();
