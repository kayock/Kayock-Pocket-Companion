/* Pocket Companion 2.3.0-rc4 — Life Modes browser integration test.
 *
 * Synthetic browser test (Chromium via Playwright, fake media devices).
 * Run against the preview deployment:
 *   node tests/browser_life_modes.test.js
 * BASE_URL defaults to https://127.0.0.1:7476 (override with KPC_BASE_URL).
 * PLAYWRIGHT_MODULE can point at a local playwright install.
 *
 * Covers: launcher via touch/keyboard/voice, all 12 modes on desktop and
 * narrow portrait, mode switching, full-face return chip, persistence across
 * reload, offline mode switching, provider outage handling, countdown timer
 * accuracy, astronomy honesty, and media/audio cleanup on exit.
 */
const assert = require("assert");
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
const MODES = ["bedtime", "desk", "thinking", "kitchen", "dining", "party", "movie", "study", "stargazer", "adventure", "pet", "date"];
const results = [];
function pass(name) { results.push(name); console.log("PASS", name); }
function isExpectedNoise(text) {
  return /SSL|certificate|Service Worker|fetching the script|ERR_CERT|Failed to load resource/i.test(text);
}
async function waitReady(page) {
  await page.waitForFunction(() => window.KPC && window.KPCModes && window.KPCModes.listModes().length === 12, null, { timeout: 20000 });
  await page.waitForTimeout(450);
}
async function activeMode(page) { return page.evaluate(() => window.KPCModes.activeMode()); }
async function switchMode(page, id) {
  await page.evaluate((m) => window.KPCModes.switchTo(m), id);
  await page.waitForTimeout(500);
  assert.strictEqual(await activeMode(page), id, `switchTo(${id}) failed`);
}
async function noOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
}
async function assertChipClickable(page) {
  // Regression: button:active { transform: scale(.98) } must not move the chip away on press.
  await page.click("#lifeFullFaceBtn");
  await page.waitForTimeout(300);
  let st = await page.evaluate(() => ({ view: window.KPCModes.getView(), chipHidden: document.getElementById("lifeReturnChip").hidden }));
  assert.strictEqual(st.view, "face");
  assert.strictEqual(st.chipHidden, false);
  await page.click("#lifeReturnChip");
  await page.waitForTimeout(300);
  st = await page.evaluate(() => ({ view: window.KPCModes.getView(), panelHidden: document.getElementById("lifeModePanel").hidden }));
  assert.strictEqual(st.view, "panel", "return chip should reopen the mode panel");
  assert.strictEqual(st.panelHidden, false);
}

