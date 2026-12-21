/* Node test for Pocket Arcade game logic (no DOM/network needed). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
const store = new Map();
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "web", "js", "arcade.js"), "utf8"));
const {
  JumpGame, PongGame, EchoGame, ChampGame, BlinkGame, CodebreakerGame, GravityWellGame, LightsOutGame,
  classifyMotion, CHAMP_TITLE, W, H,
} = global.KPCArcade;

// ---------- Eye Jump ----------
const jumpEvents = [];
const j = new JumpGame({ rng: () => 0.5, onGameOver: (s, b, nr) => jumpEvents.push({ s, b, nr }) });
assert.strictEqual(j.jump(), true, "first jump accepted");
assert.strictEqual(j.jump(), false, "no double jump");
for (let i = 0; i < 10; i++) j.update(1 / 60);
j.reset();
assert.strictEqual(j.over, false);
j.player.x = 108;
j.obstacles = [{ x: 108, y: 290, w: 30, h: 40, passed: false }];
j.update(0.016);
assert.strictEqual(j.over, true, "block collision ends game");
assert.strictEqual(jumpEvents.length, 1);
j.reset();
j.jump();
for (let i = 0; i < 8; i++) j.update(0.033);
assert.ok(j.player.y < 294, "player rises off the ground");

// ---------- Glow Pong ----------
const pongEvents = [];
const p = new PongGame({ rng: () => 0.5, onGameOver: (w) => pongEvents.push(w) });
p.setPaddle(-9);
assert.strictEqual(p.playerX, p.pw / 2);
p.setPaddle(9);
assert.strictEqual(p.playerX, W - p.pw / 2);
p.setPaddle(0.5);
assert.strictEqual(p.playerX, W / 2);
p.ball = { x: p.playerX, y: p.playerY - 2, r: 8, vx: 0, vy: 120 };
p.update(0.016);
assert.ok(p.ball.vy < 0, "ball bounces off player paddle");
p.ball = { x: W / 2, y: H + 20, r: 8, vx: 0, vy: 120 };
p.update(0.016);
assert.strictEqual(p.aiScore, 1, "AI gets a point when ball passes bottom");
for (let i = 0; i < 6; i++) {
  p.ball = { x: W / 2, y: H + 20, r: 8, vx: 0, vy: 120 };
  p.update(0.016);
}
assert.strictEqual(p.over, true, "game ends at 7");
assert.strictEqual(p.winner, "ai");
assert.deepStrictEqual(pongEvents, ["ai"]);
p.reset();
assert.strictEqual(p.over, false);
assert.strictEqual(p.playerScore, 0);

// ---------- Echo Lights ----------
const e = new EchoGame({ rng: () => 0.1 });
assert.deepStrictEqual(e.nextRound(), [0]);
e.beginInput();
assert.strictEqual(e.press(0), "complete");
assert.strictEqual(e.score, 1);
assert.strictEqual(e.level, 2);
const seq = e.nextRound();
assert.strictEqual(seq.length, 2);
e.beginInput();
assert.strictEqual(e.press(seq[0]), "ok");
assert.strictEqual(e.press((seq[0] + 1) % 4), "wrong");
assert.strictEqual(e.phase, "over");
assert.strictEqual(store.get("kpc.arcade.best.echo"), "1");

// ---------- Invisible Champ: practice -> slower first round -> faster rematch ----------
const practiceEvents = [];
const stageEvents = [];
let endSummary = null;
const cg = new ChampGame({
  rng: () => 0.99,
  duration: 2,
  practiceLimit: 1.0,
  firstWindow: 1.5,
  rematchWindow: 0.95,
  onPractice: (ok) => practiceEvents.push(ok),
  onStage: (s) => stageEvents.push(s),
  onGameOver: (s) => { endSummary = s; },
});
assert.strictEqual(cg.stage, "practice");
assert.ok(cg.cue && cg.cue.practice, "opening has a quick practice cue");
assert.strictEqual(cg.score, 0);
assert.strictEqual(cg.pose("lean").result, "practice-retry", "wrong practice pose just asks to try again");
assert.strictEqual(practiceEvents.pop(), false);
assert.strictEqual(cg.pose(cg.cue.pose).result, "practice-hit");
assert.strictEqual(practiceEvents.pop(), true);
for (let i = 0; i < 10; i++) cg.update(0.05);
assert.strictEqual(cg.stage, "first", "practice leads into the slower first round");
assert.strictEqual(cg.window, 1.5);
let guard = 0;
while (!cg.cue && guard++ < 100) cg.update(0.05);
assert.ok(cg.cue && !cg.cue.practice, "first round cue appears");
cg.postCue("lean");
let r = cg.pose("lean");
assert.strictEqual(r.result, "hit");
assert.strictEqual(r.points, 100);
cg.postCue("duck");
for (let i = 0; i < 7; i++) cg.update(0.05);
r = cg.pose("duck");
assert.strictEqual(r.points, 70);
cg.postCue("big");
r = cg.pose("duck");
assert.strictEqual(r.result, "wrong");
cg.postCue("lean");
for (let i = 0; i < 26; i++) cg.update(0.05);
assert.ok(cg.stats.misses >= 1, "slow response is a miss");
guard = 0;
while (!cg.over && guard++ < 200) cg.update(0.05);
assert.ok(cg.over, "first round ends");
assert.strictEqual(cg.title, CHAMP_TITLE);
assert.ok(CHAMP_TITLE.includes("Heavyweight Champion"));
assert.ok(endSummary && endSummary.score >= 170);
assert.strictEqual(endSummary.newRecord, true);
assert.strictEqual(cg.stage, "first");
assert.strictEqual(store.get("kpc.arcade.best.invisiblechamp"), String(cg.score));
const firstBest = cg.best;
assert.strictEqual(cg.rematch(), true, "faster rematch starts after round end");
assert.strictEqual(cg.stage, "rematch");
assert.strictEqual(cg.over, false);
assert.strictEqual(cg.score, 0);
assert.strictEqual(cg.window, 0.95, "rematch uses a faster cue window");
assert.deepStrictEqual(stageEvents, ["first", "rematch"]);
guard = 0;
while (!cg.cue && guard++ < 100) cg.update(0.05);
assert.ok(cg.cue && !cg.cue.practice);
cg.postCue("big");
r = cg.pose("big");
assert.strictEqual(r.result, "hit");
guard = 0;
while (!cg.over && guard++ < 200) cg.update(0.05);
assert.ok(cg.over);
assert.strictEqual(cg.stage, "rematch");
assert.strictEqual(cg.best, Math.max(firstBest, cg.score), "best score sticks across rematch");
// A lower-scoring first round keeps the saved best.
const low = new ChampGame({ rng: () => 0.5, duration: 1, practiceLimit: 0.05 });
for (let i = 0; i < 20; i++) low.update(0.05); // practice timeout -> first round
assert.strictEqual(low.stage, "first");
guard = 0;
while (!low.over && guard++ < 100) low.update(0.05);
assert.strictEqual(low.newRecord, false);
assert.strictEqual(low.best, cg.best);
// On-device motion helper: lean, duck, big.
const mw = 40;
const mh = 30;
const dark = new Array(mw * mh).fill(0);
function frameRegion(x0, x1, y0, y1) {
  const a = dark.slice();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * mw + x] = 120;
  return a;
}
assert.strictEqual(classifyMotion(dark, frameRegion(32, 40, 8, 16), mw, mh).hint, "lean");
assert.strictEqual(classifyMotion(dark, frameRegion(10, 30, 21, 30), mw, mh).hint, "duck");
assert.strictEqual(classifyMotion(dark, frameRegion(4, 36, 0, 15), mw, mh).hint, "big");

// ---------- Beat the Blink ----------
const blinkMisses = [];
const blink = new BlinkGame({ rng: () => 0.5, rounds: 5, minDelay: 0.1, maxDelay: 0.1, onMiss: () => blinkMisses.push(1) });
blink.start();
assert.strictEqual(blink.phase, "wait");
assert.strictEqual(blink.tap().result, "early", "early tap is a false start");
assert.strictEqual(blink.falseStarts, 1);
for (let i = 0; i < 20 && blink.phase !== "wait"; i++) blink.update(0.05);
assert.strictEqual(blink.phase, "wait");
for (let round = 0; round < 5; round++) {
  guard = 0;
  while (blink.phase === "wait" && guard++ < 100) blink.update(0.02);
  assert.strictEqual(blink.phase, "go");
  for (let i = 0; i < 4; i++) blink.update(0.025); // ~100 ms
  const res = blink.tap();
  assert.ok(res.result === "hit" || res.result === "done");
  if (round < 4) {
    for (let i = 0; i < 30 && blink.phase !== "wait"; i++) blink.update(0.05);
  }
}
assert.strictEqual(blink.phase, "over");
assert.strictEqual(blink.times.length, 5);
assert.ok(blink.average >= 50 && blink.average <= 200, "average computed from five reactions: " + blink.average);
assert.strictEqual(blink.newRecord, true);
assert.strictEqual(store.get("kpc.arcade.best.blink"), String(blink.average));
const blinkSlow = new BlinkGame({ rng: () => 0.5, rounds: 5, minDelay: 0.05, maxDelay: 0.05 });
blinkSlow.start();
for (let round = 0; round < 5; round++) {
  guard = 0;
  while (blinkSlow.phase === "wait" && guard++ < 100) blinkSlow.update(0.02);
  assert.strictEqual(blinkSlow.phase, "go");
  guard = 0;
  while (blinkSlow.phase === "go" && guard++ < 100) blinkSlow.update(0.05);
  assert.strictEqual(blinkSlow.phase, "miss");
  for (let i = 0; i < 20 && blinkSlow.phase !== "wait"; i++) blinkSlow.update(0.05);
}
assert.ok(blinkSlow.misses >= 1, "no response counts as a miss");

// ---------- Pocket Codebreaker (duplicate scoring + win/lose) ----------
assert.deepStrictEqual(CodebreakerGame.scoreGuess([0, 0, 1, 2], [0, 2, 2, 2]), { exact: 2, partial: 0 });
assert.deepStrictEqual(CodebreakerGame.scoreGuess([0, 0, 1, 2], [1, 2, 2, 0]), { exact: 0, partial: 3 });
assert.deepStrictEqual(CodebreakerGame.scoreGuess([1, 1, 1, 1], [1, 1, 2, 2]), { exact: 2, partial: 0 });
assert.deepStrictEqual(CodebreakerGame.scoreGuess([0, 1, 2, 3], [3, 2, 1, 0]), { exact: 0, partial: 4 });
let seqIdx = 0;
const secretSeq = [0.1, 0.3, 0.5, 0.7];
const cb = new CodebreakerGame({ rng: () => secretSeq[seqIdx++ % secretSeq.length] });
assert.deepStrictEqual(cb.secret, [0, 1, 3, 4]);
cb.addSymbol(0); cb.addSymbol(0); cb.addSymbol(0);
assert.strictEqual(cb.submit().result, "need", "needs four symbols");
cb.removeSymbol();
cb.clearGuess();
assert.strictEqual(cb.current.length, 0);
for (let i = 0; i < 8; i++) {
  // wrong guess each time (all zeros unless secret is all zeros)
  cb.addSymbol(0); cb.addSymbol(0); cb.addSymbol(0); cb.addSymbol(0);
  if (i === 0) assert.strictEqual(cb.guesses.length, 0);
  const out = cb.submit();
  if (i < 7) assert.strictEqual(out.result, "continue");
  else assert.strictEqual(out.result, "lose");
}
assert.strictEqual(cb.over, true);
assert.strictEqual(cb.won, false);
assert.deepStrictEqual(cb.secret, [0, 1, 3, 4]);
seqIdx = 0;
const cbWin = new CodebreakerGame({ rng: () => secretSeq[seqIdx++ % secretSeq.length] });
for (const s of cbWin.secret) cbWin.addSymbol(s);
const winOut = cbWin.submit();
assert.strictEqual(winOut.result, "win");
assert.strictEqual(winOut.guesses, 1);
assert.strictEqual(winOut.newRecord, true);
assert.strictEqual(store.get("kpc.arcade.best.codebreaker"), "1");
seqIdx = 0;
const cbSlower = new CodebreakerGame({ rng: () => secretSeq[seqIdx++ % secretSeq.length] });
for (let g = 0; g < 2; g++) {
  for (let c = 0; c < 4; c++) cbSlower.addSymbol((c + g) % 6 === 0 ? 0 : (c + g) % 6);
  const out = cbSlower.submit();
  if (out.result === "win") break;
}
// Force a 2-guess win regardless of first accidental guess.
if (!cbSlower.over) {
  for (const s of cbSlower.secret) cbSlower.addSymbol(s);
  cbSlower.submit();
}
assert.strictEqual(cbSlower.best, 1, "fewest guesses kept as best");

// ---------- Gravity Well ----------
const gravEvents = { collect: 0, hit: 0, over: null };
const grav = new GravityWellGame({
  rng: () => 0.5,
  onCollect: () => gravEvents.collect++,
  onHit: () => gravEvents.hit++,
  onGameOver: (s, b, nr) => { gravEvents.over = { s, b, nr }; },
});
assert.strictEqual(grav.lane, 1);
assert.strictEqual(grav.switchLane(), 2);
assert.strictEqual(grav.switchLane(), 0);
assert.strictEqual(grav.switchLane(), 1);
assert.strictEqual(grav._pace().debrisChance, 0, "first two laps have no debris");
grav.spawn("light", grav.lane, 0.05);
grav.update(0.01);
assert.strictEqual(grav.collected, 1);
assert.ok(grav.score > 0);
for (let i = 0; i < 3; i++) {
  grav.invuln = 0;
  grav.spawn("debris", grav.lane, 0.05);
  grav.update(0.01);
}
assert.strictEqual(grav.hits, 3);
assert.strictEqual(grav.lives, 0);
assert.strictEqual(grav.over, true);
assert.ok(gravEvents.over && gravEvents.over.s === grav.score);
assert.strictEqual(gravEvents.over.nr, true);
assert.strictEqual(store.get("kpc.arcade.best.gravity"), String(grav.score));
const gravLate = new GravityWellGame({ rng: () => 0.5 });
gravLate.lap = 5;
const paceLate = gravLate._pace();
assert.ok(paceLate.speed > 1.35, "pace increases after opening laps");
assert.ok(paceLate.debrisChance > 0, "debris appears after opening laps");
assert.ok(paceLate.spawnEvery < 1.35, "spawns speed up after opening laps");

// ---------- Lights Out (solvable boards, 3x3 -> 5x5 unlock, fewest moves) ----------
function solveLights(board) {
  const n = board.length;
  function flip(b, r, c) {
    for (const [dr, dc] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < n && cc >= 0 && cc < n) b[rr][cc] ^= 1;
    }
  }
  for (let mask = 0; mask < (1 << n); mask++) {
    const b = board.map((row) => row.slice());
    const presses = [];
    for (let c = 0; c < n; c++) if ((mask >> c) & 1) { flip(b, 0, c); presses.push([0, c]); }
    for (let r = 1; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (b[r - 1][c] === 1) { flip(b, r, c); presses.push([r, c]); }
      }
    }
    const dark = b.every((row) => row.every((v) => v === 0));
    if (dark) return presses;
  }
  return null;
}
for (const key of ["kpc.arcade.flag.lightsout.unlocked5", "kpc.arcade.best.lightsout.3", "kpc.arcade.best.lightsout.5"]) store.delete(key);
const loLocked = new LightsOutGame({ rng: () => 0.3 });
assert.strictEqual(loLocked.size, 3);
assert.strictEqual(loLocked.unlocked5, false);
assert.strictEqual(loLocked.startChallenge(), false, "5x5 starts locked");
const lo = new LightsOutGame({ rng: () => 0.3 });
assert.strictEqual(lo.size, 3);
assert.ok(lo.countLit() > 0, "generated 3x3 board has lights on");
const solve3 = solveLights(lo.board);
assert.ok(solve3 && solve3.length > 0, "3x3 board is solvable");
let loOut = null;
for (const [r, c] of solve3) loOut = lo.press(r, c);
assert.strictEqual(lo.over, true);
assert.strictEqual(lo.won, true);
assert.strictEqual(loOut.result, "win");
assert.strictEqual(loOut.newRecord, true);
assert.strictEqual(lo.unlocked5, true);
assert.strictEqual(loOut.unlockedNow, true);
assert.strictEqual(store.get("kpc.arcade.flag.lightsout.unlocked5"), "1");
assert.strictEqual(store.get("kpc.arcade.best.lightsout.3"), String(solve3.length));
assert.strictEqual(lo.startChallenge(), true, "5x5 unlocks after 3x3 clear");
assert.strictEqual(lo.size, 5);
assert.strictEqual(lo.moves, 0);
assert.ok(lo.countLit() > 0, "generated 5x5 board has lights on");
const solve5 = solveLights(lo.board);
assert.ok(solve5, "5x5 board is solvable");
let lo5Out = null;
for (const [r, c] of solve5) lo5Out = lo.press(r, c);
assert.strictEqual(lo5Out.result, "win");
assert.strictEqual(lo5Out.newRecord, true);
assert.strictEqual(store.get("kpc.arcade.best.lightsout.5"), String(solve5.length));
assert.strictEqual(lo.unlockedNow, false);
// Restart keeps board size; 3x3 restart resets moves.
lo.startBoard(3);
assert.strictEqual(lo.size, 3);
assert.strictEqual(lo.moves, 0);
assert.strictEqual(lo.over, false);
assert.strictEqual(lo.best, solve3.length);
// A fresh instance remembers the unlock and saved scores.
const loAgain = new LightsOutGame({ rng: () => 0.8 });
assert.strictEqual(loAgain.unlocked5, true);
assert.strictEqual(loAgain.bestBySize[3], solve3.length);
assert.strictEqual(loAgain.bestBySize[5], solve5.length);

console.log(JSON.stringify({ ok: true, games: ["jump", "pong", "echo", "champ", "blink", "codebreaker", "gravity", "lightsout"], canvas: [W, H] }));
