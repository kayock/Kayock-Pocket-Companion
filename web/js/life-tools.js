/**
 * Pocket Companion 2.1 — Life Tools panel.
 * Local-first: offline notes, timers, calculator, unit conversion, flashcards.
 * Server APIs add Briefing 2.0, memory proposals/conflicts, continuity,
 * teachable skills, allowlisted routines, handoff/presence, and vision compare.
 */
(function (global) {
  if (typeof document === "undefined") return;
  const K = global.KPC || {};
  const S = K.settings || {};
  const deviceId = () => S.deviceId || "desktop";
  const profileId = () => S.profileId || "default";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") n.className = v;
        else if (k === "text") n.textContent = v;
        else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
        else if (v === false || v == null) continue;
        else if (v === true) n.setAttribute(k, "");
        else n.setAttribute(k, v);
      }
    }
    for (const c of children || []) {
      if (c == null) continue;
      n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return n;
  }
  function authHeaders(extra) {
    const h = { ...(extra || {}) };
    if (S.adminToken) h["X-KPC-Token"] = S.adminToken;
    return h;
  }
  async function api(path, opts = {}) {
    const isForm = opts.body instanceof FormData;
    const headers = authHeaders(opts.headers || {});
    if (!isForm && opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    const res = await fetch(path, { ...opts, headers });
    const ct = res.headers.get("content-type") || "";
    const body = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text().catch(() => "");
    if (!res.ok) {
      const d = body && typeof body === "object" ? body.detail || body.error || JSON.stringify(body) : body;
      throw new Error(typeof d === "string" ? d : JSON.stringify(d));
    }
    return body;
  }
  const LS = {
    notes: "kpc.life.notes.v1",
    timers: "kpc.life.timers.v1",
    cards: "kpc.life.cards.v1",
    ui: "kpc.life.ui.v1",
  };
  function load(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || "null");
      return v == null ? fallback : v;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }

  // ---------- pure local helpers (unit-testable) ----------
  function safeCalculate(expr) {
    const src = String(expr || "").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").trim();
    if (!src || src.length > 160) throw new Error("Enter a short expression");
    let i = 0;
    const peek = () => src[i];
    const skip = () => { while (/\s/.test(src[i] || "")) i++; };
    function number() {
      skip();
      if (peek() === "(") { i++; const v = add(); skip(); if (peek() !== ")") throw new Error("Missing )"); i++; return v; }
      if (peek() === "-") { i++; return -number(); }
      if (peek() === "+") { i++; return number(); }
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(src.slice(i));
      if (!m) throw new Error("Expected a number");
      i += m[0].length;
      return parseFloat(m[0]);
    }
    function power() {
      let base = number();
      skip();
      if (peek() === "^") { i++; base = Math.pow(base, power()); }
      return base;
    }
    function mul() {
      let v = power();
      while (true) {
        skip();
        const op = peek();
        if (op === "*" || op === "/" || op === "%") {
          i++;
          const r = power();
          if ((op === "/" || op === "%") && r === 0) throw new Error("Cannot divide by zero");
          v = op === "*" ? v * r : op === "/" ? v / r : v % r;
        } else break;
      }
      return v;
    }
    function add() {
      let v = mul();
      while (true) {
        skip();
        const op = peek();
        if (op === "+" || op === "-") { i++; const r = mul(); v = op === "+" ? v + r : v - r; } else break;
      }
      return v;
    }
    const out = add();
    skip();
    if (i < src.length) throw new Error("Unexpected: " + src.slice(i));
    if (!Number.isFinite(out)) throw new Error("Result is not finite");
    return out;
  }
  const UNITS = {
    length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
    mass: { g: 1, kg: 1000, mg: 0.001, lb: 453.59237, oz: 28.349523125 },
    volume: { L: 1, mL: 0.001, gal: 3.785411784, qt: 0.946352946, cup: 0.2365882365, floz: 0.0295735295625 },
    time: { s: 1, min: 60, h: 3600, day: 86400, week: 604800 },
  };
  function convertUnit(category, from, to, value) {
    const v = Number(value);
    if (!Number.isFinite(v)) throw new Error("Enter a number");
    if (category === "temperature") {
      const c = from === "C" ? v : from === "F" ? (v - 32) * 5 / 9 : v - 273.15;
      if (to === "C") return c;
      if (to === "F") return c * 9 / 5 + 32;
      if (to === "K") return c + 273.15;
      throw new Error("Unknown temperature unit");
    }
    const table = UNITS[category];
    if (!table || !(from in table) || !(to in table)) throw new Error("Unknown unit");
    return (v * table[from]) / table[to];
  }
  const SRS_GRADES = ["again", "hard", "good", "easy"];
  function srsUpdate(card, grade, now = Date.now()) {
    const c = { ease: 2.5, interval: 0, reps: 0, lapses: 0, ...(card || {}) };
    const g = SRS_GRADES.includes(grade) ? grade : "good";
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

  // ---------- offline tools data ----------
  function getNotes() { return load(LS.notes, []); }
  function setNotes(v) { save(LS.notes, v); }
  function getLocalTimers() { return load(LS.timers, []); }
  function setLocalTimers(v) { save(LS.timers, v); }
  function getCards() { return load(LS.cards, []); }
  function setCards(v) { save(LS.cards, v); }
  function beep() {
    try {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const o = ac.createOscillator();
      const gn = ac.createGain();
      o.type = "sine";
      o.frequency.value = 880;
      gn.gain.value = 0.08;
      o.connect(gn).connect(ac.destination);
      o.start();
      setTimeout(() => { try { o.stop(); ac.close(); } catch {} }, 260);
    } catch {}
  }
  function toast(msg) {
    try {
      const box = document.getElementById("lifeToast");
      if (!box) return;
      box.textContent = msg;
      box.hidden = false;
      clearTimeout(toast._t);
      toast._t = setTimeout(() => { box.hidden = true; }, 4200);
    } catch {}
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
    catch { toast("Copy unavailable — select the text to copy"); }
  }

  // ---------- UI ----------
  const root = el("div", { id: "lifePanel", class: "life-panel", hidden: true, role: "dialog", "aria-modal": "true", "aria-labelledby": "lifeTitle" });
  const toastEl = el("div", { id: "lifeToast", class: "life-toast", role: "status", "aria-live": "polite", hidden: true });
  const title = el("h2", { id: "lifeTitle", text: "Life 2.1" });
  const tabBar = el("div", { class: "life-tabs", role: "tablist", "aria-label": "Life tools sections" });
  const content = el("div", { id: "lifeContent", class: "life-content" });
  const closeBtn = el("button", { type: "button", class: "life-close", text: "Close", "aria-label": "Close Life tools" });
  const head = el("div", { class: "life-head" }, [title, el("span", { class: "life-sub", text: "Local-first companion tools" }), closeBtn]);
  const body = el("div", { class: "life-body" }, [tabBar, content]);
  root.appendChild(head);
  root.appendChild(body);
  root.appendChild(toastEl);
  document.body.appendChild(root);

  const TABS = [
    ["briefing", "Briefing"],
    ["memory", "Memory"],
    ["continuity", "Continuity"],
    ["teach", "Teach Me"],
    ["routines", "Routines"],
    ["tools", "Offline Tools"],
    ["cards", "Flashcards"],
    ["devices", "Devices & Handoff"],
    ["compare", "Compare"],
    ["access", "Access"],
  ];
  let activeTab = "briefing";
  const tabButtons = {};
  for (const [id, label] of TABS) {
    const b = el("button", { type: "button", role: "tab", class: "life-tab", id: "lifeTab-" + id, text: label, onclick: () => selectTab(id) });
    tabButtons[id] = b;
    tabBar.appendChild(b);
  }
  let returnFocus = null;
  function openPanel(tab) {
    if (root.hidden) returnFocus = document.activeElement;
    root.hidden = false;
    document.body.dataset.lifePanel = "1";
    selectTab(tab || activeTab);
    closeBtn.focus();
  }
  function closePanel() {
    root.hidden = true;
    document.body.dataset.lifePanel = "0";
    stopCompareStream();
    if (returnFocus && document.contains(returnFocus)) { try { returnFocus.focus(); } catch {} }
  }
  closeBtn.addEventListener("click", closePanel);
  document.addEventListener("keydown", (ev) => {
    if (root.hidden) return;
    if (ev.key === "Escape") { ev.preventDefault(); closePanel(); }
  });
  function selectTab(id) {
    activeTab = id;
    for (const [tid] of TABS) {
      const b = tabButtons[tid];
      const on = tid === id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    }
    content.innerHTML = "";
    content.scrollTop = 0;
    const render = renderers[id];
    if (render) render(content).catch((e) => content.appendChild(el("p", { class: "life-error", text: "Could not load: " + e.message })));
  }
  function card(titleText, children, cls) {
    return el("section", { class: "life-card " + (cls || "") }, [titleText ? el("h3", { text: titleText }) : null, ...(children || [])]);
  }
  function row(children) { return el("div", { class: "life-row" }, children); }
  function button(label, fn, opts = {}) { return el("button", { type: "button", text: label, onclick: fn, ...opts }); }
  function input(attrs) { return el("input", { type: "text", autocomplete: "off", ...attrs }); }
  function pre(text) { return el("pre", { class: "life-pre", text: text }); }

  const renderers = {};

  // ---------- Briefing ----------
  renderers.briefing = async (box) => {
    const out = el("div", { class: "life-live", "aria-live": "polite", text: "Loading local briefing…" });
    const sources = el("div", { class: "life-chips" });
    const refresh = button("Refresh briefing", () => selectTab("briefing"));
    const focus = button("Start 25 min focus", async () => {
      try { const r = await api("/api/timers", { method: "POST", body: JSON.stringify({ label: "Focus", seconds: 1500, kind: "focus", profile_id: profileId(), device_id: deviceId() }) }); toast("Focus timer started (" + r.timer.id.slice(0, 6) + ")"); } catch (e) { toast(e.message); }
    });
    const cook = button("Cooking walkthrough", async () => {
      try { const r = await api("/api/tasks", { method: "POST", body: JSON.stringify({ template: "cooking", profile_id: profileId() }) }); toast("Started: " + r.task.title + " (" + r.task.progress + ")"); selectTab("briefing"); } catch (e) { toast(e.message); }
    });
    const leave = button("Departure checklist", async () => {
      try { const r = await api("/api/tasks", { method: "POST", body: JSON.stringify({ template: "departure", profile_id: profileId() }) }); toast("Started: " + r.task.title + " (" + r.task.progress + ")"); selectTab("briefing"); } catch (e) { toast(e.message); }
    });
    const weather = button("Check weather (opt-in)", async () => {
      try {
        const r = await api("/api/tools/weather", { method: "POST", body: JSON.stringify({ location: "", allow_internet: true }) });
        toast(r.ok ? "Weather: " + (r.answer || "source returned") : "Weather unavailable: " + (r.error || "not configured"));
      } catch (e) { toast("Weather unavailable: " + e.message); }
    });
    const tasksBox = el("div", { class: "life-list" });
    box.appendChild(row([refresh, focus, cook, leave, weather]));
    box.appendChild(card("Today", [out, el("div", { class: "life-label", text: "Sources" }), sources]));
    box.appendChild(card("Walkthroughs & task resume", [el("p", { class: "life-hint", text: "Resume remembers the last verified step." }), tasksBox]));
    try {
      const [b, t] = await Promise.all([
        api(`/api/briefing?device_id=${encodeURIComponent(deviceId())}&profile_id=${encodeURIComponent(profileId())}`),
        api(`/api/tasks?profile_id=${encodeURIComponent(profileId())}`),
      ]);
      out.textContent = b.text || "";
      sources.innerHTML = "";
      for (const s of b.sources || []) {
        const ok = s.status === "ok" || s.status === "local" || s.status === "configured_local" || s.status === "on";
        sources.appendChild(el("span", { class: "life-chip " + (ok ? "ok" : "warn"), text: `${s.name}: ${s.status}${s.connected === false && /calendar|weather/.test(s.name) ? " (not connected)" : ""}` }));
      }
      tasksBox.innerHTML = "";
      if (!t.tasks || !t.tasks.length) tasksBox.appendChild(el("p", { class: "life-hint", text: "No active walkthroughs." }));
      for (const task of t.tasks || []) {
        tasksBox.appendChild(el("div", { class: "life-item" }, [
          el("div", {}, [el("strong", { text: task.title }), el("span", { class: "life-meta", text: ` · ${task.progress}` })]),
          el("div", { class: "life-meta", text: "Current: " + (task.current_step || task.steps[0] || "") }),
          task.last_verified_step ? el("div", { class: "life-meta", text: "Last verified: " + task.last_verified_step }) : null,
          row([
            button("Verify step", async () => { try { await api(`/api/tasks/${task.id}/step`, { method: "POST", body: JSON.stringify({ action: "verify", profile_id: profileId() }) }); selectTab("briefing"); } catch (e) { toast(e.message); } }),
            button("Back", async () => { try { await api(`/api/tasks/${task.id}/step`, { method: "POST", body: JSON.stringify({ action: "back", profile_id: profileId() }) }); selectTab("briefing"); } catch (e) { toast(e.message); } }),
            button("Reset", async () => { try { await api(`/api/tasks/${task.id}/step`, { method: "POST", body: JSON.stringify({ action: "reset", profile_id: profileId() }) }); selectTab("briefing"); } catch (e) { toast(e.message); } }),
          ]),
        ]));
      }
    } catch (e) { out.textContent = "Briefing unavailable offline: " + e.message + " (local tools still work)."; }
  };

  // ---------- Memory ----------
  renderers.memory = async (box) => {
    const status = el("div", { class: "life-live" });
    const recallInput = input({ placeholder: "Search indexed memories…", "aria-label": "Search memories" });
    const recallOut = el("div", { class: "life-list" });
    const proposalsBox = el("div", { class: "life-list" });
    const conflictsBox = el("div", { class: "life-list" });
    const factInput = input({ placeholder: "Add a durable memory…", "aria-label": "Memory content" });
    const addRow = row([factInput, button("Propose memory", async () => {
      try {
        await api("/api/memory/proposals", { method: "POST", body: JSON.stringify({ content: factInput.value, profile_id: profileId(), reason: "user-proposed" }) });
        factInput.value = ""; toast("Memory proposal created — accept it to save."); selectTab("memory");
      } catch (e) { toast(e.message); }
    })]);
    box.appendChild(card("Search & proposals", [
      status, row([recallInput, button("Search recall", async () => {
        try {
          const r = await api(`/api/memory/recall?q=${encodeURIComponent(recallInput.value)}&profile_id=${encodeURIComponent(profileId())}`);
          recallOut.innerHTML = "";
          if (!r.results.length) recallOut.appendChild(el("p", { class: "life-hint", text: r.memory_enabled === false ? "Memory is off." : "No matching memories." }));
          for (const h of r.results) recallOut.appendChild(el("div", { class: "life-item" }, [el("strong", { text: `[${h.kind}] ` }), el("span", { text: h.snippet || h.content })]));
        } catch (e) { toast(e.message); }
      })]), recallOut, addRow,
      el("div", { class: "life-label", text: "Awaiting your consent (never auto-saved)" }), proposalsBox,
    ]));
    box.appendChild(card("Conflicts", [el("p", { class: "life-hint", text: "Contradictory memories are surfaced here instead of silently overwriting." }), conflictsBox]));
    try {
      const st = await api(`/api/companion/status?profile_id=${encodeURIComponent(profileId())}`);
      status.textContent = `Durable memory ${st.memory_enabled ? "on" : "off"} · ${st.counts.facts} facts · ${st.counts.proposals} proposals · ${st.counts.conflicts} conflicts`;
      const [p, c] = await Promise.all([
        api(`/api/memory/proposals?profile_id=${encodeURIComponent(profileId())}`),
        api(`/api/memory/conflicts?profile_id=${encodeURIComponent(profileId())}&status=open`),
      ]);
      proposalsBox.innerHTML = "";
      const open = (p.proposals || []).filter((x) => x.status === "proposed");
      if (!open.length) proposalsBox.appendChild(el("p", { class: "life-hint", text: "No pending proposals." }));
      for (const prop of open) {
        proposalsBox.appendChild(el("div", { class: "life-item" }, [
          el("div", { text: prop.content }), el("div", { class: "life-meta", text: prop.reason || prop.source }),
          row([
            button("Accept", async () => { try { await api(`/api/memory/proposals/${prop.id}/accept`, { method: "POST" }); toast("Memory saved with consent"); selectTab("memory"); } catch (e) { toast(e.message); } }),
            button("Reject", async () => { try { await api(`/api/memory/proposals/${prop.id}/reject`, { method: "POST" }); toast("Proposal rejected"); selectTab("memory"); } catch (e) { toast(e.message); } }),
          ]),
        ]));
      }
      conflictsBox.innerHTML = "";
      if (!(c.conflicts || []).length) conflictsBox.appendChild(el("p", { class: "life-hint", text: "No open conflicts." }));
      for (const con of c.conflicts || []) {
        conflictsBox.appendChild(el("div", { class: "life-item" }, [
          el("div", { text: "Existing: " + con.existing_content }),
          el("div", { text: "New: " + con.proposed_content }),
          row([
            button("Keep existing", async () => { try { await api(`/api/memory/conflicts/${con.id}/resolve`, { method: "POST", body: JSON.stringify({ resolution: "keep_existing" }) }); toast("Kept existing memory"); selectTab("memory"); } catch (e) { toast(e.message); } }),
            button("Use new", async () => { try { await api(`/api/memory/conflicts/${con.id}/resolve`, { method: "POST", body: JSON.stringify({ resolution: "use_proposed" }) }); toast("Updated memory"); selectTab("memory"); } catch (e) { toast(e.message); } }),
            button("Merge", async () => { try { await api(`/api/memory/conflicts/${con.id}/resolve`, { method: "POST", body: JSON.stringify({ resolution: "merge" }) }); toast("Merged memories"); selectTab("memory"); } catch (e) { toast(e.message); } }),
          ]),
        ]));
      }
    } catch (e) { status.textContent = "Memory status unavailable: " + e.message; }
  };

  // ---------- Continuity ----------
  renderers.continuity = async (box) => {
    const list = el("div", { class: "life-list" });
    const titleInput = input({ placeholder: "What are we working on?", "aria-label": "Continuity title" });
    const nextInput = input({ placeholder: "Next step (optional)", "aria-label": "Next step" });
    const loopBox = el("div", { class: "life-list" });
    box.appendChild(card("Continuity Butler", [
      row([
        button("Save where we stopped", async () => {
          try {
            const convId = K.getConversationId ? K.getConversationId() : "";
            const payload = { profile_id: profileId(), title: titleInput.value.trim() || "Where we stopped", next_step: nextInput.value, project: "conversation" };
            if (convId) payload.conversation_id = convId;
            const r = await api("/api/continuity", { method: "POST", body: JSON.stringify(payload) });
            toast("Open loop saved: " + r.item.title); titleInput.value = ""; nextInput.value = ""; selectTab("continuity");
          } catch (e) { toast(e.message); }
        }),
        button("What's due now?", async () => {
          try { const r = await api(`/api/continuity/due?profile_id=${encodeURIComponent(profileId())}`); showToastItems(loopBox, r.items, r.quiet_hours); } catch (e) { toast(e.message); }
        }),
      ]),
      titleInput, nextInput, list,
    ]));
    box.appendChild(card("Resurface check", [loopBox]));
    try {
      const r = await api(`/api/continuity?profile_id=${encodeURIComponent(profileId())}`);
      list.innerHTML = "";
      if (!r.items.length) list.appendChild(el("p", { class: "life-hint", text: "No continuity items yet. Finish a project step, then save where you stopped." }));
      for (const it of r.items) {
        list.appendChild(el("div", { class: "life-item" }, [
          el("div", {}, [el("strong", { text: it.title }), el("span", { class: "life-meta", text: ` · ${it.project} · ${it.status}` })]),
          it.where_stopped ? el("div", { class: "life-meta", text: "Stopped: " + it.where_stopped }) : null,
          it.next_step ? el("div", { class: "life-meta", text: "Next: " + it.next_step }) : null,
          row([
            button("Snooze 1h", async () => { try { await api(`/api/continuity/${it.id}`, { method: "PATCH", body: JSON.stringify({ action: "snooze", snooze_minutes: 60, profile_id: profileId() }) }); toast("Snoozed 1 hour"); selectTab("continuity"); } catch (e) { toast(e.message); } }),
            button("Complete", async () => { try { await api(`/api/continuity/${it.id}`, { method: "PATCH", body: JSON.stringify({ action: "complete", profile_id: profileId() }) }); toast("Marked complete"); selectTab("continuity"); } catch (e) { toast(e.message); } }),
            button("Dismiss", async () => { try { await api(`/api/continuity/${it.id}`, { method: "PATCH", body: JSON.stringify({ action: "dismiss", profile_id: profileId() }) }); toast("Dismissed"); selectTab("continuity"); } catch (e) { toast(e.message); } }),
            button("Reopen", async () => { try { await api(`/api/continuity/${it.id}`, { method: "PATCH", body: JSON.stringify({ action: "reopen", profile_id: profileId() }) }); toast("Reopened"); selectTab("continuity"); } catch (e) { toast(e.message); } }),
          ]),
        ]));
      }
    } catch (e) { list.appendChild(el("p", { class: "life-error", text: e.message })); }
  };
  function showToastItems(box, items, quiet) {
    box.innerHTML = "";
    if (quiet) box.appendChild(el("p", { class: "life-hint", text: "Quiet hours — proactive resurfacing is paused." }));
    if (!items || !items.length) box.appendChild(el("p", { class: "life-hint", text: "Nothing due to resurface right now." }));
    for (const it of items || []) box.appendChild(el("div", { class: "life-item", text: `${it.title}: ${it.where_stopped || it.next_step || ""}` }));
  }

  // ---------- Teach Me ----------
  renderers.teach = async (box) => {
    const name = input({ placeholder: "Name, e.g. Espresso routine", "aria-label": "Skill name" });
    const kind = el("select", { "aria-label": "Skill kind" }, [
      el("option", { value: "process", text: "Process" }),
      el("option", { value: "pronunciation", text: "Pronunciation" }),
      el("option", { value: "household_routine", text: "Household routine" }),
      el("option", { value: "game_rule", text: "Game rule" }),
    ]);
    const content = el("textarea", { rows: "4", placeholder: "Steps separated by new lines or semicolons. Teach Me tests and versions it.", "aria-label": "Lesson content" });
    const list = el("div", { class: "life-list" });
    box.appendChild(card("Teach a skill", [
      row([name, kind]), content,
      row([button("Save lesson (versioned + tested)", async () => {
        try {
          const r = await api("/api/teach", { method: "POST", body: JSON.stringify({ name: name.value, kind: kind.value, content: content.value, profile_id: profileId() }) });
          const t = r.skill.test_result || {};
          toast(`Saved '${r.skill.name}' v${r.skill.version}; test ${t.passed ? "passed" : "needs clearer detail"}`);
          selectTab("teach");
        } catch (e) { toast(e.message); }
      })]),
      el("p", { class: "life-hint", text: "You can also say: “teach me process Coffee: fill portafilter; tamp; pull shot”" }),
    ]));
    box.appendChild(card("Your skills", [list]));
    try {
      const r = await api(`/api/teach?profile_id=${encodeURIComponent(profileId())}`);
      list.innerHTML = "";
      if (!r.skills.length) list.appendChild(el("p", { class: "life-hint", text: "No taught skills yet." }));
      for (const s of r.skills) {
        const test = (s.tests || []).every((c) => c.passed);
        list.appendChild(el("div", { class: "life-item" }, [
          el("div", {}, [el("strong", { text: s.name }), el("span", { class: "life-meta", text: ` · ${s.kind} · v${s.version} · test ${test ? "passed" : "needs work"}` })]),
          pre(s.content),
          row([
            button("Test", async () => { try { const t = await api(`/api/teach/${s.id}/test`, { method: "POST" }); toast(t.test_result.passed ? "Lesson test passed" : "Lesson test needs clearer steps"); selectTab("teach"); } catch (e) { toast(e.message); } }),
            button("Show versions", async () => { try { const v = await api(`/api/teach/${s.id}/versions`); toast(v.versions.map((x) => "v" + x.version + (x.current ? " (current)" : "")).join(", ")); } catch (e) { toast(e.message); } }),
            button("Delete", async () => { try { await api(`/api/teach/${s.id}?profile_id=${encodeURIComponent(profileId())}`, { method: "DELETE" }); toast("Skill deleted"); selectTab("teach"); } catch (e) { toast(e.message); } }),
          ]),
        ]));
      }
    } catch (e) { list.appendChild(el("p", { class: "life-error", text: e.message })); }
  };

  // ---------- Routines ----------
  renderers.routines = async (box) => {
    const name = input({ placeholder: "Routine name, e.g. Bedtime", "aria-label": "Routine name" });
    const triggers = input({ placeholder: "Triggers, comma separated: bedtime, goodnight", "aria-label": "Triggers" });
    const actions = el("textarea", { rows: "4", "aria-label": "Routine actions JSON", placeholder: '[{"type":"say","text":"Time to wind down."},{"type":"timer","label":"Wind down","seconds":300}]' });
    const previewBox = el("div", { class: "life-list" });
    const list = el("div", { class: "life-list" });
    box.appendChild(card("Build a safe routine (allowlisted actions only)", [
      row([name, triggers]), actions,
      el("p", { class: "life-hint", text: "Allowed: say, briefing, open_tool, play_game, flashcards, remind, timer, focus, note, continuity, handoff. Consequential actions need confirmation; no arbitrary scripts." }),
      row([
        button("Insert example", () => { actions.value = JSON.stringify([{ type: "say", text: "Time to wind down." }, { type: "timer", label: "Wind down", seconds: 300 }], null, 2); }),
        button("Create routine", async () => {
          try {
            let parsed;
            try { parsed = JSON.parse(actions.value || "[]"); } catch { throw new Error("Actions must be valid JSON array"); }
            const r = await api("/api/routines", { method: "POST", body: JSON.stringify({ name: name.value, triggers: triggers.value.split(",").map((x) => x.trim()).filter(Boolean), actions: parsed, profile_id: profileId() }) });
            toast("Routine created" + (r.routine.consequential ? " — needs confirmation before running" : ""));
            selectTab("routines");
          } catch (e) { toast(e.message); }
        }),
      ]),
      previewBox,
    ]));
    box.appendChild(card("Your routines & receipts", [list]));
    try {
      const [r, runs] = await Promise.all([
        api(`/api/routines?profile_id=${encodeURIComponent(profileId())}`),
        api(`/api/routines/runs?profile_id=${encodeURIComponent(profileId())}&limit=5`),
      ]);
      list.innerHTML = "";
      if (!r.routines.length) list.appendChild(el("p", { class: "life-hint", text: "No routines yet." }));
      for (const rt of r.routines) {
        list.appendChild(el("div", { class: "life-item" }, [
          el("div", {}, [el("strong", { text: rt.name }), el("span", { class: "life-meta", text: ` · triggers: ${rt.triggers.join(", ") || "none"}${rt.consequential ? " · confirmation required" : ""}` })]),
          pre(JSON.stringify(rt.actions)),
          row([
            button("Preview", async () => { try { const p = await api(`/api/routines/${rt.id}/preview`); previewBox.innerHTML = ""; previewBox.appendChild(pre(p.steps.map((s) => `${s.index + 1}. ${s.description}${s.consequential ? " [confirm]" : ""}`).join("\n"))); } catch (e) { toast(e.message); } }),
            button("Run", async () => { try { const res = await api(`/api/routines/${rt.id}/run`, { method: "POST", body: JSON.stringify({ confirmed: false, device_id: deviceId(), profile_id: profileId() }) }); toast(res.receipt || res.status); if (res.status === "needs_confirmation" && previewBox) previewBox.appendChild(pre(JSON.stringify(res.preview.steps.map((s) => s.description)))); selectTab("routines"); } catch (e) { toast(e.message); } }),
            button("Confirm & run", async () => { if (!global.confirm(`Run routine '${rt.name}'?`)) return; try { const res = await api(`/api/routines/${rt.id}/run`, { method: "POST", body: JSON.stringify({ confirmed: true, device_id: deviceId(), profile_id: profileId() }) }); toast(res.receipt); selectTab("routines"); } catch (e) { toast(e.message); } }),
            button("Delete", async () => { try { await api(`/api/routines/${rt.id}?profile_id=${encodeURIComponent(profileId())}`, { method: "DELETE" }); toast("Routine deleted"); selectTab("routines"); } catch (e) { toast(e.message); } }),
          ]),
        ]));
      }
      for (const run of runs.runs || []) {
        list.appendChild(el("div", { class: "life-item life-receipt" }, [el("strong", { text: `Receipt: ${run.status}` }), el("div", { class: "life-meta", text: run.receipt })]));
      }
    } catch (e) { list.appendChild(el("p", { class: "life-error", text: e.message })); }
  };

  // ---------- Offline tools ----------
  renderers.tools = async (box) => {
    const clock = el("div", { class: "life-clock", "aria-live": "off", text: "--:--:--" });
    const tick = () => {
      const d = new Date();
      clock.textContent = d.toLocaleTimeString() + " · " + d.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    };
    tick(); clearInterval(renderers._clock); renderers._clock = setInterval(tick, 1000);
    // Local timers
    const timerLabel = input({ placeholder: "Timer label (works offline)", "aria-label": "Timer label" });
    const timerSecs = input({ type: "number", min: "1", value: "300", placeholder: "Seconds", "aria-label": "Timer seconds" });
    const timerList = el("div", { class: "life-list" });
    function renderTimers() {
      const now = Date.now();
      let timers = getLocalTimers();
      let changed = false;
      const out = [];
      for (const t of timers) {
        if (t.status === "active" && t.dueAt <= now) {
          t.status = "done"; changed = true; beep();
          toast(`Timer done: ${t.label}`);
        }
        out.push(t);
      }
      if (changed) { setLocalTimers(out); timers = out; }
      timerList.innerHTML = "";
      if (!timers.length) timerList.appendChild(el("p", { class: "life-hint", text: "No local timers." }));
      for (const t of timers) {
        const left = Math.max(0, Math.round((t.dueAt - now) / 1000));
        timerList.appendChild(el("div", { class: "life-item" }, [
          el("span", { text: `${t.label}: ${t.status === "active" ? left + "s left" : t.status}` }),
          row([button("Cancel", () => { setLocalTimers(getLocalTimers().map((x) => x.id === t.id ? { ...x, status: "cancelled" } : x)); renderTimers(); })]),
        ]));
      }
    }
    renderTimers(); clearInterval(renderers._timerInt); renderers._timerInt = setInterval(() => { if (!root.hidden && activeTab === "tools") renderTimers(); }, 1000);
    // Notes (local first + sync queue)
    const noteInput = el("textarea", { rows: "2", placeholder: "Quick note (saved offline; syncs when online)", "aria-label": "Note content" });
    const notesList = el("div", { class: "life-list" });
    function renderNotes() {
      const notes = getNotes();
      notesList.innerHTML = "";
      if (!notes.length) notesList.appendChild(el("p", { class: "life-hint", text: "No notes yet." }));
      for (const n of notes) {
        notesList.appendChild(el("div", { class: "life-item" }, [
          el("div", { text: n.content }),
          el("div", { class: "life-meta", text: (n.pending ? "On this device — waiting to sync" : "Synced") + " · " + new Date(n.updatedAt || n.createdAt || Date.now()).toLocaleString() }),
          row([
            button("Sync", async () => { try { await syncNote(n); toast("Note synced"); renderNotes(); } catch (e) { toast("Offline: " + e.message); } }),
            button("Delete", () => { setNotes(getNotes().filter((x) => x.id !== n.id)); renderNotes(); }),
          ]),
        ]));
      }
    }
    async function syncNote(n) {
      const r = await api("/api/notes", { method: "POST", body: JSON.stringify({ content: n.content, profile_id: profileId(), device_id: deviceId(), client_id: n.id }) });
      setNotes(getNotes().map((x) => x.id === n.id ? { ...x, pending: false, serverId: r.note && r.note.id } : x));
      return r;
    }
    async function addLocalNote() {
      const text = noteInput.value.trim();
      if (!text) return;
      const n = { id: (global.crypto && crypto.randomUUID) ? crypto.randomUUID() : "n-" + Date.now(), content: text, createdAt: Date.now(), updatedAt: Date.now(), pending: true };
      setNotes([n, ...getNotes()]); noteInput.value = ""; renderNotes();
      try { await syncNote(n); renderNotes(); toast("Note saved and synced"); } catch { toast("Note saved offline on this device"); renderNotes(); }
    }
    renderNotes();
    // Calculator
    const calcInput = input({ placeholder: "e.g. (12 + 8) / 4 * 3^2", "aria-label": "Calculator expression" });
    const calcOut = el("div", { class: "life-output", "aria-live": "polite", text: "Result: —" });
    // Unit conversion
    const convCat = el("select", { "aria-label": "Conversion category" }, Object.keys({ ...UNITS, temperature: {} }).map((c) => el("option", { value: c, text: c })));
    const convFrom = el("select", { "aria-label": "From unit" });
    const convTo = el("select", { "aria-label": "To unit" });
    const convVal = input({ type: "number", value: "1", "aria-label": "Value" });
    const convOut = el("div", { class: "life-output", "aria-live": "polite", text: "Result: —" });
    function fillUnits() {
      const cat = convCat.value;
      const units = cat === "temperature" ? ["C", "F", "K"] : Object.keys(UNITS[cat]);
      convFrom.innerHTML = ""; convTo.innerHTML = "";
      for (const u of units) { convFrom.appendChild(el("option", { value: u, text: u })); convTo.appendChild(el("option", { value: u, text: u })); }
      convTo.value = units[Math.min(1, units.length - 1)];
    }
    convCat.addEventListener("change", fillUnits); fillUnits();
    box.appendChild(card("Clock & local tools (works offline)", [clock]));
    box.appendChild(card("Local timer", [row([timerLabel, timerSecs, button("Start timer", () => {
      if (!timerLabel.value.trim() || !(Number(timerSecs.value) > 0)) { toast("Enter a label and seconds"); return; }
      setLocalTimers([{ id: "t-" + Date.now(), label: timerLabel.value.trim(), dueAt: Date.now() + Number(timerSecs.value) * 1000, status: "active" }, ...getLocalTimers()]);
      timerLabel.value = ""; renderTimers();
    })]), timerList]));
    box.appendChild(card("Notes (offline queue)", [noteInput, row([button("Save note", addLocalNote)]), notesList]));
    box.appendChild(card("Calculator", [row([calcInput, button("Calculate", () => { try { calcOut.textContent = "Result: " + safeCalculate(calcInput.value); } catch (e) { calcOut.textContent = "Error: " + e.message; } })]), calcOut]));
    box.appendChild(card("Unit conversion", [row([convCat, convVal]), row([convFrom, button("to", () => { const a = convFrom.value; convFrom.value = convTo.value; convTo.value = a; }), convTo, button("Convert", () => { try { convOut.textContent = "Result: " + Number(convertUnit(convCat.value, convFrom.value, convTo.value, convVal.value).toFixed(6)).toString() + " " + convTo.value; } catch (e) { convOut.textContent = "Error: " + e.message; } })]), convOut]));
  };

  // ---------- Flashcards ----------
  renderers.cards = async (box) => {
    let cards = getCards();
    const deckSel = el("select", { "aria-label": "Deck filter" });
    const deckInput = input({ placeholder: "Deck (e.g. Spanish)", "aria-label": "Deck name" });
    const subjectInput = input({ placeholder: "Subject/category (optional)", "aria-label": "Subject" });
    const front = input({ placeholder: "Front / question", "aria-label": "Card front" });
    const back = input({ placeholder: "Back / answer", "aria-label": "Card back" });
    const reviewBox = el("div", { class: "life-card-body" });
    const importArea = el("textarea", { rows: "3", placeholder: 'Import JSON deck: {"deck":"Spanish","cards":[{"front":"hola","back":"hello","subject":"basics"}]}', "aria-label": "Import deck JSON" });
    const dueCount = el("span", { class: "life-meta", text: "" });
    function refreshDecks() {
      const decks = Array.from(new Set(cards.map((c) => c.deck || "default")));
      deckSel.innerHTML = "";
      deckSel.appendChild(el("option", { value: "", text: "All decks" }));
      for (const d of decks) deckSel.appendChild(el("option", { value: d, text: d }));
      deckSel.value = renderers._deck || "";
      renderers._deck = deckSel.value;
    }
    function dueCards() {
      const now = Date.now();
      return cards.filter((c) => (!renderers._deck || c.deck === renderers._deck) && (c.dueAt || 0) <= now);
    }
    function showReview() {
      const due = dueCards();
      dueCount.textContent = `${cards.length} cards · ${due.length} due now · stored on this device`;
      reviewBox.innerHTML = "";
      if (!due.length) {
        reviewBox.appendChild(el("p", { class: "life-hint", text: cards.length ? "All caught up for now." : "Add a card or import a deck to start studying." }));
        return;
      }
      const c = due[0];
      const answer = el("div", { class: "life-answer", hidden: true, text: c.back });
      reviewBox.appendChild(el("div", { class: "life-prompt", text: c.front }));
      reviewBox.appendChild(el("div", { class: "life-meta", text: `${c.deck || "default"} · ${c.subject || "general"}` }));
      const gradeRow = row([
        button("Show answer", () => { answer.hidden = false; }),
        ...SRS_GRADES.map((g) => button(g[0].toUpperCase() + g.slice(1), () => {
          cards = cards.map((x) => x.id === c.id ? { ...srsUpdate(x, g), id: x.id, front: x.front, back: x.back, deck: x.deck, subject: x.subject } : x);
          setCards(cards); save(LS.cards, cards); showReview();
        }, { disabled: true })),
      ]);
      const btns = gradeRow.querySelectorAll("button");
      for (let i = 1; i < btns.length; i++) {
        btns[i].disabled = true;
        btns[i].addEventListener("click", () => { answer.hidden = false; });
      }
      reviewBox.appendChild(gradeRow);
      reviewBox.appendChild(answer);
      // Once revealed, enable grading.
      const showBtn = btns[0];
      showBtn.addEventListener("click", () => {
        answer.hidden = false;
        for (let i = 1; i < btns.length; i++) btns[i].disabled = false;
      });
    }
    // Fix: grading buttons use direct handlers and start disabled until reveal.
    function showReviewFixed() {
      const due = dueCards();
      dueCount.textContent = `${cards.length} cards · ${due.length} due now · stored on this device`;
      reviewBox.innerHTML = "";
      if (!due.length) {
        reviewBox.appendChild(el("p", { class: "life-hint", text: cards.length ? "All caught up for now." : "Add a card or import a deck to start studying." }));
        return;
      }
      const c = due[0];
      const answer = el("div", { class: "life-answer", hidden: true, text: c.back });
      const grades = SRS_GRADES.map((g) => button(g[0].toUpperCase() + g.slice(1), () => {
        cards = cards.map((x) => x.id === c.id ? { ...srsUpdate(x, g), id: x.id, front: x.front, back: x.back, deck: x.deck, subject: x.subject } : x);
        setCards(cards); showReviewFixed();
      }, { disabled: true }));
      const reveal = button("Show answer", () => {
        answer.hidden = false;
        for (const g of grades) g.disabled = false;
      });
      reviewBox.appendChild(el("div", { class: "life-prompt", text: c.front }));
      reviewBox.appendChild(el("div", { class: "life-meta", text: `${c.deck || "default"} · ${c.subject || "general"}` }));
      reviewBox.appendChild(answer);
      reviewBox.appendChild(row([reveal, ...grades]));
    }
    deckSel.addEventListener("change", () => { renderers._deck = deckSel.value; showReviewFixed(); });
    refreshDecks(); showReviewFixed();
    box.appendChild(card("Flashcards — spaced repetition", [
      row([deckSel, dueCount]),
      reviewBox,
      row([front, back]), row([deckInput, subjectInput, button("Add card", () => {
        if (!front.value.trim() || !back.value.trim()) { toast("Front and back are required"); return; }
        cards = [{ id: "c-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6), front: front.value.trim(), back: back.value.trim(), deck: (deckInput.value || "default").trim(), subject: subjectInput.value.trim(), ease: 2.5, interval: 0, reps: 0, lapses: 0, dueAt: Date.now(), createdAt: Date.now() }, ...cards];
        setCards(cards); front.value = ""; back.value = ""; refreshDecks(); showReviewFixed(); toast("Card added");
      })]),
      el("div", { class: "life-label", text: "Import / export user-created decks" }),
      importArea,
      row([
        button("Import deck", () => {
          try {
            const data = JSON.parse(importArea.value);
            const deck = String(data.deck || "imported").trim();
            if (!Array.isArray(data.cards) || !data.cards.length) throw new Error("cards array required");
            const added = data.cards.map((c, i) => {
              if (!c || !String(c.front || "").trim() || !String(c.back || "").trim()) throw new Error("card " + i + " needs front/back");
              return { id: "c-" + Date.now() + "-" + i, front: String(c.front).trim(), back: String(c.back).trim(), deck, subject: String(c.subject || "").trim(), ease: 2.5, interval: 0, reps: 0, lapses: 0, dueAt: Date.now(), createdAt: Date.now() };
            });
            cards = [...added, ...cards]; setCards(cards); refreshDecks(); showReviewFixed(); toast(`Imported ${added.length} cards into '${deck}'`);
          } catch (e) { toast("Import failed: " + e.message); }
        }),
        button("Export current deck", () => {
          const deck = renderers._deck || "default";
          const list = cards.filter((c) => c.deck === deck);
          const data = { format: "kpc-flashcards-v1", deck, exportedAt: Date.now(), cards: list.map((c) => ({ front: c.front, back: c.back, subject: c.subject || "" })) };
          importArea.value = JSON.stringify(data, null, 2);
          const blob = new Blob([importArea.value], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob); a.download = `pocket-flashcards-${deck}.json`; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          toast(`Exported ${list.length} cards from '${deck}'`);
        }),
        button("Sync to companion", async () => {
          try {
            const deck = renderers._deck || "default";
            const list = cards.filter((c) => c.deck === deck);
            const r = await api("/api/flashcards/import", { method: "POST", body: JSON.stringify({ deck, profile_id: profileId(), replace: false, cards: list.map((c) => ({ front: c.front, back: c.back, subject: c.subject || "" })) }) });
            toast(`Synced ${r.imported} cards to server deck '${r.deck}'`);
          } catch (e) { toast("Offline — cards remain on this device: " + e.message); }
        }),
      ]),
    ]));
  };

  // ---------- Devices & handoff ----------
  renderers.devices = async (box) => {
    const codeBox = el("div", { class: "life-list" });
    const acceptInput = input({ placeholder: "Enter 6-character handoff code", "aria-label": "Handoff code" });
    const presenceBox = el("div", { class: "life-list" });
    const receiptBox = el("div", { class: "life-list" });
    const bridgeText = input({ placeholder: "Text to preview for Samwise Bridge", "aria-label": "Bridge preview text" });
    box.appendChild(card("Handoff this conversation", [
      row([
        button("Create handoff code", async () => {
          try {
            const conv = K.getConversationId ? K.getConversationId() : "";
            const r = await api("/api/handoff", { method: "POST", body: JSON.stringify({ conversation_id: conv, profile_id: profileId(), from_device: deviceId() }) });
            codeBox.innerHTML = "";
            codeBox.appendChild(el("div", { class: "life-code", text: r.code }));
            codeBox.appendChild(row([button("Copy code", () => copyText(r.code)), el("span", { class: "life-meta", text: `Expires ${new Date(r.expires_at * 1000).toLocaleTimeString()} · single use` })]));
          } catch (e) { toast(e.message); }
        }),
        acceptInput,
        button("Accept code on this device", async () => {
          try {
            const r = await api("/api/handoff/accept", { method: "POST", body: JSON.stringify({ code: acceptInput.value.trim().toUpperCase(), device_id: deviceId(), profile_id: profileId(), label: S.deviceLabel || deviceId() }) });
            if (K.setConversationId) K.setConversationId(r.conversation_id);
            try { localStorage.setItem("kpc.conversationId", r.conversation_id); } catch {}
            toast("Handoff accepted — conversation " + r.conversation_id.slice(0, 8) + " is now active on this device");
            acceptInput.value = ""; selectTab("devices");
          } catch (e) { toast(e.message); }
        }),
      ]),
      codeBox,
      el("p", { class: "life-hint", text: "A code transfers the conversation, summary, open loops and reminders to one target device. The target becomes the active speaker; stale or reused codes are rejected." }),
    ]));
    const claim = button("Take active speaker", async () => { try { await api("/api/devices/presence", { method: "POST", body: JSON.stringify({ device_id: deviceId(), profile_id: profileId(), label: S.deviceLabel || deviceId(), conversation_id: K.getConversationId ? K.getConversationId() : null, active_speaker: true }) }); toast("This device is active speaker"); selectTab("devices"); } catch (e) { toast("Another device is active: " + e.message); } });
    const release = button("Release speaker", async () => { try { await api("/api/devices/presence", { method: "POST", body: JSON.stringify({ device_id: deviceId(), profile_id: profileId(), label: S.deviceLabel || deviceId(), active_speaker: false }) }); toast("Speaker released"); selectTab("devices"); } catch (e) { toast(e.message); } });
    box.appendChild(card("Active device & speaker", [row([claim, release, button("Refresh", () => selectTab("devices"))]), presenceBox]));
    box.appendChild(card("Bridge receipts", [
      row([bridgeText, button("Preview Samwise send", async () => { try { const r = await api("/api/companion/bridge/preview", { method: "POST", body: JSON.stringify({ text: bridgeText.value }) }); toast("Will send via Samwise Bridge: " + r.text.slice(0, 80) + " (requires approval)"); } catch (e) { toast(e.message); } })]),
      receiptBox,
    ]));
    try {
      const [p, rec] = await Promise.all([
        api(`/api/handoff/state?profile_id=${encodeURIComponent(profileId())}&device_id=${encodeURIComponent(deviceId())}`),
        api("/api/samwise/receipts?limit=10"),
      ]);
      presenceBox.innerHTML = "";
      const devices = p.devices || [];
      if (!devices.length) presenceBox.appendChild(el("p", { class: "life-hint", text: "No device presence yet." }));
      for (const d of devices) presenceBox.appendChild(el("div", { class: "life-item" }, [el("strong", { text: (d.label || d.device_id) + (d.active_speaker ? " · ACTIVE SPEAKER" : "") }), el("span", { class: "life-meta", text: ` · ${d.online ? "online" : "offline"} · ${d.conversation_id || "no conversation"}` })]));
      receiptBox.innerHTML = "";
      if (!(rec.receipts || []).length) receiptBox.appendChild(el("p", { class: "life-hint", text: "No Bridge receipts yet." }));
      for (const r of rec.receipts || []) receiptBox.appendChild(el("div", { class: "life-item" }, [el("strong", { text: `${r.direction} ${r.action}: ${r.result_status}` }), el("div", { class: "life-meta", text: r.text })]));
    } catch (e) { presenceBox.appendChild(el("p", { class: "life-error", text: e.message })); }
  };

  // ---------- Compare Observations ----------
  let compareStream = null;
  let compareVideo = null;
  let compareA = null;
  let compareB = null;
  let compareSource = "camera";
  function stopCompareStream() {
    try { if (compareStream) compareStream.getTracks().forEach((t) => t.stop()); } catch {}
    compareStream = null;
    if (compareVideo) compareVideo.srcObject = null;
  }
  async function grabCompareFrame() {
    try {
      if (compareSource === "screen") {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error("Screen capture unavailable");
        compareStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      } else {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Camera unavailable");
        compareStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1024 } }, audio: false });
      }
      if (!compareVideo) {
        compareVideo = el("video", { class: "life-compare-video", playsinline: true, muted: true, autoplay: true });
        const host = document.getElementById("lifeCompareVideoHost");
        if (host) host.appendChild(compareVideo);
      }
      compareVideo.srcObject = compareStream;
      await compareVideo.play().catch(() => {});
      for (let i = 0; i < 30 && !compareVideo.videoWidth; i++) await sleep(100);
      if (!compareVideo.videoWidth) throw new Error("No video frame available");
      await sleep(250);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1024 / Math.max(compareVideo.videoWidth, compareVideo.videoHeight));
      canvas.width = Math.round(compareVideo.videoWidth * scale);
      canvas.height = Math.round(compareVideo.videoHeight * scale);
      canvas.getContext("2d").drawImage(compareVideo, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob) throw new Error("Could not encode snapshot");
      return blob;
    } finally {
      stopCompareStream();
    }
  }
  renderers.compare = async (box) => {
    const status = el("div", { class: "life-live", "aria-live": "polite", text: "No snapshots yet. Images are sent only when you press Capture, and are not saved." });
    const question = input({ placeholder: "What should I compare? (default: what visibly changed?)", "aria-label": "Compare question" });
    const mode = el("select", { "aria-label": "Compare mode" }, [
      el("option", { value: "object", text: "Objects / equipment" }),
      el("option", { value: "label", text: "Labels / text" }),
      el("option", { value: "screen", text: "Shared screen" }),
    ]);
    const source = el("select", { "aria-label": "Snapshot source" }, [
      el("option", { value: "camera", text: "Camera (explicit snapshot)" }),
      el("option", { value: "screen", text: "Choose a screen/tab (explicit snapshot)" }),
    ]);
    const preview = el("div", { class: "life-compare-previews" });
    const videoHost = el("div", { id: "lifeCompareVideoHost", class: "life-compare-previews" });
    const result = el("div", { class: "life-result-box", "aria-live": "polite" });
    const snapA = el("img", { alt: "Snapshot A (memory only)", class: "life-thumb", hidden: true });
    const snapB = el("img", { alt: "Snapshot B (memory only)", class: "life-thumb", hidden: true });
    preview.appendChild(el("div", {}, [el("div", { class: "life-meta", text: "A · before" }), snapA]));
    preview.appendChild(el("div", {}, [el("div", { class: "life-meta", text: "B · after" }), snapB]));
    function showBlob(blob, img) {
      if (img.src) { try { URL.revokeObjectURL(img.src); } catch {} }
      img.src = URL.createObjectURL(blob); img.hidden = false;
    }
    box.appendChild(card("Compare Observations", [
      el("p", { class: "life-hint", text: "Take two explicitly requested snapshots. The camera/screen is released after each capture. Images are transient; nothing is saved unless you explicitly choose to save context." }),
      row([source, mode]), question,
      row([
        button("Capture snapshot A", async () => {
          compareSource = source.value;
          try { status.textContent = "Opening " + compareSource + " for snapshot A…"; const blob = await grabCompareFrame(); compareA = blob; showBlob(blob, snapA); status.textContent = "Snapshot A captured in memory. Hardware released."; } catch (e) { status.textContent = "Snapshot A not captured: " + e.message; }
        }),
        button("Capture B & compare", async () => {
          compareSource = source.value;
          if (!compareA) { toast("Capture snapshot A first"); return; }
          try {
            status.textContent = "Opening " + compareSource + " for snapshot B…";
            compareB = await grabCompareFrame();
            showBlob(compareB, snapB);
            status.textContent = "Comparing two snapshots on Portable…";
            const fd = new FormData();
            fd.append("image_a", compareA, "before.jpg");
            fd.append("image_b", compareB, "after.jpg");
            fd.append("question", question.value || "What visibly changed between these two snapshots?");
            fd.append("mode", mode.value);
            fd.append("profile_id", profileId());
            fd.append("device_id", deviceId());
            const r = await api("/api/vision/compare", { method: "POST", body: fd });
            result.textContent = r.answer || "No change description returned.";
            status.textContent = "Compare complete · frames not retained · hardware released." + (r.identical ? " Identical image data." : "");
          } catch (e) { status.textContent = "Compare failed: " + e.message; result.textContent = ""; }
        }),
        button("Clear & stop", () => {
          stopCompareStream(); compareA = null; compareB = null; snapA.hidden = true; snapB.hidden = true; snapA.removeAttribute("src"); snapB.removeAttribute("src"); result.textContent = ""; status.textContent = "Cleared. Hardware released; nothing stored."; compareVideo = null;
        }),
      ]),
      status, preview, videoHost, result,
    ]));
  };

  // ---------- Accessibility & modes ----------
  renderers.access = async (box) => {
    const ui = load(LS.ui, { largeText: false, highContrast: false, captions: true });
    function applyUi() {
      document.body.classList.toggle("life-large-text", !!ui.largeText);
      document.body.classList.toggle("life-high-contrast", !!ui.highContrast);
      document.body.dataset.subs = ui.captions === false ? "0" : "1";
      save(LS.ui, ui);
      if (K.settings) { K.settings.showSubtitles = ui.captions !== false; if (K.saveSettings) K.saveSettings(K.settings); }
    }
    applyUi();
    const large = el("input", { type: "checkbox", checked: !!ui.largeText, onchange: (e) => { ui.largeText = e.target.checked; applyUi(); } });
    const contrast = el("input", { type: "checkbox", checked: !!ui.highContrast, onchange: (e) => { ui.highContrast = e.target.checked; applyUi(); } });
    const caps = el("input", { type: "checkbox", checked: ui.captions !== false, onchange: (e) => { ui.captions = e.target.checked; applyUi(); } });
    const quiet = el("input", { type: "checkbox", checked: !!S.quietMode, onchange: (e) => { S.quietMode = e.target.checked; if (K.saveSettings) K.saveSettings(S); try { K.face && K.face.setQuietMode && K.face.setQuietMode(e.target.checked); } catch {} document.body.dataset.quiet = e.target.checked ? "1" : "0"; } });
    box.appendChild(card("Readability & modes", [
      el("label", {}, [large, " Larger text"]),
      el("label", {}, [contrast, " High contrast"]),
      el("label", {}, [caps, " Captions / spoken subtitles"]),
      el("label", {}, [quiet, " Quiet mode (less animation and no spontaneous speech)"]),
      row([
        button("Repeat last reply", () => {
          const bubbles = document.querySelectorAll("#transcript .msg.assistant, #transcript .assistant, #transcript > div");
          let text = "";
          for (let i = bubbles.length - 1; i >= 0; i--) { const t = (bubbles[i].textContent || "").trim(); if (t) { text = t; break; } }
          if (!text) { toast("No assistant reply to repeat yet"); return; }
          try { if (K.speech && K.speech.enqueue) K.speech.enqueue(text); else toast("Voice unavailable"); } catch { toast("Voice unavailable"); }
        }),
        button("Clear UI overrides", () => { ui.largeText = false; ui.highContrast = false; ui.captions = true; applyUi(); selectTab("access"); }),
      ]),
      el("p", { class: "life-hint", text: "Keyboard: Tab moves between controls, Enter/Space activates buttons, Escape closes this panel or the active drawer. All buttons have real actions." }),
    ]));
    box.appendChild(card("Expressiveness per device", [
      el("p", { class: "life-hint", text: "Emotion and attention settings are saved per device. Camera frames never enter memory." }),
      row([
        button("Preview curious", () => previewEmotion("tone_uncertain")),
        button("Preview celebration", () => previewEmotion("success")),
        button("Preview repair", () => previewEmotion("repair")),
      ]),
    ]));
  };
  function previewEmotion(ev) {
    try {
      const eng = global.KPC && K.emotion;
      if (eng) { eng.event(ev); toast("Expression preview: " + ev); }
      else if (K.face) { K.face.setEmotion(ev === "success" ? "excitement" : ev === "repair" ? "happiness" : "confusion", true); toast("Expression preview: " + ev); }
    } catch { toast("Preview unavailable"); }
  }

  // Add a real Launcher button to the footer controls.
  function mountLauncher() {
    const controls = document.getElementById("controls");
    if (!controls || document.getElementById("lifeBtn")) return;
    const b = el("button", { id: "lifeBtn", type: "button", text: "Life 2.1", title: "Briefing, memory proposals, routines, teachable skills, offline tools, flashcards and handoff", onclick: (ev) => { ev.stopPropagation(); openPanel("briefing"); } });
    controls.appendChild(b);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { mountLauncher(); applyStoredUi(); });
  else { mountLauncher(); applyStoredUi(); }
  function applyStoredUi() {
    const ui = load(LS.ui, {});
    document.body.classList.toggle("life-large-text", !!ui.largeText);
    document.body.classList.toggle("life-high-contrast", !!ui.highContrast);
  }

  global.KPCLifeTools = {
    open: openPanel,
    close: closePanel,
    safeCalculate,
    convertUnit,
    srsUpdate,
    units: UNITS,
    grades: SRS_GRADES,
    offlineNotes: getNotes,
    version: "2.1.0-dev1",
  };
})(typeof window !== "undefined" ? window : globalThis);