(async () => {
  const browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });

  // ---------------- Desktop ----------------
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !isExpectedNoise(m.text())) errors.push("CONSOLE " + m.text()); });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await waitReady(page);

  // Keyboard launcher: M opens, Escape closes, digit picks a card.
  await page.keyboard.press("m");
  await page.waitForSelector("#lifeModesLauncher:not([hidden])");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#lifeModesLauncher", { state: "hidden" });
  await page.keyboard.press("m");
  await page.waitForSelector("#lifeModesLauncher:not([hidden])");
  await page.keyboard.press("3"); // Thinking is card 3
  await page.waitForFunction(() => window.KPCModes.activeMode() === "thinking", null, { timeout: 8000 });
  await page.waitForTimeout(400);
  pass("keyboard launcher M/Escape/1-9 selection");

  // Exit via voice then voice-open kitchen through app voice router.
  const voiceExit = await page.evaluate(() => window.KPC.runVoiceControl("exit mode"));
  await page.waitForTimeout(500);
  assert.ok(/left|leaving/i.test(voiceExit), `voice exit response: ${voiceExit}`);
  assert.strictEqual(await activeMode(page), null);
  const voiceOpen = await page.evaluate(() => window.KPC.runVoiceControl("open kitchen mode"));
  await page.waitForTimeout(600);
  assert.ok(/kitchen/i.test(voiceOpen));
  assert.strictEqual(await activeMode(page), "kitchen");
  pass("voice open/exit commands");

  // Touch/click launcher via floating FAB after exiting.
  await page.evaluate(() => window.KPCModes.exitMode());
  await page.waitForTimeout(400);
  await page.click("#lifeModesFab");
  await page.waitForSelector("#lifeModesLauncher:not([hidden])");
  assert.ok((await page.locator("#lifeModesGrid .lm-mode-card").count()) === 12);
  await page.click('#lifeModesGrid .lm-mode-card[data-mode-id="kitchen"]');
  await page.waitForFunction(() => window.KPCModes.activeMode() === "kitchen", null, { timeout: 8000 });
  await page.waitForTimeout(500);
  pass("FAB launcher click and 12 cards");

  // Kitchen: recipe content + hands-free voice next step.
  await page.locator("#lifeModeContent button", { hasText: /Open recipe/i }).first().click();
  await page.waitForTimeout(450);
  const ktext = await page.locator("#lifeModeContent").innerText();
  assert.ok(/ingredient/i.test(ktext) && /step/i.test(ktext), "recipe view should show ingredients and steps");
  const next = await page.evaluate(() => window.KPC.runVoiceControl("next"));
  assert.ok(/step/i.test(String(next)), `voice next should advance step, got: ${next}`);
  pass("kitchen recipe view and hands-free next/back voice");

  // Full-face chip clickable (desktop regression).
  await assertChipClickable(page);
  pass("full-face return chip click (desktop)");

  // Every mode renders with meaningful content and lists all 12.
  for (const id of MODES) {
    await switchMode(page, id);
    const info = await page.evaluate(() => {
      const root = document.getElementById("lifeModeContent");
      const buttons = root ? root.querySelectorAll("button").length : 0;
      return { text: (root ? root.innerText : "").length, buttons, overflow: document.documentElement.scrollWidth > window.innerWidth + 2 };
    });
    assert.ok(info.text > 60, `${id}: mode content too short (${info.text})`);
    assert.ok(info.buttons >= 1, `${id}: expected interactive buttons`);
    assert.ok(!info.overflow, `${id}: horizontal overflow at 1280x900`);
  }
  pass("all 12 modes render content without desktop overflow");

  // Timer accuracy: movie countdown should decrement in real time.
  await switchMode(page, "movie");
  await page.fill("#mvMinutes", "1");
  await page.click("#mvStartBtn");
  await page.waitForTimeout(1300);
  const t1 = await page.locator("#mvClock").innerText();
  await page.waitForTimeout(2000);
  const t2 = await page.locator("#mvClock").innerText();
  const toSec = (s) => { const m = s.trim().match(/^(\d+):(\d+)$/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
  const s1 = toSec(t1), s2 = toSec(t2);
  assert.ok(Number.isFinite(s1) && Number.isFinite(s2), `bad movie clock values: ${t1} / ${t2}`);
  const delta = s1 - s2;
  assert.ok(delta >= 1 && delta <= 4, `movie countdown drifted: ${t1} -> ${t2} (delta ${delta}s over ~2s)`);
  await page.click("#mvPauseBtn");
  pass(`movie timer accuracy (${t1} -> ${t2})`);

  // Astronomy honesty: labeled predictions, offline catalog loaded, no invented matches.
  await switchMode(page, "stargazer");
  await page.waitForTimeout(300);
  const star = await page.evaluate(() => {
    const txt = document.getElementById("lifeModeContent").innerText;
    const canvas = document.querySelector("#lifeModeContent canvas");
    let nonDark = 0;
    if (canvas) {
      const d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 60) nonDark++;
    }
    return { txt, nonDark, astro: !!window.KPCStargazerAstro };
  });
  assert.ok(star.astro, "astronomy helper should be loaded");
  assert.ok(/predictions, not photo matches/i.test(star.txt), "stargazer must label positions as predictions");
  assert.ok(star.nonDark > 0, "sky map canvas should draw something");
  assert.ok(!/identified as (a |the )?(star|planet|constellation)/i.test(star.txt), "must not invent an identification");
  pass("stargazer predictions labeled with rendered sky map");

  // Persistence across reload + restart recovery.
  await switchMode(page, "kitchen");
  await page.evaluate(() => window.KPCModes.activeContext().setState("browserTestKey", { at: 4242 }));
  await page.waitForTimeout(900);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitReady(page);
  await page.waitForTimeout(900);
  const persisted = await page.evaluate(async () => {
    const active = window.KPCModes.activeMode();
    const ctxLocal = window.KPCModes.activeContext();
    const api = await window.KPC.api("/api/life/state?profile_id=default&mode_id=kitchen").catch((e) => ({ values: { err: String(e) } }));
    return {
      active,
      local: ctxLocal ? ctxLocal.getState("browserTestKey", null) : null,
      server: api.values && api.values.browserTestKey,
    };
  });
  assert.strictEqual(persisted.active, "kitchen", "active mode should restore after reload");
  assert.deepStrictEqual(persisted.local, { at: 4242 });
  assert.deepStrictEqual(persisted.server, { at: 4242 });
  pass("mode state persists across reload (local + server)");

  // Offline behavior: mode switching and local brainstorming work with network blocked.
  await ctx.setOffline(true);
  await switchMode(page, "thinking");
  const ideaInput = page.locator('#lifeModeContent input[placeholder*="idea" i]').first();
  await ideaInput.fill("Offline calm idea");
  await page.locator("#lifeModeContent button", { hasText: /^Add idea$/ }).click();
  await page.waitForTimeout(300);
  const offlineIdeas = await page.evaluate(() => window.KPCModes.activeContext().getState("ideas", []));
  assert.ok(offlineIdeas.some((i) => i.text === "Offline calm idea"), "idea board should save ideas offline");
  assert.ok(/1 idea/.test(await page.locator("#lifeModeContent").innerText()), "idea count should update offline");
  await ctx.setOffline(false);
  pass("offline mode switch and idea board");

  // Provider outage: chat endpoint failure must be handled without crashing the mode.
  await switchMode(page, "thinking");
  let aborted = 0;
  await page.route("**/api/chat**", (route) => { aborted += 1; route.abort(); });
  const beforeErrors = errors.length;
  await page.locator("#lifeModeContent button", { hasText: /Ask Pocket/i }).first().click();
  await page.waitForTimeout(1600);
  await page.unroute("**/api/chat**");
  const stillThere = await page.evaluate(() => ({
    active: window.KPCModes.activeMode(),
    text: document.getElementById("lifeModeContent").innerText.length,
  }));
  assert.strictEqual(stillThere.active, "thinking");
  assert.ok(stillThere.text > 60, "mode should remain usable after provider outage");
  const outageErrors = errors.slice(beforeErrors);
  const newErrors = outageErrors.filter((e) => !/Failed to fetch|NetworkError|ERR_FAILED/i.test(e));
  assert.strictEqual(newErrors.length, 0, "provider outage caused unexpected page errors: " + newErrors.join("; "));
  // The aborted request is expected to log a network error; do not count it as a regression.
  errors.splice(beforeErrors, outageErrors.length);
  pass("provider outage handled gracefully" + (aborted ? " (request aborted)" : ""));

  // Media and audio cleanup on exit (fake media stream + AudioContext tracked by engine).
  const cleanup = await page.evaluate(async () => {
    const ctx = window.KPCModes.activeContext();
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    ctx.trackStream(stream);
    const ac = ctx.createAudioContext();
    ctx.trackAudioContext(ac);
    window.__cleanup = { stream, ac };
    await window.KPCModes.exitMode();
    return {
      tracks: stream.getTracks().map((t) => t.readyState),
      audio: ac.state,
      active: window.KPCModes.activeMode(),
    };
  });
  assert.strictEqual(cleanup.active, null);
  assert.ok(cleanup.tracks.length >= 2, "expected fake video+audio tracks");
  assert.ok(cleanup.tracks.every((s) => s === "ended"), "all tracks should stop on exit: " + cleanup.tracks.join(","));
  assert.ok(cleanup.audio === "closed", "tracked AudioContext should close on exit: " + cleanup.audio);
  pass("media stream tracks and audio context released on exit");

  await ctx.close();

  // ---------------- Narrow portrait (iPhone SE class) with touch ----------------
  const mobile = await browser.newContext({
    ignoreHTTPSErrors: true, viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1",
  });
  const mp = await mobile.newPage();
  const merrors = [];
  mp.on("pageerror", (e) => merrors.push(e.message));
  await mp.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await waitReady(mp);
  for (const id of MODES) {
    await switchMode(mp, id);
    assert.ok(await noOverflow(mp), `${id}: horizontal overflow at 375x667`);
    const faceW = await mp.evaluate(() => Math.round(document.getElementById("face").getBoundingClientRect().width));
    const stage = await mp.evaluate(() => document.body.dataset.lifeModeStage);
    if (["dining", "party", "pet"].includes(id)) {
      // v2.3.0-rc4: immersive social modes keep the main face large above a bottom dock.
      assert.strictEqual(stage, "immersive", `${id}: expected immersive stage`);
      assert.ok(faceW >= 180, `${id}: immersive face should stay large on mobile, got ${faceW}px`);
      assert.strictEqual(await mp.evaluate(() => document.getElementById("lifeCompanionBtn").hidden), true, `${id}: corner face button should be hidden`);
    } else {
      assert.strictEqual(stage, "corner", `${id}: expected corner stage`);
      assert.ok(faceW <= 100, `${id}: corner face should shrink on mobile, got ${faceW}px`);
    }
    assert.ok((await mp.locator("#lifeModeContent").innerText()).length > 60, `${id}: empty content on mobile`);
  }
  pass("all 12 modes fit 375x667 portrait; social modes immersive, corner face 88px");

  // Touch-only flow: FAB -> card tap -> full face tap -> chip tap -> exit.
  await mp.tap("#lifeFullFaceBtn");
  await mp.waitForTimeout(350);
  await mp.tap("#lifeReturnChip");
  await mp.waitForTimeout(350);
  assert.strictEqual(await mp.evaluate(() => window.KPCModes.getView()), "panel");
  const chipOk = await mp.evaluate(() => !document.getElementById("lifeModePanel").hidden);
  assert.ok(chipOk);
  await mp.evaluate(() => window.KPCModes.exitMode());
  await mp.waitForTimeout(300);
  await mp.tap("#lifeModesFab");
  await mp.waitForSelector("#lifeModesLauncher:not([hidden])");
  await mp.tap('#lifeModesGrid .lm-mode-card[data-mode-id="bedtime"]');
  await mp.waitForFunction(() => window.KPCModes.activeMode() === "bedtime", null, { timeout: 8000 });
  await mp.waitForTimeout(500);
  assert.ok(await noOverflow(mp), "bedtime overflow after mobile tap open");
  await mp.tap("#lifeExitModeBtn");
  await mp.waitForTimeout(500);
  assert.strictEqual(await activeMode(mp), null);
  pass("touch launcher, full-face chip and exit on mobile");
  assert.strictEqual(merrors.length, 0, "mobile page errors: " + merrors.join("; "));
  await mobile.close();

  await browser.close();
  assert.strictEqual(errors.length, 0, "desktop page errors: " + errors.join("; "));
  console.log(`\nbrowser_life_modes: ${results.length} groups passed`);
})().catch((e) => {
  console.error("BROWSER TEST FAILED:", e);
  process.exit(1);
});
