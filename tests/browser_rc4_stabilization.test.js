/* Pocket Companion 2.3.0-rc4 — stabilization browser regression.
 *
 * Covers: responsive footer / touch targets across Android tablet portrait,
 * Android 7 small landscape, iPhone SE, desktop and Echo Show Silk; Kitchen
 * servings/step targets; swipe arbitration (footer/Kitchen/face); rotation
 * without reload with mode/timer/conversation preserved and auto-hide refresh.
 *
 * Synthetic Chromium/Playwright test. Run against preview:
 *   node tests/browser_rc4_stabilization.test.js
 */
const assert = require("assert");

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
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 7.0; Lenovo TB-8304F1 Build/NRD90M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/101.0.4951.61 Safari/537.36";
const SILK_UA = "Mozilla/5.0 (Linux; Android 9; AFTMM Build/7325) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.2.2 like Chrome/120.0 Safari/537.36";

const results = [];
function pass(name) { results.push(name); console.log("PASS", name); }
function isExpectedNoise(text) {
  return /SSL|certificate|Service Worker|fetching the script|ERR_CERT|Failed to load resource|AudioContext was not allowed/i.test(text);
}
async function waitReady(page) {
  await page.waitForFunction(() => window.KPC && window.KPC.silk && window.KPCModes, null, { timeout: 20000 });
  await page.waitForTimeout(500);
}
async function swipe(cdp, page, x1, y1, x2, y2, steps = 6) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x1, y: y1, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x1 + (x2 - x1) * i / steps, y: y1 + (y2 - y1) * i / steps, id: 1 }] });
    await page.waitForTimeout(15);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(250);
}
async function measureLayout(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
    const controls = [...document.querySelectorAll("#controls button, #controls select, #controls input")].filter(vis);
    const ctrl = document.getElementById("controls");
    const cr = rect(ctrl);
    const items = controls.map((el) => {
      const r = rect(el);
      const x = Math.max(0, Math.min(innerWidth - 1, (r.x + r.right) / 2));
      const y = Math.max(0, Math.min(innerHeight - 1, (r.y + r.bottom) / 2));
      const hit = document.elementFromPoint(x, y);
      return { id: el.id || el.textContent.trim().slice(0, 18), w: +r.w.toFixed(1), h: +r.h.toFixed(1), x: +r.x.toFixed(1), y: +r.y.toFixed(1), hit: hit ? hit.id || hit.tagName : null };
    });
    const small = items.filter((i) => i.w < 43.9 || i.h < 43.9);
    const clipped = [...document.querySelectorAll("#controls > *")].filter(vis).filter((el) => {
      const r = rect(el); return r.x < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
    }).map((el) => el.id || el.className);
    const overlaps = [];
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1) overlaps.push([a.id, b.id]);
    }
    const fab = document.getElementById("lifeModesFab");
    const fr = fab ? rect(fab) : null;
    const fabOverlap = fr ? !(fr.x >= cr.right || fr.right <= cr.x || fr.y >= cr.bottom || fr.bottom <= cr.y) : false;
    return {
      viewport: [innerWidth, innerHeight],
      env: KPC.silk.getState().environment,
      effectiveMode: KPC.silk.getState().effectiveMode,
      ctrl: { y: +cr.y.toFixed(1), h: +cr.h.toFixed(1), bottom: +cr.bottom.toFixed(1) },
      overflow: { scrollH: ctrl.scrollHeight, clientH: ctrl.clientHeight, scrollW: ctrl.scrollWidth, clientW: ctrl.clientWidth },
      items, small, clipped, overlaps, fabOverlap,
    };
  });
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const attachErrors = (page, tag) => {
    page.on("pageerror", (e) => errors.push(tag + " PAGEERROR " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !isExpectedNoise(m.text())) errors.push(tag + " CONSOLE " + m.text()); });
  };

  // ---------------- 1. Responsive layout + touch targets ----------------
  const layouts = [
    ["android-602x795-portrait", { width: 602, height: 795 }, { hasTouch: true, isMobile: true, userAgent: ANDROID_UA }],
    ["android-962x433-landscape", { width: 962, height: 433 }, { hasTouch: true, isMobile: true, userAgent: ANDROID_UA }],
    ["iphone-se-375x667", { width: 375, height: 667 }, { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1" }],
    ["desktop-1366x820", { width: 1366, height: 820 }, { hasTouch: false, isMobile: false, userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0 Safari/537.36" }],
    ["echo-silk-960x600", { width: 960, height: 600 }, { hasTouch: true, isMobile: true, userAgent: SILK_UA }],
  ];
  for (const [name, viewport, opts] of layouts) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport, ...opts });
    const page = await ctx.newPage();
    attachErrors(page, name);
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await waitReady(page);
    await page.evaluate(() => { window.KPC.settings.autoHideSeconds = 60; document.body.dataset.ui = "active"; window.KPC.silk.showControls(); });
    await page.waitForTimeout(250);
    const m = await measureLayout(page);
    assert.strictEqual(m.small.length, 0, `${name}: small footer controls ${JSON.stringify(m.small)}`);
    assert.strictEqual(m.clipped.length, 0, `${name}: clipped controls ${JSON.stringify(m.clipped)}`);
    assert.strictEqual(m.overlaps.length, 0, `${name}: overlapping controls ${JSON.stringify(m.overlaps)}`);
    assert.ok(m.overflow.scrollH <= m.overflow.clientH + 2, `${name}: footer vertical overflow ${JSON.stringify(m.overflow)}`);
    assert.ok(m.overflow.scrollW <= m.overflow.clientW + 2, `${name}: footer horizontal overflow ${JSON.stringify(m.overflow)}`);
    assert.strictEqual(m.fabOverlap, false, `${name}: Modes FAB overlaps footer`);
    assert.ok(m.ctrl.bottom <= viewport.height + 0.5 && m.ctrl.y >= 0, `${name}: footer outside viewport`);
    pass(`${name}: footer controls >=44px, no clip/overlap, FAB clear`);
    if (name === "echo-silk-960x600") {
      assert.ok(m.env.silk && m.effectiveMode === "on", `Silk detection/auto-hide expected: ${JSON.stringify({ env: m.env, mode: m.effectiveMode })}`);
    }
    await ctx.close();
  }

  // ---------------- 2. Swipe arbitration + Kitchen targets + rotation ----------------
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 602, height: 795 }, hasTouch: true, isMobile: true, userAgent: ANDROID_UA });
  const page = await ctx.newPage();
  attachErrors(page, "tablet-flow");
  const cdp = await ctx.newCDPSession(page);
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await waitReady(page);
  await page.evaluate(() => { window.KPC.settings.autoHideSeconds = 3; document.body.dataset.ui = "active"; window.KPC.silk.showControls(); });
  await page.waitForTimeout(250);

  const ensureTranscriptClosed = async () => {
    await page.evaluate(() => {
      if (document.body.dataset.transcript === "1") document.getElementById("transcriptToggle").click();
    });
    await page.waitForTimeout(150);
  };
  await ensureTranscriptClosed();
  const cr = await page.evaluate(() => { const r = document.getElementById("controls").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await swipe(cdp, page, cr.x + cr.w / 2, cr.y + cr.h / 2, cr.x + cr.w / 2, cr.y + cr.h / 2 - 120);
  assert.strictEqual(await page.evaluate(() => document.body.dataset.transcript), "0", "footer swipe must not open transcript");
  pass("footer swipe does not open transcript");

  // Deliberate upward swipe on the face itself still opens chat.
  const face = await page.evaluate(() => { const r = document.getElementById("face").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const sy = face.y + Math.min(face.h * 0.5, 340);
  await swipe(cdp, page, face.x + face.w / 2, sy, face.x + face.w / 2, sy - 220);
  assert.strictEqual(await page.evaluate(() => document.body.dataset.transcript), "1", "deliberate face swipe should open transcript");
  await ensureTranscriptClosed();
  pass("deliberate face swipe opens transcript");

  // Kitchen mode: scrolling must not open transcript; every target >=44px incl. servings/step dots.
  await page.evaluate(() => window.KPCModes.switchTo("kitchen"));
  await page.waitForTimeout(800);
  await page.evaluate(() => { const c = document.getElementById("lifeModeContent"); if (c) c.scrollTop = 160; document.body.dataset.transcript = "0"; });
  const kRect = await page.evaluate(() => { const r = document.getElementById("lifeModeContent").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await swipe(cdp, page, kRect.x + kRect.w / 2, kRect.y + Math.min(kRect.h - 20, 300), kRect.x + kRect.w / 2, kRect.y + 80);
  assert.strictEqual(await page.evaluate(() => document.body.dataset.transcript), "0", "Kitchen panel scroll must not open transcript");
  pass("Kitchen panel scroll does not open transcript");

  await page.locator(".kitchen-card button", { hasText: /Open recipe/i }).first().click();
  await page.waitForTimeout(700);
  const kitchenMeasure = await page.evaluate(() => {
    const root = document.getElementById("lifeModeContent");
    const els = [...root.querySelectorAll("button, select, input, textarea, summary, a[href]")].filter((el) => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !el.hidden;
    });
    const all = els.map((el) => { const r = el.getBoundingClientRect(); return { aria: el.getAttribute("aria-label") || "", text: (el.textContent || "").trim().slice(0, 24), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; });
    return {
      small: all.filter((x) => x.w < 43.9 || x.h < 43.9),
      servings: all.filter((x) => /serving/i.test(x.aria + " " + x.text)),
      stepDots: all.filter((x) => /Go to step/i.test(x.aria)),
    };
  });
  assert.strictEqual(kitchenMeasure.small.length, 0, `Kitchen small targets ${JSON.stringify(kitchenMeasure.small)}`);
  assert.ok(kitchenMeasure.servings.length >= 3, "servings controls present");
  assert.ok(kitchenMeasure.servings.every((x) => x.w >= 43.9 && x.h >= 43.9), `servings targets ${JSON.stringify(kitchenMeasure.servings)}`);
  assert.ok(kitchenMeasure.stepDots.length >= 2 && kitchenMeasure.stepDots.every((x) => x.w >= 43.9 && x.h >= 43.9), "step dot targets >=44px");
  pass("Kitchen recipe detail: all controls, servings and step dots >=44px");

  // Rotation without reload preserves active mode, recipe and conversation; auto-hide recomputes.
  await page.evaluate(() => { window.KPC.appendTranscript && window.KPC.appendTranscript("assistant", "rc4 orientation state reply"); });
  const bubblesBefore = await page.locator("#transcript .bubble").count();
  const before = await page.evaluate(() => ({ mode: window.KPCModes.activeMode(), hasRecipe: !!document.querySelector(".kitchen-step-text"), bubbles: document.querySelectorAll("#transcript .bubble").length }));
  await page.setViewportSize({ width: 962, height: 433 });
  await page.waitForTimeout(500);
  const afterRotate = await page.evaluate(() => ({
    env: window.KPC.silk.getState().environment,
    effectiveMode: window.KPC.silk.getState().effectiveMode,
    mode: window.KPCModes.activeMode(),
    hasRecipe: !!document.querySelector(".kitchen-step-text"),
    bubbles: document.querySelectorAll("#transcript .bubble").length,
    ctrl: (() => { const r = document.getElementById("controls").getBoundingClientRect(); return { y: r.y, h: r.height }; })(),
    classes: document.body.className,
  }));
  assert.ok(afterRotate.env.effectiveSmallLandscape, "landscape env refreshed immediately");
  assert.strictEqual(afterRotate.effectiveMode, "on", "auto-hide applies immediately on rotation");
  assert.strictEqual(afterRotate.mode, "kitchen", "mode preserved across rotation");
  assert.strictEqual(afterRotate.hasRecipe, true, "recipe state preserved across rotation");
  assert.strictEqual(afterRotate.bubbles, before.bubbles, "conversation preserved across rotation");
  assert.strictEqual(before.bubbles, bubblesBefore, "bubble added before rotation");
  assert.ok(afterRotate.ctrl.y >= 0 && afterRotate.ctrl.y + afterRotate.ctrl.h <= 433.5, "footer fits landscape");
  await page.waitForFunction(() => document.body.classList.contains("controls-hidden"), null, { timeout: 7000 });
  const hidden = await page.evaluate(() => ({
    hidden: document.body.classList.contains("controls-hidden"),
    dockHidden: document.getElementById("autoHideDock").hidden,
    stopButtons: [...document.querySelectorAll("#autoHideDock button")].map((b) => ({ id: b.id, hidden: b.hidden, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height })),
    mode: window.KPCModes.activeMode(),
    hasRecipe: !!document.querySelector(".kitchen-step-text"),
    bubbles: document.querySelectorAll("#transcript .bubble").length,
  }));
  assert.strictEqual(hidden.dockHidden, false, "compact dock visible while controls hidden");
  assert.strictEqual(hidden.mode, "kitchen");
  assert.strictEqual(hidden.hasRecipe, true);
  assert.strictEqual(hidden.bubbles, before.bubbles);
  assert.ok(hidden.stopButtons.length >= 1, "Stop controls remain in hidden dock");
  await page.setViewportSize({ width: 602, height: 795 });
  await page.waitForTimeout(600);
  const back = await page.evaluate(() => ({
    env: window.KPC.silk.getState().environment,
    effectiveMode: window.KPC.silk.getState().effectiveMode,
    hidden: document.body.classList.contains("controls-hidden"),
    mode: window.KPCModes.activeMode(),
    hasRecipe: !!document.querySelector(".kitchen-step-text"),
    bubbles: document.querySelectorAll("#transcript .bubble").length,
    ctrl: (() => { const r = document.getElementById("controls").getBoundingClientRect(); return { y: r.y, h: r.height }; })(),
  }));
  assert.strictEqual(back.env.effectiveSmallLandscape, false, "portrait env refreshed");
  assert.strictEqual(back.effectiveMode, "off", "auto-hide turns off in portrait");
  assert.strictEqual(back.hidden, false, "controls restored in portrait");
  assert.strictEqual(back.mode, "kitchen");
  assert.strictEqual(back.hasRecipe, true);
  assert.strictEqual(back.bubbles, before.bubbles);
  assert.ok(back.ctrl.y + back.ctrl.h <= 795.5, "footer fits portrait again");
  pass("rotation without reload refreshes layout/auto-hide and preserves mode, recipe, conversation");
  await ctx.close();

  assert.strictEqual(errors.length, 0, "unexpected runtime errors: " + JSON.stringify(errors));
  pass("no unexpected runtime errors");
  await browser.close();
  console.log(`browser_rc4_stabilization: ${results.length} groups passed`);
})().catch((e) => { console.error("FAIL", e && e.stack || e); process.exit(1); });
