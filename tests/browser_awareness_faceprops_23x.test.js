/* Pocket Companion 2.3.0-rc4 — Face props + Smart Awareness browser test.
 *
 * Synthetic Chromium/Playwright test (fake media devices). Run against the
 * isolated preview:
 *   node tests/browser_awareness_faceprops_23x.test.js
 *
 * Verifies original props animate on the main #face canvas (not preview
 * widgets) at desktop, phone and tablet sizes; social modes are immersive;
 * Bedtime/Date environments and other mode panels stay intact; opt-in
 * awareness sampling, LAN scene path (mocked), temporal evidence, speech
 * interruption, offline worker, low light, overrides, room learning without
 * images, visible HUD, instant stop, media cleanup and no silent camera start.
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

const PROPS = ["burger", "sip", "cheers", "popcorn", "yawn", "sleep", "cake", "notes", "pet", "curious", "surprise", "laugh", "celebrate", "read", "clap", "focus"];
const results = [];
let checkCount = 0;
function pass(name) { results.push(name); checkCount += 1; console.log("PASS", name); }
function isExpectedNoise(text) {
  return /SSL|certificate|Service Worker|fetching the script|ERR_CERT|Failed to load resource/i.test(text);
}
async function waitReady(page) {
  await page.waitForFunction(
    () => window.KPC && window.KPCModes && window.KPCModes.listModes().length === 12 && window.KPC.awareness && window.KPCFaceProps,
    null,
    { timeout: 20000 }
  );
  await page.waitForTimeout(450);
}
async function faceHash(page) {
  return page.evaluate(() => {
    const c = document.getElementById("face");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261 >>> 0;
    let h2 = 5381 >>> 0;
    for (let i = 0; i < d.length; i += 48) {
      h = Math.imul(h ^ d[i], 16777619) >>> 0;
      h2 = ((h2 * 33) ^ d[i + 1]) >>> 0;
    }
    return h + ":" + h2;
  });
}
async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: false });
}
function mockSceneBody(overrides) {
  return Object.assign({
    ok: true,
    scene: "book",
    confidence: 0.9,
    raw_confidence: 0.9,
    evidence: "open book on table",
    low_light: false,
    blurry: false,
    uncertain: false,
    parsed: true,
    model: "mock-lan",
    worker: "mock-portable",
    source: "lan_vision_worker",
    lan_only: true,
    station_inference: false,
    cloud_upload: false,
    frame_retained: false,
    saved: false,
    identifies_people: false,
  }, overrides || {});
}

(async () => {
  const browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });

  const viewports = [
    { name: "desktop", width: 1280, height: 900, mobile: false },
    { name: "phone", width: 375, height: 667, mobile: true },
    { name: "tablet", width: 820, height: 1180, mobile: false },
  ].filter((v) => !process.env.KPC_ONLY_VP || v.name === process.env.KPC_ONLY_VP);
  const allErrors = [];

  for (const vp of viewports) {
    const ctx = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: vp.width, height: vp.height },
      hasTouch: !!vp.mobile,
      isMobile: !!vp.mobile,
      userAgent: vp.mobile ? "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1" : undefined,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !isExpectedNoise(m.text())) errors.push("CONSOLE " + m.text()); });
    let sceneCalls = 0;
    let sceneMode = "book";
    const sceneBodies = [];
    await page.route("**/api/awareness/scene", async (route) => {
      sceneCalls += 1;
      try {
        const req = route.request();
        const body = req.postDataBuffer();
        sceneBodies.push({ bytes: body ? body.length : 0, url: req.url() });
      } catch {}
      if (sceneMode === "offline") {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: { error: "vision_unavailable", detail: "worker offline", station_inference: false, frame_retained: false, note: "local cues only" } }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockSceneBody()) });
    });

    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await waitReady(page);

    // ---------- defaults + main-face props ----------
    const init = await page.evaluate(() => ({
      version: KPC.version,
      awarenessEnabled: KPC.awareness.isEnabled(),
      cameraLive: KPC.awareness.isCameraLive(),
      hudHidden: document.getElementById("awarenessHud").hidden,
      propCount: KPCFaceProps.listProps().length,
      canvases: document.querySelectorAll("canvas").length,
      face: document.getElementById("face").getBoundingClientRect().toJSON(),
    }));
    assert.ok(init.version.includes("2.3.0-rc4"), `${vp.name}: version ${init.version}`);
    assert.strictEqual(init.awarenessEnabled, false, `${vp.name}: awareness must default off`);
    assert.strictEqual(init.cameraLive, false);
    assert.strictEqual(init.hudHidden, true);
    assert.strictEqual(init.propCount, 16);
    pass(`${vp.name}: loads rc2 with awareness off by default`);

    // Isolate per-run Life Modes state so repeated synthetic runs start fresh.
    const baseProfile = "browserprops-" + vp.name + "-" + Date.now();
    await page.evaluate((prof) => {
      KPC.settings.profileId = prof;
      KPC.saveSettings(KPC.settings);
    }, baseProfile);

    for (const id of PROPS) {
      await page.evaluate(() => window.KPC.cancelFaceProp());
      const before = await faceHash(page);
      const triggered = await page.evaluate((propId) => window.KPC.triggerFaceProp(propId, { force: true, silent: true, source: "test" }), id);
      assert.strictEqual(triggered, true, `${vp.name}/${id}: trigger rejected`);
      await page.waitForTimeout(520);
      const active = await page.evaluate(() => window.KPC.facePropActive());
      assert.ok(active && active.id === id, `${vp.name}/${id}: active prop mismatch ${JSON.stringify(active)}`);
      const during = await faceHash(page);
      assert.notStrictEqual(during, before, `${vp.name}/${id}: main #face canvas did not change`);
      const afterCanvases = await page.evaluate(() => document.querySelectorAll("canvas").length);
      assert.strictEqual(afterCanvases, init.canvases, `${vp.name}/${id}: prop created a preview canvas/widget`);
      if (vp.name === "desktop") {
        await shot(page, `desktop-prop-${id}.png`);
      } else if (["burger", "cheers", "cake", "notes", "celebrate"].includes(id)) {
        await shot(page, `${vp.name}-prop-${id}.png`);
      }
      await page.evaluate(() => window.KPC.cancelFaceProp());
    }
    pass(`${vp.name}: all 16 props animate on the main #face canvas (no preview widgets)`);

    // ---------- immersive social modes + preserved modes ----------
    for (const id of ["dining", "party", "pet"]) {
      await page.evaluate((m) => window.KPCModes.switchTo(m), id);
      await page.waitForTimeout(450);
      const st = await page.evaluate(() => {
        const face = document.getElementById("face").getBoundingClientRect();
        const panel = document.getElementById("lifeModePanel").getBoundingClientRect();
        return {
          stage: document.body.dataset.lifeModeStage,
          view: window.KPCModes.getView(),
          face: { top: face.top, bottom: face.bottom, width: face.width, height: face.height },
          panel: { top: panel.top, bottom: panel.bottom, height: panel.height, width: panel.width, left: panel.left },
          cornerHidden: document.getElementById("lifeCompanionBtn").hidden,
          activeProp: window.KPC.facePropActive(),
          overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        };
      });
      assert.strictEqual(st.stage, "immersive", `${vp.name}/${id}: not immersive`);
      assert.strictEqual(st.view, "panel");
      assert.strictEqual(st.cornerHidden, true, `${vp.name}/${id}: corner face visible in immersive mode`);
      assert.ok(st.face.width >= 180, `${vp.name}/${id}: face too small ${st.face.width}`);
      if (!(st.panel.bottom >= vp.height - 4)) {
        const dbg = await page.evaluate(() => ({ innerH: innerHeight, innerW: innerWidth, scrollY, docH: document.documentElement.scrollHeight, rect: document.getElementById("lifeModePanel").getBoundingClientRect().toJSON(), cs: (({ position, top, bottom, inset, transform }) => ({ position, top, bottom, inset, transform }))(getComputedStyle(document.getElementById("lifeModePanel"))) }));
        assert.fail(`${vp.name}/${id}: dock not anchored to bottom (${st.panel.bottom}/${vp.height}) ${JSON.stringify(dbg)}`);
      }
      assert.ok(st.panel.top >= st.face.bottom - 6, `${vp.name}/${id}: dock overlaps face (${st.panel.top} < ${st.face.bottom})`);
      assert.strictEqual(st.activeProp, null, `${vp.name}/${id}: previous prop bled into new mode`);
      assert.strictEqual(st.overflow, false, `${vp.name}/${id}: horizontal overflow`);
      pass(`${vp.name}/${id}: immersive dock below large main face, clean transition`);
      await shot(page, `${vp.name}-mode-${id}.png`);
    }

    // Dining bite -> burger on main face while in immersive dock.
    await page.evaluate(() => window.KPCModes.switchTo("dining"));
    await page.waitForTimeout(420);
    await page.locator("#lifeModeContent button", { hasText: /Take a bite/i }).first().click();
    await page.waitForTimeout(650);
    let active = await page.evaluate(() => window.KPC.facePropActive());
    assert.ok(active && active.id === "burger" && active.source === "dining", `${vp.name}: dining bite did not animate burger on main face`);
    await shot(page, `${vp.name}-dining-bite.png`);
    // Party cake.
    await page.evaluate(() => window.KPCModes.switchTo("party"));
    await page.waitForTimeout(420);
    assert.strictEqual(await page.evaluate(() => window.KPC.facePropActive()), null);
    await page.locator("#lifeModeContent button", { hasText: /Birthday cake/i }).first().click();
    await page.waitForTimeout(750);
    active = await page.evaluate(() => window.KPC.facePropActive());
    assert.ok(active && active.id === "cake", `${vp.name}: party cake prop missing`);
    await shot(page, `${vp.name}-party-cake.png`);
    // Pet action.
    await page.evaluate(() => window.KPCModes.switchTo("pet"));
    await page.waitForTimeout(420);
    await page.locator("#petAct-pet").click();
    await page.waitForTimeout(650);
    active = await page.evaluate(() => window.KPC.facePropActive());
    assert.ok(active && active.id === "pet", `${vp.name}: pet prop missing ${JSON.stringify(active)}`);
    await page.evaluate(() => window.KPC.cancelFaceProp());

    for (const id of ["bedtime", "date", "kitchen", "study"]) {
      await page.evaluate((m) => window.KPCModes.switchTo(m), id);
      await page.waitForTimeout(400);
      const st = await page.evaluate(() => ({
        stage: document.body.dataset.lifeModeStage,
        faceW: document.getElementById("face").getBoundingClientRect().width,
        text: document.getElementById("lifeModeContent").innerText.length,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
      }));
      assert.strictEqual(st.stage, "corner", `${vp.name}/${id}: should keep corner companion stage`);
      assert.ok(st.faceW <= 120, `${vp.name}/${id}: corner face too large ${st.faceW}`);
      assert.ok(st.text > 60, `${vp.name}/${id}: content missing`);
      assert.strictEqual(st.overflow, false, `${vp.name}/${id}: overflow`);
    }
    pass(`${vp.name}: Bedtime/Date/Kitchen/Study preserved (corner companion, content, no overflow)`);
    await page.evaluate(() => window.KPCModes.exitMode());
    await page.waitForTimeout(350);
    const exited = await page.evaluate(() => ({
      active: window.KPCModes.activeMode(),
      stage: document.body.dataset.lifeModeStage || null,
      faceW: document.getElementById("face").getBoundingClientRect().width,
    }));
    assert.strictEqual(exited.active, null);
    assert.strictEqual(exited.stage, null);
    assert.ok(Math.abs(exited.faceW - vp.width) <= 2, `${vp.name}: main face not restored (${exited.faceW})`);

    // ---------- Smart Awareness flow (desktop only, fake camera + mocked LAN scene) ----------
    if (vp.name === "desktop") {
      const profile = "awtest-" + Date.now();
      await page.evaluate(() => window.KPCModes.exitMode());
      await page.waitForTimeout(200);
      await page.evaluate((prof) => {
        KPC.settings.quietHoursStart = 0;
        KPC.settings.quietHoursEnd = 0;
        KPC.settings.profileId = prof;
        KPC.settings.awarenessEnabled = false;
        KPC.settings.awarenessDeep = true;
        KPC.settings.awarenessSpeech = false;
        KPC.saveSettings(KPC.settings);
      }, profile);

      // Panel + manual prop trigger on main face.
      await page.click("#awarenessBtn");
      await page.waitForSelector("#awarenessPanel:not([hidden])");
      const panelInfo = await page.evaluate(() => ({
        buttons: document.querySelectorAll("#awPropGrid button").length,
        enabled: document.getElementById("awEnabled").checked,
        text: document.getElementById("awarenessPanel").innerText,
      }));
      assert.strictEqual(panelInfo.buttons, 16);
      assert.strictEqual(panelInfo.enabled, false);
      assert.ok(/no recording, no cloud, no person ID, never\s+Station inference/i.test(panelInfo.text), "privacy wording missing");
      await page.click('#awPropGrid button[data-prop="curious"]');
      await page.waitForTimeout(350);
      assert.strictEqual((await page.evaluate(() => window.KPC.facePropActive())).id, "curious", "panel button did not animate main face");
      await page.evaluate(() => window.KPC.cancelFaceProp());
      await shot(page, "desktop-awareness-panel.png");
      pass("awareness panel triggers main-face props and shows privacy wording");

      // Enable opt-in awareness; no silent camera start.
      await page.check("#awEnabled");
      await page.waitForTimeout(300);
      let hud = await page.evaluate(() => ({
        hidden: document.getElementById("awarenessHud").hidden,
        state: document.getElementById("awarenessHud").dataset.state,
        camera: document.getElementById("awarenessHud").dataset.camera,
        text: document.getElementById("awarenessHudText").textContent,
        held: KPC.presence.stats().hardwareHeld,
        liveCapture: KPC.presence.stats().liveCapture,
      }));
      assert.strictEqual(hud.hidden, false, "HUD must show when awareness is on");
      assert.strictEqual(hud.state, "ready");
      assert.strictEqual(hud.camera, "off");
      assert.strictEqual(hud.held, false, "enabling awareness must not silently start camera");
      pass("awareness opt-in shows visible HUD without starting camera");

      await page.evaluate(() => window.KPC.awareness.setPanelOpen(false));
      // Turn camera on explicitly (same path as camera button).
      await page.evaluate(() => window.KPC.setCameraEnabled(true));
      await page.waitForFunction(() => window.KPC.awareness.isCameraLive(), null, { timeout: 12000 });
      await page.waitForTimeout(400);
      hud = await page.evaluate(() => ({
        state: document.getElementById("awarenessHud").dataset.state,
        camera: document.getElementById("awarenessHud").dataset.camera,
        held: KPC.presence.stats().hardwareHeld,
        liveCapture: KPC.presence.stats().liveCapture,
        recording: KPC.presence.stats().recording,
        camInd: document.getElementById("camInd").dataset.on,
        tracks: KPC.presence.stats().trackStates,
      }));
      assert.strictEqual(hud.state, "live");
      assert.strictEqual(hud.camera, "on");
      assert.strictEqual(hud.held, true);
      assert.strictEqual(hud.liveCapture, true);
      assert.strictEqual(hud.recording, false);
      assert.strictEqual(hud.camInd, "1");
      assert.ok(hud.tracks.length >= 1 && hud.tracks.every((t) => t.readyState === "live"), "camera tracks should be live during session");
      pass("camera session visibly indicated in HUD and hardware held (no recording)");

      // Temporal evidence: first observation does not trigger, second triggers "read".
      await page.evaluate(() => { window.KPC.awareness.engine.reset(); window.KPC.cancelFaceProp(); });
      const callsBefore = sceneCalls;
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(1350);
      let activeNow = await page.evaluate(() => window.KPC.facePropActive());
      assert.strictEqual(activeNow, null, "first observation must not trigger an action");
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(250);
      activeNow = await page.evaluate(() => ({ active: window.KPC.facePropActive(), status: KPC.awareness.getStatus() }));
      assert.ok(sceneCalls - callsBefore >= 2, "scene endpoint should be called by tickOnce");
      assert.ok(sceneBodies.length && sceneBodies.every((b) => b.bytes > 500), "multipart frame should be sent transiently");
      assert.ok(activeNow.active && activeNow.active.id === "read" && String(activeNow.active.source).startsWith("awareness"), "stable book context should animate read prop: " + JSON.stringify(activeNow.active));
      assert.ok(JSON.stringify(activeNow.status.recentLog).includes("read"), "trigger should be logged");
      await page.waitForTimeout(350);
      await shot(page, "desktop-awareness-book-read.png");
      await page.evaluate(() => window.KPC.cancelFaceProp());
      pass("temporal evidence + mocked LAN vision triggers book/read prop on main face");

      // Speech interruption: no prop while speaking; resumes after conversation.
      await page.evaluate(() => { window.KPC.awareness.engine.reset(); window.KPC.face.setState("speaking"); });
      await page.waitForTimeout(200);
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(1350);
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(250);
      let speechState = await page.evaluate(() => ({ active: window.KPC.facePropActive(), status: KPC.awareness.getStatus().statusText }));
      assert.strictEqual(speechState.active, null, "must not interrupt speech");
      assert.ok(/conversation/i.test(speechState.status), "status should say conversation: " + speechState.status);
      await page.evaluate(() => window.KPC.face.setState("idle"));
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(300);
      speechState = await page.evaluate(() => window.KPC.facePropActive());
      assert.ok(speechState && speechState.id === "read", "should resume after speech ends");
      await page.evaluate(() => window.KPC.cancelFaceProp());
      pass("speech interruption blocks actions, then resumes after conversation");

      // Offline LAN worker: no guessing, local cues only.
      sceneMode = "offline";
      await page.evaluate(() => window.KPC.awareness.engine.reset());
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(1350);
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(250);
      const offlineState = await page.evaluate(() => ({ active: window.KPC.facePropActive(), status: KPC.awareness.getStatus().statusText }));
      assert.strictEqual(offlineState.active, null, "offline worker must not produce scene actions");
      assert.ok(/offline|local cues|no guessing/i.test(offlineState.status), "offline status unclear: " + offlineState.status);
      sceneMode = "book";
      pass("offline LAN vision worker leaves local cues only (no guessing)");

      // Low light local cue -> soft yawn in late evening (actual local clock is 23:xx).
      await page.evaluate(() => window.KPC.awareness.engine.reset());
      await page.evaluate(() => window.KPC.awareness.processObservation({ scene: "unknown", confidence: 0.1 }, { lowLight: true, luma: 0.05 }));
      await page.waitForTimeout(1350);
      await page.evaluate(() => window.KPC.awareness.processObservation({ scene: "unknown", confidence: 0.1 }, { lowLight: true, luma: 0.05 }));
      await page.waitForTimeout(250);
      let lowState = await page.evaluate(() => ({ active: window.KPC.facePropActive(), status: KPC.awareness.getStatus().statusText }));
      assert.strictEqual(lowState.active && lowState.active.id, "yawn", "sustained dim room should give a soft yawn in the evening: " + JSON.stringify(lowState));
      await shot(page, "desktop-awareness-lowlight-yawn.png");
      await page.evaluate(() => window.KPC.cancelFaceProp());
      pass("low light local cue gives soft yawn only after sustained evidence");

      // Manual override: mute automatic actions, then restore.
      await page.evaluate(() => window.KPC.awareness.engine.reset());
      await page.evaluate(() => window.KPC.awareness.engine.setOverride({ activity: "none" }));
      await page.evaluate(() => window.KPC.awareness.processObservation({ scene: "book", confidence: 0.92 }, {}));
      await page.waitForTimeout(1350);
      await page.evaluate(() => window.KPC.awareness.processObservation({ scene: "book", confidence: 0.92 }, {}));
      await page.waitForTimeout(250);
      let overrideState = await page.evaluate(() => ({ active: window.KPC.facePropActive(), status: KPC.awareness.getStatus().statusText }));
      assert.strictEqual(overrideState.active, null, "override none must mute automatic actions");
      assert.ok(/override|muted/i.test(overrideState.status), "override status: " + overrideState.status);
      await page.evaluate(() => window.KPC.awareness.engine.clearOverride());
      await page.evaluate(() => window.KPC.awareness.engine.reset());
      pass("manual activity override mutes automatic actions");

      // Room learning from confirmed examples: numeric signature only, no images.
      await page.evaluate(() => window.KPC.awareness.setPanelOpen(true));
      await page.waitForTimeout(250);
      await page.click("#awCaptureBtn");
      await page.waitForFunction(() => !document.getElementById("awRoomConfirm").disabled, null, { timeout: 8000 });
      await page.fill("#awRoomName", "Test Kitchen");
      await page.fill("#awRoomTags", "kitchen");
      await page.click("#awRoomConfirm");
      await page.waitForFunction(() => /Saved “Test Kitchen”/.test(document.getElementById("awSampleStatus").textContent), null, { timeout: 8000 });
      await page.click("#awCaptureBtn");
      await page.waitForFunction(() => !document.getElementById("awRoomConfirm").disabled, null, { timeout: 8000 });
      await page.fill("#awRoomName", "Test Kitchen");
      await page.click("#awRoomConfirm");
      await page.waitForFunction(() => /2 confirmed examples/.test(document.getElementById("awSampleStatus").textContent), null, { timeout: 8000 });
      const stored = await page.evaluate(async (prof) => {
        const r = await KPC.api("/api/awareness/rooms?profile_id=" + encodeURIComponent(prof));
        return r.rooms.map((x) => ({ id: x.id, name: x.name, count: x.examples_count, featuresNumeric: x.features.every((v) => typeof v === "number"), storesImages: x.stores_images, rawFrames: x.raw_frames_stored, examples: x.examples.length, blob: JSON.stringify(x) }));
      }, profile);
      assert.strictEqual(stored.length, 1, "expected one learned room");
      assert.strictEqual(stored[0].name, "Test Kitchen");
      assert.strictEqual(stored[0].count, 2);
      assert.strictEqual(stored[0].featuresNumeric, true);
      assert.strictEqual(stored[0].storesImages, false);
      assert.strictEqual(stored[0].rawFrames, 0);
      assert.ok(!/data:image|\/9j\/|base64/i.test(stored[0].blob), "room record must not contain image data");
      // Matching happens on the next local sample; reset engine and tick once.
      await page.evaluate(() => { window.KPC.awareness.engine.reset(); });
      await page.evaluate(() => window.KPC.awareness.tickOnce({ forceDeep: true }));
      await page.waitForTimeout(300);
      const matchText = await page.locator("#awRoomMatch").innerText();
      assert.ok(/Test Kitchen/.test(matchText) && /learned, 2 examples/.test(matchText), "room should be recognized with supported evidence: " + matchText);
      await shot(page, "desktop-awareness-room-learned.png");
      await page.click("#awWrongRoom");
      await page.waitForTimeout(200);
      assert.ok(/overridden by you|not assume/i.test(await page.locator("#awRoomMatch").innerText()), "wrong-room override should clear the match");
      await page.evaluate(() => window.KPC.awareness.setPanelOpen(false));
      // Cleanup the learned room record for this test profile.
      await page.evaluate(async (prof) => {
        const r = await KPC.api("/api/awareness/rooms?profile_id=" + encodeURIComponent(prof));
        for (const room of r.rooms) {
          await KPC.api("/api/awareness/rooms/" + encodeURIComponent(room.id) + "?profile_id=" + encodeURIComponent(prof), { method: "DELETE" });
        }
      }, profile);
      pass("room learning saves 2 confirmed numeric examples, matches with evidence, allows room override, stores no images");

      // Instant stop: HUD Stop turns awareness off and releases camera hardware.
      await page.evaluate(() => window.KPC.awareness.engine.reset());
      await page.click("#awarenessHudStop");
      await page.waitForTimeout(600);
      const stopped = await page.evaluate(() => ({
        enabled: KPC.awareness.isEnabled(),
        setting: KPC.settings.awarenessEnabled,
        camLive: KPC.awareness.isCameraLive(),
        hudHidden: document.getElementById("awarenessHud").hidden,
        held: KPC.presence.stats().hardwareHeld,
        liveCapture: KPC.presence.stats().liveCapture,
        camInd: document.getElementById("camInd").dataset.on,
        timer: KPC.awareness._debug().timer,
      }));
      assert.strictEqual(stopped.enabled, false);
      assert.strictEqual(stopped.setting, false);
      assert.strictEqual(stopped.camLive, false);
      assert.strictEqual(stopped.hudHidden, true);
      assert.strictEqual(stopped.held, false, "camera hardware must be released after instant stop");
      assert.strictEqual(stopped.liveCapture, false);
      assert.strictEqual(stopped.camInd, "0");
      assert.strictEqual(stopped.timer, false, "awareness timer must stop");
      pass("HUD Stop instantly stops awareness, clears timer and releases camera");

      // Reload with awareness enabled but camera off: HUD shows ready, no silent camera start.
      await page.evaluate(() => {
        KPC.settings.awarenessEnabled = true;
        KPC.settings.cameraEnabled = false;
        KPC.saveSettings(KPC.settings);
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitReady(page);
      await page.waitForTimeout(500);
      const reloaded = await page.evaluate(() => ({
        enabled: KPC.awareness.isEnabled(),
        camLive: KPC.awareness.isCameraLive(),
        held: KPC.presence.stats().hardwareHeld,
        hudHidden: document.getElementById("awarenessHud").hidden,
        hudState: document.getElementById("awarenessHud").dataset.state,
        camInd: document.getElementById("camInd").dataset.on,
      }));
      assert.strictEqual(reloaded.enabled, true, "opt-in enabled state should persist");
      assert.strictEqual(reloaded.camLive, false, "reload must not silently start camera");
      assert.strictEqual(reloaded.held, false, "no camera hardware on reload");
      assert.strictEqual(reloaded.camInd, "0");
      assert.strictEqual(reloaded.hudHidden, false);
      assert.strictEqual(reloaded.hudState, "ready");
      await page.evaluate(() => window.KPC.awareness.stopAll());
      await page.waitForTimeout(250);
      pass("reload keeps opt-in state but never silently starts camera");
    }

    assert.strictEqual(errors.length, 0, `${vp.name} page errors: ${errors.join("; ")}`);
    allErrors.push(...errors);
    await ctx.close();
  }

  await browser.close();
  assert.strictEqual(allErrors.length, 0, allErrors.join("; "));
  console.log(`\nbrowser_awareness_faceprops_23x: ${results.length} groups / ${checkCount} checks passed`);
})().catch((e) => {
  console.error("BROWSER AWARENESS TEST FAILED:", e);
  process.exit(1);
});
