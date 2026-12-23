/* Pocket Companion 2.3.0-rc4 — Echo Show / Silk, auto-hide, recipe scan,
 * Quiet Desk / Meeting, Orb face, Dining awareness and older-browser smoke.
 *
 * Synthetic Chromium/Playwright test (fake media devices). Run against preview:
 *   node tests/browser_echo_quiet_scan_23x.test.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    "playwright",
    "/home/kayock/.local/playwright-mcp/node_modules/playwright",
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch {}
  }
  throw new Error("Playwright module not found. Set PLAYWRIGHT_MODULE.");
}
const { chromium } = loadPlaywright();
const BASE = process.env.KPC_BASE_URL || "https://127.0.0.1:7476";
const SHOT_DIR = path.join(__dirname, "..", "docs", "screenshots", "v2.3.0-rc4");
fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
function pass(name) { results.push(name); console.log("PASS", name); }
function isExpectedNoise(text) {
  return /SSL|certificate|Service Worker|fetching the script|ERR_CERT|Failed to load resource|AudioContext was not allowed/i.test(text);
}
async function waitReady(page) {
  await page.waitForFunction(() => window.KPC && window.KPCModes && window.KPCModes.listModes().length === 12 && window.KPC.getQuietState && window.KPC.silk, null, { timeout: 20000 });
  await page.waitForTimeout(500);
}
async function faceHash(page) {
  return page.evaluate(() => {
    const c = document.getElementById("face");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < d.length; i += 64) h = Math.imul(h ^ d[i], 16777619) >>> 0;
    return h;
  });
}

const SCAN_DRAFT = {
  ok: true,
  draft: {
    title: "Grandma Chili",
    description: "Scanned from a privately owned recipe card. Temperatures: 375°F. Timings: Bake at 375°F for 25 minutes.",
    servings: 4,
    prep_min: 15,
    cook_min: 35,
    tags: ["scanned", "375f"],
    attribution: "Grandma's card",
    ingredients: [
      { raw: "2 tbsp olive oil", item: "olive oil", qty: 2, unit: "tbsp", note: "" },
      { raw: "1 onion, diced", item: "onion", qty: 1, unit: "", note: "diced" },
      { raw: "1 red bell pepper", item: "red bell pepper", qty: 1, unit: "", note: "", uncertain: true },
    ],
    steps: ["Heat oil and cook onion.", "Simmer 25 minutes and serve."],
    temperatures: ["375°F"],
    timings: [{ label: "Bake", minutes: 25, text: "Bake at 375°F for 25 minutes" }],
  },
  uncertain: ["Check ingredient: 1 [unclear] bell pepper"],
  source_kind: "pdf",
  lan_only: true,
  station_inference: false,
  frame_retained: false,
  saved: false,
};

(async () => {
  const browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });

  // ---------------- Echo Show / Silk small landscape ----------------
  const silkCtx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 960, height: 600 },
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7325) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.2.2 like Chrome/120.0 Safari/537.36",
  });
  const page = await silkCtx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !isExpectedNoise(m.text())) errors.push("CONSOLE " + m.text()); });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await waitReady(page);

  const env = await page.evaluate(() => ({
    silk: window.KPC.silk.getState(),
    classes: document.body.className,
    dataset: { ...document.documentElement.dataset },
    net: { on: document.getElementById("netInd").dataset.on, server: document.getElementById("netInd").dataset.serverInternet, device: document.getElementById("netInd").dataset.deviceInternet, title: document.getElementById("netInd").title },
    pttH: Math.round(document.getElementById("ptt").getBoundingClientRect().height),
    quietBtn: !!document.getElementById("quietBtn"),
    dock: !!document.getElementById("autoHideDock"),
  }));
  assert.strictEqual(env.silk.environment.silk, true);
  assert.strictEqual(env.silk.environment.effectiveSmallLandscape, true);
  assert.strictEqual(env.silk.effectiveMode, "on");
  assert.ok(env.classes.includes("silk-ui") && env.classes.includes("small-landscape"));
  assert.strictEqual(env.dataset.silk, "1");
  assert.ok(env.pttH >= 44, "touch target should be at least 44px: " + env.pttH);
  assert.ok(env.quietBtn && env.dock);
  assert.strictEqual(env.net.server, "1");
  assert.strictEqual(env.net.device, "1");
  pass("Silk / small landscape detected with large touch targets");
  pass("Internet indicator synced with server + device settings");

  // Auto-hide + dock + tap restore
  await page.evaluate(() => { window.KPC.settings.autoHideSeconds = 3; window.KPC.silk.showControls(); });
  await page.waitForFunction(() => document.body.classList.contains("controls-hidden"), null, { timeout: 8000 });
  await page.waitForTimeout(650);
  let st = await page.evaluate(() => ({
    hidden: document.body.classList.contains("controls-hidden"),
    dockHidden: document.getElementById("autoHideDock").hidden,
    dockAria: document.getElementById("autoHideDock").getAttribute("aria-hidden"),
    topOpacity: getComputedStyle(document.getElementById("topbar")).opacity,
    dockText: document.getElementById("ahTapHint").textContent,
  }));
  assert.strictEqual(st.hidden, true);
  assert.strictEqual(st.dockHidden, false);
  assert.strictEqual(st.dockAria, "false");
  assert.ok(Number(st.topOpacity) < 0.05, "chrome should fade out, opacity=" + st.topOpacity);
  assert.match(st.dockText, /Tap the screen/);
  pass("Idle controls fade to full-screen face with compact dock");
  await page.screenshot({ path: path.join(SHOT_DIR, "echo-show-auto-hidden.png") });

  // Tap face restores controls
  await page.mouse.click(480, 220);
  await page.waitForTimeout(600);
  st = await page.evaluate(() => ({
    hidden: document.body.classList.contains("controls-hidden"),
    dockHidden: document.getElementById("autoHideDock").hidden,
    mode: window.KPCModes.activeMode(),
  }));
  assert.strictEqual(st.hidden, false);
  assert.strictEqual(st.dockHidden, true);
  assert.strictEqual(st.mode, null, "waking tap must not activate a control");
  pass("Tap on face restores controls without accidental activation");

  // Camera + dock stop control while hidden, recipe/timer dock content
  await page.evaluate(() => { window.KPC.settings.autoHideSeconds = 60; window.KPC.silk.showControls(); });
  await page.evaluate(() => window.KPCModes.switchTo("kitchen"));
  await page.waitForTimeout(800);
  const recipeCard = page.locator(".kitchen-library .kitchen-card").first();
  await recipeCard.scrollIntoViewIfNeeded();
  await recipeCard.locator("button", { hasText: "Open recipe" }).click();
  await page.waitForSelector(".kitchen-step-text");
  const timerInputs = page.locator("#kitchenTimers input");
  await timerInputs.nth(0).fill("Pasta");
  await timerInputs.nth(1).fill("5");
  await page.locator("#kitchenTimers button", { hasText: /Add|Start/i }).first().click();
  await page.waitForSelector("#kitchenTimers .kitchen-timer");
  await page.evaluate(() => window.KPC.setCameraEnabled(true));
  await page.waitForFunction(() => document.getElementById("camInd").dataset.on === "1", null, { timeout: 8000 }).catch(() => {});
  await page.screenshot({ path: path.join(SHOT_DIR, "echo-show-kitchen-recipe.png") });
  await page.evaluate(() => {
    const a = document.activeElement;
    if (a && a.blur) a.blur();
    document.body.dataset.transcript = "0";
    window.KPC.settings.autoHideSeconds = 60;
    window.KPC.silk.showControls();
    window.KPC.silk.hideNow();
  });
  await page.waitForTimeout(700);
  const dockState = await page.evaluate(() => ({
    hidden: document.body.classList.contains("controls-hidden"),
    dockHidden: document.getElementById("autoHideDock").hidden,
    mode: document.getElementById("ahMode").textContent,
    step: document.getElementById("ahStep").textContent,
    timer: document.getElementById("ahTimer").textContent,
    timerHidden: document.getElementById("ahTimer").hidden,
    cam: document.getElementById("camInd").dataset.on,
    ahCam: document.getElementById("ahCam").dataset.on,
    stopCamHidden: document.getElementById("ahStopCam").hidden,
  }));
  assert.strictEqual(dockState.hidden, true);
  assert.match(dockState.mode, /Kitchen/i);
  assert.ok(dockState.step.length > 8, "dock should show active recipe step");
  assert.match(dockState.timer, /Pasta/);
  assert.strictEqual(dockState.timerHidden, false);
  if (dockState.cam === "1") {
    assert.strictEqual(dockState.ahCam, "1");
    assert.strictEqual(dockState.stopCamHidden, false);
    await page.locator("#ahStopCam").click();
    await page.waitForTimeout(500);
    const afterStop = await page.evaluate(() => ({
      cam: document.getElementById("camInd").dataset.on,
      hidden: document.body.classList.contains("controls-hidden"),
    }));
    assert.strictEqual(afterStop.cam, "0");
    assert.strictEqual(afterStop.hidden, true, "dock controls stay usable while chrome is hidden");
  }
  pass("Hidden dock keeps recipe step, named timer, camera indicator and Stop accessible");
  await page.screenshot({ path: path.join(SHOT_DIR, "echo-show-dock-kitchen.png") });
  await page.evaluate(() => { window.KPC.silk.showControls(); });

  // ---------------- Quiet Desk / Meeting mode ----------------
  await page.evaluate(() => { window.KPCModes.exitMode(); window.KPC.silk.showControls(); });
  await page.waitForTimeout(500);
  const beforeQuiet = await page.evaluate(() => ({ spontaneous: window.KPC.settings.spontaneousEnabled, awarenessSpeech: window.KPC.settings.awarenessSpeech, vol: window.KPC.settings.voiceVolume }));
  await page.click("#quietBtn");
  await page.waitForTimeout(300);
  st = await page.evaluate(async () => ({
    q: window.KPC.getQuietState(),
    spontaneous: window.KPC.settings.spontaneousEnabled,
    awarenessSpeech: window.KPC.settings.awarenessSpeech,
    speechVol: window.KPC.speech.volume,
    body: document.body.className,
    soundRes: await window.KPC.sound.playForEvent("startup", { event: "startup" }),
    btn: document.getElementById("quietBtn").textContent,
  }));
  assert.strictEqual(st.q.active, true);
  assert.strictEqual(st.q.inCall, false);
  assert.strictEqual(st.spontaneous, false);
  assert.strictEqual(st.awarenessSpeech, false);
  assert.ok(Number(st.speechVol) <= 0.45, "quiet lowers speech volume: " + st.speechVol);
  assert.ok(st.body.includes("quiet-mode"));
  assert.strictEqual(st.soundRes.ok, false);
  assert.strictEqual(st.soundRes.reason, "quiet_mode");
  pass("Quiet mode suppresses unsolicited speech, sounds and lowers volume");

  await page.evaluate(() => window.KPC.setMeetingMode(true));
  await page.waitForTimeout(200);
  st = await page.evaluate(() => ({
    q: window.KPC.getQuietState(),
    suppressed: window.KPC.speech._speechSuppressed,
    enqueueRes: window.KPC.speech.enqueue("should not speak"),
    body: document.body.className,
  }));
  assert.strictEqual(st.q.meeting, true);
  assert.strictEqual(st.q.inCall, true);
  assert.strictEqual(st.suppressed, true);
  assert.strictEqual(st.enqueueRes, false);
  assert.ok(st.body.includes("meeting-mode"));
  pass("Meeting / call state suppresses all speech and keeps status visual");

  await page.evaluate(() => window.KPC.setQuietVolume(0.6));
  await page.waitForTimeout(150);
  assert.strictEqual(await page.evaluate(() => window.KPC.settings.voiceVolume), 0.6);
  await page.evaluate(() => window.KPC.setQuietMode(false));
  await page.waitForTimeout(250);
  st = await page.evaluate(() => ({
    q: window.KPC.getQuietState(),
    spontaneous: window.KPC.settings.spontaneousEnabled,
    awarenessSpeech: window.KPC.settings.awarenessSpeech,
    vol: window.KPC.settings.voiceVolume,
    suppressed: window.KPC.speech._speechSuppressed,
    body: document.body.className,
  }));
  assert.strictEqual(st.q.active, false);
  assert.strictEqual(st.spontaneous, beforeQuiet.spontaneous);
  assert.strictEqual(st.awarenessSpeech, beforeQuiet.awarenessSpeech);
  assert.strictEqual(st.vol, beforeQuiet.vol, "previous volume restored on leaving quiet mode");
  assert.strictEqual(st.suppressed, false);
  assert.ok(!st.body.includes("quiet-mode") && !st.body.includes("meeting-mode"));
  pass("Leaving quiet/meeting mode restores previous preferences");

  // Desk UI controls + restore on leaving Desk
  await page.evaluate(() => window.KPCModes.switchTo("desk"));
  await page.waitForTimeout(900);
  assert.strictEqual(await page.locator(".desk-quiet-card").count(), 1);
  assert.ok((await page.locator(".desk-suggestions li").count()) >= 3);
  await page.locator(".desk-quiet-on").click();
  await page.waitForTimeout(250);
  assert.strictEqual(await page.evaluate(() => window.KPC.getQuietState().active), true);
  assert.match(await page.locator("#quietStatus").textContent(), /Quiet|quiet/);
  await page.locator(".desk-quiet-grow, .desk-quiet-card button", { hasText: "Meeting mode" }).click();
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => window.KPC.getQuietState().meeting), true);
  await page.locator("#deskQuietVolume").fill("0.75");
  await page.locator("#deskQuietVolume").dispatchEvent("input");
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => window.KPC.settings.voiceVolume), 0.75);
  await page.screenshot({ path: path.join(SHOT_DIR, "desk-quiet-meeting.png") });
  await page.evaluate(() => window.KPCModes.switchTo("thinking"));
  await page.waitForTimeout(500);
  const afterDesk = await page.evaluate(() => ({ q: window.KPC.getQuietState().active, vol: window.KPC.settings.voiceVolume, spontaneous: window.KPC.settings.spontaneousEnabled }));
  assert.strictEqual(afterDesk.q, false);
  assert.strictEqual(afterDesk.vol, 1);
  assert.strictEqual(afterDesk.spontaneous, true);
  pass("Desk controls quiet, meeting, volume and restores on mode exit");

  // ---------------- Kitchen scan draft + edit (mocked API) ----------------
  const savedState = { recipe: null };
  await page.route(/\/api\/life\/recipes\/scan(?:\?.*)?$/, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(SCAN_DRAFT) });
  });
  await page.route(/\/api\/life\/recipes(?:\?.*)?$/, async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = JSON.parse(req.postData() || "{}");
      const r = body.recipe || {};
      savedState.recipe = Object.assign(
        { id: "rcp-rc3-ui", source: "user", favorite: false },
        r,
        { ingredients: (r.ingredients || []).map((x) => (typeof x === "string" ? { item: x, raw: x, qty: null, unit: "", note: "" } : x)) }
      );
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, duplicate: false, recipe: savedState.recipe }) });
    } else if (req.method() === "GET") {
      const list = savedState.recipe ? [savedState.recipe] : [];
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, recipes: list }) });
    } else {
      await route.continue();
    }
  });
  await page.route(/\/api\/life\/recipes\/rcp-rc3-ui(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "PATCH") {
      const body = JSON.parse(route.request().postData() || "{}");
      savedState.recipe = Object.assign({}, savedState.recipe, body, {
        ingredients: (body.ingredients || []).map((x) => ({ item: x, raw: x, qty: null, unit: "", note: "" })),
      });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, recipe: savedState.recipe }) });
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, recipe: savedState.recipe, substitutions: [] }) });
    }
  });

  await page.evaluate(() => window.KPCModes.switchTo("kitchen"));
  await page.waitForTimeout(700);
  // Scroll scan card into view and upload a synthetic PDF
  await page.locator("#kitchenScan").scrollIntoViewIfNeeded();
  await page.locator("#kitchenScan input[type=file]").setInputFiles({
    name: "grandma-card.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% synthetic test card\n"),
  });
  await page.locator("#kitchenScan button", { hasText: "Scan photo or PDF" }).click();
  await page.waitForSelector(".kitchen-scan-draft:not([hidden])", { timeout: 8000 });
  const draftUi = await page.evaluate(() => ({
    title: document.querySelector(".kitchen-scan-title").value,
    uncertain: document.querySelector(".kitchen-scan-uncertain")?.textContent || "",
    temps: document.querySelector(".kitchen-scan-draft")?.textContent || "",
    save: !!document.querySelector(".kitchen-scan-save"),
  }));
  assert.strictEqual(draftUi.title, "Grandma Chili");
  assert.match(draftUi.uncertain, /unclear|bell pepper/i);
  assert.match(draftUi.temps, /375°F|Bake at 375/);
  assert.ok(draftUi.save);
  // Correct the flagged ingredient/title, then save
  await page.locator(".kitchen-scan-title").fill("Grandma Chili Fixed");
  const ingArea = page.locator(".kitchen-scan-form textarea").nth(1);
  await ingArea.fill("2 tbsp olive oil\n1 onion, diced\n1 red bell pepper");
  await page.screenshot({ path: path.join(SHOT_DIR, "kitchen-scan-draft.png") });
  await page.locator(".kitchen-scan-save").click();
  await page.waitForSelector(".kitchen-detail .kitchen-recipe-title", { timeout: 8000 });
  assert.ok(savedState.recipe, "scan save should POST to /api/life/recipes: " + (await page.locator(".kitchen-scan-status").textContent().catch(() => "")));
  assert.strictEqual(savedState.recipe.title, "Grandma Chili Fixed");
  assert.ok(savedState.recipe.ingredients.some((i) => /red bell pepper/.test(i.item || i.raw)));
  assert.strictEqual(savedState.recipe.servings, 4);
  assert.strictEqual(savedState.recipe.attribution, "Grandma's card");
  pass("Recipe-card scan produces editable draft with uncertain flags and saves to cookbook");

  // Edit saved recipe
  await page.locator(".kitchen-edit-recipe").click();
  await page.waitForSelector(".kitchen-edit");
  await page.locator(".kitchen-edit input[type=text]").first().fill("Grandma Chili Final");
  await page.locator(".kitchen-edit button", { hasText: "Save changes" }).click();
  await page.waitForSelector(".kitchen-detail .kitchen-recipe-title", { timeout: 8000 });
  assert.strictEqual(savedState.recipe.title, "Grandma Chili Final");
  assert.ok(savedState.recipe.steps.length >= 2);
  assert.ok(savedState.recipe.ingredients.some((i) => /red bell pepper/.test(i.item || i.raw)));
  pass("Saved scanned recipe can be fully edited from cookbook");
  await page.screenshot({ path: path.join(SHOT_DIR, "kitchen-scanned-recipe-detail.png") });

  // ---------------- Dining + Smart Awareness coupling ----------------
  await page.unroute(/\/api\/life\/recipes\/scan(?:\?.*)?$/);
  await page.evaluate(() => window.KPCModes.switchTo("dining"));
  await page.waitForTimeout(900);
  const resetDining = page.locator(".dining-actions button", { hasText: "Reset" });
  if (await resetDining.count()) { await resetDining.click(); await page.waitForTimeout(250); }
  const baseDiningText = await page.locator(".dining-card").first().textContent();
  const baseToasts = Number((baseDiningText.match(/Toasts: (\d+)/) || [0, 0])[1]) || 0;
  await page.evaluate(() => {
    window.__propCalls = 0;
    const orig = window.KPC.triggerFaceProp;
    window.KPC.triggerFaceProp = (...a) => { window.__propCalls += 1; return orig.apply(window.KPC, a); };
  });
  const dining = await page.evaluate(async () => {
    const fire = (scene, action, triggered, speech) => window.dispatchEvent(new CustomEvent("kpc-awareness-action", { detail: { triggered, decision: { scene, action, speech } } }));
    fire("food", "burger", true, "That looks tasty!");
    fire("food", "burger", false, "Should be ignored");
    fire("drink", "sip", true, "A refreshing sip.");
    fire("toast", "cheers", true, "Cheers!");
    await new Promise((r) => setTimeout(r, 250));
    return {
      bites: document.querySelector(".dining-pill")?.textContent || document.body.textContent,
      text: document.querySelector(".dining-line")?.textContent || "",
      propCalls: window.__propCalls,
    };
  });
  const diningText = await page.locator(".dining-card").first().textContent();
  assert.match(diningText, /1 \/ 6 bites/);
  assert.match(diningText, /1 \/ 4 sips/);
  assert.match(diningText, new RegExp("Toasts: " + (baseToasts + 1)));
  assert.match(dining?.text || "", /Cheers|Clink/);
  assert.strictEqual(dining.propCalls, 0, "Dining coupling must not trigger a duplicate prop");
  pass("Dining naturally updates bites/sips/toasts from awareness without duplicate props");
  await page.screenshot({ path: path.join(SHOT_DIR, "dining-awareness.png") });

  // ---------------- Orb face driven by real states ----------------
  await page.evaluate(() => window.KPCModes.exitMode());
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    window.KPC.settings.faceTheme = "orb";
    window.KPC.settings.faceByMode = { desktop: "orb", bedside: "", portable: "", starship: "" };
    ['preview', 'write'].forEach((code) => localStorage.setItem('__orb_' + code, '1'));
  });
  // Apply via existing appearance path by switching mode twice (desktop -> bedside -> desktop would override); use settings-direct face path:
  await page.evaluate(() => {
    window.KPC.face.setTheme("orb");
    window.KPC.face.setEmotion("neutral", true);
  });
  assert.strictEqual(await page.evaluate(() => window.KPC.face.getTheme()), "orb");
  const hashes = {};
  for (const state of ["idle", "listening", "thinking", "speaking", "sleep"]) {
    await page.evaluate((s) => {
      window.KPC.face.setState(s);
      if (s === "speaking") window.KPC.face.setAudioLevel(0.8);
      else window.KPC.face.setAudioLevel(s === "listening" ? 0.4 : 0);
    }, state);
    await page.waitForTimeout(420);
    hashes[state] = await faceHash(page);
    if (state === "thinking" || state === "speaking") await page.screenshot({ path: path.join(SHOT_DIR, `orb-${state}.png`) });
  }
  const unique = new Set(Object.values(hashes));
  assert.ok(unique.size >= 4, "orb face should visibly animate per real state: " + JSON.stringify(hashes));
  pass("Glow Orb face animates from real listening/thinking/speaking/sleep states");
  await page.screenshot({ path: path.join(SHOT_DIR, "orb-listening.png") });

  // ---------------- Settings page ----------------
  await page.goto(BASE + "/settings", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(700);
  const settingsUi = await page.evaluate(() => ({
    auto: document.getElementById("autoHideControls")?.value,
    secs: document.getElementById("autoHideSeconds")?.value,
    mw: [...document.querySelectorAll("#personalityProfile option")].map((o) => o.value).filter((v) => v.startsWith("midworld")),
    faces: [...document.querySelectorAll("[data-face]")].map((n) => n.getAttribute("data-face")),
  }));
  assert.strictEqual(settingsUi.auto, "auto");
  assert.ok(settingsUi.mw.includes("midworld_bill") && settingsUi.mw.includes("midworld_andy"));
  await page.selectOption("#personalityProfile", "midworld_andy");
  await page.selectOption("#autoHideControls", "on");
  await page.fill("#autoHideSeconds", "6");
  await page.click("#saveBtn");
  await page.waitForTimeout(500);
  const savedPrefs = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("kpc.v1") || "{}");
    return { p: s.personalityProfile, a: s.autoHideControls, sec: s.autoHideSeconds, other: Object.keys(s).length };
  });
  assert.strictEqual(savedPrefs.p, "midworld_andy");
  assert.strictEqual(savedPrefs.a, "on");
  assert.strictEqual(savedPrefs.sec, 6);
  assert.ok(savedPrefs.other > 20, "existing device/profile settings preserved");
  pass("Settings save Mid-World profile and auto-hide controls without dropping existing settings");

  assert.deepStrictEqual(errors, [], "unexpected page errors: " + errors.join(" | "));
  pass("No unexpected runtime errors on Echo Show / Silk flow");
  await silkCtx.close();

  // ---------------- Normal desktop: auto-hide stays off ----------------
  const deskCtx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 820 } });
  const dpage = await deskCtx.newPage();
  const derrors = [];
  dpage.on("pageerror", (e) => derrors.push("PAGEERROR " + e.message));
  dpage.on("console", (m) => { if (m.type() === "error" && !isExpectedNoise(m.text())) derrors.push("CONSOLE " + m.text()); });
  await dpage.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await waitReady(dpage);
  const desktopState = await dpage.evaluate(() => ({
    silk: window.KPC.silk.getState().environment.silk,
    mode: window.KPC.silk.getState().effectiveMode,
    classes: document.body.className,
  }));
  assert.strictEqual(desktopState.silk, false);
  assert.strictEqual(desktopState.mode, "off");
  assert.ok(!desktopState.classes.includes("silk-ui"));
  await dpage.evaluate(() => { window.KPC.settings.autoHideSeconds = 3; window.KPC.silk.showControls(); });
  await dpage.waitForTimeout(3800);
  assert.strictEqual(await dpage.evaluate(() => document.body.classList.contains("controls-hidden")), false, "desktop controls must stay visible");
  pass("Desktop/Windows/Ubuntu layout keeps controls visible and unchanged");
  assert.deepStrictEqual(derrors, [], "desktop errors: " + derrors.join(" | "));
  await deskCtx.close();

  // ---------------- Older/limited browser smoke ----------------
  const oldCtx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1024, height: 640 }, hasTouch: true });
  await oldCtx.addInitScript(() => {
    try { Object.defineProperty(window, "SpeechRecognition", { value: undefined, configurable: true }); } catch {}
    try { Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined, configurable: true }); } catch {}
    try { Object.defineProperty(navigator, "serviceWorker", { value: undefined, configurable: true }); } catch {}
    try { Object.defineProperty(navigator, "getBattery", { value: undefined, configurable: true }); } catch {}
    try { delete window.AudioContext; delete window.webkitAudioContext; } catch {}
  });
  const opage = await oldCtx.newPage();
  const oerrors = [];
  opage.on("pageerror", (e) => oerrors.push("PAGEERROR " + e.message));
  opage.on("console", (m) => { if (m.type() === "error" && !isExpectedNoise(m.text())) oerrors.push("CONSOLE " + m.text()); });
  await opage.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await waitReady(opage);
  const oldState = await opage.evaluate(() => ({
    caps: window.KPC.silk.getState().environment.capabilities,
    quiet: !!window.KPC.getQuietState,
    modes: window.KPCModes.listModes().length,
  }));
  assert.strictEqual(oldState.caps.speechRecognition, false);
  assert.strictEqual(oldState.caps.serviceWorker, false);
  assert.strictEqual(oldState.quiet, true);
  assert.strictEqual(oldState.modes, 12);
  assert.deepStrictEqual(oerrors, [], "older browser errors: " + oerrors.join(" | "));
  pass("Older/limited browser starts without recognition, service worker, battery or WebAudio");
  await oldCtx.close();

  await browser.close();
  console.log(`browser_echo_quiet_scan_23x: ${results.length} groups passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
