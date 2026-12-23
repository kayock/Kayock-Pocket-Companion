/**
 * Pocket Companion 2.3 — Adventure Life Mode.
 *
 * Original dice roller, character sheets, branching text-adventure campaigns,
 * campaign notes and save slots. All stories and characters are original to
 * this project. No external assets or copyrighted settings are used.
 */
(function (global) {
  "use strict";

  function randInt(max) {
    const n = Math.max(1, Math.floor(Number(max) || 1));
    try {
      if (global.crypto && typeof global.crypto.getRandomValues === "function") {
        const buf = new Uint32Array(1);
        const limit = Math.floor(0x100000000 / n) * n;
        for (let i = 0; i < 64; i++) {
          global.crypto.getRandomValues(buf);
          if (buf[0] < limit) return buf[0] % n;
        }
      }
    } catch {}
    return Math.floor(Math.random() * n);
  }

  const DICE_RE = /^(\d{1,2})\s*d\s*(\d{1,3})(?:\s*([+-])\s*(\d{1,3}))?$/i;
  function parseDice(expr) {
    const raw = String(expr || "").trim().replace(/\s*\+\s*/g, "+").replace(/\s*-\s*/g, "-");
    const m = raw.match(DICE_RE);
    if (!m) return null;
    const count = Number(m[1]);
    const sides = Number(m[2]);
    const sign = m[3] === "-" ? -1 : 1;
    const mod = m[4] ? sign * Number(m[4]) : 0;
    if (count < 1 || count > 20) return null;
    if (sides < 2 || sides > 100) return null;
    if (Math.abs(mod) > 100) return null;
    return { count, sides, mod };
  }
  function rollDice(expr, rng) {
    const spec = parseDice(expr);
    if (!spec) return null;
    const r = rng || randInt;
    const results = [];
    for (let i = 0; i < spec.count; i++) results.push(r(spec.sides) + 1);
    const sum = results.reduce((a, b) => a + b, 0);
    const total = sum + spec.mod;
    return { expr: spec.count + "d" + spec.sides + (spec.mod ? (spec.mod > 0 ? "+" : "") + spec.mod : ""), count: spec.count, sides: spec.sides, mod: spec.mod, results, total };
  }
  global.KPCAdventureDice = { parseDice, rollDice, randInt };

  // ---------- original archetypes ----------
  const ARCHETYPES = [
    { id: "wayfinder", name: "Wayfinder", blurb: "Reads trails, maps and old signs.", stats: { Might: 3, Wits: 4, Charm: 2 }, item: "Map of the Long Road", voice: "fenrir" },
    { id: "scholar", name: "Scholar", blurb: "Solves riddles and notices details.", stats: { Might: 1, Wits: 5, Charm: 3 }, item: "Field Notebook", voice: "data" },
    { id: "trickster", name: "Trickster", blurb: "Talks fast and improvises faster.", stats: { Might: 2, Wits: 4, Charm: 4 }, item: "Lucky Coin", voice: "af_sky" },
    { id: "guardian", name: "Guardian", blurb: "Steady hands and a stout heart.", stats: { Might: 5, Wits: 2, Charm: 3 }, item: "Oaken Shield", voice: "onyx" },
    { id: "engineer", name: "Engineer", blurb: "Builds, fixes and takes things apart.", stats: { Might: 2, Wits: 5, Charm: 2 }, item: "Pocket Multitool", voice: "lens_core" },
    { id: "diplomat", name: "Diplomat", blurb: "Listens first and finds common ground.", stats: { Might: 2, Wits: 3, Charm: 5 }, item: "Letter of Passage", voice: "fable" },
  ];
  const VOICES = [
    { id: "onyx", label: "Onyx — calm and deep" },
    { id: "af_sky", label: "Sky — bright and playful" },
    { id: "fenrir", label: "Fenrir — warm and steady" },
    { id: "data", label: "Data — clear and precise" },
    { id: "fable", label: "Fable — expressive" },
    { id: "af_nova", label: "Nova — light and friendly" },
    { id: "lens_core", label: "Lens Core — measured" },
  ];

  // ---------- original campaigns ----------
  const CAMPAIGNS = {
    emberfall: {
      id: "emberfall",
      title: "The Lantern of Emberfall",
      blurb: "A village on the river has lost its guiding lantern. Find the old light before the fog rolls in.",
      start: "arrival",
      narratorVoice: "onyx",
      scenes: {
        arrival: {
          title: "The Foggy Landing",
          text: "The ferry bumps against a crooked pier. Emberfall huddles under a blanket of river fog, and every window is dark. An old sign at the landing reads: 'Light the way, and the way will keep you.' A ferry keeper waits beside a cold brazier, and beyond her the rope bridge fades into the mist.",
          choices: [
            { text: "Study the weathered waystone beside the pier", check: { stat: "Wits", dc: 10, success: "waystone_ok", failure: "waystone_fail" } },
            { text: "Ask the ferry keeper what happened to the lantern", check: { stat: "Charm", dc: 10, success: "keeper_ok", failure: "keeper_fail" } },
            { text: "Walk straight toward the rope bridge", to: "bridge" },
          ],
        },
        waystone_ok: {
          title: "The Waystone Riddle",
          text: "You brush moss from the waystone. Its carved lines are a simple riddle: 'A bridge of three ropes, a light for three souls; carry the ember where the river knits.' You copy the pattern into your notes. It matches the bridge ahead.",
          choices: [
            { text: "Take a rubbing of the runes and head for the bridge", to: "bridge", gain: "Rune Rubbing" },
            { text: "Ask the ferry keeper about the riddle first", to: "keeper_ok" },
          ],
        },
        waystone_fail: {
          title: "Moss and Misread Marks",
          text: "The moss hides most of the carving, and your first reading is wrong. You rub away a line by mistake, but no harm is done beyond a little lost time. The bridge still waits in the fog.",
          choices: [
            { text: "Leave the stone and head for the bridge", to: "bridge" },
            { text: "Ask the ferry keeper for help", to: "keeper_ok" },
          ],
        },
        keeper_ok: {
          title: "The Ferry Keeper's Story",
          text: "The keeper sets down her cup. 'The lantern kept the fog off the bridge. Last week a young smith took it to the old tunnel to mend the wick, and it went dark. The tunnel is behind the bridge. Here — my boatman's token. The stone-guard on the bridge trusts it.'",
          choices: [
            { text: "Accept the Boatman's Token and go to the bridge", to: "bridge", gain: "Boatman's Token" },
            { text: "Look for the tunnel first", to: "tunnel" },
          ],
        },
        keeper_fail: {
          title: "A Guarded Keeper",
          text: "The keeper studies you for a long moment, then shakes her head. 'Strangers ask many questions tonight. The bridge is that way. Mind the ropes.' She returns to her cold brazier. You still need to find that lantern.",
          choices: [
            { text: "Go to the rope bridge", to: "bridge" },
            { text: "Search the riverbank for a way around", to: "tunnel" },
          ],
        },
        bridge: {
          title: "The Three-Rope Bridge",
          text: "The bridge sways over black water. Halfway across, one rope goes slack and the planks tilt. A stone-guard statue waits on the far side, its hand held out as if expecting something.",
          choices: [
            { text: "Show the stone-guard the Boatman's Token", to: "bridge_ok", requires: "Boatman's Token" },
            { text: "Hold the lantern pole high and steady the rope", check: { stat: "Might", dc: 11, success: "bridge_ok", failure: "bridge_fail" }, bonusIf: { item: "Map of the Long Road", bonus: 1 } },
            { text: "Carefully test each plank and cross by wit", check: { stat: "Wits", dc: 11, success: "bridge_ok", failure: "bridge_fail" }, bonusIf: { item: "Rune Rubbing", bonus: 2 } },
            { text: "Turn back and look for the old tunnel", to: "tunnel" },
          ],
        },
        bridge_ok: {
          title: "Across the Fog",
          text: "The bridge holds. The stone-guard's hand closes gently around your token, or your steady step carries you past, and the far gate swings open. Inside the hill, warm copper light flickers somewhere below.",
          choices: [
            { text: "Follow the warm light down the steps", to: "heart" },
            { text: "Check the old tunnel behind the gate", to: "tunnel" },
          ],
        },
        bridge_fail: {
          title: "A Soaked Setback",
          text: "A plank tilts and you slide to one knee, clutching the rope. You pull yourself back to the near bank, wet to the elbows and out of breath. The tunnel entrance is visible downstream, and the bridge is still there.",
          choices: [
            { text: "Try the bridge again with a calmer approach", to: "bridge" },
            { text: "Follow the bank down to the tunnel", to: "tunnel" },
          ],
        },
        tunnel: {
          title: "The Lantern-Smith's Tunnel",
          text: "In a low stone tunnel, a young smith named Corin works by the glow of a single candle. The great lantern lies on a bench, its wick split and its glass clouded. 'I can mend it,' Corin says, 'but I cannot read the old wick pattern without the right notes.'",
          choices: [
            { text: "Help Corin decode the wick pattern", check: { stat: "Wits", dc: 11, success: "forge_ok", failure: "forge_fail" }, bonusIf: { item: "Rune Rubbing", bonus: 2 }, gainOnSuccess: "Mended Lantern" },
            { text: "Encourage Corin to trust the old craft", check: { stat: "Charm", dc: 11, success: "forge_ok", failure: "forge_fail" }, gainOnSuccess: "Mended Lantern" },
            { text: "Head up to the hall with what you have", to: "heart" },
          ],
        },
        forge_ok: {
          title: "The Wick Catches",
          text: "Together you fit the new wick and seal the glass. The lantern hums with a small, warm flame. Corin grins: 'Take it up to the tower at the heart of the hall. The village needs to see it from the bridge.'",
          choices: [
            { text: "Carry the mended lantern to the hall", to: "heart" },
          ],
        },
        forge_fail: {
          title: "A Crooked Wick",
          text: "The wick frays and the flame sputters out. Corin sighs, then laughs softly. 'Close. We will manage.' You are tired, but the hall is just up the steps. Maybe the hall keeps an old ember you can use.",
          choices: [
            { text: "Go up to the hall", to: "heart" },
            { text: "Take a breath and try the wick once more", to: "tunnel" },
          ],
        },
        heart: {
          title: "The Hall of Embers",
          text: "The old hall is round and quiet, its ceiling lost in shadow. Three paths wait: a narrow tower stair where the village lantern once shone, the harbor door where the ferry waits, and a warm hearth that could keep one small flame alive for you alone.",
          choices: [
            { text: "Climb the tower and relight the village lantern", check: { stat: "Charm", dc: 10, success: "ending_lit", failure: "ending_lit" }, bonusIf: { item: "Mended Lantern", bonus: 2 } },
            { text: "Carry an ember to the harbor and light the ferry beacon", to: "ending_harbor" },
            { text: "Keep the last warm ember for yourself", to: "ending_keeper" },
          ],
        },
        ending_lit: {
          title: "Ending — The Lantern Shines",
          ending: true,
          text: "You climb the tower and set the flame in its cradle. Warm gold light spills over Emberfall, the fog peels back from the bridge, and the ferry keeper raises her hand in a wave. Corin's hammer rings out below like a bell. The village has its way home again.",
        },
        ending_harbor: {
          title: "Ending — The Harbor Flame",
          ending: true,
          text: "You carry a coal down to the harbor and stir it into the ferry beacon. The light is smaller than the old lantern, but it reaches the water. Boats will find the landing tonight, and tomorrow the village can mend the rest together.",
        },
        ending_keeper: {
          title: "Ending — A Private Ember",
          ending: true,
          text: "You carry the ember to a quiet corner of the hall. It is warm and steady, and the fog cannot reach it. Far off, the bridge creaks in the dark. You have light for yourself — and a choice to come back and share it another day.",
        },
      },
    },
    glasssea: {
      id: "glasssea",
      title: "Signal from the Glass Sea",
      blurb: "A research station drifts silent above a mirror-flat ocean. Wake its signal and guide it home.",
      start: "dock",
      narratorVoice: "lens_core",
      scenes: {
        dock: {
          title: "The Silent Dock",
          text: "Your little tender docks against the Glass Sea station. The hull hums, the lights are dim, and the glass ocean below reflects a sky full of stars. Somewhere inside, a beacon is repeating a broken message into the quiet.",
          choices: [
            { text: "Decode the beacon log at the dock terminal", check: { stat: "Wits", dc: 10, success: "log_ok", failure: "log_fail" }, gainOnSuccess: "Beacon Access Code" },
            { text: "Call out on the open channel", check: { stat: "Charm", dc: 10, success: "channel_ok", failure: "channel_fail" }, gainOnSuccess: "Friendly Signal" },
            { text: "Climb the maintenance mast to check the dish", check: { stat: "Might", dc: 10, success: "mast_ok", failure: "mast_fail" }, bonusIf: { item: "Pocket Multitool", bonus: 2 }, gainOnSuccess: "Signal Mirror" },
          ],
        },
        log_ok: {
          title: "The Beacon Log",
          text: "The terminal wakes under your hands. Most of the log is static, but one line stays bright: 'ARCHIVE KEY: TIDEWATER.' A map blinks: the central hub is two rings inward.",
          choices: [
            { text: "Take the access code and head to the central hub", to: "hub" },
          ],
        },
        log_fail: {
          title: "Static and Guesswork",
          text: "The old terminal scrolls nonsense. You spend longer than you should punching at the keys before giving up. Still, the corridor lights point inward toward the hub.",
          choices: [
            { text: "Leave the terminal and go to the central hub", to: "hub" },
          ],
        },
        channel_ok: {
          title: "A Voice in the Static",
          text: "You key the open channel. For a moment there is only hiss; then a tired voice answers from another relay: 'Whoever you are — keep the beacon on. We are coming to guide her home.' A friendly signal marker pulses on your tablet.",
          choices: [
            { text: "Carry the friendly signal to the central hub", to: "hub" },
          ],
        },
        channel_fail: {
          title: "No Answer",
          text: "Your voice echoes back over the open channel, unanswered. The beacon keeps repeating its broken message. You move on toward the hub.",
          choices: [
            { text: "Go to the central hub", to: "hub" },
          ],
        },
        mast_ok: {
          title: "The Signal Mirror",
          text: "Cold wind tugs at your jacket as you climb. At the top, the relay dish is tilted a hand's width off its mark. You straighten it and fold a spare signal mirror into your pack. The station's lights flicker brighter below.",
          choices: [
            { text: "Climb down and enter the central hub", to: "hub" },
          ],
        },
        mast_fail: {
          title: "A Slippery Rung",
          text: "Halfway up, a rung slips and you catch the rail with a jolt. You climb back down, knees shaking. The hub entrance glows patiently across the deck.",
          choices: [
            { text: "Head for the central hub", to: "hub" },
          ],
        },
        hub: {
          title: "The Ring Hub",
          text: "The central hub is a round room of glass and quiet machines. Two consoles glow: the archive on the left contains the station's maps, and a sleeper bay on the right holds the crew in long silver rest. A great glass horn dominates the far wall, waiting to sound.",
          choices: [
            { text: "Open the archive and read the tide charts", check: { stat: "Wits", dc: 11, success: "archive_ok", failure: "archive_fail" }, bonusIf: { item: "Beacon Access Code", bonus: 2 }, gainOnSuccess: "Tide Chart" },
            { text: "Gently wake the sleeping crew", check: { stat: "Charm", dc: 11, success: "sleepers_ok", failure: "sleepers_fail" }, bonusIf: { item: "Friendly Signal", bonus: 2 }, gainOnSuccess: "Crew Trust" },
            { text: "Walk straight to the glass horn", to: "finale" },
          ],
        },
        archive_ok: {
          title: "The Tide Chart",
          text: "The archive opens with a soft chime. A glowing chart shows the glass sea's slow currents and a safe route home for the station. You copy the chart into your pack.",
          choices: [
            { text: "Take the chart to the glass horn", to: "finale" },
          ],
        },
        archive_fail: {
          title: "A Locked Drawer",
          text: "The archive answers with a flat red line. Without the right key you only glimpse a corner of a chart before the screen dims. The glass horn still waits.",
          choices: [
            { text: "Go to the glass horn", to: "finale" },
          ],
        },
        sleepers_ok: {
          title: "The Crew Wakes",
          text: "You speak softly to the sleeper bay and press the wake sequence one careful step at a time. One by one, the silver covers fold back. The crew stretches, looks around, and begins to smile. 'You kept the station steady,' says the captain. 'We are with you.'",
          choices: [
            { text: "Bring the crew to the glass horn", to: "finale" },
          ],
        },
        sleepers_fail: {
          title: "Too Fast to Wake",
          text: "The wake sequence stumbles. A warning tone sounds and the sleepers stay still, but the bay resets with no harm done. 'We will wake when it is safe,' reads a small note on the console. The glass horn still waits.",
          choices: [
            { text: "Go to the glass horn", to: "finale" },
          ],
        },
        finale: {
          title: "The Glass Horn",
          text: "The glass horn rises above you like a frozen wave. Through its curved wall you can see the mirror sea, the far horizon, and the first hint of dawn. One long note from it will carry for miles.",
          choices: [
            { text: "Sound the horn and guide the station home", check: { stat: "Wits", dc: 11, success: "ending_guided", failure: "ending_drift" }, bonusIf: { item: "Signal Mirror", bonus: 2 } },
            { text: "Send the archive out to the next ship", check: { stat: "Charm", dc: 12, success: "ending_archive", failure: "ending_drift" }, bonusIf: { item: "Beacon Access Code", bonus: 2 } },
            { text: "Stay aboard and keep the station's lights alive", to: "ending_keeper" },
          ],
        },
        ending_guided: {
          title: "Ending — Guided Home",
          ending: true,
          text: "You set your hands on the horn's cool rim and call one long, clear note. The signal mirror flashes in reply from the horizon. Slowly, gracefully, the Glass Sea station turns for home, with a lightsome crew or a faithful beacon to show the way.",
        },
        ending_archive: {
          title: "Ending — The Next Ship",
          ending: true,
          text: "A stream of letters, maps and tide charts pours from the horn across the glass sea. Somewhere out past the dawn, a ship's radio catches the signal and answers with a bright two-tone chime. The station's story will travel further than its hull.",
        },
        ending_keeper: {
          title: "Ending — The Quiet Light",
          ending: true,
          text: "You choose to stay. The station lights warm slowly from dim to gold as you move through the rings, checking each little machine. The glass sea stays calm. One day a ship will come; until then, the beacon has a keeper.",
        },
        ending_drift: {
          title: "Ending — Adrift a Little Longer",
          ending: true,
          text: "The horn's note rolls out and fades without finding its mark. The station drifts on, but the lights stay steady, and you know the station's name now. You settle in beside the glass wall and watch the slow stars turn. The next attempt will be better.",
        },
      },
    },
  };

  const STORAGE_DEFAULT = {
    characters: [],
    activeCharacterId: null,
    run: null,
    saves: {},
    notes: [],
    diceHistory: [],
    narrate: false,
    narratorVoice: "",
    tab: "play",
    editingCharacterId: null,
  };

  function defaultCharacter(name, archetypeId) {
    const arch = ARCHETYPES.find((a) => a.id === archetypeId) || ARCHETYPES[0];
    return {
      id: "ch-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 9999).toString(36),
      name: name || "Rowan",
      archetypeId: arch.id,
      stats: { ...arch.stats },
      inventory: [arch.item],
      resolve: 6,
      createdAt: Date.now(),
    };
  }

  function archetypeOf(id) {
    return ARCHETYPES.find((a) => a.id === id) || ARCHETYPES[0];
  }

  async function activate(ctx) {
    await ctx.stateReady();
    const saved = ctx.getState("game", STORAGE_DEFAULT);
    const state = Object.assign({}, JSON.parse(JSON.stringify(STORAGE_DEFAULT)), saved || {});
    state.characters = Array.isArray(state.characters) ? state.characters : [];
    state.notes = Array.isArray(state.notes) ? state.notes : [];
    state.diceHistory = Array.isArray(state.diceHistory) ? state.diceHistory : [];
    state.saves = state.saves && typeof state.saves === "object" ? state.saves : {};
    if (!state.narratorVoice) state.narratorVoice = "onyx";
    if (!["play", "character", "dice", "notes"].includes(state.tab)) state.tab = "play";

    function persist() {
      ctx.setState("game", state);
    }

    const el = ctx.el;
    ctx.root.textContent = "";
    const page = el("div", { class: "adv-page lm-page" });

    page.appendChild(el("section", { class: "adv-hero lm-hero" }, [
      el("h3", { text: "Adventure" }),
      el("p", { class: "lm-muted", text: "Original tabletop tales, a fair dice roller and character sheets. Play offline; notes and saves persist on this device and profile." }),
    ]));

    const statusLine = el("div", { class: "adv-status", id: "advStatus", "aria-live": "polite" });
    const nav = el("div", { class: "adv-nav lm-row", role: "tablist", "aria-label": "Adventure sections" });
    const tabDefs = [
      ["play", "Adventure"],
      ["character", "Character"],
      ["dice", "Dice"],
      ["notes", "Notes & Saves"],
    ];
    const tabBtns = {};
    for (const [id, label] of tabDefs) {
      const b = el("button", { type: "button", role: "tab", class: "adv-tab", id: "adv-tab-" + id, text: label, onclick: () => setTab(id) });
      tabBtns[id] = b;
      nav.appendChild(b);
    }
    page.appendChild(nav);
    page.appendChild(statusLine);

    // ---------- PLAY SECTION ----------
    const playSec = el("section", { id: "adv-sec-play", class: "adv-section" });
    const playBox = el("div", { class: "lm-col" });
    playSec.appendChild(playBox);
    page.appendChild(playSec);

    // ---------- CHARACTER SECTION ----------
    const charSec = el("section", { id: "adv-sec-character", class: "adv-section", hidden: true });
    const charName = el("input", { type: "text", id: "advCharName", placeholder: "Character name", "aria-label": "Character name", maxlength: "40" });
    const charArch = el("select", { id: "advCharArch", "aria-label": "Archetype" });
    ARCHETYPES.forEach((a) => charArch.appendChild(el("option", { value: a.id, text: a.name + " — " + a.blurb })));
    const statInputs = {};
    for (const stat of ["Might", "Wits", "Charm"]) {
      statInputs[stat] = el("input", { type: "number", min: "1", max: "6", value: "3", id: "advStat" + stat, "aria-label": stat + " (1 to 6)" });
    }
    const charItems = el("input", { type: "text", id: "advCharItems", placeholder: "Items, separated by commas", "aria-label": "Inventory items" });
    const charMsg = el("div", { class: "lm-muted", id: "advCharMsg", "aria-live": "polite" });
    const charList = el("div", { id: "advCharList", class: "lm-list" });
    const saveCharBtn = el("button", { type: "button", class: "primary", id: "advSaveCharBtn", text: "Save character" });
    const newCharBtn = el("button", { type: "button", id: "advNewCharBtn", text: "New character" });
    const quickCharBtn = el("button", { type: "button", id: "advQuickCharBtn", text: "Quick character" });
    let editingId = state.editingCharacterId || null;

    function fillCharForm(ch) {
      if (!ch) {
        const arch = ARCHETYPES[0];
        charName.value = "";
        charArch.value = arch.id;
        charItems.value = arch.item;
        for (const s of ["Might", "Wits", "Charm"]) statInputs[s].value = String(arch.stats[s]);
        editingId = null;
        state.editingCharacterId = null;
        return;
      }
      editingId = ch.id;
      state.editingCharacterId = ch.id;
      charName.value = ch.name;
      charArch.value = ch.archetypeId || "wayfinder";
      charItems.value = (ch.inventory || []).join(", ");
      for (const s of ["Might", "Wits", "Charm"]) statInputs[s].value = String((ch.stats && ch.stats[s]) || 3);
      saveCharBtn.textContent = "Update character";
    }

    charArch.addEventListener("change", () => {
      if (editingId) return;
      const arch = archetypeOf(charArch.value);
      for (const s of ["Might", "Wits", "Charm"]) statInputs[s].value = String(arch.stats[s]);
      if (!charItems.value.trim() || ARCHETYPES.some((a) => a.item === charItems.value.trim())) charItems.value = arch.item;
      charMsg.textContent = "Archetype defaults loaded: " + arch.name + ". You can adjust the stats.";
    });

    function readCharForm() {
      const name = charName.value.trim().slice(0, 40);
      if (!name) throw new Error("Give your character a name.");
      const stats = {};
      for (const s of ["Might", "Wits", "Charm"]) {
        const v = Math.round(Number(statInputs[s].value));
        if (!Number.isFinite(v) || v < 1 || v > 6) throw new Error(s + " must be between 1 and 6.");
        stats[s] = v;
      }
      const inventory = charItems.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
      return { name, archetypeId: charArch.value || "wayfinder", stats, inventory };
    }

    function renderCharacters() {
      charList.textContent = "";
      if (!state.characters.length) {
        charList.appendChild(el("p", { class: "lm-muted", text: "No characters yet. Create one or press Quick character." }));
      }
      for (const ch of state.characters) {
        const arch = archetypeOf(ch.archetypeId);
        const active = ch.id === state.activeCharacterId;
        const card = el("div", { class: "lm-list-item adv-char-card" + (active ? " active" : "") }, [
          el("div", { class: "adv-char-head" }, [
            el("strong", { text: ch.name }),
            el("span", { class: "lm-pill" + (active ? " ok" : ""), text: active ? "Active" : arch.name }),
          ]),
          el("div", { class: "lm-muted", text: "Might " + ch.stats.Might + " · Wits " + ch.stats.Wits + " · Charm " + ch.stats.Charm + " · Resolve " + ch.resolve }),
          el("div", { class: "lm-muted", text: "Items: " + ((ch.inventory || []).join(", ") || "none") }),
          el("div", { class: "lm-row" }, [
            el("button", { type: "button", text: active ? "Selected" : "Select", disabled: active, onclick: () => { state.activeCharacterId = ch.id; persist(); renderCharacters(); renderPlay(); charMsg.textContent = ch.name + " is ready for an adventure."; } }),
            el("button", { type: "button", text: "Edit", onclick: () => { fillCharForm(ch); charMsg.textContent = "Editing " + ch.name; renderCharacters(); } }),
            el("button", { type: "button", class: "danger", text: "Delete", onclick: () => {
              state.characters = state.characters.filter((x) => x.id !== ch.id);
              if (state.activeCharacterId === ch.id) state.activeCharacterId = state.characters[0] ? state.characters[0].id : null;
              if (editingId === ch.id) fillCharForm(null);
              persist();
              renderCharacters();
              renderPlay();
              charMsg.textContent = "Deleted " + ch.name + ".";
            } }),
          ]),
        ]);
        charList.appendChild(card);
      }
    }

    saveCharBtn.addEventListener("click", () => {
      try {
        const data = readCharForm();
        if (editingId) {
          const old = state.characters.find((c) => c.id === editingId);
          if (old) {
            Object.assign(old, data);
            charMsg.textContent = "Updated " + old.name + ".";
          }
        } else {
          const ch = Object.assign(defaultCharacter(data.name, data.archetypeId), { stats: data.stats, inventory: data.inventory });
          state.characters.push(ch);
          state.activeCharacterId = ch.id;
          charMsg.textContent = "Saved " + ch.name + " and selected as active character.";
        }
        if (!state.characters.some((c) => c.id === state.activeCharacterId)) {
          state.activeCharacterId = state.characters[0] ? state.characters[0].id : null;
        }
        persist();
        fillCharForm(null);
        saveCharBtn.textContent = "Save character";
        renderCharacters();
        renderPlay();
      } catch (e) {
        charMsg.textContent = e.message;
      }
    });
    newCharBtn.addEventListener("click", () => {
      fillCharForm(null);
      saveCharBtn.textContent = "Save character";
      charMsg.textContent = "New character form ready.";
    });
    quickCharBtn.addEventListener("click", () => {
      const arch = ARCHETYPES[state.characters.length % ARCHETYPES.length];
      const names = ["Rowan", "Mira", "Tobin", "Sable", "Juniper", "Orin"];
      const name = names[state.characters.length % names.length] + " the " + arch.name;
      const ch = defaultCharacter(name, arch.id);
      state.characters.push(ch);
      state.activeCharacterId = ch.id;
      persist();
      fillCharForm(ch);
      renderCharacters();
      renderPlay();
      charMsg.textContent = "Quick character created: " + name + ".";
    });

    charSec.append(
      el("div", { class: "lm-grid" }, [
        el("section", { class: "lm-card" }, [
          el("h4", { text: editingId ? "Edit character" : "New character" }),
          el("div", { class: "adv-form" }, [
            el("label", {}, ["Name", charName]),
            el("label", {}, ["Archetype", charArch]),
            el("div", { class: "adv-stat-grid" }, [
              el("label", {}, ["Might", statInputs.Might]),
              el("label", {}, ["Wits", statInputs.Wits]),
              el("label", {}, ["Charm", statInputs.Charm]),
            ]),
            el("label", {}, ["Starting items", charItems]),
          ]),
          el("p", { class: "lm-muted", text: "Stats run from 1 to 6. Checks roll one six-sided die plus the stat against a difficulty." }),
          el("div", { class: "lm-row" }, [saveCharBtn, newCharBtn, quickCharBtn]),
          charMsg,
        ]),
        el("section", { class: "lm-card" }, [
          el("h4", { text: "Saved characters" }),
          charList,
        ]),
      ])
    );

    // ---------- PLAY RENDERING ----------
    let lastRoll = null;

    function snapshotRun() {
      return state.run ? JSON.parse(JSON.stringify(state.run)) : null;
    }

    function renderPlay() {
      playBox.textContent = "";
      const run = state.run;
      if (!run) {
        playBox.appendChild(el("section", { class: "lm-card" }, [
          el("h4", { text: "Choose a campaign" }),
          el("p", { class: "lm-muted", text: "Both campaigns are original stories with branching choices, dice checks and several endings." }),
        ]));
        const grid = el("div", { class: "lm-grid" });
        for (const camp of Object.values(CAMPAIGNS)) {
          const activeChar = state.characters.find((c) => c.id === state.activeCharacterId);
          grid.appendChild(el("section", { class: "lm-card adv-campaign-card" }, [
            el("h3", { text: camp.title }),
            el("p", { class: "lm-muted", text: camp.blurb }),
            el("p", { class: "lm-muted", text: activeChar ? "Hero: " + activeChar.name + " the " + archetypeOf(activeChar.archetypeId).name : "No active character yet — start and Pocket will make a quick hero for you." }),
            el("div", { class: "lm-row" }, [
              el("button", { type: "button", class: "primary", text: "Start " + camp.title, onclick: () => startCampaign(camp.id) }),
            ]),
          ]));
        }
        playBox.appendChild(grid);
        if (Object.values(state.saves).some(Boolean)) {
          const saveBox = el("section", { class: "lm-card" }, [
            el("h4", { text: "Saved games" }),
            el("p", { class: "lm-muted", text: "Load a manual save from the Notes & Saves tab, or resume from the top of the adventure after a reload." }),
          ]);
          playBox.appendChild(saveBox);
        }
        return;
      }

      const camp = CAMPAIGNS[run.campaignId];
      const scene = camp && camp.scenes[run.sceneId];
      if (!camp || !scene) {
        playBox.appendChild(el("p", { class: "lm-error", text: "This saved scene is no longer in the campaign. Choose a campaign to start fresh." }));
        playBox.appendChild(el("button", { type: "button", class: "primary", text: "Back to campaigns", onclick: () => { state.run = null; persist(); renderPlay(); } }));
        return;
      }
      const char = run.character;
      const sheet = el("section", { class: "lm-card adv-sheet" }, [
        el("div", { class: "adv-sheet-head" }, [
          el("strong", { text: char.name + " · " + archetypeOf(char.archetypeId).name }),
          el("span", { class: "adv-resolve", "aria-label": "Resolve " + run.resolve + " of 6", text: "Resolve " + run.resolve + "/6" }),
        ]),
        el("div", { class: "lm-chips" }, [
          el("span", { class: "lm-pill", text: "Might " + char.stats.Might }),
          el("span", { class: "lm-pill", text: "Wits " + char.stats.Wits }),
          el("span", { class: "lm-pill", text: "Charm " + char.stats.Charm }),
          run.inventory.length
            ? run.inventory.map((it) => el("span", { class: "lm-pill ok", text: "🎒 " + it }))
            : el("span", { class: "lm-pill", text: "Empty pack" }),
        ]),
        el("div", { class: "lm-row" }, [
          el("button", { type: "button", text: "Save to slot 1", onclick: () => saveToSlot(1) }),
          el("button", { type: "button", text: "Save to slot 2", onclick: () => saveToSlot(2) }),
          el("span", { class: "lm-muted", text: "Progress autosaves after each choice." }),
        ]),
      ]);
      playBox.appendChild(sheet);

      const sceneCard = el("section", { class: "lm-card adv-scene" + (scene.ending ? " ending" : "") }, [
        el("div", { class: "adv-scene-title" }, [
          el("h3", { text: scene.title }),
          el("span", { class: "lm-pill", text: camp.title }),
        ]),
        el("p", { class: "adv-scene-text", text: scene.text }),
      ]);
      if (lastRoll && run.sceneId === lastRoll.sceneId) {
        sceneCard.appendChild(el("div", { class: "adv-roll-note", text:
          "Last check: " + lastRoll.stat + " " + lastRoll.statVal + (lastRoll.bonusNote || "") + " + d6 " + lastRoll.die + " = " + lastRoll.total + " vs DC " + lastRoll.dc + " → " + (lastRoll.success ? "success" : "setback")
        }));
      }
      if (scene.ending) {
        sceneCard.appendChild(el("p", { class: "lm-muted", text: "You reached an ending. Try another path, or start a different campaign." }));
        sceneCard.appendChild(el("div", { class: "lm-row" }, [
          el("button", { type: "button", class: "primary", text: "Play this campaign again", onclick: () => startCampaign(camp.id, true) }),
          el("button", { type: "button", text: "Choose another campaign", onclick: () => { state.run = null; lastRoll = null; persist(); renderPlay(); } }),
        ]));
      } else {
        const choices = (scene.choices || []).filter((ch) => !ch.requires || run.inventory.includes(ch.requires));
        if (!choices.length) {
          sceneCard.appendChild(el("p", { class: "lm-error", text: "No available choices here. Start again or return to campaigns." }));
        }
        for (const ch of choices) {
          const label = ch.check ? "🎲 " + ch.text + " (" + ch.check.stat + " check, DC " + ch.check.dc + ")" : ch.text + (ch.requires ? " ✓" : "");
          sceneCard.appendChild(el("button", { type: "button", class: "adv-choice", text: label, onclick: () => choose(ch) }));
        }
      }
      playBox.appendChild(sceneCard);

      if (run.log && run.log.length) {
        const logCard = el("section", { class: "lm-card" }, [
          el("h4", { text: "Recent choices" }),
          el("ul", { class: "lm-list" }, run.log.slice(-6).map((l) => el("li", { class: "lm-list-item lm-muted", text: l.text }))),
        ]);
        playBox.appendChild(logCard);
      }
      const narrToggle = el("input", { type: "checkbox", id: "advNarrChk" });
      narrToggle.checked = !!state.narrate;
      narrToggle.addEventListener("change", () => {
        state.narrate = !!narrToggle.checked;
        persist();
        if (state.narrate) ctx.toast("Narration on: scenes and reactions will be read with your chosen voices.");
      });
      const narrSel = el("select", { "aria-label": "Narrator voice" });
      for (const v of VOICES) narrSel.appendChild(el("option", { value: v.id, text: v.label }));
      narrSel.value = state.narratorVoice || "onyx";
      narrSel.addEventListener("change", () => { state.narratorVoice = narrSel.value; persist(); });
      playBox.appendChild(el("section", { class: "lm-card adv-voice-box" }, [
        el("h4", { text: "Narration" }),
        el("div", { class: "lm-row" }, [
          el("label", {}, [narrToggle, " Read scenes aloud"]),
          el("label", {}, ["Narrator voice", narrSel]),
        ]),
        el("p", { class: "lm-muted", text: "Scenes use the narrator voice; character reactions use your hero's archetype voice. Voice output respects the selected voice and can be muted with Stop or by leaving the mode." }),
      ]));
    }

    function speakScene(scene, camp) {
      if (!state.narrate) return;
      const voice = state.narratorVoice || camp.narratorVoice || "onyx";
      const text = scene.title + ". " + scene.text;
      ctx.sayAs(text.slice(0, 700), voice);
    }
    function speakQuip(text, run) {
      if (!state.narrate || !run) return;
      const arch = archetypeOf(run.character.archetypeId);
      ctx.sayAs(text, arch.voice);
    }

    function startCampaign(campaignId, again) {
      const camp = CAMPAIGNS[campaignId];
      if (!camp) return;
      let ch = state.characters.find((c) => c.id === state.activeCharacterId);
      if (!ch) {
        if (!state.characters.length) {
          ch = defaultCharacter("Rowan", "wayfinder");
          state.characters.push(ch);
        } else {
          ch = state.characters[0];
        }
        state.activeCharacterId = ch.id;
      }
      state.run = {
        campaignId,
        sceneId: camp.start,
        character: JSON.parse(JSON.stringify(ch)),
        inventory: [...(ch.inventory || [])],
        resolve: ch.resolve || 6,
        log: [],
        startedAt: Date.now(),
        ended: false,
      };
      lastRoll = null;
      persist();
      renderPlay();
      renderCharacters();
      const scene = camp.scenes[camp.start];
      if (!again) ctx.status("Adventure started: " + camp.title);
      speakScene(scene, camp);
    }

    function goToScene(sceneId, note, quip) {
      const run = state.run;
      const camp = CAMPAIGNS[run.campaignId];
      const scene = camp.scenes[sceneId];
      if (!scene) return;
      run.sceneId = sceneId;
      if (scene.ending) {
        run.ended = true;
        run.endingId = sceneId;
        run.log.push({ text: "Ending reached: " + scene.title, at: Date.now() });
      }
      if (note) run.log.push({ text: note, at: Date.now() });
      if (run.log.length > 30) run.log = run.log.slice(-30);
      persist();
      renderPlay();
      speakScene(scene, camp);
      if (quip) speakQuip(quip, run);
      const box = document.getElementById("advStatus");
      if (box) box.textContent = note || ("You are at: " + scene.title);
    }

    function choose(choice) {
      const run = state.run;
      if (!run || run.ended) return;
      const camp = CAMPAIGNS[run.campaignId];
      let dest = choice.to;
      let checkText = "";
      let quip = null;
      if (choice.check) {
        const c = choice.check;
        let bonus = 0;
        let bonusNote = "";
        if (c.bonusIf && run.inventory.includes(c.bonusIf.item)) {
          bonus = c.bonusIf.bonus || 0;
          bonusNote = " (+" + bonus + " from " + c.bonusIf.item + ")";
        }
        const die = randInt(6) + 1;
        const statVal = Number(run.character.stats[c.stat] || 0) + bonus;
        const total = die + statVal;
        const success = total >= c.dc;
        lastRoll = { sceneId: run.sceneId, stat: c.stat, die, statVal, bonusNote, total, dc: c.dc, success };
        dest = success ? c.success : c.failure;
        checkText = "Check: " + c.stat + " " + statVal + bonusNote + " + roll " + die + " = " + total + " vs DC " + c.dc + " → " + (success ? "success" : "setback");
        if (!success) {
          run.resolve = Math.max(0, run.resolve - 1);
          if (run.resolve === 0) {
            run.resolve = 3;
            checkText += ". You take a short breather and recover some resolve.";
          }
        }
        if (success && c.gainOnSuccess && !run.inventory.includes(c.gainOnSuccess)) {
          run.inventory.push(c.gainOnSuccess);
          checkText += " You gained: " + c.gainOnSuccess + ".";
        }
        if (success) {
          ctx.react("happiness", "excited");
          ctx.sound("happy", { event: "adventure_check" });
          quip = successLines[randInt(successLines.length)];
        } else {
          ctx.react("sadness", "disappointed");
          ctx.sound("sad", { event: "adventure_check" });
          quip = failLines[randInt(failLines.length)];
        }
      }
      if (choice.gain && !run.inventory.includes(choice.gain)) {
        run.inventory.push(choice.gain);
        checkText += (checkText ? " " : "") + "You gained: " + choice.gain + ".";
      }
      const note = checkText ? checkText + " · Chose: " + choice.text : "Chose: " + choice.text;
      if (dest) goToScene(dest, note, quip);
      else {
        persist();
        renderPlay();
      }
    }
    const successLines = ["Yes! That worked.", "Steady hands. Good choice.", "The path opens.", "That is the way."];
    const failLines = ["Not quite — but you are still on your feet.", "A stumble, not the end.", "That will cost a little resolve.", "The dice have other plans."];

    // ---------- DICE SECTION ----------
    const diceSec = el("section", { id: "adv-sec-dice", class: "adv-section", hidden: true });
    const diceExpr = el("input", { type: "text", id: "advDiceExpr", value: "1d20", placeholder: "e.g. 2d6+1", "aria-label": "Dice expression" });
    const diceOut = el("div", { id: "advDiceOut", class: "adv-dice-out", "aria-live": "polite" });
    const diceHist = el("div", { id: "advDiceHist", class: "lm-list" });
    const diceQuick = el("div", { class: "lm-row adv-dice-quick" });
    for (const sides of [4, 6, 8, 10, 12, 20, 100]) {
      diceQuick.appendChild(el("button", { type: "button", text: "d" + sides, onclick: () => doRoll("1d" + sides) }));
    }

    function renderDice() {
      diceHist.textContent = "";
      if (!state.diceHistory.length) {
        diceHist.appendChild(el("p", { class: "lm-muted", text: "Rolls appear here (last 20)." }));
      }
      for (const h of state.diceHistory.slice().reverse()) {
        diceHist.appendChild(el("div", { class: "lm-list-item" }, [
          el("strong", { text: h.total + "  " }),
          el("span", { class: "lm-muted", text: h.expr + " → [" + h.results.join(", ") + "]" + (h.mod ? " " + (h.mod > 0 ? "+" : "") + h.mod : "") + " · " + new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }),
        ]));
      }
    }

    function doRoll(expr) {
      const res = rollDice(expr);
      if (!res) {
        diceOut.textContent = "Use NdM or NdM+S, for example 1d20, 2d6+1 or 3d8-2. Dice count 1–20, sides 2–100.";
        return null;
      }
      diceOut.textContent = res.expr + " → " + res.results.join(" + ") + (res.mod ? (res.mod > 0 ? " + " : " - ") + Math.abs(res.mod) : "") + " = " + res.total;
      state.diceHistory.push({ expr: res.expr, results: res.results, total: res.total, mod: res.mod, at: Date.now() });
      if (state.diceHistory.length > 20) state.diceHistory = state.diceHistory.slice(-20);
      persist();
      renderDice();
      const out = document.getElementById("advDiceOut");
      if (out) {
        out.classList.remove("rolling");
        void out.offsetWidth;
        out.classList.add("rolling");
      }
      ctx.sound("dice", { event: "dice" });
      ctx.react("surprise", "dice_roll");
      if (res.count === 1 && res.sides === 20 && res.results[0] === 20) {
        ctx.sound("excited", { event: "natural_20", cooldownMs: 0 });
        ctx.react("excitement", "cheers");
      } else if (res.count === 1 && res.sides === 20 && res.results[0] === 1) {
        ctx.sound("disappointed", { event: "natural_1", cooldownMs: 0 });
      }
      return res;
    }
    diceExpr.addEventListener("keydown", (ev) => { if (ev.key === "Enter") doRoll(diceExpr.value); });
    diceSec.append(
      el("section", { class: "lm-card" }, [
        el("h4", { text: "Dice roller" }),
        el("p", { class: "lm-muted", text: "Fair rolls using your browser's secure random generator when available. Notation: NdM+S (for example 3d6+2)." }),
        el("div", { class: "lm-row" }, [diceExpr, el("button", { type: "button", class: "primary", text: "Roll", onclick: () => doRoll(diceExpr.value) })]),
        diceQuick,
        diceOut,
      ]),
      el("section", { class: "lm-card" }, [el("h4", { text: "Roll history" }), diceHist])
    );

    // ---------- NOTES & SAVES ----------
    const notesSec = el("section", { id: "adv-sec-notes", class: "adv-section", hidden: true });
    const noteInput = el("textarea", { id: "advNoteInput", placeholder: "Campaign note: clues, names, promises…", "aria-label": "New campaign note" });
    const noteMsg = el("div", { class: "lm-muted", id: "advNoteMsg", "aria-live": "polite" });
    const noteList = el("div", { id: "advNoteList", class: "lm-list" });
    const savesBox = el("div", { id: "advSaves", class: "lm-list" });

    function renderNotesSaves() {
      noteList.textContent = "";
      if (!state.notes.length) noteList.appendChild(el("p", { class: "lm-muted", text: "No notes yet. Add a clue or reminder for your next session." }));
      for (const n of state.notes) {
        noteList.appendChild(el("div", { class: "lm-list-item" }, [
          el("div", { class: "adv-note-text", text: n.text }),
          el("div", { class: "lm-row" }, [
            el("span", { class: "lm-muted", text: new Date(n.at).toLocaleString() }),
            el("button", { type: "button", class: "danger", text: "Delete", onclick: () => {
              state.notes = state.notes.filter((x) => x.id !== n.id);
              persist();
              renderNotesSaves();
            } }),
          ]),
        ]));
      }
      savesBox.textContent = "";
      const any = Object.values(state.saves).some(Boolean);
      if (!any) savesBox.appendChild(el("p", { class: "lm-muted", text: "No manual saves yet. Use “Save to slot 1/2” during an adventure." }));
      for (const slot of [1, 2, 3]) {
        const s = state.saves[String(slot)];
        if (!s) continue;
        const camp = CAMPAIGNS[s.campaignId];
        const scene = camp && camp.scenes[s.sceneId];
        savesBox.appendChild(el("div", { class: "lm-list-item" }, [
          el("strong", { text: "Slot " + slot + ": " + (camp ? camp.title : s.campaignId) + " — " + (scene ? scene.title : s.sceneId) }),
          el("div", { class: "lm-muted", text: (s.character ? s.character.name : "Hero") + " · saved " + new Date(s.savedAt || Date.now()).toLocaleString() }),
          el("div", { class: "lm-row" }, [
            el("button", { type: "button", class: "primary", text: "Load slot " + slot, onclick: () => loadSlot(slot) }),
            el("button", { type: "button", class: "danger", text: "Delete slot " + slot, onclick: () => {
              delete state.saves[String(slot)];
              persist();
              renderNotesSaves();
            } }),
          ]),
        ]));
      }
    }
    noteInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) addNote();
    });
    function addNote() {
      const text = noteInput.value.trim();
      if (!text) { noteMsg.textContent = "Type a note first."; return; }
      state.notes.push({ id: "n-" + Date.now().toString(36) + Math.floor(Math.random() * 999), text: text.slice(0, 1000), at: Date.now() });
      noteInput.value = "";
      persist();
      renderNotesSaves();
      noteMsg.textContent = "Note saved.";
    }
    notesSec.append(
      el("section", { class: "lm-card" }, [
        el("h4", { text: "Campaign notes" }),
        noteInput,
        el("div", { class: "lm-row" }, [el("button", { type: "button", class: "primary", text: "Add note", onclick: addNote }), el("span", { class: "lm-muted", text: "Tip: Ctrl+Enter adds a note." })]),
        noteMsg,
        noteList,
      ]),
      el("section", { class: "lm-card" }, [el("h4", { text: "Save slots" }), savesBox])
    );
    // put notesSec and diceSec order: notes before dice? order doesn't matter hidden sections
    page.appendChild(notesSec);
    page.appendChild(diceSec);
    ctx.root.appendChild(page);
    page.appendChild(charSec);

    function saveToSlot(slot) {
      if (!state.run) { ctx.toast("Start an adventure first."); return; }
      state.saves[String(slot)] = Object.assign(snapshotRun(), { savedAt: Date.now() });
      persist();
      renderNotesSaves();
      ctx.toast("Saved to slot " + slot + ".");
      ctx.status("Adventure saved to slot " + slot);
    }
    function loadSlot(slot) {
      const s = state.saves[String(slot)];
      if (!s) return;
      state.run = JSON.parse(JSON.stringify(s));
      delete state.run.savedAt;
      lastRoll = null;
      persist();
      setTab("play");
      renderPlay();
      ctx.toast("Loaded slot " + slot + ".");
      const camp = CAMPAIGNS[state.run.campaignId];
      const scene = camp && camp.scenes[state.run.sceneId];
      if (scene) speakScene(scene, camp);
    }

    function setTab(id) {
      state.tab = id;
      state.editingCharacterId = editingId;
      persist();
      for (const [tid] of tabDefs) {
        const on = tid === id;
        tabBtns[tid].classList.toggle("active", on);
        tabBtns[tid].setAttribute("aria-selected", on ? "true" : "false");
        const sec = document.getElementById("adv-sec-" + tid);
        if (sec) sec.hidden = !on;
      }
      if (id === "character") renderCharacters();
      if (id === "dice") renderDice();
      if (id === "notes") renderNotesSaves();
      if (id === "play") renderPlay();
    }

    fillCharForm(state.characters.find((c) => c.id === editingId) || null);
    renderCharacters();
    renderPlay();
    renderDice();
    renderNotesSaves();
    setTab(state.tab);

    ctx._adv = {
      startCampaign,
      doRoll,
      addNote,
      saveToSlot,
      loadSlot,
      setTab,
      setNarration(on) {
        state.narrate = !!on;
        persist();
        renderPlay();
        return "Narration " + (state.narrate ? "on" : "off");
      },
      addVoiceNote(text) {
        const t = String(text || "").trim().slice(0, 1000);
        if (!t) return false;
        state.notes.push({ id: "n-" + Date.now().toString(36) + Math.floor(Math.random() * 999), text: t, at: Date.now() });
        persist();
        renderNotesSaves();
        return true;
      },
      newAdventure() {
        state.run = null;
        lastRoll = null;
        persist();
        setTab("play");
        return "Choose a campaign to begin";
      },
      summary() {
        const ch = state.characters.find((c) => c.id === state.activeCharacterId);
        if (!ch) return "No active character yet. Create one in the Character tab.";
        const arch = archetypeOf(ch.archetypeId);
        return ch.name + " the " + arch.name + ": Might " + ch.stats.Might + ", Wits " + ch.stats.Wits + ", Charm " + ch.stats.Charm + ", Resolve " + ch.resolve + ".";
      },
    };
  }

  function handleVoice(ctx, clean, raw) {
    const api = ctx._adv;
    if (!api) return null;
    if (/^(roll|dice|roll dice|roll the dice)$/.test(clean)) {
      const r = api.doRoll("1d20");
      return r ? "Rolled " + r.expr + ": " + r.results.join(", ") + " total " + r.total : null;
    }
    const rollMatch = String(raw || "").toLowerCase().replace(/\bplus\b/g, "+").replace(/\bminus\b/g, "-");
    if (/^roll\b/.test(clean) && /d\s*\d+/.test(rollMatch)) {
      const expr = rollMatch.replace(/^roll\s+/, "").replace(/[^0-9d+\-\s]/gi, "").trim();
      const r = api.doRoll(expr);
      if (r) return "Rolled " + r.expr + ": " + r.results.join(", ") + " total " + r.total;
      return "Use a roll like 1d20 or 2d6 plus 1.";
    }
    if (/^(roll|dice|open dice|show dice)$/.test(clean)) {
      api.setTab("dice");
      return "Dice roller open";
    }
    if (/^(character|characters|sheet|stats|my character)$/.test(clean)) {
      return api.summary();
    }
    if (/^(notes|open notes|campaign notes)$/.test(clean)) {
      api.setTab("notes");
      return "Campaign notes open";
    }
    const note = clean.match(/^note\s+(.+)$/);
    if (note) {
      const rawText = String(raw || "").replace(/^note\s+/i, "").trim();
      return api.addVoiceNote(rawText || note[1]) ? "Note saved" : null;
    }
    if (/^save( game| adventure)?$/.test(clean)) {
      api.saveToSlot(1);
      return "Saved to slot 1";
    }
    const saveSlot = clean.match(/^save (?:to )?slot (\d)$/);
    if (saveSlot) {
      const n = Number(saveSlot[1]);
      if (n >= 1 && n <= 3) { api.saveToSlot(n); return "Saved to slot " + n; }
    }
    const loadSlot = clean.match(/^load (?:slot )?(\d)$/);
    if (loadSlot) {
      const n = Number(loadSlot[1]);
      if (n >= 1 && n <= 3) { api.loadSlot(n); return "Loaded slot " + n; }
      return "Slots are 1 to 3";
    }
    if (/^(narration|narrate|voice) (on|off)$/.test(clean)) return api.setNarration(/ on$/.test(clean));
    if (/^(new adventure|new game|new campaign|restart adventure)$/.test(clean)) {
      return api.newAdventure();
    }
    if (/^(play|adventure|open adventure|story)$/.test(clean)) {
      api.setTab("play");
      return "Adventure tab open";
    }
    return null;
  }

  const MODES = typeof window !== "undefined" ? window.KPCModes : null;
  if (MODES && typeof MODES.register === "function") {
    MODES.register({
      id: "adventure",
      name: "Adventure",
      icon: "🎲",
      tagline: "Dice, characters and original branching tales",
      activate,
      handleVoice,
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
