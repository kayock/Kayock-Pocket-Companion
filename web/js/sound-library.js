/**
 * Pocket Companion v2.2.2 — Original expressive sound library.
 *
 * All bundled assets come from verified CC0 1.0 Freesound sources, trimmed,
 * normalized and re-encoded as local MP3 files under /assets/sounds/.
 * Playback uses Web Audio only. It never requests the microphone and never
 * overlaps Pocket speech.
 */
(function (global) {
  "use strict";

  const BASE_URL = "/assets/sounds/";
  const PALETTES = Object.freeze(["expressive_robot", "giggles_only", "off"]);
  const DEFAULT_PALETTE = "expressive_robot";
  const CREDITS = Object.freeze([
    {
      sourceId: "252218",
      title: "cute giggle.wav",
      author: "Reitanna",
      url: "https://freesound.org/people/Reitanna/sounds/252218/",
      license: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    {
      sourceId: "19260",
      title: "cute giggles.wav",
      author: "martian",
      url: "https://freesound.org/people/martian/sounds/19260/",
      license: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    {
      sourceId: "459455",
      title: "Voices - male laughter - mild chuckles.wav",
      author: "jodybruchon",
      url: "https://freesound.org/people/jodybruchon/sounds/459455/",
      license: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    {
      sourceId: "401934",
      title: "robots_have_feelings.wav",
      author: "HocusPocuz",
      url: "https://freesound.org/people/HocusPocuz/sounds/401934/",
      license: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    {
      sourceId: "266166",
      title: "Wake Up the Robot",
      author: "plasterbrain",
      url: "https://freesound.org/people/plasterbrain/sounds/266166/",
      license: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    {
      sourceId: "538150",
      title: "Sad Synth",
      author: "Fupicat",
      url: "https://freesound.org/people/Fupicat/sounds/538150/",
      license: "CC0 1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
  ]);

  const SOUNDS = Object.freeze([
    {
      id: "giggle_soft",
      file: "giggle_soft.mp3",
      label: "Soft human giggle",
      category: "Human giggles",
      description: "Short, real, friendly giggle for soft or neutral voices.",
      event: "greeting",
      faceEmotion: "happiness",
      reaction: "delighted_greeting",
      voiceStyle: "soft",
      duration: 0.5,
      gain: 0.9,
      cooldownMs: 1400,
      sourceId: "252218",
    },
    {
      id: "giggle_cute",
      file: "giggle_cute.mp3",
      label: "Cute cartoon giggle",
      category: "Human giggles",
      description: "Bright, playful giggle for cute and high voices.",
      event: "wink",
      faceEmotion: "happiness",
      reaction: "delighted_greeting",
      voiceStyle: "cute",
      duration: 0.78,
      gain: 0.85,
      cooldownMs: 1400,
      sourceId: "19260",
    },
    {
      id: "giggle_chuckle",
      file: "giggle_chuckle.mp3",
      label: "Warm human chuckle",
      category: "Human giggles",
      description: "Mild, relaxed chuckle for deep or mature voices.",
      event: "greeting",
      faceEmotion: "happiness",
      reaction: "delighted_greeting",
      voiceStyle: "chuckle",
      duration: 1.38,
      gain: 0.85,
      cooldownMs: 1400,
      sourceId: "459455",
    },
    {
      id: "robot_curious",
      file: "robot_curious.mp3",
      label: "Robot curious",
      category: "Robot vocalizations",
      description: "Small questioning robot vocalization for curiosity.",
      event: "curious",
      faceEmotion: "curiosity",
      reaction: "listening",
      duration: 1.22,
      gain: 0.45,
      cooldownMs: 2200,
      sourceId: "401934",
    },
    {
      id: "robot_happy",
      file: "robot_happy.mp3",
      label: "Robot happy",
      category: "Robot vocalizations",
      description: "Happy robot vocalization for celebration and success.",
      event: "celebrate",
      faceEmotion: "happiness",
      reaction: "celebrate",
      duration: 1.54,
      gain: 0.45,
      cooldownMs: 2200,
      sourceId: "401934",
    },
    {
      id: "robot_think",
      file: "robot_think.mp3",
      label: "Robot thinking",
      category: "Robot vocalizations",
      description: "Soft robot mutter for thinking and problem solving.",
      event: "thinking",
      faceEmotion: "thinking",
      reaction: "thinking",
      duration: 1.55,
      gain: 0.42,
      cooldownMs: 2200,
      sourceId: "401934",
    },
    {
      id: "startup_chirp",
      file: "startup_chirp.mp3",
      label: "Startup chirp",
      category: "Startup and feelings",
      description: "Short friendly boot-up chirp for a new session.",
      event: "startup",
      faceEmotion: "curiosity",
      duration: 0.74,
      gain: 0.5,
      cooldownMs: 5000,
      sourceId: "266166",
    },
    {
      id: "startup_chirp_long",
      file: "startup_chirp_long.mp3",
      label: "Startup wake-up",
      category: "Startup and feelings",
      description: "Longer robot wake-up sequence for the audition gallery.",
      event: "startup_long",
      faceEmotion: "greeting",
      reaction: "delighted_greeting",
      duration: 2.22,
      gain: 0.45,
      cooldownMs: 5000,
      sourceId: "266166",
    },
    {
      id: "disappointment",
      file: "disappointment.mp3",
      label: "Robot disappointment",
      category: "Startup and feelings",
      description: "Cute disappointed synth voice for errors and sad events.",
      event: "disappointed",
      faceEmotion: "sadness",
      reaction: "disappointed",
      duration: 0.46,
      gain: 0.6,
      cooldownMs: 1800,
      sourceId: "538150",
    },
  ]);

  const SOUND_BY_ID = {};
  SOUNDS.forEach((s) => {
    SOUND_BY_ID[s.id] = s;
  });

  /** Pick a human giggle variant that fits the selected TTS voice style. */
  function resolveGiggleVariant(voice) {
    const v = String(voice || "").toLowerCase();
    if (!v) return "giggle_soft";
    if (/(^|[^a-z])(am_|bm_)|onyx|echo|fable|data|fenrir|lens_core|federation|male|man|deep|low|baritone|adam|brian|george|dave|guy|ryan|christopher|eric/.test(v)) {
      return "giggle_chuckle";
    }
    if (/af_sky|sky|cute|girl|kid|child|little|pixel|robot|badge|anime|tiny|chip|squeak|high/.test(v)) {
      return "giggle_cute";
    }
    return "giggle_soft";
  }

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function create(opts) {
    const options = opts || {};
    const getSettings =
      typeof options.getSettings === "function" ? options.getSettings : () => ({});
    const isSpeechActive =
      typeof options.isSpeechActive === "function" ? options.isSpeechActive : () => false;
    const onPlay = typeof options.onPlay === "function" ? options.onPlay : () => {};
    const fetchImpl = options.fetch || ((...args) => global.fetch(...args));
    const AC = options.AudioContext || global.AudioContext || global.webkitAudioContext;

    let audioCtx = null;
    let active = null;
    let lastAnyAt = 0;
    const lastPlayedAt = {};
    const cache = {};
    const log = (global.KPC_SOUND_LOG = global.KPC_SOUND_LOG || []);

    function readSettings() {
      let s = {};
      try {
        s = getSettings() || {};
      } catch {}
      const palette = PALETTES.includes(s.soundPalette) ? s.soundPalette : DEFAULT_PALETTE;
      return {
        enabled: s.soundEnabled !== false,
        muted: !!s.soundMuted,
        volume: clamp(Number(s.soundVolume != null ? s.soundVolume : 0.7), 0, 1),
        palette,
      };
    }

    function ensureContext() {
      if (audioCtx && audioCtx.state !== "closed") return audioCtx;
      if (!AC) return null;
      try {
        audioCtx = new AC();
      } catch {
        audioCtx = null;
      }
      return audioCtx;
    }

    async function unlock() {
      const ctx = ensureContext();
      if (!ctx) return "unsupported";
      try {
        if (ctx.state === "suspended") await ctx.resume();
      } catch {}
      return ctx.state || "unknown";
    }

    function stopActive() {
      if (!active) return;
      const a = active;
      active = null;
      try {
        a.src.onended = null;
        a.src.stop();
      } catch {}
      try {
        a.src.disconnect();
        a.gain.disconnect();
      } catch {}
    }

    function stopAll() {
      stopActive();
    }

    function isPlaying() {
      return !!active;
    }

    function audioState() {
      if (!audioCtx) return "closed";
      return audioCtx.state || "unknown";
    }

    async function decodeBuffer(ctx, arrayBuffer) {
      return await new Promise((resolve, reject) => {
        try {
          const maybe = ctx.decodeAudioData(arrayBuffer, resolve, reject);
          if (maybe && typeof maybe.then === "function") maybe.then(resolve, reject);
        } catch (e) {
          reject(e);
        }
      });
    }

    async function loadBuffer(ctx, sound) {
      if (cache[sound.id]) return cache[sound.id];
      // Bundled locally: never stream from a remote host and never touch the mic.
      const res = await fetchImpl(BASE_URL + sound.file, { cache: "force-cache" });
      if (!res || !res.ok) throw new Error("sound " + sound.id + " unavailable");
      const bytes = await res.arrayBuffer();
      const buf = await decodeBuffer(ctx, bytes);
      cache[sound.id] = buf;
      return buf;
    }

    async function play(id, playOpts) {
      const o = playOpts || {};
      const sound = SOUND_BY_ID[id];
      if (!sound) return { ok: false, played: false, id, reason: "unknown" };
      const preview = !!o.preview;
      const st = readSettings();
      if (!o.ignoreSettings) {
        if (!st.enabled) return { ok: false, played: false, id, reason: "disabled" };
        if (st.muted) return { ok: false, played: false, id, reason: "muted" };
        if (st.volume <= 0) return { ok: false, played: false, id, reason: "volume_zero" };
      }
      const vocal = /^giggle_/.test(sound.id);
      if (!preview && !o.ignorePalette) {
        if (st.palette === "off") {
          return { ok: false, played: false, id, reason: "palette_off" };
        }
        if (st.palette === "giggles_only" && !vocal) {
          return { ok: false, played: false, id, reason: "palette_filtered" };
        }
      }
      if (!preview && !o.bypassSpeechCheck && isSpeechActive()) {
        // Never layer a sound effect on top of Pocket speech.
        return { ok: false, played: false, id, reason: "speech_active" };
      }
      const now = Date.now();
      const cooldownMs = o.cooldownMs != null ? o.cooldownMs : sound.cooldownMs || 1200;
      if (!preview && lastPlayedAt[sound.id] && now - lastPlayedAt[sound.id] < cooldownMs) {
        return { ok: false, played: false, id, reason: "cooldown" };
      }
      if (!preview && lastAnyAt && now - lastAnyAt < (o.minGapMs != null ? o.minGapMs : 180)) {
        return { ok: false, played: false, id, reason: "cooldown" };
      }
      if (active) {
        if (preview || o.replace) stopActive();
        else return { ok: false, played: false, id, reason: "overlap" };
      }
      const ctx = ensureContext();
      if (!ctx) return { ok: false, played: false, id, reason: "unsupported" };
      try {
        if (ctx.state === "suspended") await ctx.resume();
      } catch {}
      if (ctx.state !== "running") {
        return { ok: false, played: false, id, reason: "blocked" };
      }
      let buffer;
      try {
        buffer = await loadBuffer(ctx, sound);
      } catch {
        return { ok: false, played: false, id, reason: "load_error" };
      }
      if (!preview && !o.bypassSpeechCheck && isSpeechActive()) {
        return { ok: false, played: false, id, reason: "speech_active" };
      }
      if (active) {
        if (preview || o.replace) stopActive();
        else return { ok: false, played: false, id, reason: "overlap" };
      }
      if (ctx.state !== "running") {
        return { ok: false, played: false, id, reason: "blocked" };
      }
      try {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buffer;
        const perSound = o.gain != null ? o.gain : sound.gain != null ? sound.gain : 0.8;
        gain.gain.value = st.volume * perSound;
        src.connect(gain);
        gain.connect(ctx.destination);
        const entry = { id: sound.id, src, gain, startedAt: now };
        active = entry;
        src.onended = () => {
          if (active === entry) active = null;
          try {
            src.disconnect();
            gain.disconnect();
          } catch {}
        };
        src.start(0);
      } catch {
        return { ok: false, played: false, id, reason: "play_error" };
      }
      lastPlayedAt[sound.id] = now;
      lastAnyAt = now;
      const detail = {
        id: sound.id,
        at: now,
        preview,
        event: o.event || sound.event || "",
        voice: o.voice || "",
        palette: st.palette,
        sourceId: sound.sourceId,
      };
      global.KPC_LAST_SOUND = detail;
      log.push(detail);
      if (log.length > 100) log.shift();
      try {
        onPlay(sound, Object.assign({ preview }, o));
      } catch {}
      return { ok: true, played: true, id: sound.id, sound, detail };
    }

    function playForEvent(event, playOpts) {
      const o = playOpts || {};
      let id = null;
      if (event === "greeting" || event === "giggle" || event === "wink") {
        id = resolveGiggleVariant(o.voice);
      } else if (event === "startup") id = "startup_chirp";
      else if (event === "wake" || event === "startup_long") id = "startup_chirp_long";
      else if (event === "curious") id = "robot_curious";
      else if (event === "thinking") id = "robot_think";
      else if (event === "happy" || event === "success" || event === "celebrate") id = "robot_happy";
      else if (event === "sad" || event === "error" || event === "disappointed") id = "disappointment";
      if (!id) return Promise.resolve({ ok: false, played: false, reason: "unknown_event" });
      return play(id, Object.assign({}, o, { event: o.event || event }));
    }

    /** Choose a natural palette sound from an emotion or facial expression name. */
    function playForEmotion(emotion, playOpts) {
      const e = String(emotion || "").toLowerCase();
      let event = null;
      if (/(happy|happiness|joy|excited|excitement|success|proud|celebrat)/.test(e)) event = "happy";
      else if (/(sad|sadness|disappoint|sorry|apolog|error|upset)/.test(e)) event = "disappointed";
      else if (/(curious|curiosity|wonder|surprise|interest)/.test(e)) event = "curious";
      else if (/(think|thinking|focus|focused|concentrat|puzzle)/.test(e)) event = "thinking";
      else if (/(greet|greeting|welcome|hello)/.test(e)) event = "greeting";
      else if (/(wink|playful|mischiev)/.test(e)) event = "wink";
      else if (/(sleep|sleepy|tired|calm)/.test(e)) event = null;
      if (!event) return Promise.resolve({ ok: false, played: false, reason: "no_emotion_sound" });
      const o = playOpts || {};
      return playForEvent(event, Object.assign({ faceEmotion: emotion }, o));
    }

    return {
      play,
      playForEvent,
      playForEmotion,
      unlock,
      stopAll,
      stop: stopActive,
      isPlaying,
      audioState,
      resolveGiggleVariant,
      getState() {
        const st = readSettings();
        return {
          enabled: st.enabled,
          muted: st.muted,
          volume: st.volume,
          palette: st.palette,
          playing: active ? active.id : null,
          audioState: audioState(),
        };
      },
    };
  }

  const api = {
    BASE_URL,
    PALETTES,
    DEFAULT_PALETTE,
    SOUNDS,
    CREDITS,
    SOUND_BY_ID,
    resolveGiggleVariant,
    create,
  };
  global.KPCSoundLibrary = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
