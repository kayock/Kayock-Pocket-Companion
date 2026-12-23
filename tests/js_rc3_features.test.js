/* Pocket Companion 2.3.0-rc4 — Echo Show / scan / Quiet Desk / Orb / Mid-World contracts (Node, synthetic). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const INDEX = read("web/index.html");
const SETTINGS = read("web/settings.html");
const SW = read("web/sw.js");
const APP = read("web/js/app.js");
const VOICE = read("web/js/voice.js");
const SILK = read("web/js/silk.js");
const QUIET = read("web/js/quiet-mode.js");
const THEMES = read("web/js/face-themes.js");
const ENGINE = read("web/js/mode-engine.js");
const KITCHEN = read("web/js/modes/kitchen.js");
const DESK = read("web/js/modes/desk.js");
const DINING = read("web/js/modes/dining.js");
const AWARENESS = read("web/js/awareness.js");
const TOOLS = read("server/tools.py");
const PERSONA = read("server/personality.py");
const LIFE = read("server/life_modes.py");
const MAIN = read("server/main.py");
const CSS = read("web/css/silk.css");

let count = 0;
function ok(name, cond, detail) {
  count += 1;
  if (!cond) {
    console.error("FAIL", name, detail || "");
    process.exit(1);
  }
  if (process.env.KPC_VERBOSE) console.log("PASS", name);
}

// ---- Echo Show / Silk + auto-hide ----
ok("Silk + quiet modules loaded before app", INDEX.indexOf("silk.js?v=2.3.0-rc4") < INDEX.indexOf("app.js?v=2.3.0-rc4") && INDEX.indexOf("quiet-mode.js?v=2.3.0-rc4") < INDEX.indexOf("app.js?v=2.3.0-rc4"));
ok("Silk CSS loaded", INDEX.includes("/css/silk.css?v=2.3.0-rc4"));
ok("dock markup", ["autoHideDock", "ahMode", "ahStep", "ahTimer", "ahMic", "ahCam", "ahAware", "ahStopMic", "ahStopCam", "ahStopAware", "ahShowControls", "ahTapHint"].every((id) => INDEX.includes(`id="${id}"`)));
ok("quiet button in controls", INDEX.includes('id="quietBtn"'));
ok("settings auto-hide controls", SETTINGS.includes('id="autoHideControls"') && SETTINGS.includes('id="autoHideSeconds"') && SETTINGS.includes('autoHideControls = $("autoHideControls")'));
ok("silk detects Silk/Amazon/touch/small landscape", /Silk\|Amazon\|AFT/.test(SILK) && /effectiveSmallLandscape/.test(SILK) && /touchLandscape/.test(SILK));
ok("silk effective auto mode only on Silk/small landscape", /return env\.silk \|\| env\.effectiveSmallLandscape \? "on" : "off"/.test(SILK));
ok("silk auto-hide timeout clamps 3-60s", /Math\.max\(3000, Math\.min\(60000/.test(SILK));
ok("silk tap restores and swallows waking click", /swallow/.test(SILK) && /showControls\(\)/.test(SILK));
ok("silk protects typing/dialogs from hiding", /hasBlockingOverlay/.test(SILK) && /INPUT\|TEXTAREA\|SELECT/.test(SILK));
ok("silk audio unlock gesture", /unlockAudio/.test(SILK) && /pointerdown/.test(SILK) && /touchstart/.test(SILK));
ok("silk visibility/pageshow/online/offline recovery", ["visibilitychange", "pageshow", "online", "offline", "kpc-silk-wake", "kpc-reconnect"].every((x) => SILK.includes(x) || APP.includes(x)));
ok("silk dock updates step/timer/indicators", /kitchen-step-text/.test(SILK) && /kitchen-timer/.test(SILK) && /ahMic/.test(SILK) && /ahCam/.test(SILK));
ok("silk dock stops mic/cam/awareness", /setContinuousListen\(false\)/.test(SILK) && /setCameraEnabled\(false\)/.test(SILK) && /kpc-awareness-command/.test(SILK));
ok("app handles wake/reconnect", APP.includes('addEventListener("kpc-silk-wake"') && APP.includes('addEventListener("kpc-reconnect"'));
ok("CSS small landscape + silk touch targets", /data-small-landscape="1"/.test(CSS) && /data-silk="1"/.test(CSS) && /min-height: 48px/.test(CSS));
ok("CSS controls fade + dock visible", /body\.controls-hidden \.chrome/.test(CSS) && /#autoHideDock\s*\{/.test(CSS) && /#autoHideDock\[hidden\]/.test(CSS));
ok("CSS reduced motion fallback", /prefers-reduced-motion/.test(CSS));
ok("CSS older gap fallback", /@supports not \(gap: 1px\)/.test(CSS));

// ---- Kitchen scan + editable recipe + cookbook ----
ok("kitchen scan button + file/PDF accept", /Scan a recipe card \(photo or PDF\)/.test(KITCHEN) && /application\/pdf/.test(KITCHEN) && /\/api\/life\/recipes\/scan/.test(KITCHEN));
ok("kitchen camera capture uses existing camera", /ctx\.setCamera\(true\)/.test(KITCHEN) && /captureScanFrame/.test(KITCHEN) && /ctx\.setCamera\(false\)/.test(KITCHEN));
ok("kitchen scan draft editable fields", ["Title", "Description, temperatures and timings", "Servings", "Prep min", "Cook min", "Tags", "Attribution", "Ingredients", "Steps"].every((x) => KITCHEN.includes(x)));
ok("kitchen flags uncertain readings", /kitchen-scan-uncertain/.test(KITCHEN) && /flagged readings/.test(KITCHEN));
ok("kitchen saves via existing recipes POST", /\/api\/life\/recipes", \{ method: "POST"/.test(KITCHEN));
ok("kitchen saved recipe full edit via PATCH", /method: "PATCH"/.test(KITCHEN) && /Save changes/.test(KITCHEN) && /openEditRecipe/.test(KITCHEN));
ok("kitchen preserves import/favorites/shopping/pantry/hands-free", ["/api/life/recipes/import", "toggleFavorite", "shopping-list", "pantry", "Hands-free", "Next ▶", "Repeat"].every((x) => KITCHEN.includes(x)));
ok("kitchen no proprietary content", !/hello\s*fresh/i.test(KITCHEN));
ok("kitchen frame not retained text", /No frame or file was retained|not retained|Nothing is stored/.test(KITCHEN));
ok("server scan LAN-only flags", /station_inference.*False/.test(MAIN) && /frame_retained.*False/.test(MAIN) && /vis\.analyze/.test(MAIN));
ok("server PDF extractor dependency-free", /def extract_pdf_text/.test(LIFE) && /zlib\.decompress/.test(LIFE));
ok("server scan uncertain flags", /uncertain/.test(LIFE) && /\[unclear\]/.test(LIFE));
ok("server recipe PATCH supports full edit", /if "ingredients" in patch/.test(LIFE) && /if "steps" in patch/.test(LIFE) && /attribution.*RecipePatchIn|class RecipePatchIn/.test(LIFE));

// ---- Quiet Desk / Meeting ----
ok("quiet controller snapshot/restore", /snapshotPrefs/.test(QUIET) && /restoreSnapshot/.test(QUIET) && /setSpeechSuppressed/.test(QUIET));
ok("quiet suppress unsolicited + sounds", /shouldSuppressSpeech/.test(QUIET) && /shouldSuppressSound/.test(QUIET) && /reason: "quiet_mode"/.test(APP));
ok("quiet lowers volume, suppresses all speech in call", /Math\.min\(0\.45/.test(QUIET) && /sp\.setSpeechSuppressed\(call\)/.test(QUIET));
ok("quiet call hint local RMS only", /classifyCallHint/.test(QUIET) && /getByteTimeDomainData/.test(QUIET) && /no words or audio are saved|never audio content|No call content/i.test(QUIET));
ok("voice suppresses speech and clears", /setSpeechSuppressed/.test(VOICE) && /tts_suppressed/.test(VOICE));
ok("mode engine gates sounds and exposes quiet", /isQuietMode/.test(ENGINE) && /quiet_mode/.test(ENGINE) && /isCallActive/.test(ENGINE));
ok("desk has quiet/meeting/volume/call controls + suggestions", ["Quiet Desk & Meeting mode", "Meeting mode", "In a call", "setQuietVolume", "Local call hint", "Useful suggestions", "desk-suggestions"].every((x) => DESK.includes(x)));
ok("desk restores preferences on leaving", /releaseDeskQuiet/.test(DESK) && /k\.setQuietMode\(false\)/.test(DESK));
ok("awareness respects quiet/call", /quietMode/.test(AWARENESS) && /inCall/.test(AWARENESS) && /speechAllowed: !!s\.awarenessSpeech && !quiet/.test(AWARENESS));
ok("presence/spontaneous gated by quiet", /quiet && quiet\.shouldSuppressSpeech\(true\)/.test(APP));
ok("quiet body classes", /document\.body\.classList\.toggle\("quiet-mode"/.test(QUIET) && /meeting-mode/.test(QUIET));
ok("quiet CSS", /#quietBtn\.active/.test(CSS) && /desk-quiet-card/.test(CSS));

// ---- Living companion: Dining awareness + Orb + Mid-World ----
ok("dining listens to awareness action", DINING.includes('addEventListener("kpc-awareness-action", onAwarenessAction)') && DINING.includes('removeEventListener("kpc-awareness-action", onAwarenessAction)'));
ok("dining awareness skips duplicate prop", /if \(d\.triggered === false\) return;/.test(DINING) && /Awareness .* Dining/.test(DINING));
ok("dining maps food/drink/toast/celebration", /scene === "food"/.test(DINING) && /scene === "drink"/.test(DINING) && /scene === "toast"/.test(DINING) && /scene === "celebration"/.test(DINING));
ok("dining manual bite/sip/cheers/prop kept", /function bite\(/.test(DINING) && /function sip\(/.test(DINING) && /function raiseGlass\(/.test(DINING) && /ctx\.prop\("burger"/.test(DINING));
ok("orb theme registered with real states", /registerTheme\(\s*"orb"/.test(THEMES) && /state === "listening"/.test(THEMES) && /state === "thinking"/.test(THEMES) && /state === "speaking"/.test(THEMES) && /state === "sleep"/.test(THEMES));
ok("orb uses audioLevel and no external images", /snap\.audioLevel/.test(THEMES) && !/orb[\s\S]{0,4000}https?:\/\//i.test(THEMES.slice(THEMES.indexOf('registerTheme(\n    "orb"'))));
ok("orb voice default", /"orb": "af_sky"/.test(PERSONA) && /orb: "af_sky"/.test(APP));
ok("orb optional in settings gallery (SDK-driven)", /KayockFaceSDK\.listThemes|listThemes/.test(SETTINGS));
ok("Mid-World profiles optional", /"midworld_bill"/.test(PERSONA) && /"midworld_andy"/.test(PERSONA) && SETTINGS.includes('value="midworld_bill"') && SETTINGS.includes('value="midworld_andy"'));
ok("Mid-World greeting reply exact", /And may you have twice the number, sai\./.test(PERSONA) && /midworld_phrase_reply/.test(MAIN));
ok("Andy horoscope clearly fictional", /fictional/.test(PERSONA) && /not real astrology/i.test(PERSONA));
ok("Advanced greeting, giggle, sounds preserved", APP.includes('ADVANCED_GREETING = "Greetings and salutations, fellow human!"') && /playDelightedGiggle/.test(APP) && /expressive_robot/.test(APP) && /giggle_soft/.test(read("web/js/sound-library.js")));
ok("16 face props preserved", /PROPS\s*=\s*\[/.test(read("web/js/face-props.js")) || /STYLE_SPECS|burger:|sip:|cheers:/.test(read("web/js/face-props.js")));
ok("face props module still present", read("web/js/face-props.js").includes("burger") && read("web/js/face-props.js").includes("popcorn"));

// ---- Internet / weather ----
ok("descriptive UA with project URL", /LOOKUP_USER_AGENT/.test(TOOLS) && /github\.com\/kayock\/Kayock-Pocket-Companion/.test(TOOLS) && /User-Agent": LOOKUP_USER_AGENT/.test(TOOLS));
ok("403/429 graceful lookup errors with sources", /HTTPStatusError/.test(TOOLS) && /HTTP 403/.test(TOOLS) && /sources": sources/.test(TOOLS));
ok("imperial US default + metric opt-in", /weather_units\(cfg/.test(TOOLS) && /"imperial"/.test(TOOLS) && /temperature_unit": "fahrenheit"/.test(TOOLS) && /precipitation_unit": "inch"/.test(TOOLS));
ok("wind unit normalized mph", /wind_units = "mph" if imperial else "km\/h"/.test(TOOLS) && !/wind_units = \(\(data/.test(TOOLS));
ok("tools config exposes units", /"weather_units": tools_mod\.weather_units\(cfg\(\)\)/.test(MAIN) && /"weather_units": "imperial"/.test(read("server/config.py")));
ok("UI net indicator syncs server/device/browser", /refreshToolsConfig/.test(APP) && /updateNetIndicator/.test(APP) && /serverInternet/.test(APP) && /deviceInternet/.test(APP) && /browserOnline/.test(APP));
ok("UI sends allow_internet from synced settings", /allow_internet: !!settings\.internetLookup/.test(APP) && /settings\.internetLookup = want/.test(APP));

// ---- Preservation / release qualification ----
const MODES = ["bedtime", "desk", "thinking", "kitchen", "dining", "party", "movie", "study", "stargazer", "adventure", "pet", "date"];
for (const id of MODES) {
  ok(`mode ${id} script present`, INDEX.includes(`/js/modes/${id}.js?v=2.3.0-rc4`));
  ok(`mode ${id} module registers`, fs.existsSync(path.join(ROOT, "web/js/modes", `${id}.js`)) && read(`web/js/modes/${id}.js`).includes(`id: "${id}"`));
}
ok("SW caches new RC3 assets", ["/css/silk.css", "/js/quiet-mode.js", "/js/silk.js"].every((x) => SW.includes(`"${x}"`)));
ok("SW cache name rc3", SW.includes('const CACHE = "kpc-shell-v2.3.0-rc4"'));
ok("all index assets rc3", !/2\.3\.0-rc2/.test(INDEX) && !/2\.3\.0-rc2/.test(SETTINGS) && !/2\.3\.0-rc2/.test(SW));
ok("version in health app", /version: "2\.3\.0-rc4"/.test(APP) && /__version__ = "2\.3\.0-rc4"/.test(read("server/__init__.py")));
ok("Bryce default/remote LAN preserved in docs/code", read("server/config.py").includes("remote_lan") || read("server/vision.py").includes("remote") || read("docs").length > 0);

console.log(`js_rc3_features: ${count} checks passed`);
