/** Pocket Companion 2.3 — Desk Life Mode.
 * Clock, focus timer, reminders, briefing, lab readiness and system status.
 * Quiet companion: no automatic speech.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.KPCModes) return;
  const global = window;

  let runtime = null;

  function pad(n) { return String(n).padStart(2, "0"); }

  function fmtClock(date, use12, showSeconds) {
    let h = date.getHours();
    const m = pad(date.getMinutes());
    const s = pad(date.getSeconds());
    let suffix = "";
    if (use12) {
      suffix = h >= 12 ? " PM" : " AM";
      h = h % 12 || 12;
    } else {
      h = pad(h);
    }
    return `${h}:${m}${showSeconds ? ":" + s : ""}${suffix}`;
  }

  function fmtRemaining(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${pad(m)}:${pad(s)}`;
  }

  function fmtDue(ts) {
    if (!ts) return "";
    const d = new Date(Number(ts) * 1000);
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  window.KPCModes.register({
    id: "desk",
    name: "Desk",
    icon: "🖥️",
    tagline: "Clock, focus timer, reminders, lab and system status.",
    async activate(ctx) {
      const el = ctx.el;
      const state0 = ctx.getState("focus", null);
      const rt = {
        tab: null,
        clockTimer: null,
        pollTimer: null,
        statusTimer: null,
        focus: state0 && typeof state0 === "object" ? state0 : { duration: 1500, remaining: 1500, endAt: 0, running: false },
        clock12: ctx.getState("clock12", false),
        showSeconds: ctx.getState("showSeconds", true),
        quiet: ctx.getState("quiet", false),
        meeting: false,
        manualCall: false,
        quietOwned: false,
        completing: false,
        reminderShown: new Set(),
      };
      runtime = rt;

      const page = el("div", { class: "lm-page desk-page" });
      ctx.root.appendChild(page);

      // ---- Hero clock ----
      const clockEl = el("div", { class: "desk-clock", "aria-live": "off", "aria-label": "Current time" });
      const dateEl = el("div", { class: "desk-date" });
      const quietPill = el("span", { class: "lm-pill", text: "Quiet companion" });
      const btn12 = el("button", { type: "button", "aria-pressed": rt.clock12 ? "true" : "false", text: "12-hour" });
      const btnSec = el("button", { type: "button", "aria-pressed": rt.showSeconds ? "true" : "false", text: "Seconds" });
      const btnQuiet = el("button", { type: "button", "aria-pressed": rt.quiet ? "true" : "false", text: "Quiet on" });
      const hero = el("section", { class: "lm-hero desk-hero" }, [
        el("div", { class: "desk-hero-top" }, [clockEl, el("div", {}, [dateEl, quietPill])]),
        el("div", { class: "lm-row" }, [btn12, btnSec, btnQuiet]),
        el("p", { class: "lm-muted", text: "Desk stays quiet while you work. It only speaks when you ask." }),
      ]);
      page.appendChild(hero);

      function renderClock() {
        clockEl.textContent = fmtClock(new Date(), rt.clock12, rt.showSeconds);
        dateEl.textContent = new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        quietPill.textContent = rt.quiet ? "Quiet companion · on" : "Quiet companion · normal";
        quietPill.className = "lm-pill " + (rt.quiet ? "ok" : "");
        btn12.setAttribute("aria-pressed", rt.clock12 ? "true" : "false");
        btnSec.setAttribute("aria-pressed", rt.showSeconds ? "true" : "false");
        btnQuiet.setAttribute("aria-pressed", rt.quiet ? "true" : "false");
        btnQuiet.textContent = rt.quiet ? "Quiet on" : "Quiet off";
      }
      btn12.addEventListener("click", () => {
        rt.clock12 = !rt.clock12;
        ctx.setState("clock12", rt.clock12);
        renderClock();
      });
      btnSec.addEventListener("click", () => {
        rt.showSeconds = !rt.showSeconds;
        ctx.setState("showSeconds", rt.showSeconds);
        renderClock();
      });
      btnQuiet.addEventListener("click", () => {
        rt.quiet = !rt.quiet;
        if (!rt.quiet) { rt.meeting = false; rt.manualCall = false; }
        ctx.setState("quiet", rt.quiet);
        applyQuiet();
        renderClock();
        updateQuietCard();
        ctx.toast(rt.quiet ? "Quiet mode on — unsolicited speech and loud sounds are suppressed" : "Normal audio restored");
      });

      // ---- Quiet Desk / Meeting mode ----
      const quietStatus = el("p", { id: "quietStatus", class: "lm-muted", "aria-live": "polite", text: "Normal audio" });
      const qNormal = el("button", { type: "button", class: "desk-quiet-normal", text: "Normal audio", onclick: () => setQuietDesk(false) });
      const qQuiet = el("button", { type: "button", class: "desk-quiet-on", text: "Quiet on", onclick: () => setQuietDesk(true, { meeting: false, manualCall: false }) });
      const qMeet = el("button", { type: "button", "aria-pressed": "false", text: "Meeting mode: OFF", onclick: () => setQuietDesk(true, { meeting: !rt.meeting, manualCall: false }) });
      const qCall = el("button", { type: "button", "aria-pressed": "false", text: "In a call: OFF", onclick: () => setQuietDesk(true, { meeting: rt.meeting, manualCall: !rt.manualCall }) });
      const k0 = global.KPC || {};
      const volRange = el("input", { type: "range", min: "0.25", max: "1.3", step: "0.05", value: String(k0.settings && k0.settings.voiceVolume != null ? k0.settings.voiceVolume : 1), "aria-label": "Quiet mode volume", id: "deskQuietVolume" });
      const volVal = el("span", { class: "lm-muted", text: Math.round((Number(volRange.value) || 1) * 100) + "%" });
      const hintBox = el("input", { type: "checkbox", id: "deskCallHintToggle", "aria-label": "Local call hint from microphone level only" });
      const hintNote = el("p", { class: "lm-muted", text: "Optional call hint checks microphone loudness over time only. No call content, words, or recordings are captured or sent." });
      const hintStatus = el("span", { class: "lm-muted", "aria-live": "polite", text: "Call hint off" });
      const suggestList = el("ul", { class: "lm-list desk-suggestions", "aria-live": "polite" });
      const quietCard = el("section", { class: "lm-card desk-card desk-wide desk-quiet-card", "aria-label": "Quiet Desk and Meeting mode" }, [
        el("h3", { text: "Quiet Desk & Meeting mode" }),
        quietStatus,
        el("div", { class: "lm-row desk-quiet-actions" }, [qNormal, qQuiet, qMeet, qCall]),
        el("div", { class: "lm-row" }, [el("label", { for: "deskQuietVolume", text: "Volume" }), volRange, volVal]),
        el("div", { class: "lm-row" }, [el("label", {}, [hintBox, " Local call hint (mic level only)"]), hintStatus]),
        hintNote,
        el("h3", { text: "Useful suggestions" }),
        suggestList,
      ]);
      page.appendChild(quietCard);

      function currentQuiet() {
        const k = global.KPC || {};
        if (k.getQuietState) {
          try { return k.getQuietState(); } catch {}
        }
        return { active: !!rt.quiet, meeting: !!rt.meeting, manualCall: !!rt.manualCall, callHint: false, inCall: !!(rt.meeting || rt.manualCall), hintEnabled: false, hintRunning: false };
      }
      function setQuietDesk(on, o) {
        o = o || {};
        const was = currentQuiet().active;
        rt.quiet = !!on;
        if (o.meeting !== undefined) rt.meeting = !!o.meeting;
        if (o.manualCall !== undefined) rt.manualCall = !!o.manualCall;
        if (on && !was) rt.quietOwned = true;
        if (!on) { rt.meeting = false; rt.manualCall = false; }
        ctx.setState("quiet", rt.quiet);
        applyQuiet();
        renderClock();
        updateQuietCard();
        const qs = currentQuiet();
        ctx.toast(!qs.active ? "Normal audio restored" : qs.inCall ? "Call active — spoken replies are off; status stays visual" : "Quiet mode on");
      }
      function applyQuiet() {
        const k = global.KPC || {};
        if (!rt.quiet) {
          try { if (k.setQuietMode && currentQuiet().active) k.setQuietMode(false); } catch {}
          rt.quietOwned = false;
          return;
        }
        try {
          if (k.setQuietMode) k.setQuietMode(true, { meeting: !!rt.meeting, manualCall: !!rt.manualCall });
          rt.quietOwned = true;
        } catch {}
      }
      function updateQuietCard() {
        const qs = currentQuiet();
        const k = global.KPC || {};
        qQuiet.setAttribute("aria-pressed", qs.active ? "true" : "false");
        qQuiet.classList.toggle("primary", !!qs.active && !qs.inCall);
        qMeet.setAttribute("aria-pressed", qs.meeting ? "true" : "false");
        qMeet.classList.toggle("primary", !!qs.meeting);
        qMeet.textContent = "Meeting mode: " + (qs.meeting ? "ON" : "OFF");
        qCall.setAttribute("aria-pressed", qs.manualCall ? "true" : "false");
        qCall.classList.toggle("primary", !!qs.manualCall);
        qCall.textContent = "In a call: " + (qs.manualCall ? "ON" : "OFF");
        quietStatus.textContent = !qs.active
          ? "Normal audio — chimes and spoken replies are on."
          : qs.inCall
            ? "Call active (meeting, manual call, or call hint) — spoken replies and sounds are off; reminders, lab status and suggestions stay visual."
            : "Quiet on — unsolicited speech and loud sounds are suppressed. Replies use lower volume.";
        if (k.settings && k.settings.voiceVolume != null) {
          const v = Number(k.settings.voiceVolume);
          if (isFinite(v)) { volRange.value = String(Math.max(0.25, Math.min(1.3, v))); volVal.textContent = Math.round(v * 100) + "%"; }
        }
        hintBox.checked = !!(qs.hintEnabled || qs.hintRunning);
        hintStatus.textContent = qs.hintRunning ? (qs.callHint ? "Call hint: possible call (level only)" : "Call hint on (level only)") : qs.hintEnabled ? "Call hint starting…" : "Call hint off";
        // Visual suggestions (no speech).
        const tips = [];
        if (qs.active && qs.inCall) tips.push("Call active: spoken replies and sounds are off. Watch reminders and lab status here.");
        else if (qs.active) tips.push("Quiet is on. Replies still appear in chat and subtitles with lower volume.");
        else tips.push("Quiet mode is ready for calls or focused work. Normal audio is restored when you leave Desk mode.");
        tips.push(rt.focus.running ? "Focus timer is running. A visual toast will show when it finishes." : "Start a focus session to protect a block of work.");
        tips.push("Reminders, lab readiness and system status stay visible here even when audio is quiet.");
        suggestList.textContent = "";
        for (const t of tips) suggestList.appendChild(el("li", { class: "lm-list-item lm-muted", text: t }));
      }
      qNormal.addEventListener("click", () => setQuietDesk(false));
      qQuiet.addEventListener("click", () => setQuietDesk(true, { meeting: false, manualCall: false }));
      volRange.addEventListener("input", () => {
        const v = Number(volRange.value);
        volVal.textContent = Math.round(v * 100) + "%";
        const k = global.KPC || {};
        try { if (k.setQuietVolume) k.setQuietVolume(v); } catch {}
      });
      hintBox.addEventListener("change", async () => {
        const k = global.KPC || {};
        try { if (k.setCallHintEnabled) await k.setCallHintEnabled(hintBox.checked); } catch {}
        updateQuietCard();
      });
      const onCallHintStatus = (ev) => {
        const d = ev && ev.detail ? ev.detail : {};
        if (!d.ok && d.reason) ctx.toast(d.reason);
        updateQuietCard();
      };
      global.addEventListener("kpc-call-hint-status", onCallHintStatus);
      ctx.onCleanup(() => { try { global.removeEventListener("kpc-call-hint-status", onCallHintStatus); } catch {} });
      // Synchronize initial state with the global quiet controller.
      const initQs = currentQuiet();
      rt.quiet = !!initQs.active;
      rt.meeting = !!initQs.meeting;
      rt.manualCall = !!initQs.manualCall;
      rt.quietOwned = false;

      const grid = el("div", { class: "lm-grid desk-grid" });
      page.appendChild(grid);

      // ---- Focus timer ----
      const focusDisplay = el("div", { class: "desk-focus-time lm-big", text: "25:00", "aria-live": "polite" });
      const focusMeta = el("div", { class: "lm-muted", text: "Focus timer" });
      const focusStartBtn = el("button", { type: "button", class: "primary", text: "Start" });
      const focusPauseBtn = el("button", { type: "button", text: "Pause" });
      const focusResetBtn = el("button", { type: "button", text: "Reset" });
      const customMin = el("input", { type: "number", min: "1", max: "240", value: "25", "aria-label": "Custom focus minutes", class: "desk-num" });
      const focusCard = el("section", { class: "lm-card desk-card" }, [
        el("h3", { text: "Focus timer" }),
        focusDisplay,
        focusMeta,
        el("div", { class: "lm-row desk-presets" }, [
          el("button", { type: "button", text: "25 min", onclick: () => setFocus(25 * 60, false) }),
          el("button", { type: "button", text: "50 min", onclick: () => setFocus(50 * 60, false) }),
          el("button", { type: "button", text: "90 min", onclick: () => setFocus(90 * 60, false) }),
        ]),
        el("div", { class: "lm-row" }, [
          el("label", { for: "deskCustomMin", text: "Custom" }),
          customMin,
          el("button", { type: "button", text: "Set", onclick: () => {
            const m = Math.max(1, Math.min(240, Number(customMin.value) || 25));
            setFocus(Math.round(m * 60), false);
          } }),
        ]),
        el("div", { class: "lm-row" }, [focusStartBtn, focusPauseBtn, focusResetBtn]),
      ]);
      grid.appendChild(focusCard);

      function persistFocus() {
        ctx.setState("focus", rt.focus);
      }
      function focusRemaining() {
        if (rt.focus.running && rt.focus.endAt) return Math.max(0, rt.focus.endAt - Date.now());
        return Math.max(0, Number(rt.focus.remaining) || 0);
      }
      function renderFocus() {
        const rem = focusRemaining();
        focusDisplay.textContent = fmtRemaining(rem);
        const mins = Math.round((rt.focus.duration || 1500) / 60);
        focusMeta.textContent = rt.focus.running
          ? `Running · ${mins} min session · ends ${new Date(rt.focus.endAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
          : rem > 0 && rem < (rt.focus.duration || 0)
            ? `Paused · ${mins} min session`
            : `${mins} min focus session ready`;
        focusStartBtn.textContent = rt.focus.running ? "Running…" : rem > 0 && rem < (rt.focus.duration || 0) ? "Resume" : "Start";
        focusStartBtn.disabled = !!rt.focus.running;
        focusPauseBtn.disabled = !rt.focus.running;
      }
      function setFocus(seconds, start) {
        rt.focus = { duration: seconds, remaining: seconds, endAt: start ? Date.now() + seconds * 1000 : 0, running: !!start };
        persistFocus();
        renderFocus();
      }
      function startFocus() {
        const rem = focusRemaining();
        if (rem <= 0) return;
        rt.focus.remaining = rem;
        rt.focus.running = true;
        rt.focus.endAt = Date.now() + rem * 1000;
        persistFocus();
        renderFocus();
      }
      function pauseFocus() {
        if (!rt.focus.running) return;
        rt.focus.remaining = focusRemaining();
        rt.focus.running = false;
        rt.focus.endAt = 0;
        persistFocus();
        renderFocus();
      }
      async function finishFocus() {
        if (rt.completing) return;
        rt.completing = true;
        rt.focus = { duration: rt.focus.duration || 1500, remaining: 0, endAt: 0, running: false };
        persistFocus();
        renderFocus();
        ctx.react("excitement", "excited");
        ctx.sound("timer_done", { event: "focus_done" });
        if (!rt.quiet) ctx.say("Focus session complete. Good work.");
        ctx.status("Focus session complete");
        rt.completing = false;
      }
      focusStartBtn.addEventListener("click", startFocus);
      focusPauseBtn.addEventListener("click", pauseFocus);
      focusResetBtn.addEventListener("click", () => {
        setFocus(rt.focus.duration || 1500, false);
        ctx.status("Focus timer reset");
      });
      rt.renderClock = renderClock;
      rt.renderFocus = renderFocus;
      rt.startFocus = startFocus;
      rt.pauseFocus = pauseFocus;
      rt.toggleQuiet = () => btnQuiet.click();
      rt.applyQuiet = applyQuiet;
      rt.updateQuietCard = updateQuietCard;
      rt.clockTimer = ctx.setInterval(() => {
        renderClock();
        if (rt.focus.running && focusRemaining() <= 0) finishFocus();
        else if (rt.focus.running) renderFocus();
      }, 500);

      // ---- Reminders ----
      const remText = el("input", { type: "text", placeholder: "Reminder text", "aria-label": "Reminder text", autocomplete: "off", class: "desk-grow" });
      const remMins = el("input", { type: "number", min: "1", max: "1440", value: "10", "aria-label": "Minutes from now", class: "desk-num" });
      const remAdd = el("button", { type: "button", class: "primary", text: "Add reminder" });
      const remList = el("ul", { class: "lm-list", "aria-live": "polite" });
      const remNote = el("div", { class: "lm-muted", text: "Reminders use the existing Pocket reminder store." });
      const remCard = el("section", { class: "lm-card desk-card" }, [
        el("h3", { text: "Reminders" }),
        el("div", { class: "lm-row" }, [remText, el("span", { class: "lm-muted", text: "in" }), remMins, el("span", { class: "lm-muted", text: "min" }), remAdd]),
        remNote,
        remList,
      ]);
      grid.appendChild(remCard);

      async function loadReminders() {
        try {
          const r = await ctx.api(`/api/reminders?device_id=${encodeURIComponent(ctx.deviceId())}&profile_id=${encodeURIComponent(ctx.profileId())}`);
          const list = r.reminders || [];
          remList.textContent = "";
          if (!list.length) {
            remList.appendChild(el("li", { class: "lm-list-item lm-muted", text: "No open reminders." }));
          }
          for (const rem of list) {
            const done = !!rem.acked_at;
            const row = el("li", { class: "lm-list-item desk-rem" + (done ? " done" : "") }, [
              el("div", { class: "desk-rem-main" }, [
                el("div", { text: rem.text }),
                el("div", { class: "lm-muted", text: `Due ${fmtDue(rem.due_at)} · ${done ? "Done" : "Open"}` }),
              ]),
              el("div", { class: "lm-row" }, [
                !done ? el("button", { type: "button", text: "Done", onclick: async () => {
                  try {
                    await ctx.api(`/api/reminders/${encodeURIComponent(rem.id)}/ack?profile_id=${encodeURIComponent(ctx.profileId())}`, { method: "POST" });
                    loadReminders();
                  } catch (e) { ctx.toast("Could not mark done: " + e.message); }
                } }) : null,
                el("button", { type: "button", class: "danger", text: "Delete", onclick: async () => {
                  try {
                    await ctx.api(`/api/reminders/${encodeURIComponent(rem.id)}?profile_id=${encodeURIComponent(ctx.profileId())}`, { method: "DELETE" });
                    loadReminders();
                  } catch (e) { ctx.toast("Could not delete: " + e.message); }
                } }),
              ]),
            ]);
            remList.appendChild(row);
          }
        } catch (e) {
          remNote.textContent = "Reminders unavailable (offline or server down): " + (e.message || e) + " — the clock and focus timer still work.";
        }
      }
      async function addReminder() {
        const text = remText.value.trim();
        if (!text) { ctx.toast("Type a reminder first"); return; }
        const mins = Math.max(1, Number(remMins.value) || 10);
        try {
          const r = await ctx.api("/api/reminders", {
            method: "POST",
            body: { text, in_seconds: mins * 60, device_id: ctx.deviceId(), profile_id: ctx.profileId() },
          });
          if (r.saved && r.reminder) {
            remText.value = "";
            ctx.toast("Reminder saved for " + fmtDue(r.reminder.due_at));
            loadReminders();
          } else ctx.toast("Reminder was not saved");
        } catch (e) { ctx.toast("Reminder not saved: " + e.message); }
      }
      remAdd.addEventListener("click", addReminder);
      remText.addEventListener("keydown", (ev) => { if (ev.key === "Enter") addReminder(); });

      async function pollDue() {
        if (!runtime) return;
        try {
          const r = await ctx.api(`/api/reminders/due?device_id=${encodeURIComponent(ctx.deviceId())}&profile_id=${encodeURIComponent(ctx.profileId())}`);
          for (const rem of r.reminders || []) {
            if (rt.reminderShown.has(rem.id)) continue;
            rt.reminderShown.add(rem.id);
            if (!rt.quiet) ctx.sound("chime", { event: "reminder_due" });
            ctx.react("curiosity", "listening");
            ctx.toast("Reminder: " + rem.text);
            ctx.status("Reminder: " + rem.text);
            loadReminders();
          }
        } catch {}
      }
      rt.pollTimer = ctx.setInterval(pollDue, 10000);

      // ---- Briefing ----
      const briefOut = el("div", { class: "desk-brief", "aria-live": "polite", text: "Loading local briefing…" });
      const briefSources = el("div", { class: "lm-chips" });
      const briefBtn = el("button", { type: "button", class: "primary", text: "Refresh briefing" });
      const briefCard = el("section", { class: "lm-card desk-card desk-wide" }, [
        el("h3", { text: "Briefing" }),
        briefBtn,
        briefOut,
        el("div", { class: "lm-label", text: "Sources" }),
        briefSources,
      ]);
      grid.appendChild(briefCard);

      async function loadBriefing() {
        briefOut.textContent = "Loading…";
        try {
          const b = await ctx.api(`/api/briefing?device_id=${encodeURIComponent(ctx.deviceId())}&profile_id=${encodeURIComponent(ctx.profileId())}`);
          briefOut.textContent = b.text || "No briefing text.";
          briefSources.textContent = "";
          for (const s of b.sources || []) {
            const ok = ["ok", "local", "configured_local", "on"].includes(s.status);
            briefSources.appendChild(el("span", { class: "lm-pill " + (ok ? "ok" : "warn"), text: `${s.name}: ${s.status}${s.connected === false ? " (not connected)" : ""}` }));
          }
          if (!(b.sources || []).length) briefSources.appendChild(el("span", { class: "lm-pill", text: "No briefing sources configured" }));
        } catch (e) {
          briefOut.textContent = "Briefing unavailable right now: " + (e.message || e) + ". Clock, focus and local tools still work.";
          briefSources.textContent = "";
        }
      }
      briefBtn.addEventListener("click", loadBriefing);

      // ---- Lab readiness ----
      const labJob = el("select", { "aria-label": "Lab readiness job type" }, [
        el("option", { value: "chat", text: "Chat / model inference" }),
        el("option", { value: "vision", text: "Vision / OCR" }),
        el("option", { value: "render", text: "Comic / audio render" }),
      ]);
      const labBtn = el("button", { type: "button", class: "primary", text: "Check lab" });
      const labOut = el("div", { class: "desk-lab", "aria-live": "polite", text: "Read-only view from configured Fleet Monitor hosts." });
      const labCard = el("section", { class: "lm-card desk-card" }, [
        el("h3", { text: "Lab readiness" }),
        el("div", { class: "lm-row" }, [labJob, labBtn]),
        labOut,
        el("p", { class: "lm-muted", text: "Read-only. Checks configured hosts only. No start, stop, model load, or move. No Station inference." }),
      ]);
      grid.appendChild(labCard);

      async function loadLab() {
        labOut.textContent = "Checking configured machines (read-only)…";
        try {
          const r = await ctx.api("/api/lab/readiness?job=" + encodeURIComponent(labJob.value));
          labOut.textContent = "";
          if (r.enabled === false) {
            labOut.appendChild(el("p", { class: "lm-muted", text: r.detail || "Lab readiness is disabled in config." }));
            return;
          }
          const job = (r.jobs || [])[0];
          if (!job) {
            labOut.appendChild(el("p", { class: "lm-muted", text: r.detail || "Lab readiness is not available." }));
            return;
          }
          if (job.answer) labOut.appendChild(el("p", { class: "desk-strong", text: job.answer }));
          if (job.recommended) {
            labOut.appendChild(el("p", { class: "lm-muted", text: "Recommended: " + job.recommended.name + (job.fallback ? " · Fallback: " + job.fallback.name : " · Fallback: none verified") }));
          } else {
            labOut.appendChild(el("p", { class: "lm-muted", text: "No machine verified for this job." }));
          }
          for (const m of job.machines || []) {
            labOut.appendChild(el("div", { class: "desk-line", text: `• ${m.name} — ${m.status}: ${m.reason || ""}` }));
          }
        } catch (e) {
          labOut.textContent = "Lab readiness unavailable: " + (e.message || e) + ". This is read-only; nothing else is affected.";
        }
      }
      labBtn.addEventListener("click", loadLab);

      // ---- System status ----
      const statusOut = el("div", { class: "desk-status", "aria-live": "polite", text: "Checking providers…" });
      const statusBtn = el("button", { type: "button", text: "Refresh status" });
      const statusCard = el("section", { class: "lm-card desk-card" }, [
        el("h3", { text: "System status" }),
        el("div", { class: "lm-row" }, [statusBtn]),
        statusOut,
      ]);
      grid.appendChild(statusCard);

      function chip(name, ok, text) {
        return el("span", { class: "lm-pill " + (ok === true ? "ok" : ok === false ? "warn" : ""), text: name + ": " + text });
      }
      async function loadStatus() {
        statusOut.textContent = "Checking…";
        const [pRes, mRes] = await Promise.allSettled([ctx.api("/api/providers/status"), ctx.api("/api/model/status")]);
        statusOut.textContent = "";
        const chips = el("div", { class: "lm-chips" });
        if (pRes.status === "fulfilled") {
          const p = pRes.value || {};
          const o = p.ollama || {};
          const v = p.kayock_voice || {};
          const s = p.stt || {};
          chips.appendChild(chip("Chat", !!o.ok, o.ok ? "ready" + (o.remote_host ? " (" + o.remote_host + ")" : "") : "unavailable"));
          chips.appendChild(chip("Voice", !!v.ok, v.ok ? "ready" : "unavailable"));
          chips.appendChild(chip("STT", !!s.ok, s.ok ? "ready" : "unavailable"));
        } else {
          chips.appendChild(chip("Providers", false, "status unavailable (offline?)"));
        }
        if (mRes.status === "fulfilled") {
          const m = mRes.value || {};
          const actual = m.actual || {};
          const model = actual.model || m.default_model || "—";
          const host = actual.host || m.selected_host || m.host || "—";
          const state = m.state || (m.ok ? "ready" : "offline");
          chips.appendChild(chip("Model", state === "ready", `${model} @ ${host} (${state})`));
        } else {
          chips.appendChild(chip("Model", false, "status unavailable"));
        }
        statusOut.appendChild(chips);
        statusOut.appendChild(el("p", { class: "lm-muted", text: "Only the configured LAN workers are used for inference. Station never runs model inference." }));
      }
      statusBtn.addEventListener("click", loadStatus);
      rt.statusTimer = ctx.setInterval(loadStatus, 45000);

      rt.loadBriefing = loadBriefing;
      rt.loadLab = loadLab;
      rt.loadStatus = loadStatus;
      renderClock();
      renderFocus();
      updateQuietCard();
      // Resume persisted focus timer: finish immediately if it elapsed while away.
      if (rt.focus.running && rt.focus.endAt) {
        if (focusRemaining() <= 0) finishFocus();
      }
      ctx.onCleanup(() => { runtime = null; });
      // Leaving Desk mode restores preferences that Desk changed.
      const releaseDeskQuiet = () => {
        const k = global.KPC || {};
        try {
          if (rt.quietOwned && k.getQuietState && k.getQuietState().active && k.setQuietMode) k.setQuietMode(false);
          if (k.getQuietState && k.getQuietState().hintEnabled && k.setCallHintEnabled) k.setCallHintEnabled(false);
        } catch {}
        rt.quietOwned = false;
      };
      ctx.onCleanup(releaseDeskQuiet);
      await Promise.allSettled([loadBriefing(), loadReminders(), loadLab(), loadStatus()]);
      pollDue();
    },
    async deactivate() {
      runtime = null;
    },
    handleVoice(ctx, clean) {
      if (!runtime) return null;
      let m = clean.match(/^(?:start |set )?focus(?: timer)?(?: for)? (\d{1,3})(?: min| minutes?)?$/);
      if (m) {
        const secs = Math.max(1, Math.min(240, Number(m[1]))) * 60;
        runtime.focus = { duration: secs, remaining: secs, endAt: Date.now() + secs * 1000, running: true };
        ctx.setState("focus", runtime.focus);
        if (runtime.renderFocus) runtime.renderFocus();
        ctx.toast(`Focus timer started for ${m[1]} minutes`);
        ctx.status(`Focus timer: ${m[1]} min`);
        return `Focus timer started for ${m[1]} minutes`;
      }
      if (/^(pause|stop) focus(?: timer)?$/.test(clean)) {
        if (runtime.pauseFocus) runtime.pauseFocus();
        return "Focus timer paused";
      }
      if (/^(briefing|morning briefing|today)$/.test(clean)) {
        if (runtime.loadBriefing) runtime.loadBriefing();
        return "Refreshing briefing";
      }
      if (/^(check )?lab( readiness)?$/.test(clean)) {
        if (runtime.loadLab) runtime.loadLab();
        return "Checking lab readiness";
      }
      if (/^(system |model )?status$/.test(clean)) {
        if (runtime.loadStatus) runtime.loadStatus();
        return "Refreshing system status";
      }
      if (/^(quiet|quiet mode)( on| off)?$/.test(clean)) {
        if (runtime.toggleQuiet) runtime.toggleQuiet();
        return "Quiet companion toggled";
      }
      if (/^(meeting mode|meeting)( on| off)?$/.test(clean)) {
        runtime.meeting = !runtime.meeting;
        runtime.quiet = true;
        runtime.applyQuiet && runtime.applyQuiet();
        runtime.renderClock && runtime.renderClock();
        runtime.updateQuietCard && runtime.updateQuietCard();
        return runtime.meeting ? "Meeting mode on" : "Meeting mode off";
      }
      if (/^(in a call|call mode)( on| off)?$/.test(clean)) {
        runtime.manualCall = !runtime.manualCall;
        runtime.quiet = true;
        runtime.applyQuiet && runtime.applyQuiet();
        runtime.renderClock && runtime.renderClock();
        runtime.updateQuietCard && runtime.updateQuietCard();
        return runtime.manualCall ? "Call mode on" : "Call mode off";
      }
      return null;
    },
  });
})();
