/**
 * Pocket Companion 2.3 — Bedtime Life Mode.
 * Warm dim display, original stories and lullabies, synth ambience, sleep timer.
 * All story text and melodies are original to this project (CC0).
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.KPCModes) return;

  const STORIES = [
    {
      title: "The Lighthouse Keeper's Quiet Night",
      minutes: 2,
      text:
        "On a small island where the wind smelled of salt and pine, an old lighthouse keeper named Mara climbed the spiral stairs one last time. " +
        "She polished the great glass lens with a soft blue cloth until the sea outside looked like a field of slow silver. " +
        "Below, the little harbor slept. Fishing boats tugged at their ropes like tired children holding a blanket. " +
        "Mara wound the clockwork that turned the lamp, and the light swept out across the water in one long, patient breath. " +
        "Every few seconds it found the waves, and every few seconds it let them go. " +
        "A gull tucked its head beneath its wing on the roof beam. The kettle on the stove gave one small sigh and went still. " +
        "Mara climbed into her narrow bed, where the blankets were warm and smelled of cedar. " +
        "She listened to the light turn: hush, sweep, hush, sweep. " +
        "It was a rhythm older than maps, and it asked nothing of her. " +
        "Her eyes grew heavy. The island breathed. The lamp kept watch. " +
        "And somewhere out on the dark water, a small boat turned toward home, guided by that slow and steady glow.",
    },
    {
      title: "The Cloud Who Practiced Being Soft",
      minutes: 2,
      text:
        "High above the hills lived a small cloud named Pim, who worried that he was not fluffy enough. " +
        "He compared himself to the tall thunderheads and the long ribbons of cirrus, and he felt like a dropped cotton ball. " +
        "One evening, the moon called down, \u201cPim, will you carry a little rain to the meadow?\u201d " +
        "Pim puffed himself up, puffed too hard, and let out a tiny drizzle that landed mostly on his own feet. " +
        "A gentle wind laughed, not unkindly. \u201cYou do not need to be bigger,\u201d it said. \u201cYou only need to let go.\u201d " +
        "So Pim drifted over the meadow, relaxed his edges, and released his rain in a slow, even curtain. " +
        "The grass drank. The clover opened. A sleepy frog hummed one note of thanks. " +
        "When his work was done, Pim was thin and light as a scarf. He floated home across the moon and settled above the hill. " +
        "The stars came out one by one, and Pim found that he was exactly the right size to hold a small patch of sky. " +
        "You are soft enough too, the wind whispered. Rest now.",
    },
    {
      title: "The Little Train That Only Went Home",
      minutes: 2,
      text:
        "At the edge of a quiet town, a little blue train had one job: it carried sleepy passengers home. " +
        "It did not race express trains. It did not pull heavy freight. It simply waited at the station with its lamps glowing like two warm coins. " +
        "First came a baker with flour on her sleeves. \u201cHome, please,\u201d she said, and the little train said, \u201cYes, home.\u201d " +
        "Then came a boy carrying a library book and a paper boat, and an old dog who climbed aboard with a contented grunt. " +
        "The little train rolled through fields where the crickets were tuning up their night music. " +
        "At each stop, a porch light was waiting. At each porch, someone yawned and said thank you. " +
        "When the seats were empty, the little train drove back to the station, humming its low and gentle song. " +
        "The station master hung up his cap and turned out the big lamp. \u201cGood night, little train,\u201d he said. " +
        "The little train cooled its wheels, settled onto its rails, and closed its round headlights. " +
        "Tomorrow there would be more people to carry home. Tonight there was only the soft dark and the quiet.",
    },
    {
      title: "The Star That Waited for the Morning",
      minutes: 2,
      text:
        "There was once a small star on the eastern edge of the sky, so low that the trees could see her clearly. " +
        "She watched the evening fires being banked, the dishes being dried, the last lamps clicking off in the houses below. " +
        "One by one the other stars came out and took their places. The small star stayed right where she was, steady and bright. " +
        "A sleepy child at a window looked up and said, \u201cThank you for staying.\u201d " +
        "The star did not have a voice, but she twinkled twice, which the child understood perfectly. " +
        "Through the long night, she kept her light on. A fox crossed the field. The dew gathered on the leaves. The world turned slowly. " +
        "When the first pale gold touched the hills, the star began to fade, as stars must. " +
        "She did not mind. She had done her work, and the morning would do its own. " +
        "Far away, clocks ticked. Bread began to rise. The child turned over in warm sheets and smiled in sleep. " +
        "And the sky grew bright, holding the memory of a single steady star.",
    },
  ];

  const AMBIENTS = [
    { id: "rain", label: "Gentle rain" },
    { id: "ocean", label: "Slow ocean" },
    { id: "hush", label: "Soft night hush" },
  ];

  // Original lullaby motifs (note names -> semitone offsets from C4). All melodies are original.
  const LULLABIES = [
    {
      id: "lantern",
      label: "Lantern Lullaby",
      tempo: 66,
      notes: [
        0, 2, 4, 7, 4, 2, 0, 2, 4, 5, 7, 5, 4, 2, 0, -3, 0, 2, 4, 2, 0, -1, 0, -5,
      ],
    },
    {
      id: "slowriver",
      label: "Slow River Song",
      tempo: 58,
      notes: [
        4, 7, 9, 7, 4, 2, 0, 2, 4, 2, 0, -3, 0, 2, 4, 7, 9, 12, 9, 7, 4, 2, 0, 0,
      ],
    },
    {
      id: "cloudboat",
      label: "Cloud Boat",
      tempo: 62,
      notes: [
        7, 4, 2, 4, 7, 9, 7, 4, 2, 0, 2, 4, 2, 0, -3, 0, 2, 4, 7, 4, 2, 0, 2, 0,
      ],
    },
  ];

  const NOTE_FREQ = (semis) => 261.63 * Math.pow(2, semis / 12);
  const MIN = 60000;

  window.KPCModes.register({
    id: "bedtime",
    name: "Bedtime",
    icon: "🌙",
    tagline: "Warm stories, lullabies and a sleep timer",

    async activate(ctx) {
      const saved = {
        ambient: ctx.getState("ambient", "rain"),
        ambientOn: ctx.getState("ambientOn", false),
        volume: ctx.getState("volume", 0.5),
        lullaby: ctx.getState("lullaby", "lantern"),
        lullabyOn: ctx.getState("lullabyOn", false),
        storyIndex: ctx.getState("storyIndex", 0),
        softVoice: ctx.getState("softVoice", true),
        timerEndAt: ctx.getState("timerEndAt", null),
        timerMinutes: ctx.getState("timerMinutes", 20),
      };

      let audioCtx = null;
      let ambientNodes = null;
      let ambientOn = false;
      let lullabyOn = false;
      let lullabyTimer = null;
      let lullabyStep = 0;
      let lullabyNextAt = 0;
      let timerEndAt = saved.timerEndAt && saved.timerEndAt > Date.now() ? saved.timerEndAt : null;
      let sleepTimerId = null;
      let softVoice = !!saved.softVoice;
      let currentStory = Math.max(0, Math.min(STORIES.length - 1, Number(saved.storyIndex) || 0));
      let selectedAmbient = AMBIENTS.some((a) => a.id === saved.ambient) ? saved.ambient : "rain";
      let selectedLullaby = LULLABIES.some((l) => l.id === saved.lullaby) ? saved.lullaby : "lantern";
      let volume = Math.max(0, Math.min(1, Number(saved.volume) || 0.5));

      function ensureAudio() {
        if (!audioCtx) audioCtx = ctx.createAudioContext();
        if (!audioCtx) {
          ctx.toast("Audio is not available in this browser");
          return null;
        }
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        return audioCtx;
      }

      function gainFor() {
        return volume * ctx.masterVolume() * 0.55;
      }

      function stopAmbient(fadeSec) {
        ambientOn = false;
        ctx.setState("ambientOn", false);
        if (!ambientNodes) return;
        const { gain, src, lfo, lfoGain } = ambientNodes;
        ambientNodes = null;
        try {
          const now = audioCtx.currentTime;
          const f = fadeSec == null ? 0.4 : fadeSec;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(gain.gain.value || 0.0001, now);
          gain.gain.linearRampToValueAtTime(0.0001, now + f);
          setTimeout(() => {
            try { src.stop(); } catch {}
            try { lfo.stop(); } catch {}
            try { gain.disconnect(); } catch {}
            try { lfoGain.disconnect(); } catch {}
          }, Math.round(f * 1000) + 30);
        } catch {}
        updateButtons();
      }

      function startAmbient() {
        const ac = ensureAudio();
        if (!ac) return;
        if (ambientNodes) stopAmbient(0.15);
        if (lullabyOn) stopLullaby();
        const seconds = 6;
        const buf = ac.createBuffer(1, ac.sampleRate * seconds, ac.sampleRate);
        const data = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < data.length; i++) {
          const white = Math.random() * 2 - 1;
          if (selectedAmbient === "rain") {
            last = 0.82 * last + 0.18 * white;
            data[i] = last * 0.9 + white * 0.12;
          } else if (selectedAmbient === "ocean") {
            last = 0.985 * last + 0.015 * white;
            data[i] = last * 3.2;
          } else {
            last = 0.96 * last + 0.04 * white;
            data[i] = last * 2.2;
          }
        }
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = ac.createBiquadFilter();
        filter.type = selectedAmbient === "rain" ? "highpass" : "lowpass";
        filter.frequency.value = selectedAmbient === "rain" ? 700 : selectedAmbient === "ocean" ? 520 : 280;
        filter.Q.value = 0.4;
        const gain = ac.createGain();
        gain.gain.value = 0.0001;
        const lfo = ac.createOscillator();
        lfo.frequency.value = selectedAmbient === "ocean" ? 0.11 : 0.05;
        const lfoGain = ac.createGain();
        lfoGain.gain.value = selectedAmbient === "ocean" ? 0.15 : selectedAmbient === "rain" ? 0.035 : 0.02;
        lfo.connect(lfoGain);
        lfoGain.connect(gain.gain);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ac.destination);
        try {
          src.start();
          lfo.start();
          const now = ac.currentTime;
          const target = Math.max(0.0001, gainFor());
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(target, now + 0.8);
        } catch {}
        ambientNodes = { src, gain, filter, lfo, lfoGain };
        ambientOn = true;
        ctx.setState("ambientOn", true);
        ctx.react("sleep", "sleepy");
        updateButtons();
      }

      function applyAmbientVolume() {
        if (!ambientNodes || !audioCtx) return;
        try {
          const now = audioCtx.currentTime;
          ambientNodes.gain.gain.cancelScheduledValues(now);
          ambientNodes.gain.gain.linearRampToValueAtTime(Math.max(0.0001, gainFor()), now + 0.12);
        } catch {}
      }

      function scheduleLullabyNote() {
        if (!lullabyOn || !audioCtx) return;
        const tune = LULLABIES.find((l) => l.id === selectedLullaby) || LULLABIES[0];
        const stepDur = 60 / tune.tempo;
        const now = audioCtx.currentTime;
        if (lullabyNextAt < now) lullabyNextAt = now + 0.05;
        while (lullabyNextAt < now + 0.6) {
          const semis = tune.notes[lullabyStep % tune.notes.length];
          const freq = NOTE_FREQ(semis);
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          const harm = audioCtx.createOscillator();
          const harmGain = audioCtx.createGain();
          osc.type = "sine";
          osc.frequency.value = freq;
          harm.type = "triangle";
          harm.frequency.value = freq * 2;
          harmGain.gain.value = 0.12;
          const peak = Math.max(0.0001, gainFor() * 0.5);
          gain.gain.setValueAtTime(0.0001, lullabyNextAt);
          gain.gain.linearRampToValueAtTime(peak, lullabyNextAt + 0.06);
          gain.gain.exponentialRampToValueAtTime(0.0001, lullabyNextAt + stepDur * 1.7);
          osc.connect(gain);
          harm.connect(harmGain);
          harmGain.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(lullabyNextAt);
          harm.start(lullabyNextAt);
          osc.stop(lullabyNextAt + stepDur * 1.8 + 0.05);
          harm.stop(lullabyNextAt + stepDur * 1.8 + 0.05);
          lullabyNextAt += stepDur;
          lullabyStep++;
        }
      }

      function startLullaby() {
        const ac = ensureAudio();
        if (!ac) return;
        if (ambientNodes) stopAmbient(0.15);
        lullabyOn = true;
        lullabyStep = 0;
        lullabyNextAt = ac.currentTime + 0.1;
        ctx.setState("lullabyOn", true);
        ctx.setState("lullaby", selectedLullaby);
        if (lullabyTimer) clearInterval(lullabyTimer);
        lullabyTimer = ctx.setInterval(scheduleLullabyNote, 180);
        scheduleLullabyNote();
        ctx.react("sleep", "sleepy");
        updateButtons();
      }

      function stopLullaby() {
        lullabyOn = false;
        ctx.setState("lullabyOn", false);
        if (lullabyTimer) {
          clearInterval(lullabyTimer);
          lullabyTimer = null;
        }
        updateButtons();
      }

      function stopAllSound(fadeSec) {
        stopAmbient(fadeSec);
        stopLullaby();
      }

      // ---- UI ----
      const page = ctx.el("div", { class: "lm-page bd-page" });
      page.appendChild(
        ctx.el("section", { class: "lm-hero bd-hero" }, [
          ctx.el("h3", { text: "Time to wind down" }),
          ctx.el("p", { class: "lm-muted bd-lead", text: "Soft light, slow sounds and original stories. Everything stays on this device." }),
          ctx.el("div", { class: "lm-row" }, [
            ctx.el("button", {
              type: "button",
              class: "primary",
              id: "bdGoodnightBtn",
              text: "Goodnight",
              onclick: () => goodnight(),
            }),
            ctx.el("button", {
              type: "button",
              id: "bdSoftVoiceBtn",
              "aria-pressed": "false",
              text: "Soft voice: on",
              onclick: () => {
                softVoice = !softVoice;
                ctx.setState("softVoice", softVoice);
                syncSoftVoiceButton();
                if (softVoice) ctx.say("Soft voice is on. I will keep my voice low and slow.");
                else ctx.stopSpeech();
              },
            }),
            ctx.el("button", {
              type: "button",
              id: "bdStopAllBtn",
              text: "Stop sounds",
              onclick: () => {
                ctx.stopSpeech();
                stopAllSound();
                ctx.status("Bedtime sounds stopped");
              },
            }),
          ]),
          ctx.el("p", { class: "lm-muted", id: "bdStatus", "aria-live": "polite", text: "Ready when you are." }),
        ])
      );

      const soundCard = ctx.el("section", { class: "lm-card bd-card" }, [
        ctx.el("h3", { text: "Story" }),
        ctx.el("div", { class: "lm-row bd-story-picker", id: "bdStoryPicker" }),
        ctx.el("div", { class: "bd-story" }, [
          ctx.el("h4", { id: "bdStoryTitle" }),
          ctx.el("p", { class: "lm-muted", id: "bdStoryMeta" }),
          ctx.el("p", { class: "bd-story-text", id: "bdStoryText" }),
          ctx.el("div", { class: "lm-row" }, [
            ctx.el("button", {
              type: "button",
              class: "primary",
              id: "bdReadBtn",
              text: "Read aloud gently",
              onclick: () => readStory(),
            }),
            ctx.el("button", {
              type: "button",
              id: "bdPrevStoryBtn",
              text: "Previous story",
              onclick: () => selectStory(currentStory - 1),
            }),
            ctx.el("button", {
              type: "button",
              id: "bdNextStoryBtn",
              text: "Next story",
              onclick: () => selectStory(currentStory + 1),
            }),
          ]),
        ]),
      ]);
      page.appendChild(soundCard);

      const ambCard = ctx.el("section", { class: "lm-card bd-card" }, [
        ctx.el("h3", { text: "Ambient sound" }),
        ctx.el("p", { class: "lm-muted", text: "Original synthesized soundscapes. No audio files are downloaded." }),
        ctx.el("div", { class: "lm-chips", id: "bdAmbientPicker" }),
        ctx.el("div", { class: "lm-row bd-volume-row" }, [
          ctx.el("label", { for: "bdVolume", text: "Volume" }),
          ctx.el("input", {
            id: "bdVolume",
            type: "range",
            min: "0",
            max: "1",
            step: "0.05",
            value: String(volume),
            "aria-label": "Bedtime sound volume",
            oninput: (ev) => {
              volume = Number(ev.target.value);
              ctx.setState("volume", volume);
              applyAmbientVolume();
              document.getElementById("bdVolumeVal").textContent = Math.round(volume * 100) + "%";
            },
          }),
          ctx.el("span", { id: "bdVolumeVal", class: "lm-muted", text: Math.round(volume * 100) + "%" }),
        ]),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", { type: "button", id: "bdAmbientToggle", class: "primary", text: "Play ambient", onclick: () => (ambientOn ? stopAmbient() : startAmbient()) }),
        ]),
      ]);
      page.appendChild(ambCard);

      const lullCard = ctx.el("section", { class: "lm-card bd-card" }, [
        ctx.el("h3", { text: "Original lullabies" }),
        ctx.el("p", { class: "lm-muted", text: "Soft melodies made for Pocket. All tunes are original." }),
        ctx.el("div", { class: "lm-chips", id: "bdLullabyPicker" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("button", { type: "button", id: "bdLullabyToggle", class: "primary", text: "Play lullaby", onclick: () => (lullabyOn ? stopLullaby() : startLullaby()) }),
        ]),
      ]);
      page.appendChild(lullCard);

      const timerCard = ctx.el("section", { class: "lm-card bd-card" }, [
        ctx.el("h3", { text: "Sleep timer" }),
        ctx.el("div", { class: "lm-row" }, [
          ctx.el("label", { for: "bdTimerMin", text: "Minutes" }),
          ctx.el("input", { id: "bdTimerMin", type: "number", min: "1", max: "180", step: "1", value: String(saved.timerMinutes || 20), class: "bd-num", "aria-label": "Sleep timer minutes" }),
          ctx.el("button", { type: "button", id: "bdTimerStart", class: "primary", text: "Start timer", onclick: () => startSleepTimer(Number(document.getElementById("bdTimerMin").value) || 20) }),
          ctx.el("button", { type: "button", id: "bdTimerCancel", text: "Cancel timer", onclick: () => cancelSleepTimer(true) }),
        ]),
        ctx.el("div", { class: "bd-countdown", id: "bdCountdown", "aria-live": "polite", text: "No timer running" }),
        ctx.el("p", { class: "lm-muted", text: "When time is up, sounds fade out and Pocket says goodnight." }),
      ]);
      page.appendChild(timerCard);
      ctx.root.appendChild(page);

      function syncSoftVoiceButton() {
        const btn = document.getElementById("bdSoftVoiceBtn");
        if (!btn) return;
        btn.textContent = "Soft voice: " + (softVoice ? "on" : "off");
        btn.setAttribute("aria-pressed", softVoice ? "true" : "false");
      }

      function buildStoryPicker() {
        const box = document.getElementById("bdStoryPicker");
        box.textContent = "";
        STORIES.forEach((s, i) => {
          const b = ctx.el("button", {
            type: "button",
            class: "lm-chip" + (i === currentStory ? " active" : ""),
            text: s.title,
            "aria-pressed": i === currentStory ? "true" : "false",
            onclick: () => selectStory(i),
          });
          box.appendChild(b);
        });
      }
      function selectStory(i) {
        currentStory = (i + STORIES.length) % STORIES.length;
        ctx.setState("storyIndex", currentStory);
        const s = STORIES[currentStory];
        document.getElementById("bdStoryTitle").textContent = s.title;
        document.getElementById("bdStoryMeta").textContent = "About " + s.minutes + " minutes · Original story";
        document.getElementById("bdStoryText").textContent = s.text;
        ctx.stopSpeech();
        buildStoryPicker();
      }
      function readStory() {
        const s = STORIES[currentStory];
        if (softVoice) ctx.say("Here is " + s.title + ". " + s.text, { });
        else ctx.say(s.text);
        ctx.react("sleep", "sleepy");
        ctx.status("Reading " + s.title + " aloud");
        ctx.toast("Reading aloud with your selected voice. Tap Stop sounds to stop.");
      }

      function buildAmbientPicker() {
        const box = document.getElementById("bdAmbientPicker");
        box.textContent = "";
        AMBIENTS.forEach((a) => {
          box.appendChild(
            ctx.el("button", {
              type: "button",
              class: "lm-chip" + (a.id === selectedAmbient ? " active" : ""),
              text: a.label,
              "aria-pressed": a.id === selectedAmbient ? "true" : "false",
              onclick: () => {
                selectedAmbient = a.id;
                ctx.setState("ambient", selectedAmbient);
                buildAmbientPicker();
                if (ambientOn) startAmbient();
              },
            })
          );
        });
      }
      function buildLullabyPicker() {
        const box = document.getElementById("bdLullabyPicker");
        box.textContent = "";
        LULLABIES.forEach((l) => {
          box.appendChild(
            ctx.el("button", {
              type: "button",
              class: "lm-chip" + (l.id === selectedLullaby ? " active" : ""),
              text: l.label,
              "aria-pressed": l.id === selectedLullaby ? "true" : "false",
              onclick: () => {
                selectedLullaby = l.id;
                ctx.setState("lullaby", selectedLullaby);
                buildLullabyPicker();
                if (lullabyOn) {
                  stopLullaby();
                  startLullaby();
                }
              },
            })
          );
        });
      }
      function updateButtons() {
        const aBtn = document.getElementById("bdAmbientToggle");
        if (aBtn) aBtn.textContent = ambientOn ? "Stop ambient" : "Play ambient";
        const lBtn = document.getElementById("bdLullabyToggle");
        if (lBtn) lBtn.textContent = lullabyOn ? "Stop lullaby" : "Play lullaby";
      }

      function updateCountdown() {
        const el = document.getElementById("bdCountdown");
        if (!el) return;
        if (!timerEndAt) {
          el.textContent = "No timer running";
          return;
        }
        const left = Math.max(0, timerEndAt - Date.now());
        if (left <= 0) {
          finishSleepTimer();
          return;
        }
        const totalSec = Math.ceil(left / 1000);
        const m = Math.floor(totalSec / 60);
        const s = totalSec % 60;
        el.textContent = "Fading out in " + m + ":" + String(s).padStart(2, "0");
      }

      function startSleepTimer(minutes) {
        const mins = Math.max(1, Math.min(180, Math.round(Number(minutes) || 20)));
        timerEndAt = Date.now() + mins * MIN;
        ctx.setState("timerEndAt", timerEndAt);
        ctx.setState("timerMinutes", mins);
        const input = document.getElementById("bdTimerMin");
        if (input) input.value = String(mins);
        if (sleepTimerId) clearInterval(sleepTimerId);
        sleepTimerId = ctx.setInterval(updateCountdown, 1000);
        updateCountdown();
        ctx.status("Sleep timer set for " + mins + " minutes");
        ctx.toast("Sleep timer: " + mins + " minutes");
      }

      function cancelSleepTimer(notify) {
        timerEndAt = null;
        ctx.setState("timerEndAt", null);
        if (sleepTimerId) {
          clearInterval(sleepTimerId);
          sleepTimerId = null;
        }
        updateCountdown();
        if (notify) ctx.toast("Sleep timer cancelled");
      }

      function finishSleepTimer() {
        const wasOn = ambientOn || lullabyOn;
        cancelSleepTimer(false);
        if (wasOn) stopAllSound(2.5);
        goodnight(true);
      }

      function goodnight(fromTimer) {
        ctx.stopSounds();
        ctx.setState("ambientOn", false);
        ctx.setState("lullabyOn", false);
        stopAllSound(1.2);
        ctx.react("sleep", "sleepy");
        ctx.sound("sleepy");
        const line = fromTimer
          ? "The timer is done. Rest well now. Goodnight."
          : "Everything is quiet. Rest well now. Goodnight.";
        if (softVoice) ctx.say(line);
        ctx.status("Goodnight");
        ctx.toast(fromTimer ? "Sleep timer done — goodnight" : "Goodnight");
      }

      buildStoryPicker();
      selectStory(currentStory);
      buildAmbientPicker();
      buildLullabyPicker();
      syncSoftVoiceButton();
      updateButtons();
      if (timerEndAt) {
        sleepTimerId = ctx.setInterval(updateCountdown, 1000);
        updateCountdown();
      }
      // Restore sound state only on an explicit later tap; browsers block autoplay.
      if (saved.ambientOn || saved.lullabyOn) {
        ctx.status("Tap Play to resume your bedtime sound");
      }

      ctx._bd = {
        ambientOn: () => ambientOn,
        lullabyOn: () => lullabyOn,
        timerEndAt: () => timerEndAt,
      };

      // Auto-save intent flags are only restored through buttons to respect autoplay rules.
      ctx.setState("ambientOn", false);
      ctx.setState("lullabyOn", false);

      ctx.onCleanup(() => {
        if (sleepTimerId) clearInterval(sleepTimerId);
        if (lullabyTimer) clearInterval(lullabyTimer);
        stopAllSound(0.05);
      });

      // Voice commands
      const api = {
        playAmbient: startAmbient,
        stopAmbient: () => stopAmbient(0.3),
        playLullaby: startLullaby,
        stopLullaby,
        startSleepTimer,
        goodnight,
        selectStory,
      };
      ctx._bdApi = api;
    },

    handleVoice(ctx, clean) {
      const api = ctx._bdApi;
      if (!api) return null;
      if (/^(play|start) (ambient|rain|ocean|night|sound)$/.test(clean)) {
        api.playAmbient();
        return "Playing " + "ambient sound";
      }
      if (/^(play|start) (lullaby|music|song)$/.test(clean)) {
        api.playLullaby();
        return "Playing lullaby";
      }
      if (/^(goodnight|good night|bedtime|sleep now)$/.test(clean)) {
        api.goodnight();
        return "Goodnight";
      }
      if (/^(stop|pause) (sounds|sound|ambient|lullaby|music|audio)$/.test(clean) || clean === "quiet" || clean === "stop") {
        ctx.stopSpeech();
        api.stopAmbient();
        api.stopLullaby();
        return "Bedtime sounds stopped";
      }
      const timer = clean.match(/^(?:set )?(?:sleep )?timer (?:for )?(\d+)(?: minutes?| mins?)?$/);
      if (timer) {
        api.startSleepTimer(Number(timer[1]));
        return "Sleep timer set for " + timer[1] + " minutes";
      }
      const story = clean.match(/^(?:read |play |tell )?(?:story|bedtime story)(?: (\d+))?$/);
      if (story) {
        if (story[1]) api.selectStory(Number(story[1]) - 1);
        return "Story selected";
      }
      return null;
    },

    async deactivate(ctx) {
      ctx.stopSpeech();
      ctx.stopSounds();
      try {
        if (ctx._bdApi) {
          ctx._bdApi.stopAmbient();
          ctx._bdApi.stopLullaby();
        }
      } catch {}
    },
  });
})();
