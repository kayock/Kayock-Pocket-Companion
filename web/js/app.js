/**
 * Kayock Pocket Companion v2.3.0-rc4 — Portable Setup Edition
 * Preserves the v1.4.1 PCM/WAV PTT path, voices, faces and active-model warmup.
 */
(function () {
  const STORAGE_KEY = "kpc.v1";
  const ADVANCED_GREETING = "Greetings and salutations, fellow human!";
  const ADVANCED_GREETING_KEY = "kpc.advancedGreeting.session";
  const defaults = {
    deviceId: null,
    deviceLabel: "",
    mode: "desktop",
    model: "",
    voice: "am_onyx",
    /** Output: kayock_premium (default, reliable) | hybrid | device_native */
    voiceMode: "kayock_premium",
    nativeVoiceURI: "",
    /** Recognition: classic | kayock_local | auto (LOOI Ultra defaults to local WAV STT) */
    recognitionProvider: "kayock_local",
    vadRmsThreshold: 0.02,
    personality: "default",
    quality: "high",
    brightness: 0.85,
    continuousListen: false,
    cameraEnabled: false, // v1.1.4: opt-in; Bedside forces off
    portableCameraPowerSave: true,
    gazeTracking: true,
    faceRecognition: false,
    /** v1.1.1: wake word OFF by default — was blocking Listen in 1.1.0 */
    wakeWord: false,
    /** classic = v1.0 path (default); wake = apply Hey Samwise gate on continuous only */
    micMode: "classic",
    colorIris: "#5ec8ff",
    colorMouth: "#ff7a9a",
    /** v1.2 Face Gallery */
    faceTheme: "classic",
    faceAccent: "#6be6dd",
    faceGlow: 0.7,
    faceAnimIntensity: 1,
    faceIdleFrequency: 1,
    faceScale: 1,
    expressionPreset: "normal",
    emotionPreset: "normal",
    emotionMischievous: false,
    faceByMode: { desktop: "", bedside: "", portable: "", starship: "" },
    intelligenceProfile: "smart",
    personalityProfile: "none",
    voiceSpeed: 1,
    voiceVolume: 1,
    soundEnabled: true,
    soundMuted: false,
    soundVolume: 0.7,
    soundPalette: "expressive_robot",
    voicePitch: 1,
    voiceFollowsFace: true,
    voiceFavorites: [],
    voiceByFace: {
      classic: "onyx",
      little_robot: "af_sky",
      lens_core: "lens_core",
      federation: "federation_computer",
      holographic: "fenrir",
      pixel_bot: "data",
      eyes_only: "af_sky",
      orb: "af_sky",
    },
    voiceByMode: { desktop: "", bedside: "", portable: "", starship: "" },
    adminToken: "",
    showSubtitles: true,
    showTranscriptDefault: false,
    spontaneousEnabled: true,
    spontaneousMinutes: 8,
    quietHoursStart: 22,
    quietHoursEnd: 7,
    presenceGreetings: true,
    // v2.3.0-rc4 Smart Awareness (opt-in; default off)
    awarenessEnabled: false,
    awarenessDeep: true,
    awarenessSpeech: false,
    // LOOI Ultra
    profileId: "default",
    internetLookup: false,
    autoHideControls: "auto",
    autoHideSeconds: 9,
    quietMode: false,
    meetingMode: false,
    callHint: false,
    cameraGestures: true,
    faceRecognition: false,
  };

  function loadSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid settings shape");
      return Object.assign({}, defaults, parsed);
    } catch {
      // Corrupt settings recovery: keep a bounded diagnostic copy, reset cleanly.
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) localStorage.setItem(STORAGE_KEY + ".corrupt", raw.slice(0, 4000));
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
      const reset = { ...defaults };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(reset)); } catch {}
      return reset;
    }
  }
  function saveSettings(s) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  const settings = loadSettings();
  if (!settings.deviceId) {
    settings.deviceId = uuid();
    saveSettings(settings);
  }
  // One-time migration off broken 1.1.0 defaults (wake-on + dual SR)
  if (!localStorage.getItem("kpc.mic.migrated.111")) {
    settings.micMode = "classic";
    settings.wakeWord = false;
    saveSettings(settings);
    localStorage.setItem("kpc.mic.migrated.111", "1");
  }
  if (!settings.micMode) settings.micMode = "classic";
  // v1.1.4: hybrid default caused iPhone mic regressions — prefer Premium unless user chose otherwise
  if (!localStorage.getItem("kpc.mic.migrated.114")) {
    settings.voiceMode = "kayock_premium";
    settings.recognitionProvider = settings.recognitionProvider || "kayock_local";
    saveSettings(settings);
    localStorage.setItem("kpc.mic.migrated.114", "1");
  }
  // v1.1.7: never silently re-open camera from saved settings (iOS "Camera Recording" dialog)
  if (!localStorage.getItem("kpc.cam.migrated.117")) {
    settings.cameraEnabled = false;
    settings.faceRecognition = false;
    saveSettings(settings);
    localStorage.setItem("kpc.cam.migrated.117", "1");
  }
  if (!settings.voiceMode) settings.voiceMode = "kayock_premium";
  if (!settings.recognitionProvider) settings.recognitionProvider = "kayock_local";
  // Camera remains opt-in only — do not treat stale true as auto-start without gesture
  settings.cameraEnabled = !!settings.cameraEnabled;
  if (!settings.faceTheme) settings.faceTheme = "classic";
  if (!settings.faceByMode || typeof settings.faceByMode !== "object") {
    settings.faceByMode = { desktop: "", bedside: "", portable: "", starship: "" };
  }
  if (settings.faceAccent == null) settings.faceAccent = "#6be6dd";
  if (settings.faceGlow == null) settings.faceGlow = 0.7;
  if (settings.faceAnimIntensity == null) settings.faceAnimIntensity = 1;
  if (settings.faceIdleFrequency == null) settings.faceIdleFrequency = 1;
  if (settings.faceScale == null) settings.faceScale = 1;

  const els = {
    canvas: document.getElementById("face"),
    stage: document.getElementById("stage"),
    transcript: document.getElementById("transcript"),
    transcriptPanel: document.getElementById("transcriptPanel"),
    transcriptToggle: document.getElementById("transcriptToggle"),
    subtitle: document.getElementById("subtitle"),
    status: document.getElementById("status"),
    modelIndicator: document.getElementById("modelIndicator"),
    modeBadge: document.getElementById("modeBadge"),
    micInd: document.getElementById("micInd"),
    camInd: document.getElementById("camInd"),
    netInd: document.getElementById("netInd"),
    clock: document.getElementById("clock"),
    ptt: document.getElementById("ptt"),
    textInput: document.getElementById("textInput"),
    sendBtn: document.getElementById("sendBtn"),
    interruptBtn: document.getElementById("interruptBtn"),
    settingsBtn: document.getElementById("settingsBtn"),
    modeSelect: document.getElementById("modeSelect"),
    listenBtn: document.getElementById("listenBtn"),
    video: document.getElementById("camera"),
    micDiag: document.getElementById("micDiag"),
    micDiagToggle: document.getElementById("micDiagToggle"),
  };

  function resolveFaceTheme(mode) {
    const by = settings.faceByMode || {};
    const override = by[mode || settings.mode];
    return override || settings.faceTheme || "classic";
  }

  function applyFaceAppearance(mode) {
    const theme = resolveFaceTheme(mode || settings.mode);
    face.setTheme(theme);
    if (expressions && typeof expressions.setPreset === "function") {
      expressions.setPreset(settings.expressionPreset || "normal");
    }
    face.setCustomization({
      accent: settings.faceAccent || "#6be6dd",
      glow: settings.faceGlow ?? 0.7,
      animationIntensity: settings.faceAnimIntensity ?? 1,
      idleFrequency: settings.faceIdleFrequency ?? 1,
      faceScale: settings.faceScale ?? 1,
    });
    face.setPalette({
      iris: settings.colorIris,
      mouth: settings.colorMouth,
      accent: settings.faceAccent || "#6be6dd",
    });
    face.setQuietMode(mode === "bedside");
    // Keep the user's selected voice across reloads. Face→voice suggestions are
    // applied in Settings only when the user actually changes the face.
    try {
      if (typeof speech !== "undefined" && speech && speech.setVoice) {
        speech.setVoice(effectiveVoice());
        if (speech.setSpeed) speech.setSpeed(settings.voiceSpeed || 1);
        if (speech.setVolume) speech.setVolume(settings.voiceVolume != null ? settings.voiceVolume : 1);
      }
    } catch {}
  }

  const face = new CompanionFace(els.canvas, {
    quality: settings.quality,
    brightness: settings.brightness,
    theme: resolveFaceTheme(settings.mode),
    palette: {
      iris: settings.colorIris,
      mouth: settings.colorMouth,
      accent: settings.faceAccent || "#6be6dd",
    },
    custom: {
      accent: settings.faceAccent || "#6be6dd",
      glow: settings.faceGlow ?? 0.7,
      animationIntensity: settings.faceAnimIntensity ?? 1,
      idleFrequency: settings.faceIdleFrequency ?? 1,
      faceScale: settings.faceScale ?? 1,
    },
  });
  const expressions = window.KPCExpressions
    ? new window.KPCExpressions.ExpressionEngine({
        preset: settings.expressionPreset || "normal",
        reducedMotion: face.reducedMotion,
      })
    : null;
  if (expressions) face.setExpressionEngine(expressions);
  face.start();
  let emotionEngine = null;
  if (window.KPCEmotion) {
    emotionEngine = new window.KPCEmotion.EmotionEngine({
      expressiveness: settings.emotionPreset || "normal",
      mischievous: !!settings.emotionMischievous,
      reducedMotion: face.reducedMotion,
      deviceId: settings.deviceId || "",
    });
    const baseSetState = face.setState.bind(face);
    face.setState = function (st) {
      baseSetState(st);
      try { emotionEngine.setState(st); } catch {}
    };
    emotionEngine.start(face, expressions);
  }

  // v2.3.0-rc4: original face props drawn on the main face canvas.
  let propDirector = null;
  let awarenessRuntime = null;
  function triggerFaceProp(id, opts) {
    if (!propDirector || typeof propDirector.trigger !== "function") return false;
    return propDirector.trigger(id, opts || {});
  }
  if (window.KPCFaceProps) {
    propDirector = window.KPCFaceProps.createDirector({
      onStart(id, info, meta) {
        try {
          if (meta && meta.emotion) face.setEmotion(meta.emotion);
          if (meta && meta.reaction && expressions) expressions.trigger(meta.reaction);
          if (!info.silent && meta && meta.sound) {
            playSoundEvent(meta.sound, { event: "face_prop_" + id, source: info.source || "prop" });
          }
        } catch {}
      },
    });
    face.setPropDirector(propDirector);
  }
  applyFaceAppearance(settings.mode);

  let conversationId = (() => {
    try {
      const saved = localStorage.getItem("kpc.conversationId");
      if (saved) return saved;
    } catch {}
    const id = uuid();
    try {
      localStorage.setItem("kpc.conversationId", id);
    } catch {}
    return id;
  })();
  let online = navigator.onLine;
  let wakeLock = null;
  let uiTimer = null;
  let lastSpontaneous = 0;
  let lastPresenceGreet = 0;
  let lastActivityAt = Date.now();
  let gestureController = null;
  let streamAbort = false;
  let chatAbortController = null;
  let chatTurnSeq = 0;
  let micLevel = 0;
  let wakeArmed = false;
  let echoMuted = false;
  let diagOpen = false;
  let levelMonitor = null;
  const pipe = new KPCLatency.PipelineTimer();
  let lastLatencySnap = null;
  let activityPulse = 0;
  let lastSelfTest = null;
  let lastSttHealth = null;
  let lastSttProbe = null;
  const BUILD = { version: "2.3.0-rc4", sw_expected: "kpc-shell-v2.3.0-rc4" };
  // Portable setup status: show a welcoming guide when no model is connected yet.
  async function loadSetupBanner() {
    const banner = document.getElementById("setupBanner");
    if (!banner) return;
    try {
      const r = await fetch("/api/capabilities", { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      const setup = data.setup || {};
      const chat = (data.capabilities || {}).chat || {};
      const needsSetup = !setup.completed || chat.state !== "ready";
      if (needsSetup) {
        let msg = "Finish setup to connect your own AI model →";
        if (chat.state === "not_configured") msg = "No chat model connected yet — open Setup →";
        else if (chat.state === "unavailable") msg = "Chat model offline — open Setup to check →";
        else if (!setup.completed) msg = "First-run setup: connect your own model →";
        banner.textContent = msg;
        banner.hidden = false;
      } else {
        banner.hidden = true;
      }
    } catch (_) {
      // Offline shell or older server: keep the banner hidden, never break chat.
    }
  }
  function openSetup() {
    location.href = "/setup";
  }
  let lastChatSource = "";
  let modelStatus = null;
  let modelRoute = {
    selected: "",
    actual: "",
    provider: "",
    host: "",
    state: "loading",
  };
  let llmState = "idle";
  let activeRecognizer = "classic";
  let speakSafetyTimer = null;
  let localStt = null;
  let experimentalWake = null;
  let samwiseTalkHandler = null;
  let lastRecDiag = null;
  let cameraStats = null;

  function headers() {
    const h = { "Content-Type": "application/json" };
    if (settings.adminToken) h["X-KPC-Token"] = settings.adminToken;
    return h;
  }

  function selectedModel() {
    return (settings.model || "").trim() || (modelStatus && modelStatus.default_model) || "";
  }

  function renderModelIndicator() {
    const el = els.modelIndicator;
    if (!el) return;
    const status = modelStatus || {};
    const selected = modelRoute.selected || selectedModel();
    const options = status.models || status.model_options || [];
    const option = options.find((o) => o.id === selected);
    const actual = modelRoute.actual || "";
    const host = modelRoute.host || (option && option.host) || status.selected_host || status.host || "";
    const state = modelRoute.state || status.state || "loading";
    let text = `Model: ${actual || selected || "…"}${host ? " · " + host : ""}`;
    if (actual && selected && actual !== selected) text += ` · selected ${selected}`;
    else if (!actual && selected && state === "ready") text += " · selected";
    if (state === "loading") text += " · loading…";
    else if (state === "busy") text += " · busy";
    else if (state === "offline" || state === "disabled") text += " · offline";
    el.textContent = text;
    el.dataset.state = state;
    el.dataset.selected = selected;
    el.dataset.actual = actual;
    el.dataset.host = host;
    el.title = `Selected: ${selected || "—"} · Actual: ${actual || "no reply yet"} · Host: ${host || "—"} · State: ${state}`;
  }

  function setModelRoute(patch) {
    const prevSelected = modelRoute.selected;
    Object.assign(modelRoute, patch || {});
    if (
      patch &&
      Object.prototype.hasOwnProperty.call(patch, "selected") &&
      patch.selected !== prevSelected &&
      !Object.prototype.hasOwnProperty.call(patch, "actual")
    ) {
      modelRoute.actual = "";
    }
    if (!modelRoute.host) {
      const options = (modelStatus && (modelStatus.models || modelStatus.model_options)) || [];
      const opt = options.find((o) => o.id === (modelRoute.selected || selectedModel()));
      if (opt && opt.host) modelRoute.host = opt.host;
    }
    renderModelIndicator();
  }

  async function refreshModelStatus() {
    try {
      const sel = (settings.model || "").trim();
      const url = "/api/model/status" + (sel ? "?selected=" + encodeURIComponent(sel) : "");
      const res = await fetch(url, { headers: headers() });
      if (!res.ok) throw new Error("model status HTTP " + res.status);
      const data = await res.json();
      modelStatus = data;
      const selNow = selectedModel();
      const patch = { selected: selNow };
      if (data.actual && (!modelRoute.actual || data.actual.model === modelRoute.actual)) {
        patch.actual = data.actual.model || "";
        if (!modelRoute.host) patch.host = data.actual.host || data.selected_host || data.host || "";
        if (data.actual.provider) patch.provider = data.actual.provider;
      }
      if (!modelRoute.host) patch.host = data.selected_host || data.host || "";
      if (llmState !== "requesting" && llmState !== "streaming") {
        patch.state = data.state || "offline";
      }
      setModelRoute(patch);
    } catch {
      if (llmState !== "requesting" && llmState !== "streaming") {
        setModelRoute({ selected: selectedModel(), state: "offline" });
      }
    }
  }

  function syncSelectedModelFromStorage() {
    const latest = loadSettings();
    settings.model = latest.model || "";
    setModelRoute({ selected: selectedModel(), actual: "", provider: "", host: "", state: "loading" });
  }

  function setStatus(text) {
    els.status.textContent = text;
    updateDiag();
  }

  function clearSpeakIgnore() {
    classic.clearIgnore();
    if (localStt) localStt.clearIgnore();
  }

  /**
   * Release camera hardware before mic/STT.
   * iOS can conflict when a live video track is held during Local STT / MediaRecorder.
   * Uses track.stop() — not track.enabled=false.
   */
  function freeCameraForMic(reason) {
    if (presence.hasLiveVideo && presence.hasLiveVideo()) {
      presence.pause(reason || "mic_priority");
      els.camInd.dataset.on = "0";
      return true;
    }
    if (presence.enabled && !presence.paused) {
      presence.pause(reason || "mic_priority");
      els.camInd.dataset.on = "0";
      return true;
    }
    return false;
  }

  async function restoreCameraAfterMic() {
    if (!settings.cameraEnabled) return;
    if (document.visibilityState !== "visible") return;
    if (presence.hasLiveVideo && presence.hasLiveVideo()) return;
    const ok = await presence.resume();
    els.camInd.dataset.on = ok ? "1" : "0";
  }

  /** Release TTS so mic can start — independent of output provider. */
  function freeMicForCapture(opts) {
    pendingPostSpeechSound = null;
    try {
      speech.freeMic(opts);
    } catch {
      try {
        speech.clear(opts);
      } catch {}
    }
    clearTimeout(speakSafetyTimer);
    echoMuted = false;
    clearSpeakIgnore();
    KPCVoice.MicLock.forceRelease();
    freeCameraForMic("mic_priority");
  }

  function effectiveVoice() {
    const mode = settings.mode || "desktop";
    const byMode = settings.voiceByMode && settings.voiceByMode[mode];
    if (byMode) return byMode;
    return settings.voice || "onyx";
  }

  let soundLibrary = null;
  let quiet = null;
  let silk = null;
  let pendingPostSpeechSound = null;
  function playSoundEvent(event, extra) {
    if (!soundLibrary) return Promise.resolve({ ok: false, played: false, reason: "unavailable" });
    const o = Object.assign({ voice: effectiveVoice() }, extra || {});
    if (quiet && quiet.shouldSuppressSound() && !o.force) {
      return Promise.resolve({ ok: false, played: false, reason: "quiet_mode" });
    }
    return soundLibrary.playForEvent(event, o);
  }
  function playSoundForEmotion(emotion, extra) {
    if (!soundLibrary) return Promise.resolve({ ok: false, played: false, reason: "unavailable" });
    const o = Object.assign({ voice: effectiveVoice() }, extra || {});
    if (quiet && quiet.shouldSuppressSound() && !o.force) {
      return Promise.resolve({ ok: false, played: false, reason: "quiet_mode" });
    }
    return soundLibrary.playForEmotion(emotion, o);
  }
  function schedulePostSpeechSound(event, extra) {
    if (!soundLibrary) return;
    if (!speech || (!speech.isSpeaking && !speech.isPaused)) {
      playSoundEvent(event, extra);
      return;
    }
    pendingPostSpeechSound = { event, extra: extra || {}, at: Date.now() };
  }
  function flushPostSpeechSound() {
    const pending = pendingPostSpeechSound;
    pendingPostSpeechSound = null;
    if (!pending) return;
    if (Date.now() - pending.at > 15000) return;
    if (speech && (speech.isSpeaking || speech.isPaused)) return;
    playSoundEvent(pending.event, pending.extra);
  }

  const speech = new KPCVoice.SpeechQueue({
    headers,
    voice: effectiveVoice(),
    speed: settings.voiceSpeed || 1,
    volume: settings.voiceVolume != null ? settings.voiceVolume : 1,
    onState: (st) => {
      if (st === "speaking") {
        if (soundLibrary) soundLibrary.stopAll();
        face.setState("speaking");
        if (advancedGreetingAnimUntil > Date.now()) face.setEmotion("greeting");
        // Time-bounded only — NEVER 120s sticky ignore (v1.1.3/1.1.2 hazard with hung TTS)
        classic.ignoreResultsFor(30000);
        clearTimeout(speakSafetyTimer);
        speakSafetyTimer = setTimeout(() => {
          if (speech.isSpeaking) {
            console.warn("TTS safety: force free mic after 30s");
            freeMicForCapture();
            setStatus("TTS timed out — mic re-enabled");
          }
        }, 30000);
      } else {
        clearTimeout(speakSafetyTimer);
        const hfOn = !!(window.KPCUltra && window.KPCUltra.isHandsFree && window.KPCUltra.isHandsFree());
        if (!classic.continuousListen && !(localStt && localStt.continuousListen) && !hfOn) {
          face.setState("idle");
        } else {
          face.setState("listening");
        }
        // Always clear sticky ignore on idle; echo mute re-applies a short window if needed
        clearSpeakIgnore();
        if (speech.echoMuted) {
          classic.ignoreResultsFor(Math.max(0, speech.echoMuteUntil - Date.now()));
        }
        if (pendingPostSpeechSound) {
          setTimeout(() => {
            if (pendingPostSpeechSound && speech && !speech.isSpeaking && !speech.isPaused) {
              flushPostSpeechSound();
            }
          }, 220);
        }
      }
      updateDiag();
    },
    onLevel: (lv) => face.setAudioLevel(lv),
    onSubtitle: (t) => {
      els.subtitle.textContent = t || "";
      els.subtitle.classList.toggle("visible", !!t && settings.showSubtitles);
    },
    onEchoMute: (on) => {
      echoMuted = on;
      if (on) classic.ignoreResultsFor(Math.max(0, speech.echoMuteUntil - Date.now()));
      else clearSpeakIgnore();
      updateDiag();
    },
    onTiming: (name) => {
      if (name === "tts_request") pipe.mark("tts_request");
      if (name === "tts_audio_ready") pipe.mark("tts_audio_ready");
      if (name === "first_audible") {
        pipe.mark("first_audible");
        lastLatencySnap = pipe.finish();
        reportLatency(lastLatencySnap);
        const total = lastLatencySnap.total_after_final_ms;
        const ttft = lastLatencySnap.time_to_first_text_ms;
        const tta = lastLatencySnap.time_to_first_audio_ms;
        if (total != null) {
          setStatus(
            (total <= 3000 ? `Heard you — ` : `Replied — `) +
              (ttft != null ? `text ${ttft}ms, ` : "") +
              `audio ${tta != null ? tta : total}ms`
          );
        }
      }
      updateDiag();
    },
  });

  soundLibrary = window.KPCSoundLibrary
    ? window.KPCSoundLibrary.create({
        getSettings: () => settings,
        isSpeechActive: () => {
          try {
            return !!(speech && (speech.isSpeaking || speech.isPaused));
          } catch {
            return false;
          }
        },
        onPlay: (sound, info) => {
          if (!info || info.preview) return;
          if (sound && sound.faceEmotion) {
            try {
              face.setEmotion(sound.faceEmotion);
            } catch {}
          }
          if (sound && sound.reaction && expressions) {
            try {
              expressions.trigger(sound.reaction);
            } catch {}
          }
          if (window.KPC_LAST_SOUND && sound && sound.voiceStyle) {
            window.KPC_LAST_SOUND.voiceStyle = sound.voiceStyle;
          }
          if (window.KPC_LAST_SOUND && sound && sound.reaction) {
            window.KPC_LAST_SOUND.reaction = sound.reaction;
          }
        },
      })
    : null;

  const wakeGate = new KPCVoice.WakeGate({
    enabled: settings.micMode === "wake" && settings.wakeWord,
    onArmed: (on) => {
      wakeArmed = on;
      setStatus(on ? "Wake word — go ahead…" : "Listening for wake word…");
      updateDiag();
    },
    onPass: (text) => {
      sendMessage(text);
    },
    onBlocked: () => {
      // Soft hint only — do not spam
      updateDiag({ blocked: true });
    },
  });

  const classic = new KPCVoice.ClassicRecognizer({
    onActivate: () => {
      pipe.startTurn();
      pipe.mark("mic_activate");
      // Immediate visual acknowledgment (no second mic session)
      face.setState("listening");
      face.setEmotion("curiosity");
      playSoundEvent("curious", { event: "listening" });
      activityPulse = 0.55;
      face.setAudioLevel(activityPulse);
      updateDiag();
    },
    onListening: (on) => {
      els.micInd.dataset.on = on ? "1" : "0";
      if (on && !speech.isSpeaking) face.setState("listening");
      else if (!on && !speech.isSpeaking && !classic.continuousListen) face.setState("idle");
      updateDiag();
    },
    onPartial: (t) => {
      if (!speech.isSpeaking && !speech.echoMuted) {
        if (!pipe.marks.first_audio) pipe.mark("first_audio");
        pipe.mark("interim");
        face.setEmotion("listening");
        // Proxy VAD from interim growth — avoids getUserMedia during recognition
        activityPulse = Math.min(1, 0.35 + (t || "").length * 0.04);
        face.setAudioLevel(activityPulse);
      }
      updateDiag();
    },
    onFinal: (text, meta) => {
      // Push-to-talk is an explicit user gesture — never drop for TTS echo mute.
      const isPtt = !!(meta && meta.ptt);
      if (!isPtt && (speech.isSpeaking || speech.echoMuted)) {
        updateDiag({ droppedEcho: text });
        return;
      }
      if (!takeSpeechFinal(text, meta)) {
        updateDiag({ droppedDuplicate: text });
        return;
      }
      if (runVoiceControl(text)) return;
      if (!pipe.marks.first_audio) pipe.mark("first_audio");
      pipe.mark("final");
      face.setEmotion("thinking");
      face.setState("thinking");
      face.setAudioLevel(0);
      // PTT always bypasses wake gate
      if (isPtt) {
        wakeGate.handleFinal(text, { ptt: true });
        return;
      }
      if (settings.micMode === "wake" && settings.wakeWord) {
        wakeGate.handleFinal(text, { ptt: false });
      } else {
        wakeGate.handleFinal(text, { ptt: false, force: true });
      }
    },
    onError: (err) => {
      updateDiag({ lastError: err });
    },
    onStatus: (t) => setStatus(t),
    onDiag: (d) => {
      lastRecDiag = d;
      updateDiag();
    },
  });

  localStt = new KPCVoice.LocalSttCapture({
    headers,
    sttUrl: "/api/stt",
    vadRmsThreshold: settings.vadRmsThreshold ?? 0.02,
    onActivate: () => {
      pipe.startTurn();
      pipe.mark("mic_activate");
      face.setState("listening");
      face.setEmotion("curiosity");
      playSoundEvent("curious", { event: "listening" });
      activityPulse = 0.55;
      face.setAudioLevel(activityPulse);
      updateDiag();
    },
    onListening: (on) => {
      els.micInd.dataset.on = on ? "1" : "0";
      if (on && !speech.isSpeaking) face.setState("listening");
      else if (!on && !speech.isSpeaking) face.setState("idle");
      updateDiag();
    },
    onPartial: (t) => {
      if (!pipe.marks.first_audio) pipe.mark("first_audio");
      pipe.mark("interim");
      updateDiag();
    },
    onFinal: (text, meta) => {
      if (samwiseTalkHandler) {
        // Talk to Samwise: send the reviewed transcript only, never Pocket chat.
        const handler = samwiseTalkHandler;
        samwiseTalkHandler = null;
        if (handler.cancelled) return;
        try {
          if (typeof handler.onFinal === "function") handler.onFinal(text, meta);
        } catch {}
        return;
      }
      // Local STT PTT / continuous finals must not be swallowed by TTS echo mute.
      const isPtt = !!(meta && meta.ptt);
      if (!isPtt && (speech.isSpeaking || speech.echoMuted)) {
        updateDiag({ droppedEcho: text });
        return;
      }
      if (!takeSpeechFinal(text, meta)) {
        updateDiag({ droppedDuplicate: text });
        return;
      }
      if (runVoiceControl(text)) return;
      if (!pipe.marks.first_audio) pipe.mark("first_audio");
      pipe.mark("final");
      face.setEmotion("thinking");
      face.setState("thinking");
      wakeGate.handleFinal(text, { ptt: isPtt, force: true });
    },
    onError: (err) => {
      updateDiag({ lastError: err });
      if (samwiseTalkHandler) {
        const handler = samwiseTalkHandler;
        samwiseTalkHandler = null;
        if (handler.cancelled) return;
        try {
          if (typeof handler.onError === "function") handler.onError(err);
        } catch {}
        return;
      }
      // Auto mode: surface Classic as the working fallback after Local STT failure.
      if ((settings.recognitionProvider || "kayock_local") === "auto" && classic.available()) {
        setStatus(
          "Local STT failed — Classic recognition still available. Tap Listen or Hold mic again."
        );
      }
    },
    onStatus: (t) => setStatus(t),
    onLevel: (lv) => {
      activityPulse = lv;
      if (!speech.isSpeaking) face.setAudioLevel(lv);
    },
    onDiag: (d) => {
      lastRecDiag = d;
      updateDiag();
    },
  });

  function resolveRecognitionProvider() {
    const pref = settings.recognitionProvider || "kayock_local";
    if (pref === "kayock_local") return localStt.available() ? "kayock_local" : "classic";
    if (pref === "auto") {
      // Prefer Classic when available (browser STT), then Kayock Local STT.
      // Local STT remains selectable explicitly; Auto must not trap Windows on
      // a failing MediaRecorder path when Classic works.
      if (classic.available()) return "classic";
      if (localStt.available()) return "kayock_local";
      return "none";
    }
    return classic.available() ? "classic" : localStt.available() ? "kayock_local" : "none";
  }

  // Decay listening mouth/eye energy when not speaking
  setInterval(() => {
    if (speech.isSpeaking) return;
    if (activityPulse > 0.02) {
      activityPulse *= 0.85;
      if (!classic.running) face.setAudioLevel(activityPulse);
    }
  }, 50);

  // Context: a little quiet-time reaction after a period without interaction.
  setInterval(() => {
    if (!expressions || document.hidden) return;
    if (speech.isSpeaking || speech.isPaused) return;
    if (face.state !== "idle") return;
    if (expressions.context === "silence" || expressions.context === "games") return;
    if (Date.now() - lastActivityAt > 24000) {
      expressions.setContext("silence", { holdSeconds: 15 });
    }
  }, 5000);

  const presence = new KPCPresence.PresenceTracker({
    video: els.video,
    onPresence: (present, meta) => {
      const absent = meta?.absentMs || 0;
      if (expressions) {
        expressions.setAttention({ personVisible: !!present });
        if (present && absent > 2000) {
          expressions.setContext("returning_to_view", { holdSeconds: 1.9 });
          playSoundForEmotion("curiosity", { event: "presence_return" });
        }
      }
      if (!settings.presenceGreetings) return;
      if (present) {
        face.setEmotion("curiosity");
        if (absent > 45000 && Date.now() - lastPresenceGreet > 90000) {
          lastPresenceGreet = Date.now();
          if (!inQuietHours() && !speech.isSpeaking && !(quiet && quiet.shouldSuppressSpeech(true))) {
            const line = greetLine();
            appendTranscript("assistant", line);
            speech.enqueue(line);
          }
        }
      } else if (settings.mode === "bedside") {
        face.setState("sleep");
      }
    },
    onGaze: (x, y) => {
      if (settings.gazeTracking) {
        face.setGaze(x, y);
        if (expressions) expressions.setAttention({ personX: x, personY: y, personVisible: true });
      }
    },
    onStatus: (t) => setStatus(t),
    onStats: (s) => {
      cameraStats = s;
      if (diagOpen) updateDiag();
    },
  });
  presence.gazeTracking = settings.gazeTracking;
  presence.setPowerSave(!!settings.portableCameraPowerSave && settings.mode === "portable");

  function setExpressionContext(name, opts) {
    if (!expressions) return false;
    const ok = expressions.setContext(name, opts || {});
    if (ok) bumpUI();
    return ok;
  }

  function handleGesture(g) {
    if (!g || !g.gesture) return;
    const action = g.action || (window.KPCGestures && window.KPCGestures.GESTURE_ACTIONS[g.gesture]);
    const label = (window.KPCGestures && window.KPCGestures.GESTURE_LABELS[g.gesture]) || g.gesture;
    const armedForSnapshot =
      !!(window.KPCUltra && typeof window.KPCUltra.snapshotArmed === "function" && window.KPCUltra.snapshotArmed());
    if (g.gesture === "wave") face.setEmotion("greeting");
    else if (g.gesture === "thumbs_up") face.setEmotion("happiness");
    else if (g.gesture === "thumbs_down") face.setEmotion("sadness");
    else if (g.gesture === "victory") face.setEmotion("happiness");
    else if (g.gesture === "raised_finger") face.setEmotion("thinking");
    if (expressions) {
      if (action === "pause_speech") expressions.trigger("pause_speech");
      else if (action === "snapshot_focus") expressions.trigger("ok_focus");
      else if (action) expressions.trigger(action);
    }
    if (soundLibrary) {
      const soundEvent =
        g.gesture === "wave"
          ? "greeting"
          : g.gesture === "thumbs_up"
            ? "happy"
            : g.gesture === "thumbs_down"
              ? "disappointed"
              : g.gesture === "victory"
                ? "wink"
                : g.gesture === "ok"
                  ? "startup"
                  : null;
      if (soundEvent) playSoundEvent(soundEvent, { event: "gesture" });
    }
    let status = `Gesture: ${label}`;
    if (action === "pause_speech") {
      if (speech.isPaused) status = "Raised finger — speech is already paused. Use Resume speech in Look.";
      else if (speech.isSpeaking) {
        Promise.resolve(speech.pauseSpeech()).catch(() => {});
        status = "Raised finger — speech paused. Use Resume speech in Look or Stop to end it.";
      } else status = "Raised finger — shh (no speech playing).";
    } else if (action === "snapshot_focus") {
      status = armedForSnapshot
        ? "OK sign — snapshot requested (capture happens in Look, frame is not saved)."
        : "OK sign — snapshot mode is off; no capture was taken.";
    } else if (action === "wave_back") status = "Open-palm wave — waving back.";
    else if (action === "celebrate") status = "Thumbs up — celebrating.";
    else if (action === "disappointed") status = "Thumbs down — looking disappointed.";
    else if (action === "wink") status = "Victory sign — winking.";
    if (g.simulated) status += " (fixture simulation)";
    setStatus(status);
    bumpUI();
    try {
      window.dispatchEvent(
        new CustomEvent("kpc-gesture", {
          detail: { ...g, action, label, armedForSnapshot },
        })
      );
    } catch {}
  }

  // 2.1 opt-in landmark gesture prototype. Contour stays the default; a
  // landmark reading is used only when the model is loaded and selected.
  let gestureLandmarkStore = null;
  try {
    if (window.KPCGestureLandmark) {
      gestureLandmarkStore = window.KPCGestureLandmark.createStore();
      window.KPCGestureLandmark.setActiveStore(gestureLandmarkStore);
    }
  } catch {}

  if (window.KPCGestures) {
    gestureController = new window.KPCGestures.GestureController({
      video: els.video,
      enabled: settings.cameraGestures !== false,
      fpsCap: 8,
      classify: (video) => {
        const gl = window.KPCGestureLandmark;
        if (!gl || !gestureLandmarkStore) return null;
        if (gestureLandmarkStore.getSettings().detector !== "landmark") return null;
        if (!gl.status().loaded) return null;
        try {
          const out = gl.detect(video);
          window.__kpcLastLandmark = out;
          return gl.toReading(out);
        } catch { return null; }
      },
      onGesture: handleGesture,
      onAttention: (a) => {
        if (expressions) {
          if (settings.gazeTracking && a && a.handVisible) {
            expressions.setAttention({
              handX: a.handX,
              handY: a.handY,
              handVisible: true,
            });
          } else {
            expressions.clearHandAttention();
          }
        }
        try {
          window.dispatchEvent(
            new CustomEvent("kpc-gesture-attention", {
              detail: a || { handVisible: false },
            })
          );
        } catch {}
      },
      onStatus: (text) => {
        try {
          window.dispatchEvent(new CustomEvent("kpc-gesture-status", { detail: { text } }));
        } catch {}
      },
    });
  }

  function setTranscriptOpen(open) {
    document.body.dataset.transcript = open ? "1" : "0";
    els.transcriptPanel.setAttribute("aria-hidden", open ? "false" : "true");
  }

  function bumpUI() {
    lastActivityAt = Date.now();
    if (expressions && expressions.context === "silence") expressions.setContext("idle");
    document.body.dataset.ui = "active";
    clearTimeout(uiTimer);
    uiTimer = setTimeout(() => {
      if (!els.textInput.matches(":focus") && !diagOpen) document.body.dataset.ui = "calm";
    }, 4500);
  }

  function inQuietHours() {
    const h = new Date().getHours();
    const a = settings.quietHoursStart | 0;
    const b = settings.quietHoursEnd | 0;
    if (a === b) return false;
    if (a < b) return h >= a && h < b;
    return h >= a || h < b;
  }

  function greetLine() {
    const hour = new Date().getHours();
    if (hour < 11) return "Hey — good to see you this morning.";
    if (hour < 17) return "Hey there. I'm right here.";
    return "Hey. Nice to see you again.";
  }

  let advancedGreetingPending = false;
  let advancedGreetingPageDone = false;
  let advancedGreetingAnimUntil = 0;

  function isAdvancedCompanion() {
    return String(settings.personalityProfile || "").toLowerCase() === "advanced";
  }

  /** Short human giggle from the local CC0 sound library, matched to the selected voice style. */
  function playDelightedGiggle(opts) {
    if (!soundLibrary) return false;
    const voice = effectiveVoice();
    const p = soundLibrary.playForEvent(
      "greeting",
      Object.assign(
        { voice, bypassSpeechCheck: true, ignorePalette: true, event: "greeting" },
        opts || {}
      )
    );
    Promise.resolve(p)
      .then((r) => {
        if (r && r.played) {
          window.KPC_LAST_GIGGLE_AT = Date.now();
          window.KPC_LAST_GIGGLE_VOICE = voice;
        }
      })
      .catch(() => {});
    return true;
  }

  const STARTUP_SOUND_KEY = "kpc.sound.startup.session";
  /** Friendly startup chirp once per browser session (skipped for Advanced greeting). */
  function startStartupChirp() {
    if (!soundLibrary) return;
    let seen = false;
    try {
      seen = !!sessionStorage.getItem(STARTUP_SOUND_KEY);
    } catch {}
    if (seen) return;
    try {
      sessionStorage.setItem(STARTUP_SOUND_KEY, "1");
    } catch {}
    const attempt = () => soundLibrary.playForEvent("startup", { event: "startup" });
    Promise.resolve(attempt())
      .then((r) => {
        if (!r || r.played) return;
        if (r.reason !== "blocked" && r.reason !== "speech_active") return;
        const cleanup = () =>
          ["pointerdown", "keydown", "touchstart"].forEach((ev) =>
            window.removeEventListener(ev, onGesture, true)
          );
        const onGesture = () => {
          cleanup();
          Promise.resolve(soundLibrary.unlock())
            .then((state) => {
              if (state === "running") soundLibrary.playForEvent("startup", { event: "startup" });
            })
            .catch(() => {});
        };
        ["pointerdown", "keydown", "touchstart"].forEach((ev) =>
          window.addEventListener(ev, onGesture, { capture: true, passive: true })
        );
      })
      .catch(() => {});
  }

  /** Speak the exact signature line with the user's selected voice, then giggle. */
  function speakAdvancedGreeting() {
    if (advancedGreetingPending) return;
    advancedGreetingPending = true;
    const cleanup = () => {
      ["pointerdown", "keydown", "touchstart"].forEach((ev) =>
        window.removeEventListener(ev, onGesture, true)
      );
    };
    const play = () => {
      if (!advancedGreetingPending) return;
      advancedGreetingPending = false;
      cleanup();
      try {
        speech.setVoice(effectiveVoice());
        if (speech.setSpeed) speech.setSpeed(settings.voiceSpeed || 1);
        if (speech.setVolume) speech.setVolume(settings.voiceVolume != null ? settings.voiceVolume : 1);
      } catch {}
      speech.enqueue(ADVANCED_GREETING, {
        noFallback: true,
        onDone: (ok) => {
          if (ok) playDelightedGiggle({ event: "greeting" });
        },
      });
    };
    const onGesture = () => {
      if (!advancedGreetingPending) return cleanup();
      Promise.resolve(speech.unlockAudio())
        .then((state) => {
          if (state === "running") play();
        })
        .catch(() => {});
    };
    if (speech.isAudioReady && speech.isAudioReady()) {
      play();
      return;
    }
    ["pointerdown", "keydown", "touchstart"].forEach((ev) =>
      window.addEventListener(ev, onGesture, { capture: true, passive: true })
    );
    // Try immediately too: installed/PWA/kiosk browsers may allow autoplay.
    Promise.resolve(speech.unlockAudio())
      .then((state) => {
        if (state === "running") play();
      })
      .catch(() => {});
  }

  /** Advanced Companion signature greeting: once per browser session, never per reply. */
  function startAdvancedSessionGreeting() {
    if (!isAdvancedCompanion()) return false;
    let seen = advancedGreetingPageDone;
    try {
      seen = seen || !!sessionStorage.getItem(ADVANCED_GREETING_KEY);
    } catch {}
    if (seen) return true;
    advancedGreetingPageDone = true;
    try {
      sessionStorage.setItem(ADVANCED_GREETING_KEY, "1");
    } catch {}
    appendTranscript("assistant", ADVANCED_GREETING);
    face.setState("greeting");
    face.setEmotion("greeting");
    if (expressions) {
      try {
        expressions.trigger("delighted_greeting");
      } catch {}
    }
    advancedGreetingAnimUntil = Date.now() + 2400;
    window.KPC_LAST_GREETING_AT = Date.now();
    speakAdvancedGreeting();
    return true;
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { ...headers(), ...(opts.headers || {}) },
    });
    if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) return res.json();
    return res;
  }

  function applyMode(mode) {
    settings.mode = mode;
    saveSettings(settings);
    document.body.dataset.mode = mode;
    els.modeBadge.textContent = mode;
    els.modeSelect.value = mode;
    presence.setPowerSave(!!settings.portableCameraPowerSave && mode === "portable");
    // Mode changes always release camera hardware; bedside forbids camera
    if (presence.hasLiveVideo && presence.hasLiveVideo()) {
      presence.pause("mode_switch");
      els.camInd.dataset.on = "0";
    }
    applyFaceAppearance(mode);
    if (mode === "bedside") {
      face.setBrightness(Math.min(settings.brightness, 0.45));
      face.setQuietMode(true);
      if (classic.continuousListen) setContinuousListen(false);
      if (settings.cameraEnabled || presence.enabled) setCameraEnabled(false);
    } else if (mode === "portable") {
      face.setQuality("medium");
      face.setBrightness(settings.brightness);
    } else if (mode === "starship") {
      // Prefer Federation theme accent if using global classic palette override
      if (!(settings.faceByMode && settings.faceByMode.starship) && settings.faceTheme === "classic") {
        face.setPalette({
          iris: "#f0a030",
          irisInner: "#c05010",
          mouth: "#ffcc66",
          accent: "#f0a030",
        });
      }
      face.setBrightness(settings.brightness);
      refreshStarship();
    } else {
      face.setQuality(settings.quality);
      face.setBrightness(settings.brightness);
    }
  }

  function updateClock() {
    els.clock.textContent = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  setInterval(updateClock, 1000);
  updateClock();

  function appendTranscript(role, text) {
    const div = document.createElement("div");
    div.className = `bubble ${role}`;
    div.textContent = text;
    els.transcript.appendChild(div);
    els.transcript.scrollTop = els.transcript.scrollHeight;
  }

  async function registerDevice() {
    try {
      await api("/api/devices/register", {
        method: "POST",
        body: JSON.stringify({
          device_id: settings.deviceId,
          label: settings.deviceLabel || navigator.platform || "browser",
          name: settings.deviceLabel || navigator.platform || "browser",
          platform: navigator.platform || "browser",
          capabilities: ["voice", "text", "camera", "screen", "gestures"],
          meta: { mode: settings.mode, ua: navigator.userAgent.slice(0, 120), v: "2.3.0-rc4" },
        }),
      });
    } catch (e) {
      console.warn(e);
    }
  }

  async function interrupt() {
    pendingPostSpeechSound = null;
    chatTurnSeq += 1; // invalidate any in-flight response turn
    streamAbort = true;
    try {
      if (chatAbortController) chatAbortController.abort();
    } catch {}
    speech.clear();
    classic.clearIgnore();
    // Cancel any active/pending capture and pending STT request on Stop.
    try {
      if (localStt && localStt.cancelCapture) localStt.cancelCapture();
    } catch {}
    try {
      classic.stopSession();
    } catch {}
    try {
      if (window.KPCVoice && KPCVoice.MicLevelMonitor) {
        /* monitor is diag-only; not started here */
      }
    } catch {}
    freeMicForCapture();
    face.setState(classic.continuousListen || (localStt && localStt.continuousListen) ? "listening" : "idle");
    if (expressions) expressions.setContext("interruption", { holdSeconds: 1.3 });
    setStatus("Interrupted");
    if (modelRoute.state === "loading" || modelRoute.state === "busy") setModelRoute({ state: "ready" });
    bumpUI();
    try {
      await api("/api/interrupt", {
        method: "POST",
        body: JSON.stringify({ conversation_id: conversationId }),
      });
    } catch {}
    // Resume continuous listen if it was on (never while hands-free owns the mic)
    const hfActiveNow = !!(window.KPCUltra && window.KPCUltra.isHandsFree && window.KPCUltra.isHandsFree());
    if (classic.continuousListen && !hfActiveNow) classic.setContinuous(true);
    if (localStt && localStt.continuousListen && !hfActiveNow && resolveRecognitionProvider() === "kayock_local") {
      localStt.setContinuous(true);
    }
  }

  /** Phrase-level flush: sentences first; then short clauses — start TTS ASAP. */
  function flushSpeakable(reply, spokenCursor) {
    const flushable = reply.slice(spokenCursor);
    // Complete sentence (allow short acks like "Hi there.")
    const sent = flushable.match(/^([\s\S]*?[.!?…])(?:\s+|$)/);
    if (sent && sent[1].trim().split(/\s+/).filter(Boolean).length >= 1) {
      return { text: sent[1].trim(), advance: sent[0].length };
    }
    // Natural comma clause (≥3 words) — was 5; lowers wait for first audible
    const clause = flushable.match(/^([\s\S]{8,}?,)(?:\s+|$)/);
    if (clause && clause[1].trim().split(/\s+/).filter(Boolean).length >= 3) {
      return { text: clause[1].trim(), advance: clause[0].length };
    }
    // Long unbroken run (≥36 chars ending on word boundary) — avoid holding entire reply
    const run = flushable.match(/^([\s\S]{36,}?\s)/);
    if (run && run[1].trim().split(/\s+/).filter(Boolean).length >= 6) {
      return { text: run[1].trim(), advance: run[0].length };
    }
    return null;
  }

  function pttTrace(entry) {
    try {
      if (globalThis.KPC_PTT_TRACE_FN) globalThis.KPC_PTT_TRACE_FN(entry);
    } catch (e) {}
  }

  const acceptedSpeechSessions = new Set();
  function takeSpeechFinal(text, meta) {
    const t = (text || "").trim();
    if (!t) return false;
    const session = meta && meta.session;
    if (session == null || session === "") return true;
    if (acceptedSpeechSessions.has(session)) return false;
    acceptedSpeechSessions.add(session);
    return true;
  }

  /** Instant voice controls: run in the browser before any chat request. */
  function runVoiceControl(text) {
    // Life Modes voice commands (open/exit a mode and mode-specific controls)
    // run before global voice controls and before any chat request.
    try {
      if (window.KPCModes && typeof window.KPCModes.handleVoice === "function") {
        const modeReply = window.KPCModes.handleVoice(text);
        if (modeReply) {
          setStatus(modeReply);
          if (!speech.isSpeaking) face.setState("idle");
          face.setAudioLevel(0);
          bumpUI();
          updateDiag();
          return modeReply;
        }
      }
    } catch (e) {
      console.warn("Life Modes voice command failed", e);
    }
    // Smart Awareness voice toggles (never auto-starts the camera).
    try {
      const awClean = String(text || "").trim().toLowerCase().replace(/[.!?]+$/, "");
      if (awarenessRuntime && /^(stop|turn off|disable) (smart )?awareness$|^(smart )?awareness (off|stop)$/.test(awClean)) {
        awarenessRuntime.stopAll();
        setStatus("Awareness stopped — camera off");
        return "Awareness stopped";
      }
      if (awarenessRuntime && /^(turn on|enable|start) (smart )?awareness$|^(smart )?awareness on$/.test(awClean)) {
        awarenessRuntime.setEnabled(true);
        const reply = awarenessRuntime.isCameraLive()
          ? "Awareness on — camera live, local cues only"
          : "Awareness on — turn camera on from the Awareness panel";
        setStatus(reply);
        return reply;
      }
    } catch {}
    const cmd = window.KPCVoice && KPCVoice.matchVoiceControl ? KPCVoice.matchVoiceControl(text) : null;
    if (!cmd) return "";
    let message = "";
    if (cmd === "repeat that") {
      // Cancel any live chat stream without sending a chat request or regenerating TTS.
      streamAbort = true;
      try {
        if (chatAbortController) chatAbortController.abort();
      } catch {}
      llmState = "idle";
      let result = "empty";
      try {
        result = speech.repeatLastReply();
      } catch {
        result = "empty";
      }
      if (result === "started") message = "Repeating last reply";
      else if (result === "already") message = "Already repeating";
      else message = "Nothing to repeat yet";
    } else if (cmd === "louder" || cmd === "quieter") {
      const cur = speech.volume != null ? speech.volume : 1;
      const next = speech.setVolume(cur + (cmd === "louder" ? 0.15 : -0.15));
      settings.voiceVolume = next;
      saveSettings(settings);
      message = "Volume " + Math.round(next * 100) + "%";
    } else if (cmd === "faster" || cmd === "slower") {
      const cur = speech.speed != null ? speech.speed : 1;
      const next = speech.setSpeed(cur + (cmd === "faster" ? 0.1 : -0.1));
      settings.voiceSpeed = next;
      saveSettings(settings);
      message = "Voice speed " + next.toFixed(2) + "×";
    }
    setStatus(message);
    if (!speech.isSpeaking) face.setState("idle");
    face.setAudioLevel(0);
    bumpUI();
    updateDiag();
    return message;
  }

  async function sendMessage(text) {
    if (emotionEngine) { try { emotionEngine.observeUserText(text); } catch {} }
    text = (text || "").trim();
    if (!text) return;
    pendingPostSpeechSound = null;
    pttTrace({ kind: "chat_handoff", event: "send" });
    bumpUI();
    try { window.dispatchEvent(new CustomEvent("kpc-user-activity", { detail: { source: "chat" } })); } catch {}
    appendTranscript("user", text);
    els.textInput.value = "";
    face.setState("thinking");
    playSoundEvent("thinking", { event: "thinking" });
    setStatus("Thinking…");
    // LOOI Ultra: keep one conversation id across turns AND reloads.
    try {
      localStorage.setItem("kpc.conversationId", conversationId);
    } catch {}
    // Newest turn owns the conversation: abort/replace any older in-flight turn.
    const myTurn = ++chatTurnSeq;
    streamAbort = true;
    try {
      if (chatAbortController) chatAbortController.abort();
    } catch {}
    streamAbort = false;
    try {
      if (speech.beginReply) speech.beginReply();
    } catch {}
    const ac = new AbortController();
    chatAbortController = ac;
    const isCurrentTurn = () => myTurn === chatTurnSeq && !streamAbort && !ac.signal.aborted;
    let spokenCursor = 0;
    let reply = "";
    if (!pipe.marks.final) {
      // Typed message — start timing at send
      pipe.startTurn();
      pipe.mark("final");
    }
    pipe.mark("llm_request");
    llmState = "requesting";
    setModelRoute({ selected: selectedModel(), actual: "", provider: "", host: "", state: "loading" });
    // v1.1.4: do NOT fire device-native ack here — it blocked iPhone recognition in 1.1.3

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: headers(),
        signal: ac.signal,
        body: JSON.stringify({
          message: text,
          device_id: settings.deviceId,
          mode: settings.mode,
          model: settings.model || null,
          profile: settings.intelligenceProfile || null,
          personality:
            settings.personalityProfile && settings.personalityProfile !== "none"
              ? settings.personalityProfile
              : null,
          profile_id: settings.profileId || "default",
          allow_internet: !!settings.internetLookup,
          stream: true,
          conversation_id: conversationId,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let lastErrorStatus = "";
      let bubble = document.createElement("div");
      bubble.className = "bubble assistant";
      els.transcript.appendChild(bubble);

      while (true) {
        if (!isCurrentTurn()) break;
        let chunk;
        try {
          chunk = await reader.read();
        } catch (e) {
          if (!isCurrentTurn() || (e && e.name === "AbortError")) break;
          throw e;
        }
        const { done, value } = chunk;
        if (done || !isCurrentTurn()) break;
        buf += decoder.decode(value, { stream: true });
        // SSE frames end with a blank line (LF or CRLF). Parse each data: line
        // independently and ignore keep-alives/malformed JSON without killing the turn.
        const parts = buf.split(/\r?\n\r?\n/);
        buf = parts.pop();
        for (const block of parts) {
          if (!isCurrentTurn()) break;
          const dataLines = block
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart());
          if (!dataLines.length) continue;
          let payload;
          try {
            payload = JSON.parse(dataLines.join("\n"));
          } catch {
            continue;
          }
          if (!payload || typeof payload !== "object") continue;
          if (payload.type === "start") {
            setModelRoute({
              selected: payload.selected_model || modelRoute.selected || selectedModel(),
              provider: payload.provider || modelRoute.provider,
              host: payload.host || modelRoute.host,
              state: "loading",
            });
          } else if (payload.type === "route") {
            setModelRoute({
              selected: payload.selected_model || modelRoute.selected || selectedModel(),
              actual: payload.model || "",
              provider: payload.provider || "",
              host: payload.host || "",
              state: "ready",
            });
          } else if (payload.type === "delta") {
            if (!isCurrentTurn()) break;
            if (!pipe.marks.llm_first_token) {
              pipe.mark("llm_first_token");
              llmState = "streaming";
            }
            reply += payload.text;
            bubble.textContent = reply;
            els.transcript.scrollTop = els.transcript.scrollHeight;
            let flushed;
            while (isCurrentTurn() && (flushed = flushSpeakable(reply, spokenCursor))) {
              speech.enqueue(flushed.text, { reply: true });
              spokenCursor += flushed.advance;
            }
          } else if (payload.type === "done") {
            if (!isCurrentTurn()) break;
            reply = payload.reply || reply;
            bubble.textContent = reply;
            lastChatSource = payload.source || "";
            const doneState = payload.interrupted
              ? "ready"
              : payload.busy
                ? "busy"
                : payload.state || (payload.source === "local-error" ? "offline" : "ready");
            setModelRoute({
              selected: payload.selected_model || modelRoute.selected || selectedModel(),
              ...(payload.model ? { actual: payload.model } : {}),
              provider: payload.provider || modelRoute.provider,
              host: payload.host || modelRoute.host,
              state: doneState,
            });
            const tag = document.createElement("div");
            tag.className = "source-tag " + (payload.source || "local");
            tag.textContent = payload.source_label || payload.source || "Local";
            bubble.appendChild(document.createElement("br"));
            bubble.appendChild(tag);
            if (Array.isArray(payload.sources) && payload.sources.length) {
              const list = document.createElement("div");
              list.className = "source-links";
              payload.sources.slice(0, 3).forEach((s) => {
                const a = document.createElement("a");
                a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer";
                a.textContent = s.title || s.url;
                list.appendChild(a);
              });
              bubble.appendChild(list);
            }
            if (payload.game) {
              window.dispatchEvent(new CustomEvent("kpc-game", { detail: payload.game }));
            }
          } else if (payload.type === "interrupted") {
            setStatus("Interrupted");
            setModelRoute({ state: "ready" });
          } else if (payload.type === "error") {
            llmState = "error";
            setModelRoute({
              selected: payload.selected_model || modelRoute.selected || selectedModel(),
              ...(payload.model ? { actual: payload.model } : {}),
              provider: payload.provider || modelRoute.provider,
              host: payload.host || modelRoute.host,
              state: payload.state || (payload.busy ? "busy" : "offline"),
            });
            lastErrorStatus = (payload.source_label || "LAN model unavailable") + ": " + (payload.error || "busy or offline").slice(0, 140);
            setStatus(lastErrorStatus);
            face.setEmotion("sadness");
            face.setState("idle");
            playSoundEvent("error", { event: "chat_error" });
            if (expressions) expressions.setContext("confusion", { holdSeconds: 1.8 });
          }
        }
      }
      if (!isCurrentTurn()) {
        try { reader.cancel(); } catch {}
        try { bubble.remove(); } catch {}
        if (myTurn === chatTurnSeq) {
          llmState = "idle";
          if (modelRoute.state === "loading") setModelRoute({ state: "ready" });
        }
        return;
      }
      const rest = reply.slice(spokenCursor).trim();
      if (rest && isCurrentTurn()) speech.enqueue(rest, { reply: true });
      llmState = reply ? "done" : "empty";
      if (lastErrorStatus) {
        llmState = "error";
        setStatus(lastErrorStatus);
        if (expressions) expressions.setContext("confusion", { holdSeconds: 1.8 });
      } else if (!reply) setStatus("Ready");
      else {
        if (expressions) expressions.setContext("success", { holdSeconds: 2.2 });
        schedulePostSpeechSound("happy", { event: "chat_success" });
        if (!pipe.marks.first_audible) setStatus("Speaking…");
      }
    } catch (e) {
      if (!isCurrentTurn() || (e && e.name === "AbortError")) {
        if (myTurn === chatTurnSeq) {
          llmState = "idle";
          if (modelRoute.state === "loading") setModelRoute({ state: "ready" });
        }
        return;
      }
      console.error(e);
      llmState = "error";
      setModelRoute({ selected: selectedModel(), state: "offline" });
      face.setEmotion("sadness");
      face.setState("idle");
      playSoundEvent("error", { event: "chat_error" });
      if (expressions) expressions.setContext("confusion", { holdSeconds: 1.8 });
      appendTranscript("assistant", "I couldn't reach the companion server.");
      setStatus(String(e.message || e));
    } finally {
      if (chatAbortController === ac) chatAbortController = null;
    }
  }

  function setContinuousListen(on) {
    settings.continuousListen = !!on;
    saveSettings(settings);
    els.listenBtn.dataset.on = on ? "1" : "0";
    els.listenBtn.setAttribute("aria-pressed", on ? "true" : "false");
    els.listenBtn.textContent = on ? "Listening" : "Listen";
    wakeGate.setEnabled(settings.micMode === "wake" && settings.wakeWord);
    freeMicForCapture();
    activeRecognizer = resolveRecognitionProvider();
    if (on) {
      freeCameraForMic("continuous_listen");
      if (activeRecognizer === "none") {
        settings.continuousListen = false;
        saveSettings(settings);
        els.listenBtn.dataset.on = "0";
        els.listenBtn.textContent = "Listen";
        setStatus("Speech recognition unavailable — use Hold mic / text");
        return;
      }
      if (activeRecognizer === "kayock_local") {
        classic.setContinuous(false);
        localStt.setContinuous(true);
        setStatus("Listen on — Kayock Local STT (exclusive capture)");
      } else {
        localStt.setContinuous(false);
        classic.setContinuous(true);
        if (settings.micMode === "wake" && settings.wakeWord) {
          setStatus('Listen on — say "Hey Samwise" or use Hold mic (bypasses wake)');
        } else {
          setStatus("Listen on — classic recognition (v1.1.2 path)");
        }
      }
    } else {
      classic.setContinuous(false);
      localStt.setContinuous(false);
      if (!speech.isSpeaking) face.setState("idle");
      setStatus("Ready");
    }
    updateDiag();
  }

  /**
   * Push-to-talk — user gesture required on iOS.
   * Always bypasses wake-word. Exactly one capture owner (classic XOR local STT).
   */
  let pttHeld = false;
  let pttClickGuardUntil = 0;

  async function startPTT(ev) {
    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    if (ev && ev.type === "click" && Date.now() < pttClickGuardUntil) {
      pttTrace({ kind: "input", event: "click:ignored_guard", session: 0 });
      return;
    }
    if (pttHeld && ev && ev.type !== "click") {
      pttTrace({ kind: "input", event: ((ev && ev.type) || "startPTT") + ":ignored_held", session: 0 });
      return;
    }
    if (ev && (ev.type === "pointerdown" || ev.type === "touchstart")) {
      pttHeld = true;
    }
    pttTrace({
      kind: "input",
      event: (ev && ev.type) || "startPTT",
      session:
        (classic && (classic._armedSession || classic._captureSession)) ||
        (localStt && (localStt._armedSession || localStt._captureSession)) ||
        0,
    });
    bumpUI();
    freeMicForCapture();
    // Stop the other recognizer so sessions never compete
    try {
      classic.stopSession();
    } catch {}
    try {
      localStt.stopSession();
    } catch {}
    activeRecognizer = resolveRecognitionProvider();
    let ok = false;
    if (activeRecognizer === "kayock_local") {
      ok = await localStt.startPTT();
      if (!ok && (settings.recognitionProvider || "kayock_local") === "auto" && classic.available()) {
        activeRecognizer = "classic";
        ok = classic.startPTT();
      }
    } else {
      ok = classic.startPTT();
    }
    if (ok) {
      els.micInd.dataset.on = "1";
      face.setState("listening");
      if (activeRecognizer === "kayock_local") {
        setStatus("Listening… (Kayock Local STT / WAV — release to send)");
        if (ev && ev.type === "click") {
          setTimeout(() => endPTT(), 4000);
        }
      } else {
        setStatus("Listening… (classic push-to-talk)");
      }
    } else {
      pttHeld = false;
    }
    updateDiag();
  }

  async function endPTT(ev) {
    pttHeld = false;
    pttClickGuardUntil = Date.now() + 700;
    pttTrace({
      kind: "input",
      event: (ev && ev.type) || "endPTT",
      session:
        (classic && (classic._armedSession || classic._captureSession)) ||
        (localStt && (localStt._armedSession || localStt._captureSession)) ||
        0,
    });
    if (activeRecognizer === "kayock_local" && (localStt.running || localStt._stopPromise)) {
      await localStt.stopPTTAndTranscribe();
    } else if (activeRecognizer === "classic" && classic.running) {
      // Classic Web Speech PTT must stop on release instead of waiting for silence.
      try { classic.stopSession(); } catch {}
    }
    // Restore camera only if user explicitly left it enabled
    setTimeout(() => restoreCameraAfterMic(), 400);
    updateDiag();
  }

  /**
   * Talk to Samwise: explicit hold gesture only, using the existing Portable
   * STT path. Finals go to the Samwise transcript review box, never to Pocket's
   * chat model. Capture stops on release/cancel/disconnect.
   */
  async function startSamwiseTalk(handler) {
    if (!handler || typeof handler.onFinal !== "function") return false;
    if (!localStt || typeof localStt.startPTT !== "function") return false;
    if (settings.continuousListen) {
      // An explicit Talk hold must not leave continuous capture running after release.
      try {
        setContinuousListen(false);
      } catch {}
    }
    // Keep the unlocked audio context so existing Speak still works after Talk.
    freeMicForCapture({ keepAudio: true });
    try {
      if (speech.audioCtx && speech.audioCtx.state === "suspended") {
        speech.audioCtx.resume().catch(() => {});
      }
    } catch {}
    try {
      classic.stopSession();
    } catch {}
    try {
      localStt.stopSession();
    } catch {}
    localStt.continuousListen = false;
    localStt._shouldRun = false;
    activeRecognizer = "kayock_local";
    samwiseTalkHandler = handler;
    const ok = await localStt.startPTT();
    if (!ok) {
      if (samwiseTalkHandler === handler) samwiseTalkHandler = null;
      return false;
    }
    els.micInd.dataset.on = "1";
    setStatus("Listening… (Talk to Samwise — release to review)");
    updateDiag();
    return true;
  }

  async function stopSamwiseTalk() {
    const handlerAtStop = samwiseTalkHandler;
    let text = "";
    try {
      if (localStt && (localStt.running || localStt._stopPromise)) {
        text = await localStt.stopPTTAndTranscribe();
      }
    } finally {
      if (samwiseTalkHandler === handlerAtStop) samwiseTalkHandler = null;
      setTimeout(() => restoreCameraAfterMic(), 400);
      updateDiag();
    }
    return text;
  }

  function cancelSamwiseTalk() {
    const handlerAtCancel = samwiseTalkHandler;
    if (handlerAtCancel) {
      handlerAtCancel.cancelled = true;
      try {
        if (typeof handlerAtCancel.onCancel === "function") handlerAtCancel.onCancel();
      } catch {}
    }
    try {
      localStt.stopSession();
    } catch {}
    if (!localStt || (!localStt.running && !localStt._stopPromise)) samwiseTalkHandler = null;
    els.micInd.dataset.on = "0";
    face.setAudioLevel(0);
    if (!speech.isSpeaking) face.setState("idle");
    setTimeout(() => restoreCameraAfterMic(), 400);
    updateDiag();
  }

  async function refreshStarship() {
    if (settings.mode !== "starship" || document.body.dataset.arcade === "1") return;
    try {
      const snap = await api("/api/starship/snapshot");
      setStatus(
        `LCARS · load ${snap.loadavg["1"].toFixed(2)} · mem ${(
          (1 - snap.memory_kb.available / Math.max(1, snap.memory_kb.total)) *
          100
        ).toFixed(0)}%`
      );
    } catch {}
  }
  setInterval(refreshStarship, 15000);

  function updateBattery() {
    if (!navigator.getBattery) return;
    navigator.getBattery().then((b) => {
      const apply = () => {
        document.body.dataset.charging = b.charging ? "1" : "0";
        if (settings.mode === "portable" && !b.charging && b.level < 0.2) {
          face.setQuality("low");
          face.setBrightness(0.4);
        }
      };
      b.addEventListener("chargingchange", apply);
      b.addEventListener("levelchange", apply);
      apply();
    });
  }

  let toolsConfig = { internet_enabled: false, weather_location: "", weather_units: "imperial" };
  function updateNetIndicator() {
    online = navigator.onLine;
    const serverOn = !!toolsConfig.internet_enabled;
    const deviceOn = !!settings.internetLookup;
    const effective = !!(online && serverOn);
    els.netInd.dataset.on = effective ? "1" : "0";
    els.netInd.dataset.serverInternet = serverOn ? "1" : "0";
    els.netInd.dataset.deviceInternet = deviceOn ? "1" : "0";
    els.netInd.dataset.browserOnline = online ? "1" : "0";
    els.netInd.title =
      `Internet lookup: ${effective ? "on" : "off"} — server ${serverOn ? "enabled" : "disabled"}, ` +
      `device ${deviceOn ? "on" : "off"}, browser ${online ? "online" : "offline"}` +
      (toolsConfig.weather_location ? ` · Weather: ${toolsConfig.weather_location} (${toolsConfig.weather_units || "imperial"})` : "");
  }
  async function refreshToolsConfig() {
    try {
      const res = await fetch("/api/tools/config", { headers: headers() });
      if (!res.ok) return toolsConfig;
      const d = await res.json();
      toolsConfig = {
        internet_enabled: !!d.internet_enabled,
        weather_location: d.weather_location || "",
        weather_units: d.weather_units || "imperial",
      };
      // Keep device preference synchronized with the real server setting.
      const want = !!toolsConfig.internet_enabled;
      if (!!settings.internetLookup !== want) {
        settings.internetLookup = want;
        saveSettings(settings);
      }
    } catch {}
    updateNetIndicator();
    return toolsConfig;
  }
  async function syncNet() {
    online = navigator.onLine;
    updateNetIndicator();
    if (online) {
      registerDevice();
      setStatus("Reconnected");
      refreshToolsConfig();
    } else setStatus("Offline");
  }
  window.addEventListener("online", syncNet);
  window.addEventListener("offline", syncNet);

  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    } catch {}
  }

  // ---- Mic diagnostic overlay (full-screen) ----
  async function reportLatency(snap) {
    try {
      await fetch("/api/latency", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(snap),
      });
    } catch {}
  }

  async function doPrewarm() {
    setStatus("Checking LAN model + voice…");
    try {
      const r = await api("/api/prewarm", { method: "POST", body: "{}" });
      const o = r.default_provider === "llama_cpp" ? r.steps?.llama_cpp : r.steps?.ollama;
      const v = r.steps?.voice;
      const host = o?.remote_host || "remote";
      if (!r.ok) {
        setStatus(`LAN check: ${o?.ok ? "model ok" : "model offline"} (${host}), ${v?.ok ? "voice ok" : "voice offline"}`);
      } else {
        setStatus(`LAN check done — model ${host} ${o?.ms ?? "?"}ms, voice ${v?.ms ?? "?"}ms`);
      }
      await refreshModelStatus();
      updateDiag();
      return r;
    } catch (e) {
      setStatus("LAN probe failed: " + e.message);
    }
  }

  async function runMicSelfTest() {
    setStatus("Mic self-test…");
    freeMicForCapture();
    lastSelfTest = await KPCVoice.micSelfTest({ headers, sttUrl: "/api/stt", onProgress: setStatus });
    setStatus(lastSelfTest.error ? "Self-test error: " + lastSelfTest.error : "Self-test complete");
    setTimeout(() => restoreCameraAfterMic(), 400);
    updateDiag({ refreshStt: true });
    return lastSelfTest;
  }

  /** Real mic → production /api/stt only (no LLM, no TTS). */
  async function runLocalSttProbe() {
    setStatus("Local STT test — speak after the prompt…");
    freeMicForCapture();
    lastSttProbe = await KPCVoice.localSttProbe({
      headers,
      sttUrl: "/api/stt",
      onProgress: setStatus,
      build: BUILD,
    });
    const el = document.getElementById("diagSttTrace");
    if (el) el.textContent = KPCVoice.formatSttProbeReport(lastSttProbe);
    if (lastSttProbe.ok) {
      setStatus("Local STT ok: " + (lastSttProbe.response && lastSttProbe.response.text));
    } else {
      setStatus("Local STT FAILED corr_id=" + lastSttProbe.corr_id + " — see STT TRACE");
    }
    setTimeout(() => restoreCameraAfterMic(), 400);
    updateDiag({ refreshStt: true });
    return lastSttProbe;
  }

  function setCameraEnabled(on) {
    // Explicit opt-in only — never start from a silent code path without this call
    settings.cameraEnabled = !!on;
    saveSettings(settings);
    if (els.camToggle) els.camToggle.dataset.on = on ? "1" : "0";
    if (on) {
      presence.start().then((ok) => {
        const live = !!(presence.hasLiveVideo && presence.hasLiveVideo());
        els.camInd.dataset.on = ok && live ? "1" : "0";
        if (gestureController) {
          gestureController.setVideo(els.video);
          if (ok && live) {
            gestureController.setEnabled(settings.cameraGestures !== false);
            gestureController.start();
          } else {
            gestureController.stop("camera_missing");
          }
        }
        if (awarenessRuntime) {
          try { awarenessRuntime.onCameraState(true, ok && live); } catch {}
        }
        setStatus(
          ok && live
            ? "Camera on (live preview — not recording to disk)"
            : "Camera unavailable"
        );
        updateDiag({ refreshStt: false });
      }).catch(() => {
        if (awarenessRuntime) {
          try { awarenessRuntime.onCameraState(true, false); } catch {}
        }
        setStatus("Camera unavailable");
      });
    } else {
      try {
        if (window.KPCUltra && typeof window.KPCUltra.endSnapshotModes === "function") {
          window.KPCUltra.endSnapshotModes("camera_off");
        }
      } catch {}
      if (gestureController) gestureController.stop("camera_off");
      if (expressions) expressions.clearHandAttention();
      presence.stop();
      if (awarenessRuntime) {
        try { awarenessRuntime.onCameraState(false, false); } catch {}
      }
      els.camInd.dataset.on = "0";
      setStatus("Camera off (hardware released — iOS indicator should clear)");
      updateDiag({ refreshStt: false });
    }
  }

  async function refreshSttHealth() {
    try {
      lastSttHealth = await api("/api/stt/health");
    } catch (e) {
      lastSttHealth = { ok: false, detail: String(e.message || e) };
    }
    return lastSttHealth;
  }

  async function updateDiag(extra) {
    if (!els.micDiag || els.micDiag.hidden) return;
    const perm = await KPCVoice.queryMicPermission();
    const eng = activeRecognizer || resolveRecognitionProvider();
    const rec = eng === "kayock_local" ? localStt : classic;
    const cam = cameraStats || presence.stats();
    if (!lastSttHealth || (extra && extra.refreshStt)) {
      await refreshSttHealth();
    }
    const lines = [
      `Version: 2.3.0-rc4`,
      `SW expected: ${BUILD.sw_expected}`,
      `SW controlled: ${JSON.stringify(KPCVoice.swInterceptionStatus())}`,
      `Last Local STT corr_id: ${(lastSttProbe && lastSttProbe.corr_id) || localStt.lastCorrId || "—"}`,
      `Mic permission: ${perm}`,
      `Mic capture: ${rec.running ? "ACTIVE" : "idle"}`,
      `Recognition provider: ${eng}`,
      `Face theme: ${face.getTheme ? face.getTheme() : settings.faceTheme || "classic"}`,
      `Local capture mode: ${localStt.captureMode || (KPCVoice.preferPcmWavCapture() ? "pcm_wav (armed)" : "mediarecorder (armed)")}`,
      `Local mime: ${localStt._mime || "—"}`,
      `Mic lock: ${KPCVoice.MicLock.owner || "none"}`,
      `Audio level: ${(micLevel * 100).toFixed(0)}% / peak activity ${(activityPulse * 100).toFixed(0)}%`,
      `Bytes captured (last STT): ${localStt.lastBytes || 0}`,
      `STT ms (last): ${localStt.lastSttMs ?? "—"}`,
      `STT path health: ${lastSttHealth ? JSON.stringify(lastSttHealth).slice(0, 180) : "—"}`,
      `STT response: ${localStt.lastResponse ? JSON.stringify(localStt.lastResponse).slice(0, 160) : "—"}`,
      `Original/corrected: ${localStt.lastOriginal || "—"} → ${localStt.lastFinal || "—"}`,
      `Interim: ${rec.lastInterim || "—"}`,
      `Final: ${rec.lastFinal || "—"}`,
      `Echo mute: ${speech.echoMuted || echoMuted ? "YES until " + new Date(speech.echoMuteUntil).toLocaleTimeString() : "no"}`,
      `TTS speaking: ${speech.isSpeaking ? "yes" : "no"}`,
      `TTS output mode: ${settings.voiceMode || "kayock_premium"}`,
      `LLM state: ${llmState}`,
      `Last mic error: ${rec.lastError || "—"}`,
      `SpeechRecognition API: ${KPCVoice.hasSpeechRecognition() ? "yes" : "NO"}`,
      `Local STT available: ${localStt.available() ? "yes" : "no"}`,
      `Secure context: ${window.isSecureContext ? "yes" : "NO"}`,
      `--- Camera (liveCapture ≠ recording) ---`,
      `Setting cameraEnabled: ${settings.cameraEnabled ? "yes" : "no"}`,
      `Intent enabled: ${cam.enabled ? "yes" : "no"}`,
      `Paused (hardware released): ${cam.paused ? "yes" : "no"}`,
      `liveCapture (OS indicator): ${cam.liveCapture || cam.hardwareHeld ? "YES — tracks live" : "no — hardware released"}`,
      `Track states: ${JSON.stringify(cam.trackStates || [])}`,
      `Release reason: ${cam.releaseReason || "—"}`,
      `Recording to disk: ${cam.recordingToDisk || cam.recording ? "YES" : "no (never)"}`,
      `Network upload frames: ${cam.networkUpload ? "YES" : "no"}`,
      `Sample rate: ${cam.sampleHz || 0} Hz`,
      `Samples: ${cam.samples || 0}`,
      `Ephemeral bytes processed: ${cam.ephemeralBytesProcessed || 0}`,
      `Persistent camera storage writes: ${cam.persistentStorageWrites || 0}`,
    ];
    if (lastSelfTest) {
      lines.push(`Self-test: ${lastSelfTest.error || "ok"} bytes=${lastSelfTest.bytes} stt=${JSON.stringify(lastSelfTest.stt?.body?.text || lastSelfTest.stt)}`);
    }
    if (lastSttProbe) {
      lines.push(`Local STT probe ok=${lastSttProbe.ok} corr=${lastSttProbe.corr_id} err=${lastSttProbe.error || "—"}`);
      const tel = document.getElementById("diagSttTrace");
      if (tel) tel.textContent = KPCVoice.formatSttProbeReport(lastSttProbe);
    }
    if (extra && extra.droppedEcho) lines.push(`Dropped (echo): ${extra.droppedEcho}`);
    if (extra && extra.blocked) lines.push("Wake gate blocked non-wake utterance");
    if (lastRecDiag) lines.push(`Engine diag: ${JSON.stringify(lastRecDiag).slice(0, 200)}`);
    els.micDiag.querySelector(".diag-body").textContent = lines.join("\n");
    const lat = els.micDiag.querySelector(".diag-latency");
    if (lat) {
      const snap = lastLatencySnap || pipe.snapshot();
      if (snap && snap.bottlenecks && snap.bottlenecks.length) {
        lat.textContent =
          "Latency marks (ms from turn start):\n" +
          JSON.stringify(snap.marks, null, 0) +
          "\nBottlenecks:\n" +
          snap.bottlenecks.map((b) => `  ${b.label}: ${b.ms}ms`).join("\n") +
          (snap.total_after_final_ms != null
            ? `\nTOTAL after final → first audio: ${snap.total_after_final_ms}ms`
            : "");
      } else {
        lat.textContent = "Latency: speak once to capture a full pipeline sample.";
      }
    }
  }

  function setDiagOpen(open) {
    diagOpen = !!open;
    document.body.dataset.diag = open ? "1" : "0";
    if (!els.micDiag) return;
    if (open) {
      els.micDiag.hidden = false;
      bumpUI();
      document.body.dataset.ui = "active";
      updateDiag({ refreshStt: true });
      const wave = document.getElementById("micWave");
      if (wave) {
        wave.width = Math.min(640, Math.floor(wave.clientWidth * (window.devicePixelRatio || 1)) || 640);
      }
      if (!levelMonitor) {
        levelMonitor = new KPCVoice.MicLevelMonitor({
          onLevel: (lv) => {
            micLevel = lv;
            const bar = els.micDiag.querySelector(".diag-level > span");
            if (bar) bar.style.width = `${Math.round(lv * 100)}%`;
            // Eyes react to diag meter only while overlay open (not during PTT)
            if (diagOpen && !classic.running && !speech.isSpeaking) {
              face.setAudioLevel(lv);
            }
          },
          onFrame: (data, lv) => {
            const wave = document.getElementById("micWave");
            if (wave && diagOpen) KPCVoice.drawWaveform(wave, data, lv);
          },
          onError: (e) => {
            classic.lastError = e;
            updateDiag();
          },
        });
        levelMonitor.start().then(() => updateDiag());
      }
    } else {
      els.micDiag.hidden = true;
      if (levelMonitor) {
        levelMonitor.stop();
        levelMonitor = null;
      }
      if (!speech.isSpeaking) face.setAudioLevel(0);
    }
  }

  setInterval(() => {
    if (diagOpen) updateDiag();
  }, 500);

  // Spontaneous personality (legacy path; LOOI Ultra uses dismissible check-ins)
  setInterval(() => {
    if (globalThis.KPC_ULTRA_CHECKINS) return;
    if (!settings.spontaneousEnabled || !online) return;
    if (inQuietHours()) return;
    if (quiet && quiet.shouldSuppressSpeech(true)) return;
    if (speech.isSpeaking) return;
    if (document.hidden) return;
    const mins = Math.max(2, settings.spontaneousMinutes || 8);
    if (Date.now() - lastSpontaneous < mins * 60 * 1000) return;
    if (Math.random() > 0.35) return;
    lastSpontaneous = Date.now();
    const lines = [
      "Just checking in. I'm still here.",
      "Hmm… quiet moment. I like these.",
      settings.wakeWord && settings.micMode === "wake"
        ? "If you want to talk, say Hey Samwise — or hold the mic."
        : "Hold the mic when you want to talk.",
      "I blinked. Did you see that?",
    ];
    const line = lines[(Math.random() * lines.length) | 0];
    face.setEmotion(Math.random() < 0.5 ? "curiosity" : "happiness");
    appendTranscript("assistant", line);
    if (settings.showSubtitles) {
      els.subtitle.textContent = line;
      els.subtitle.classList.add("visible");
      setTimeout(() => els.subtitle.classList.remove("visible"), 4000);
    }
    if (Math.random() < 0.55) speech.enqueue(line);
  }, 60000);

  // Swipe-to-chat gesture arbitration: only a deliberate swipe that starts on
  // the face itself may open/close the transcript. Touches in the footer,
  // drawers, recipes, mode panels, toasts, games or other controls never reach
  // this gesture path, so scrolling and tapping stay safe everywhere else.
  const SWIPE_BLOCK_SELECTOR = [
    "button", "a", "input", "select", "textarea", "label", "summary",
    "[role='button']", "[contenteditable='true']",
    ".chrome", "#controls", "#transcriptPanel", "#micDiag", "#autoHideDock",
    ".ultra-drawer", ".ultra-toasts", ".ultra-toast", ".ultra-hf-bar",
    ".ultra-standby", ".ultra-game-overlay", ".arcade-overlay",
    ".life-mode-panel", ".lm-panel", ".lm-launcher", ".lm-fab",
    ".lm-corner-btn", ".lm-return-chip", ".lm-toast", "#samwiseTalkReview",
    "#camera", "[data-no-swipe='1']",
  ].join(", ");
  function canStartFaceSwipe(target) {
    if (!target || !target.closest) return false;
    try {
      if (target.closest(SWIPE_BLOCK_SELECTOR)) return false;
    } catch {}
    return target === els.stage || target.id === "face" || !!target.closest("#face");
  }
  let touchStartY = 0;
  let touchStartX = 0;
  let touchActive = false;
  let touchMoved = false;
  els.stage.addEventListener(
    "touchstart",
    (e) => {
      if (!canStartFaceSwipe(e.target) || (e.touches && e.touches.length !== 1)) {
        touchActive = false;
        return;
      }
      const t = e.changedTouches[0];
      touchStartY = t.clientY;
      touchStartX = t.clientX;
      touchActive = true;
      touchMoved = false;
      bumpUI();
    },
    { passive: true }
  );
  els.stage.addEventListener(
    "touchmove",
    (e) => {
      if (!touchActive) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      if (Math.abs(t.clientY - touchStartY) > 12 || Math.abs(t.clientX - touchStartX) > 12) touchMoved = true;
    },
    { passive: true }
  );
  els.stage.addEventListener(
    "touchend",
    (e) => {
      if (!touchActive) return;
      touchActive = false;
      if (!canStartFaceSwipe(e.target)) return;
      const t = e.changedTouches[0];
      const dy = t.clientY - touchStartY;
      const dx = t.clientX - touchStartX;
      const landscape = window.matchMedia("(orientation: landscape)").matches;
      if (landscape && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
        setTranscriptOpen(dx < 0);
      } else if (!landscape && Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx)) {
        setTranscriptOpen(dy < 0);
      }
    },
    { passive: true }
  );
  els.stage.addEventListener("touchcancel", () => { touchActive = false; }, { passive: true });

  els.transcriptToggle.addEventListener("click", () => {
    setTranscriptOpen(document.body.dataset.transcript !== "1");
    bumpUI();
  });
  els.panelHandle = document.getElementById("panelHandle");
  els.panelHandle?.addEventListener("click", () => setTranscriptOpen(false));

  // Critical: bind PTT with multiple gesture events for iOS Safari
  els.ptt.addEventListener("pointerdown", startPTT);
  els.ptt.addEventListener("touchstart", startPTT, { passive: false });
  els.ptt.addEventListener("pointerup", endPTT);
  els.ptt.addEventListener("pointercancel", endPTT);
  els.ptt.addEventListener("touchend", endPTT);
  els.ptt.addEventListener("click", startPTT);
  // Immediate camera off control (chrome)
  if (!document.getElementById("camToggle")) {
    const btn = document.createElement("button");
    btn.id = "camToggle";
    btn.type = "button";
    btn.className = "edge-btn edge-btn-cam chrome";
    btn.title = "Camera on/off (local only — never records by default)";
    btn.textContent = "Cam";
    btn.dataset.on = settings.cameraEnabled ? "1" : "0";
    btn.addEventListener("click", () => setCameraEnabled(els.camInd.dataset.on !== "1"));
    (els.micDiagToggle && els.micDiagToggle.parentNode || document.getElementById("stage")).insertBefore(
      btn,
      els.micDiagToggle || null
    );
    els.camToggle = btn;
  } else {
    els.camToggle = document.getElementById("camToggle");
    els.camToggle.addEventListener("click", () =>
      setCameraEnabled(!(presence.enabled && !presence.paused))
    );
  }

  els.sendBtn.addEventListener("click", () => sendMessage(els.textInput.value));
  els.textInput.addEventListener("keydown", (e) => {
    bumpUI();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(els.textInput.value);
    }
  });
  els.interruptBtn.addEventListener("click", interrupt);
  els.settingsBtn.addEventListener("click", () => {
    location.href = "/settings";
  });
  const setupBtnEl = document.getElementById("setupBtn");
  if (setupBtnEl) setupBtnEl.addEventListener("click", openSetup);
  const setupBannerEl = document.getElementById("setupBanner");
  if (setupBannerEl) setupBannerEl.addEventListener("click", openSetup);
  loadSetupBanner();
  els.modeSelect.addEventListener("change", () => applyMode(els.modeSelect.value));
  els.listenBtn.addEventListener("click", () => {
    setContinuousListen(els.listenBtn.dataset.on !== "1");
    bumpUI();
  });
  els.micDiagToggle?.addEventListener("click", () => {
    setDiagOpen(!!els.micDiag?.hidden);
    bumpUI();
  });
  els.micDiag?.querySelector("[data-action=reset-mic]")?.addEventListener("click", () => {
    freeMicForCapture();
    classic.reset();
    localStt.reset();
    if (settings.continuousListen) setContinuousListen(true);
    updateDiag();
  });
  els.micDiag?.querySelector("[data-action=self-test]")?.addEventListener("click", () => {
    runMicSelfTest();
  });
  els.micDiag?.querySelector("[data-action=local-stt-test]")?.addEventListener("click", () => {
    runLocalSttProbe();
  });
  els.micDiag?.querySelector("[data-action=cam-off]")?.addEventListener("click", () => {
    setCameraEnabled(false);
  });
  els.micDiag?.querySelector("[data-action=close-diag]")?.addEventListener("click", () => {
    setDiagOpen(false);
  });
  els.micDiag?.querySelector("[data-action=prewarm]")?.addEventListener("click", () => {
    doPrewarm();
  });

  els.stage.addEventListener("pointerdown", (e) => {
    if (!e.target || !e.target.closest) return;
    if (!canStartFaceSwipe(e.target)) return;
    const rect = els.stage.getBoundingClientRect();
    face.poke((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
    bumpUI();
  });

  // Keep floating controls (Modes FAB, subtitle, hands-free bar) clear of the
  // real footer height across orientation, font scaling and responsive wraps.
  let chromeLayoutRaf = 0;
  function syncChromeLayout() {
    chromeLayoutRaf = 0;
    const controls = document.getElementById("controls");
    if (!controls) return;
    const rect = controls.getBoundingClientRect();
    const space = Math.max(0, Math.ceil(window.innerHeight - rect.top + 8));
    document.documentElement.style.setProperty("--controls-space", space + "px");
  }
  function queueChromeLayout() {
    if (chromeLayoutRaf) return;
    const raf = window.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    chromeLayoutRaf = raf(syncChromeLayout) || 1;
  }
  window.addEventListener("resize", queueChromeLayout, { passive: true });
  window.addEventListener("orientationchange", queueChromeLayout, { passive: true });
  try {
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener("resize", queueChromeLayout, { passive: true });
    }
  } catch {}
  try {
    const controlsEl = document.getElementById("controls");
    if (controlsEl && window.ResizeObserver) {
      new ResizeObserver(queueChromeLayout).observe(controlsEl);
    }
  } catch {}
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(queueChromeLayout).catch(() => {});
  }
  syncChromeLayout();
  setTimeout(syncChromeLayout, 250);
  setTimeout(syncChromeLayout, 1200);
  ["pointermove", "keydown"].forEach((ev) =>
    window.addEventListener(ev, bumpUI, { passive: true })
  );

  document.body.dataset.subs = settings.showSubtitles ? "1" : "0";
  setTranscriptOpen(!!settings.showTranscriptDefault);

  // Capability guard: older browsers may expose the property without a usable
  // serviceWorker/caches implementation.
  if (navigator.serviceWorker && typeof navigator.serviceWorker.register === "function") {
    navigator.serviceWorker.register("/sw.js?v=2.3.0-rc4").then((reg) => {
      reg.update();
    }).catch(() => {});
    if (window.caches && typeof caches.keys === "function" && !sessionStorage.getItem("kpc.sw.cleared.118")) {
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("kpc-shell")).map((k) => caches.delete(k)))
      ).catch(() => {});
      sessionStorage.setItem("kpc.sw.cleared.118", "1");
    }
  }

  ["pointerdown", "keydown", "touchstart"].forEach((ev) =>
    window.addEventListener(
      ev,
      () => {
        if (soundLibrary) soundLibrary.unlock();
      },
      { capture: true, passive: true }
    )
  );

  applyMode(settings.mode);
  syncNet();
  refreshToolsConfig();
  updateBattery();
  requestWakeLock();
  registerDevice();
  bumpUI();
  setTimeout(() => {
    if (!diagOpen) document.body.dataset.ui = "calm";
  }, 5000);

  (async () => {
    // v1.1.7: never auto-start camera on load (opt-in via Cam button only)
    if (presence.hasLiveVideo && presence.hasLiveVideo()) presence.stop();
    else presence.stop();
    els.camInd.dataset.on = "0";
    if (els.camToggle) els.camToggle.dataset.on = "0";
    // Keep saved preference false after migration; do not reopen from stale true
    if (settings.cameraEnabled) {
      settings.cameraEnabled = false;
      saveSettings(settings);
    }
    if (settings.continuousListen) setContinuousListen(true);
    if (startAdvancedSessionGreeting()) {
      // Advanced Companion uses its signature greeting once per session.
    } else {
      const greetedKey = "kpc.greeted." + new Date().toDateString();
      if (!sessionStorage.getItem(greetedKey) && !inQuietHours()) {
        sessionStorage.setItem(greetedKey, "1");
        const line = "Hey — Pocket is here. Hold mic to talk, or open Mic diag if needed.";
        appendTranscript("assistant", line);
        face.setEmotion("curiosity");
      }
      startStartupChirp();
    }
    updateDiag();
  })();

  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      requestWakeLock();
      refreshModelStatus();
      if (hiddenAt && Date.now() - hiddenAt > 120000) {
        playSoundEvent("wake", { event: "return_from_hidden" });
      }
      hiddenAt = 0;
      const hfVisible = !!(window.KPCUltra && window.KPCUltra.isHandsFree && window.KPCUltra.isHandsFree());
      if (settings.continuousListen && !hfVisible) {
        const eng = resolveRecognitionProvider();
        if (eng === "kayock_local") localStt.setContinuous(true);
        else classic.setContinuous(true);
      }
      // Only resume camera if user explicitly left it on
      if (settings.cameraEnabled) {
        presence.resume().then((ok) => {
          if (!ok || !(presence.hasLiveVideo && presence.hasLiveVideo())) return;
          els.camInd.dataset.on = "1";
          if (gestureController) {
            gestureController.setVideo(els.video);
            gestureController.resume();
          }
        }).catch(() => {});
      }
    } else {
      hiddenAt = Date.now();
      classic.stopSession();
      localStt.stopSession();
      els.micInd.dataset.on = "0";
      if (gestureController && gestureController.stats().wantActive) {
        gestureController.pause("tab_hidden");
      }
      // Full hardware release (track.stop) — clears iOS camera indicator
      if (presence.enabled || (presence.hasLiveVideo && presence.hasLiveVideo())) {
        presence.pause("tab_hidden");
        els.camInd.dataset.on = "0";
      }
    }
  });

  function newConversation() {
    conversationId = uuid();
    try {
      localStorage.setItem("kpc.conversationId", conversationId);
    } catch {}
    try {
      localStorage.removeItem("kpc.conversation");
    } catch {}
    els.transcript.textContent = "";
    setStatus("New conversation started");
    return conversationId;
  }

  function setConversationId(id) {
    if (!id) return conversationId;
    conversationId = id;
    try {
      localStorage.setItem("kpc.conversationId", id);
    } catch {}
    return conversationId;
  }

  globalThis.KPC_ULTRA_CHECKINS = true;
  window.KPC = {
    settings,
    saveSettings,
    face,
    expressions,
    emotion: emotionEngine,
    gestures: gestureController,
    setExpressionContext,
    speech,
    classic,
    wakeGate,
    presence,
    setContinuousListen,
    startPTT,
    startSamwiseTalk,
    stopSamwiseTalk,
    cancelSamwiseTalk,
    sendMessage,
    runVoiceControl,
    version: "2.3.0-rc4",
    pipe,
    doPrewarm,
    runMicSelfTest,
    runLocalSttProbe,
    setCameraEnabled,
    triggerFaceProp,
    faceProp: triggerFaceProp,
    cancelFaceProp: () => {
      try { if (propDirector && typeof propDirector.cancel === "function") propDirector.cancel(); } catch {}
    },
    facePropActive: () => (propDirector && typeof propDirector.active === "function" ? propDirector.active() : null),
    facePropDirector: propDirector,
    freeCameraForMic,
    localStt,
    gestureLandmarkStore: () => gestureLandmarkStore,
    getVideo: () => els.video,
    setExperimentalWake: async (on) => {
      if (!window.KPCVoiceEnhance || !window.KPCVoiceEnhance.WakeWordScout) return { ok: false, detail: "not available" };
      if (experimentalWake) { try { experimentalWake.stop(); } catch {} experimentalWake = null; }
      if (!on) return { ok: true, enabled: false };
      const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Ctor) return { ok: false, detail: "SpeechRecognition unavailable in this browser" };
      experimentalWake = new window.KPCVoiceEnhance.WakeWordScout({
        optIn: true,
        SpeechRecognitionCtor: Ctor,
        language: "en-US",
        canStart: () => !classic.continuousListen && !(localStt && localStt.continuousListen) && !(window.KPCUltra && window.KPCUltra.isHandsFree && window.KPCUltra.isHandsFree()),
        onWake: (remainder) => { if (remainder) sendMessage(remainder); else setStatus("Experimental wake word heard — say your question"); },
        onStatus: (s, d) => setStatus(s === "wake_scout_listening" ? "Experimental wake listening" : s === "wake_unsupported" ? "Wake-word scout unsupported here" : ""),
        onBlocked: () => {},
        onError: (e) => setStatus("Wake scout: " + e),
      });
      const ok = experimentalWake.setEnabled(true);
      return { ok: !!ok, enabled: !!ok, experimental: true, detail: ok ? "Experimental wake listening started" : "Another capture owner is active or recognition is unsupported" };
    },
    interrupt,
    api,
    headers,
    setStatus,
    appendTranscript,
    advancedGreeting: {
      text: ADVANCED_GREETING,
      isActive: isAdvancedCompanion,
      start: startAdvancedSessionGreeting,
      speak: speakAdvancedGreeting,
      giggle: playDelightedGiggle,
    },
    soundLibrary,
    sound: {
      play: (id, o) => (soundLibrary ? soundLibrary.play(id, o) : Promise.resolve({ ok: false, played: false, reason: "unavailable" })),
      playForEvent: playSoundEvent,
      playForEmotion: playSoundForEmotion,
      palette: () => (soundLibrary ? soundLibrary.getState().palette : "expressive_robot"),
      stopAll: () => {
        if (soundLibrary) soundLibrary.stopAll();
      },
      getState: () => (soundLibrary ? soundLibrary.getState() : null),
      resolveGiggleVariant: (v) =>
        window.KPCSoundLibrary ? window.KPCSoundLibrary.resolveGiggleVariant(v) : null,
    },
    updateDiag,
    getConversationId: () => conversationId,
    setConversationId,
    newConversation,
    get lastSource() {
      return lastChatSource;
    },
    refreshModelStatus,
    getModelIndicator() {
      return { ...modelRoute, status: modelStatus };
    },
    get pttTraceLog() {
      return globalThis.KPC_PTT_TRACE_LOG || [];
    },
  };

  // v2.3.0-rc4: Quiet Desk / Meeting mode + Echo Show / Silk auto-hide controls.
  if (window.KPCQuiet) {
    try {
      quiet = window.KPCQuiet.create({ getKPC: () => window.KPC });
      window.KPC.quiet = quiet;
      window.KPC.getQuietState = () => quiet.getState();
      window.KPC.setQuietMode = (on, o) => quiet.setQuiet(on, o);
      window.KPC.setMeetingMode = (on) => quiet.setMeeting(on);
      window.KPC.setManualCall = (on) => quiet.setManualCall(on);
      window.KPC.setQuietVolume = (v) => quiet.setVolume(v);
      window.KPC.setCallHintEnabled = (on) => quiet.setCallHintEnabled(on);
      const qb = document.getElementById("quietBtn");
      if (qb) {
        qb.addEventListener("click", () => {
          quiet.setQuiet(!quiet.getState().active);
          bumpUI();
        });
      }
      quiet.onChange((st) => {
        const status = document.getElementById("quietStatus");
        if (status) {
          status.textContent = !st.active ? "Normal audio" : st.inCall ? "Quiet · call active (visual only)" : "Quiet on — no unsolicited speech";
        }
      });
    } catch (e) {
      console.warn("Quiet mode failed to start", e);
    }
  }
  if (window.KPCSilk) {
    try {
      silk = window.KPCSilk.create({ window, onHide: () => {}, onShow: () => { try { if (typeof updateNetIndicator === "function") updateNetIndicator(); } catch {} } });
      window.KPC.silk = silk;
      silk.start();
      window.addEventListener("kpc-silk-wake", () => {
        // Sleep/wake and reconnect: refresh status, network, and camera only if allowed.
        try { refreshModelStatus(); } catch {}
        try { refreshToolsConfig(); } catch {}
        try { if (settings.cameraEnabled && typeof restoreCameraAfterMic === "function") restoreCameraAfterMic(); } catch {}
      });
      window.addEventListener("kpc-reconnect", () => {
        try { refreshToolsConfig(); } catch {}
        try { refreshModelStatus(); } catch {}
      });
    } catch (e) {
      console.warn("Silk support failed to start", e);
    }
  }

  // v2.3.0-rc4: opt-in Smart Awareness runtime (idle until the user enables it).
  if (window.KPCAwareness) {
    try {
      awarenessRuntime = window.KPCAwareness.create({ getKPC: () => window.KPC });
      window.KPC.awareness = awarenessRuntime;
    } catch (e) {
      console.warn("Smart Awareness failed to start", e);
    }
  }

  // Background prewarm after first paint (does not touch SpeechRecognition)
  refreshModelStatus();
  setTimeout(() => {
    if (document.body.dataset.arcade === "1") return;
    doPrewarm().catch(() => {});
  }, 2500);
  setInterval(() => {
    if (document.visibilityState === "visible" && llmState !== "requesting" && llmState !== "streaming") {
      refreshModelStatus();
    }
  }, 20000);
  // 2.1 microphone device recovery: watch devicechange without holding a mic
  // stream. Active capture sessions (hands-free) listen and reopen on the
  // current/default device; idle screens keep the mic fully released.
  try {
    if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === "function") {
      let pendingMicChange = null;
      const onMicDevices = () => {
        clearTimeout(pendingMicChange);
        pendingMicChange = setTimeout(async () => {
          const active = (classic && classic.continuousListen) || (localStt && localStt.continuousListen) || (window.KPCUltra && window.KPCUltra.isHandsFree && window.KPCUltra.isHandsFree());
          if (!active) return;
          setStatus("Microphone changed — recovering…");
          let saved = null;
          try { saved = localStorage.getItem("kpc.voice.micDevice") || null; } catch {}
          try {
            if (saved && navigator.mediaDevices.enumerateDevices) {
              const devs = await navigator.mediaDevices.enumerateDevices();
              if (!devs.some((d) => d.kind === "audioinput" && d.deviceId === saved)) {
                try { localStorage.removeItem("kpc.voice.micDevice"); } catch {}
                setStatus("Saved microphone missing — switching to default microphone");
              }
            }
          } catch {}
          try { window.dispatchEvent(new CustomEvent("kpc-mic-device-changed", { detail: { deviceId: saved } })); } catch {}
        }, 350);
      };
      navigator.mediaDevices.addEventListener("devicechange", onMicDevices);
    }
  } catch {}
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && experimentalWake) { try { experimentalWake.stop(); } catch {} experimentalWake = null; }
  });
  window.addEventListener("online", () => refreshModelStatus());
  window.addEventListener("offline", () => setModelRoute({ selected: selectedModel(), state: "offline" }));
  window.addEventListener("pageshow", () => {
    syncSelectedModelFromStorage();
    refreshModelStatus();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) {
      syncSelectedModelFromStorage();
      refreshModelStatus();
    }
  });
})();
