/**
 * Pocket Companion 2.3 — Movie Night Life Mode.
 * Cinema theme, quiet mode, countdown and optional unobtrusive snack reminders.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.KPCModes) return;

  const MIN = 60000;

  function fmt(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(s).padStart(2, "0");
    return h > 0 ? h + ":" + mm + ":" + ss : mm + ":" + ss;
  }

  window.KPCModes.register({
    id: "movie",
    name: "Movie Night",
    icon: "🎬",
    tagline: "Dim cinema mode, countdown and snack reminders",

    async activate(ctx) {
      const saved = {
        minutes: ctx.getState("minutes", 10),
        remainingMs: ctx.getState("remainingMs", null),
        endAt: ctx.getState("endAt", null),
        running: ctx.getState("running", false),
        quiet: ctx.getState("quiet", true),
        snacksEnabled: ctx.getState("snacksEnabled", false),
        snackInterval: ctx.getState("snackInterval", 25),
        snacks: ctx.getState("snacks", ["Popcorn is ready", "Water break", "Stretch your legs", "Check the snacks"]),
        nextSnackAt: ctx.getState("nextSnackAt", null),
      };

      let quiet = !!saved.quiet;
      let minutes = Math.max(1, Math.min(600, Number(saved.minutes) || 10));
      let running = false;
      let endAt = saved.endAt && saved.endAt > Date.now() ? saved.endAt : null;
      let remainingMs = saved.remainingMs != null ? Math.max(0, Number(saved.remainingMs) || 0) : minutes * MIN;
      let snacksEnabled = !!saved.snacksEnabled;
      let snackInterval = Math.max(1, Math.min(180, Number(saved.snackInterval) || 25));
      let snacks = Array.isArray(saved.snacks) && saved.snacks.length ? saved.snacks.slice(0, 12) : ["Popcorn is ready"];
      let nextSnackAt = saved.nextSnackAt || null;
      let snackIndex = 0;
      let tickId = null;
      let finished = false;

      if (endAt) {
        running = true;
        remainingMs = Math.max(0, endAt - Date.now());
      }
      if (snacksEnabled && running && !nextSnackAt) nextSnackAt = Date.now() + snackInterval * MIN;
      if (!running) endAt = null;

      function applyQuietClass() {
        document.body.classList.toggle("movie-quiet", quiet);
      }
      applyQuietClass();
      ctx.onCleanup(() => document.body.classList.remove("movie-quiet"));

      function persist() {
        ctx.setState("minutes", minutes);
        ctx.setState("quiet", quiet);
        ctx.setState("snacksEnabled", snacksEnabled);
        ctx.setState("snackInterval", snackInterval);
        ctx.setState("snacks", snacks);
        ctx.setState("nextSnackAt", nextSnackAt);
        ctx.setState("running", running);
        ctx.setState("endAt", running ? endAt : null);
        ctx.setState("remainingMs", running ? Math.max(0, endAt - Date.now()) : remainingMs);
      }

      // ---- UI ----
      const page = ctx.el("div", { class: "lm-page mv-page" });
      page.appendChild(ctx.el("div", { class: "mv-letterbox top", "aria-hidden": "true" }));

      const hero = ctx.el("section", { class: "lm-hero mv-hero" }, [
        ctx.el("div", { class: "mv-kicker", text: "FEATURE PRESENTATION" }),
        ctx.el("div", { id: "mvClock", class: "mv-clock", "aria-live": "polite", "aria-label": "Movie countdown", text: fmt(remainingMs) }),
        ctx.el("p", { id: "mvClockLabel", class: "lm-muted", text: "Minutes until showtime" }),
        ctx.el("div", { class: "lm-row mv-controls" }, [
          ctx.el("label", { for: "mvMinutes", text: "Minutes" }),
          ctx.el("input", {
            id: "mvMinutes",
            type: "number",
            min: "1",
            max: "600",
            step: "1",
            value: String(minutes),
            class: "mv-num",
            "aria-label": "Countdown minutes",
          }),
          ctx.el("button", { type: "button", id: "mvStartBtn", class: "primary", text: "Start countdown", onclick: () => start() }),
          ctx.el("button", { type: "button", id: "mvPauseBtn", text: "Pause", onclick: () => pause() }),
          ctx.el("button", { type: "button", id: "mvResetBtn", text: "Reset", onclick: () => reset() }),
        ]),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", {
            type: "button",
            id: "mvQuietBtn",
            "aria-pressed": "false",
            text: "Quiet mode: on",
            onclick: () => {
              quiet = !quiet;
              applyQuietClass();
              persist();
              syncQuiet();
              if (quiet) {
                ctx.stopSpeech();
                ctx.stopSounds();
              }
              ctx.toast(quiet ? "Quiet mode on — Pocket stays still and silent" : "Quiet mode off");
            },
          }),
          ctx.el("button", {
            type: "button",
            id: "mvReadBtn",
            text: "Say time left",
            title: "Ask Pocket to speak the time remaining (user-triggered)",
            onclick: () => {
              if (running) ctx.say("About " + Math.ceil((endAt - Date.now()) / MIN) + " minutes until showtime.");
              else ctx.say("The countdown is " + fmt(remainingMs) + ".");
            },
          }),
        ]),
        ctx.el("p", { class: "lm-muted", id: "mvStatus", "aria-live": "polite", text: "Dim the room and press start when you are ready." }),
      ]);
      page.appendChild(hero);

      const snackCard = ctx.el("section", { class: "lm-card mv-card" }, [
        ctx.el("h3", { text: "Snack reminders" }),
        ctx.el("p", { class: "lm-muted", text: "Optional, quiet prompts while the countdown runs. Nothing is spoken in quiet mode." }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", {
            type: "button",
            id: "mvSnackToggle",
            "aria-pressed": "false",
            text: "Snack reminders: off",
            onclick: () => toggleSnacks(),
          }),
          ctx.el("label", { for: "mvSnackInterval", text: "Every" }),
          ctx.el("input", {
            id: "mvSnackInterval",
            type: "number",
            min: "1",
            max: "180",
            step: "1",
            value: String(snackInterval),
            class: "mv-num",
            "aria-label": "Snack reminder interval minutes",
            onchange: (ev) => {
              snackInterval = Math.max(1, Math.min(180, Number(ev.target.value) || 25));
              if (snacksEnabled && running) nextSnackAt = Date.now() + snackInterval * MIN;
              persist();
            },
          }),
          ctx.el("span", { class: "lm-muted", text: "min" }),
        ]),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("input", { id: "mvSnackInput", type: "text", placeholder: "Add a snack reminder", "aria-label": "New snack reminder" }),
          ctx.el("button", {
            type: "button",
            text: "Add",
            onclick: () => {
              const input = document.getElementById("mvSnackInput");
              const text = input.value.trim();
              if (!text) return;
              if (snacks.length >= 12) snacks.shift();
              snacks.push(text.slice(0, 80));
              input.value = "";
              persist();
              renderSnacks();
            },
          }),
        ]),
        ctx.el("ul", { id: "mvSnackList", class: "lm-list mv-snack-list" }),
        ctx.el("button", {
          type: "button",
          text: "Show snack reminder now",
          onclick: () => triggerSnack(true),
        }),
      ]);
      page.appendChild(snackCard);

      const banner = ctx.el("section", { id: "mvBanner", class: "mv-banner", hidden: true, role: "status", "aria-live": "polite" }, [
        ctx.el("div", { id: "mvBannerText", class: "mv-banner-text" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", {
            type: "button",
            text: "Dismiss",
            onclick: () => {
              banner.hidden = true;
              if (snacksEnabled) nextSnackAt = Date.now() + snackInterval * MIN;
              persist();
            },
          }),
          ctx.el("button", {
            type: "button",
            text: "Snooze 5 min",
            onclick: () => {
              banner.hidden = true;
              if (snacksEnabled) nextSnackAt = Date.now() + 5 * MIN;
              persist();
              ctx.toast("Snack reminder snoozed 5 minutes");
            },
          }),
        ]),
      ]);
      page.appendChild(banner);
      page.appendChild(ctx.el("div", { class: "mv-letterbox bottom", "aria-hidden": "true" }));
      ctx.root.appendChild(page);

      function renderSnacks() {
        const list = document.getElementById("mvSnackList");
        if (!list) return;
        list.textContent = "";
        snacks.forEach((text, i) => {
          list.appendChild(
            ctx.el("li", { class: "lm-list-item mv-snack-item" }, [
              ctx.el("span", { text }),
              ctx.el("button", {
                type: "button",
                class: "danger",
                text: "Remove",
                "aria-label": "Remove snack reminder " + text,
                onclick: () => {
                  if (snacks.length <= 1) {
                    ctx.toast("Keep at least one snack reminder");
                    return;
                  }
                  snacks.splice(i, 1);
                  persist();
                  renderSnacks();
                },
              }),
            ])
          );
        });
      }

      function syncQuiet() {
        const btn = document.getElementById("mvQuietBtn");
        if (!btn) return;
        btn.textContent = "Quiet mode: " + (quiet ? "on" : "off");
        btn.setAttribute("aria-pressed", quiet ? "true" : "false");
      }
      function syncSnackToggle() {
        const btn = document.getElementById("mvSnackToggle");
        if (!btn) return;
        btn.textContent = "Snack reminders: " + (snacksEnabled ? "on" : "off");
        btn.setAttribute("aria-pressed", snacksEnabled ? "true" : "false");
      }
      function toggleSnacks() {
        snacksEnabled = !snacksEnabled;
        if (snacksEnabled && running) nextSnackAt = Date.now() + snackInterval * MIN;
        if (!snacksEnabled) {
          nextSnackAt = null;
          banner.hidden = true;
        }
        persist();
        syncSnackToggle();
        ctx.toast(snacksEnabled ? "Snack reminders on every " + snackInterval + " min" : "Snack reminders off");
      }

      function setStatus(text) {
        const el = document.getElementById("mvStatus");
        if (el) el.textContent = text;
        ctx.status(text);
      }

      function updateClock() {
        const clock = document.getElementById("mvClock");
        const label = document.getElementById("mvClockLabel");
        if (!clock) return;
        const ms = running && endAt ? Math.max(0, endAt - Date.now()) : remainingMs;
        clock.textContent = fmt(ms);
        if (running && endAt) {
          if (label) label.textContent = "Minutes until showtime";
          if (endAt - Date.now() <= 0 && !finished) complete();
        } else if (ms > 0) {
          if (label) label.textContent = "Paused — press start to continue";
        } else {
          if (label) label.textContent = "Showtime! Enjoy the movie.";
        }
      }

      function start() {
        if (running) return;
        const input = document.getElementById("mvMinutes");
        const chosen = Math.max(1, Math.min(600, Math.round(Number(input && input.value) || minutes)));
        minutes = chosen;
        if (remainingMs <= 0) remainingMs = minutes * MIN;
        if (!remainingMs || remainingMs > minutes * MIN) remainingMs = minutes * MIN;
        endAt = Date.now() + remainingMs;
        running = true;
        finished = false;
        banner.hidden = true;
        if (snacksEnabled) nextSnackAt = Date.now() + snackInterval * MIN;
        persist();
        updateClock();
        setStatus("Countdown running — " + fmt(remainingMs) + " to showtime");
        ctx.react("excitement", "concentrate");
        ensureTick();
      }

      function pause() {
        if (!running) return;
        remainingMs = Math.max(0, endAt - Date.now());
        running = false;
        endAt = null;
        persist();
        updateClock();
        setStatus("Countdown paused at " + fmt(remainingMs));
      }

      function reset() {
        running = false;
        endAt = null;
        finished = false;
        banner.hidden = true;
        const input = document.getElementById("mvMinutes");
        minutes = Math.max(1, Math.min(600, Math.round(Number(input && input.value) || minutes)));
        remainingMs = minutes * MIN;
        nextSnackAt = null;
        persist();
        updateClock();
        setStatus("Countdown reset to " + fmt(remainingMs));
      }

      function complete() {
        finished = true;
        running = false;
        endAt = null;
        remainingMs = 0;
        banner.hidden = true;
        persist();
        updateClock();
        setStatus("Showtime! Enjoy the movie.");
        ctx.react("excitement", "cheers");
        if (!quiet) {
          ctx.sound("timer_done");
          ctx.say("It is showtime. Enjoy the movie.");
        }
        ctx.toast("Showtime! 🍿");
      }

      function triggerSnack(manual) {
        if (!snacks.length) return;
        const text = snacks[snackIndex % snacks.length];
        snackIndex++;
        const bText = document.getElementById("mvBannerText");
        if (bText) bText.textContent = "🍿 " + text;
        banner.hidden = false;
        if (!manual) nextSnackAt = Date.now() + snackInterval * MIN;
        persist();
        if (!quiet) ctx.sound("chime");
        ctx.react("curiosity", "listening");
      }

      function tick() {
        updateClock();
        if (running && snacksEnabled && nextSnackAt && Date.now() >= nextSnackAt && !finished) {
          triggerSnack(false);
        }
      }

      function ensureTick() {
        if (tickId) return;
        tickId = ctx.setInterval(tick, 500);
      }

      renderSnacks();
      syncQuiet();
      syncSnackToggle();
      updateClock();
      ensureTick();
      if (running) {
        setStatus("Countdown resumed — " + fmt(Math.max(0, endAt - Date.now())) + " to showtime");
      }

      const api = { start, pause, reset, triggerSnack, toggleQuiet: () => { quiet = !quiet; applyQuietClass(); persist(); syncQuiet(); }, toggleSnacks };
      ctx._mvApi = api;
      ctx.onCleanup(() => {
        if (tickId) clearInterval(tickId);
      });
    },

    handleVoice(ctx, clean) {
      const api = ctx._mvApi;
      if (!api) return null;
      if (/^(start|play|begin)( the)?( movie| countdown| show| timer)?$/.test(clean)) {
        api.start();
        return "Movie countdown started";
      }
      if (/^(pause|stop)( the)?( movie| countdown| show| timer)?$/.test(clean)) {
        api.pause();
        return "Movie countdown paused";
      }
      if (/^(reset)( the)?( movie| countdown| show| timer)?$/.test(clean)) {
        api.reset();
        return "Movie countdown reset";
      }
      if (/^(snack|snack reminder|popcorn)$/.test(clean)) {
        api.triggerSnack(true);
        return "Snack reminder shown";
      }
      if (/^quiet (mode )?(on|off)$/.test(clean)) {
        const wantOn = /on$/.test(clean);
        const isQuiet = document.getElementById("mvQuietBtn")?.getAttribute("aria-pressed") === "true";
        if (wantOn !== isQuiet) api.toggleQuiet();
        return "Quiet mode " + (wantOn ? "on" : "off");
      }
      if (/^snack reminders? (on|off)$/.test(clean)) {
        const wantOn = /on$/.test(clean);
        const isOn = document.getElementById("mvSnackToggle")?.getAttribute("aria-pressed") === "true";
        if (wantOn !== isOn) api.toggleSnacks();
        return "Snack reminders " + (wantOn ? "on" : "off");
      }
      return null;
    },

    async deactivate(ctx) {
      ctx.stopSpeech();
      ctx.stopSounds();
      document.body.classList.remove("movie-quiet");
    },
  });
})();
