/**
 * Pocket Arcade - original local browser mini-games.
 * No network calls, no chat, no copied assets. Pointer/touch + keyboard.
 * Camera use in Invisible Champ is optional, local-only, and stops on round end/close.
 */
(function (global) {
  const W = 640;
  const H = 400;
  const PALETTE = ["#6be6dd", "#ff7a9a", "#b8f36b", "#ffc46b"];

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function rand(rng) {
    return typeof rng === "function" ? rng() : Math.random();
  }
  function bestKey(id) {
    return "kpc.arcade.best." + id;
  }
  function loadBest(id) {
    try {
      return Number(localStorage.getItem(bestKey(id)) || 0);
    } catch {
      return 0;
    }
  }
  function saveBestHigh(id, value) {
    const previous = loadBest(id);
    if (value > previous) {
      try { localStorage.setItem(bestKey(id), String(value)); } catch {}
      return { best: value, newRecord: true };
    }
    return { best: previous, newRecord: false };
  }
  function saveBest(id, value) {
    return saveBestHigh(id, value);
  }
  function loadBestLow(id) {
    try {
      return Number(localStorage.getItem(bestKey(id)) || 0);
    } catch {
      return 0;
    }
  }
  function saveBestLow(id, value) {
    const previous = loadBestLow(id);
    if (!previous || value < previous) {
      try { localStorage.setItem(bestKey(id), String(value)); } catch {}
      return { best: value, newRecord: true };
    }
    return { best: previous, newRecord: false };
  }
  function loadFlag(id) {
    try { return localStorage.getItem("kpc.arcade.flag." + id) === "1"; } catch { return false; }
  }
  function saveFlag(id, value) {
    try { localStorage.setItem("kpc.arcade.flag." + id, value ? "1" : "0"); } catch {}
  }

  const CHAMP_CUES = {
    lean: { word: "Whoa!", label: "Lean", hint: "Lean left or right!", color: "#ffc46b", emotion: "excitement" },
    duck: { word: "Duck!", label: "Duck", hint: "Duck down low!", color: "#6be6dd", emotion: "curiosity" },
    big: { word: "Comeback!", label: "Big pose", hint: "Big pose — arms up!", color: "#ff7a9a", emotion: "excitement" },
  };
  const CHAMP_TITLE = "Nobody\u2019s Heavyweight Champion";

  // On-device motion helper for Invisible Champ. Frames never leave the browser.
  function classifyMotion(prev, cur, w, h) {
    let changed = 0;
    let sx = 0;
    let sy = 0;
    let top = 0;
    let bottom = 0;
    const threshold = 16;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (Math.abs(cur[i] - prev[i]) > threshold) {
          changed++;
          sx += x;
          sy += y;
          if (y < h / 2) top++;
          else bottom++;
        }
      }
    }
    if (!changed) return { hint: null, ratio: 0, cx: 0.5, cy: 0.5 };
    const ratio = changed / (w * h);
    const cx = sx / changed / Math.max(1, w - 1);
    const cy = sy / changed / Math.max(1, h - 1);
    const bottomShare = bottom / changed;
    const topShare = top / changed;
    let hint = null;
    if (ratio > 0.2) hint = "big";
    else if (ratio >= 0.015) {
      if (cy > 0.56 && bottomShare > 0.5) hint = "duck";
      else if (Math.abs(cx - 0.5) > 0.15) hint = "lean";
      else if (cy < 0.45 && topShare > 0.62 && ratio > 0.05) hint = "big";
    }
    return { hint, ratio: Number(ratio.toFixed(3)), cx: Number(cx.toFixed(2)), cy: Number(cy.toFixed(2)) };
  }

  // ---------- Eye Jump ----------
  class JumpGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.onScore = opts.onScore || (() => {});
      this.onGameOver = opts.onGameOver || (() => {});
      this.groundY = 330;
      this.pw = 34;
      this.ph = 36;
      this.reset();
    }
    reset() {
      this.player = { x: 108, y: this.groundY - this.ph, w: this.pw, h: this.ph, vy: 0, grounded: true };
      this.obstacles = [];
      this.speed = 205;
      this.spawnIn = 0.7;
      this.distance = 0;
      this.score = 0;
      this.best = loadBest("jump");
      this.newRecord = false;
      this.over = false;
      this.runTime = 0;
    }
    jump() {
      if (this.over) return false;
      const p = this.player;
      if (!p.grounded) return false;
      p.vy = -780;
      p.grounded = false;
      return true;
    }
    update(dt) {
      if (this.over) return;
      dt = clamp(dt, 0, 0.033);
      this.runTime += dt;
      this.speed = Math.min(365, 205 + this.distance * 0.011);
      this.distance += this.speed * dt;
      const nextScore = Math.floor(this.distance / 24);
      if (nextScore !== this.score) {
        this.score = nextScore;
        this.onScore(this.score);
      }
      this.spawnIn -= dt;
      if (this.spawnIn <= 0) {
        const w = 24 + rand(this.rng) * 18;
        const h = 42 + rand(this.rng) * 38;
        this.obstacles.push({ x: W + 24, y: this.groundY - h, w, h, passed: false });
        this.spawnIn = Math.max(0.78, 1.28 - this.speed * 0.00125) + rand(this.rng) * 0.22;
      }
      const p = this.player;
      p.vy += 2300 * dt;
      p.y += p.vy * dt;
      const groundTop = this.groundY - p.h;
      if (p.y >= groundTop) {
        p.y = groundTop;
        p.vy = 0;
        p.grounded = true;
      }
      for (const ob of this.obstacles) {
        ob.x -= this.speed * dt;
        if (!ob.passed && ob.x + ob.w < p.x) ob.passed = true;
        if (p.x < ob.x + ob.w - 4 && p.x + p.w > ob.x + 4 && p.y + p.h > ob.y + 4 && p.y < ob.y + ob.h) {
          this.over = true;
          const saved = saveBestHigh("jump", this.score);
          this.best = saved.best;
          this.newRecord = saved.newRecord;
          this.onGameOver(this.score, this.best, this.newRecord);
          return;
        }
      }
      this.obstacles = this.obstacles.filter((ob) => ob.x + ob.w > -40);
    }
  }

  // ---------- Glow Pong ----------
  class PongGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.onScore = opts.onScore || (() => {});
      this.onGameOver = opts.onGameOver || (() => {});
      this.winScore = 7;
      this.pw = 96;
      this.ph = 12;
      this.playerY = H - 34;
      this.aiY = 24;
      this.reset();
    }
    reset() {
      this.playerX = W / 2;
      this.aiX = W / 2;
      this.playerScore = 0;
      this.aiScore = 0;
      this.best = loadBest("pong");
      this.over = false;
      this.winner = "";
      this.rally = 0;
      this.newRecord = false;
      this._serve(rand(this.rng) < 0.5 ? 1 : -1);
    }
    _serve(dir) {
      const angle = (rand(this.rng) * 2 - 1) * 0.55;
      const speed = 255;
      this.ball = {
        x: W / 2,
        y: H / 2,
        r: 8,
        vx: Math.sin(angle) * speed * (dir || 1),
        vy: Math.cos(angle) * speed * (rand(this.rng) < 0.5 ? 1 : -1),
      };
    }
    setPaddle(nx) {
      this.playerX = clamp(clamp(nx, 0, 1) * W, this.pw / 2, W - this.pw / 2);
    }
    movePaddle(delta) {
      this.playerX = clamp(this.playerX + delta, this.pw / 2, W - this.pw / 2);
    }
    update(dt) {
      if (this.over) return;
      dt = clamp(dt, 0, 0.033);
      this.playerX = clamp(this.playerX, this.pw / 2, W - this.pw / 2);
      const aiMax = 250 * dt;
      this.aiX += clamp(this.ball.x - this.aiX, -aiMax, aiMax);
      this.aiX = clamp(this.aiX, this.pw / 2, W - this.pw / 2);
      const b = this.ball;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
      else if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); }
      if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); }
      const pTop = this.playerY;
      if (b.vy > 0 && b.y + b.r >= pTop && b.y - b.r <= pTop + this.ph && Math.abs(b.x - this.playerX) <= this.pw / 2 + b.r) {
        b.y = pTop - b.r;
        b.vy = -Math.abs(b.vy);
        b.vx += ((b.x - this.playerX) / (this.pw / 2)) * 125;
        this.rally++;
        this.onScore({ kind: "hit", rally: this.rally });
      }
      const aBottom = this.aiY + this.ph;
      if (b.vy < 0 && b.y - b.r <= aBottom && b.y + b.r >= this.aiY && Math.abs(b.x - this.aiX) <= this.pw / 2 + b.r) {
        b.y = aBottom + b.r;
        b.vy = Math.abs(b.vy);
        b.vx += ((b.x - this.aiX) / (this.pw / 2)) * 85;
        this.onScore({ kind: "hit", rally: this.rally });
      }
      const maxSpeed = 540;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > maxSpeed) { b.vx *= maxSpeed / sp; b.vy *= maxSpeed / sp; }
      if (b.y - b.r > H) {
        this.aiScore++;
        this.rally = 0;
        this.onScore({ kind: "ai" });
        this._checkEnd(-1);
      } else if (b.y + b.r < 0) {
        this.playerScore++;
        this.rally = 0;
        this.onScore({ kind: "player" });
        this._checkEnd(1);
      }
    }
    _checkEnd(dir) {
      if (this.playerScore >= this.winScore || this.aiScore >= this.winScore) {
        this.over = true;
        this.winner = this.playerScore > this.aiScore ? "player" : "ai";
        const saved = saveBestHigh("pong", Math.max(this.playerScore - this.aiScore, 0));
        this.best = saved.best;
        this.newRecord = saved.newRecord;
        this.onGameOver(this.winner, this.playerScore, this.aiScore, this.newRecord);
      } else this._serve(dir);
    }
  }

  // ---------- Echo Lights ----------
  class EchoGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.reset();
    }
    reset() {
      this.sequence = [];
      this.inputIndex = 0;
      this.level = 1;
      this.score = 0;
      this.phase = "idle";
      this.over = false;
      this.best = loadBest("echo");
      this.newRecord = false;
    }
    nextRound() {
      this.sequence.push(Math.floor(rand(this.rng) * 4) % 4);
      this.inputIndex = 0;
      this.phase = "showing";
      return this.sequence.slice();
    }
    beginInput() {
      this.phase = "input";
      this.inputIndex = 0;
    }
    press(pad) {
      if (this.phase !== "input") return "ignored";
      if (pad !== this.sequence[this.inputIndex]) {
        this.phase = "over";
        this.over = true;
        const saved = saveBestHigh("echo", this.score);
        this.best = saved.best;
        this.newRecord = saved.newRecord;
        return "wrong";
      }
      this.inputIndex++;
      if (this.inputIndex >= this.sequence.length) {
        this.score++;
        this.level++;
        this.phase = "between";
        return "complete";
      }
      return "ok";
    }
  }

  // ---------- Invisible Champ ----------
  class ChampGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.duration = opts.duration || 30;
      this.practiceLimit = opts.practiceLimit || 3.2;
      this.firstWindow = opts.firstWindow || 1.5;
      this.rematchWindow = opts.rematchWindow || 0.95;
      this.onCue = opts.onCue || (() => {});
      this.onHit = opts.onHit || (() => {});
      this.onMiss = opts.onMiss || (() => {});
      this.onPractice = opts.onPractice || (() => {});
      this.onStage = opts.onStage || (() => {});
      this.onGameOver = opts.onGameOver || (() => {});
      this.best = loadBest("invisiblechamp");
      this.title = CHAMP_TITLE;
      this.reset();
    }
    reset() {
      this.stage = "practice";
      this.timeLeft = this.duration;
      this.elapsed = 0;
      this.score = 0;
      this.best = loadBest("invisiblechamp");
      this.over = false;
      this.newRecord = false;
      this.window = this.firstWindow;
      this.between = 0;
      this.cueCount = 0;
      this.practiceAge = 0;
      this.lastPose = null;
      this.lastReaction = 0;
      this.stats = { lean: 0, duck: 0, big: 0, misses: 0 };
      this.roundsPlayed = 0;
      this.title = CHAMP_TITLE;
      const pose = this._choosePose();
      this.practicePose = pose;
      this.lastPose = pose;
      this.cue = { pose, resolved: false, result: null, points: 0, practice: true };
      this.cueAge = 0;
    }
    _choosePose() {
      const options = Object.keys(CHAMP_CUES).filter((p) => p !== this.lastPose);
      return options[Math.floor(rand(this.rng) * options.length) % options.length];
    }
    _betweenDelay() {
      return this.stage === "first"
        ? 0.82 + rand(this.rng) * 0.4
        : 0.36 + rand(this.rng) * 0.24;
    }
    postCue(pose) {
      const chosen = pose && CHAMP_CUES[pose] ? pose : this._choosePose();
      this.lastPose = chosen;
      this.cue = { pose: chosen, resolved: false, result: null, points: 0, practice: false };
      this.cueAge = 0;
      this.cueCount++;
      this.onCue(chosen);
      return chosen;
    }
    startFirst() {
      if (this.stage !== "practice" || this.over) return false;
      this.stage = "first";
      this.window = this.firstWindow;
      this.timeLeft = this.duration;
      this.elapsed = 0;
      this.score = 0;
      this.newRecord = false;
      this.cue = null;
      this.cueAge = 0;
      this.between = 0.75;
      this.cueCount = 0;
      this.stats = { lean: 0, duck: 0, big: 0, misses: 0 };
      this.roundsPlayed = Math.max(1, this.roundsPlayed);
      this.onStage("first");
      return true;
    }
    rematch() {
      if (!this.over) return false;
      this.stage = "rematch";
      this.window = this.rematchWindow;
      this.over = false;
      this.newRecord = false;
      this.timeLeft = this.duration;
      this.elapsed = 0;
      this.score = 0;
      this.cue = null;
      this.cueAge = 0;
      this.between = 0.42;
      this.cueCount = 0;
      this.stats = { lean: 0, duck: 0, big: 0, misses: 0 };
      this.roundsPlayed++;
      this.onStage("rematch");
      return true;
    }
    update(dt) {
      if (this.over) return;
      dt = clamp(dt, 0, 0.05);
      if (this.stage === "practice") {
        if (this.cue && !this.cue.resolved) {
          this.practiceAge += dt;
          this.cueAge += dt;
          if (this.practiceAge >= this.practiceLimit) {
            this.cue.resolved = true;
            this.cue.result = "practice-timeout";
            this.between = 0.35;
          }
        } else if (this.between > 0) {
          this.between -= dt;
          if (this.between <= 0) this.startFirst();
        }
        return;
      }
      this.elapsed += dt;
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this.finish();
        return;
      }
      if (this.cue && !this.cue.resolved) {
        this.cueAge += dt;
        if (this.cueAge > this.window) {
          this.cue.resolved = true;
          this.cue.result = "miss";
          this.stats.misses++;
          this.between = this._betweenDelay();
          this.onMiss(this.cue.pose, null);
        }
      } else {
        this.between -= dt;
        if (this.between <= 0 && this.timeLeft > 0) this.postCue();
      }
    }
    pose(pose) {
      if (this.over) return { result: "ignored" };
      if (!this.cue || this.cue.resolved) return { result: "idle" };
      if (!CHAMP_CUES[pose]) return { result: "ignored" };
      const expected = this.cue.pose;
      if (this.cue.practice) {
        if (pose !== expected) {
          this.cue.result = "practice-wrong";
          this.onPractice(false, pose);
          return { result: "practice-retry", expected };
        }
        this.cue.resolved = true;
        this.cue.result = "practice-hit";
        this.practiceAge = 0;
        this.between = 0.35;
        this.onPractice(true, pose);
        return { result: "practice-hit", pose };
      }
      if (pose !== expected) {
        this.cue.resolved = true;
        this.cue.result = "wrong";
        this.cue.points = 0;
        this.stats.misses++;
        this.between = this._betweenDelay();
        this.onMiss(expected, pose);
        return { result: "wrong", expected };
      }
      const reaction = this.cueAge;
      const points = reaction <= 0.28 ? 100 : reaction <= 0.6 ? 70 : 40;
      this.score += points;
      this.stats[pose] = (this.stats[pose] || 0) + 1;
      this.lastReaction = reaction;
      this.cue.resolved = true;
      this.cue.result = "hit";
      this.cue.points = points;
      this.between = this._betweenDelay();
      this.onHit(this.score, reaction, pose, points);
      return { result: "hit", points, reaction, pose };
    }
    finish() {
      if (this.over) return;
      this.over = true;
      this.cue = null;
      const saved = saveBestHigh("invisiblechamp", this.score);
      this.best = saved.best;
      this.newRecord = saved.newRecord;
      this.title = CHAMP_TITLE;
      this.onGameOver({ score: this.score, best: this.best, newRecord: this.newRecord, title: this.title, stats: this.stats, stage: this.stage });
    }
  }

  // ---------- Beat the Blink ----------
  class BlinkGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.rounds = opts.rounds || 5;
      this.minDelay = opts.minDelay != null ? opts.minDelay : 1.1;
      this.maxDelay = opts.maxDelay != null ? opts.maxDelay : 2.6;
      this.onGo = opts.onGo || (() => {});
      this.onHit = opts.onHit || (() => {});
      this.onEarly = opts.onEarly || (() => {});
      this.onMiss = opts.onMiss || (() => {});
      this.onDone = opts.onDone || (() => {});
      this.best = loadBestLow("blink");
      this.reset();
    }
    reset() {
      this.times = [];
      this.falseStarts = 0;
      this.misses = 0;
      this.phase = "idle";
      this.waitLeft = 0;
      this.goTime = 0;
      this.between = 0;
      this.round = 1;
      this.average = 0;
      this.lastReaction = 0;
      this.best = loadBestLow("blink");
      this.newRecord = false;
      this.over = false;
    }
    start() {
      this.reset();
      this._nextRound();
      return true;
    }
    _nextRound() {
      this.phase = "wait";
      this.waitLeft = this.minDelay + rand(this.rng) * (this.maxDelay - this.minDelay);
      this.goTime = 0;
      this.round = this.times.length + 1;
    }
    update(dt) {
      if (this.phase === "over" || this.phase === "idle") return;
      dt = clamp(dt, 0, 0.05);
      if (this.phase === "wait") {
        this.waitLeft -= dt;
        if (this.waitLeft <= 0) {
          this.phase = "go";
          this.goTime = 0;
          this.onGo();
        }
      } else if (this.phase === "go") {
        this.goTime += dt;
        if (this.goTime > 2.2) {
          this.phase = "miss";
          this.misses++;
          this.between = 0.85;
          this.onMiss();
        }
      } else if (this.between > 0) {
        this.between -= dt;
        if (this.between <= 0) this._nextRound();
      }
    }
    tap() {
      if (this.phase === "over" || this.phase === "idle") return { result: "ignored" };
      if (this.phase === "wait") {
        this.phase = "early";
        this.falseStarts++;
        this.between = 0.85;
        this.onEarly();
        return { result: "early" };
      }
      if (this.phase !== "go") return { result: "ignored" };
      const reaction = Math.max(1, Math.round(this.goTime * 1000));
      this.lastReaction = reaction;
      this.times.push(reaction);
      if (this.times.length >= this.rounds) {
        this.average = Math.round(this.times.reduce((a, b) => a + b, 0) / this.times.length);
        const saved = saveBestLow("blink", this.average);
        this.best = saved.best;
        this.newRecord = saved.newRecord;
        this.phase = "over";
        this.over = true;
        this.onDone({ average: this.average, best: this.best, newRecord: this.newRecord, times: this.times.slice() });
        return { result: "done", reaction, average: this.average, best: this.best, newRecord: this.newRecord };
      }
      this.phase = "result";
      this.between = 0.85;
      this.round = this.times.length + 1;
      this.onHit(reaction);
      return { result: "hit", reaction };
    }
  }

  // ---------- Pocket Codebreaker ----------
  const CODE_SYMBOLS = [
    { shape: "circle", color: "#6be6dd" },
    { shape: "square", color: "#ff7a9a" },
    { shape: "triangle", color: "#b8f36b" },
    { shape: "diamond", color: "#ffc46b" },
    { shape: "hexagon", color: "#b39dff" },
    { shape: "star", color: "#5ec8ff" },
  ];
  const CODE_PALETTE = { x: 388, y: 62, w: 68, h: 62, gx: 11, gy: 10, cols: 3 };
  const CODE_ACTIONS = [
    { id: "delete", label: "Delete", x: 388, y: 224, w: 68, h: 38 },
    { id: "clear", label: "Clear", x: 464, y: 224, w: 68, h: 38 },
    { id: "guess", label: "Guess", x: 540, y: 224, w: 76, h: 38 },
  ];
  class CodebreakerGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.symbols = CODE_SYMBOLS.length;
      this.length = 4;
      this.maxGuesses = 8;
      this.reset();
    }
    makeSecret() {
      return Array.from({ length: this.length }, () => Math.floor(rand(this.rng) * this.symbols) % this.symbols);
    }
    reset() {
      this.secret = this.makeSecret();
      this.guesses = [];
      this.current = [];
      this.over = false;
      this.won = false;
      this.best = loadBestLow("codebreaker");
      this.newRecord = false;
      this.message = "";
    }
    addSymbol(i) {
      if (this.over || this.current.length >= this.length) return false;
      i = Number(i);
      if (!Number.isInteger(i) || i < 0 || i >= this.symbols) return false;
      this.current.push(i);
      this.message = "";
      return true;
    }
    removeSymbol() {
      if (this.over) return;
      this.current.pop();
    }
    clearGuess() {
      if (this.over) return;
      this.current = [];
    }
    static scoreGuess(secret, guess) {
      let exact = 0;
      let partial = 0;
      const secretCounts = {};
      const guessCounts = {};
      for (let i = 0; i < secret.length; i++) {
        if (guess[i] === secret[i]) exact++;
        else {
          secretCounts[secret[i]] = (secretCounts[secret[i]] || 0) + 1;
          guessCounts[guess[i]] = (guessCounts[guess[i]] || 0) + 1;
        }
      }
      for (const k of Object.keys(secretCounts)) {
        partial += Math.min(secretCounts[k], guessCounts[k] || 0);
      }
      return { exact, partial };
    }
    submit() {
      if (this.over) return { result: "ignored" };
      if (this.current.length !== this.length) {
        this.message = "Need 4 symbols";
        return { result: "need", message: this.message };
      }
      const guess = this.current.slice();
      const { exact, partial } = CodebreakerGame.scoreGuess(this.secret, guess);
      this.guesses.push({ guess, exact, partial });
      this.current = [];
      this.message = "";
      const n = this.guesses.length;
      if (exact === this.length) {
        this.over = true;
        this.won = true;
        const saved = saveBestLow("codebreaker", n);
        this.best = saved.best;
        this.newRecord = saved.newRecord;
        return { result: "win", exact, partial, guesses: n, best: this.best, newRecord: this.newRecord, secret: this.secret.slice() };
      }
      if (n >= this.maxGuesses) {
        this.over = true;
        this.won = false;
        return { result: "lose", exact, partial, guesses: n, secret: this.secret.slice() };
      }
      return { result: "continue", exact, partial, guess, guesses: n, left: this.maxGuesses - n };
    }
  }

  // ---------- Gravity Well ----------
  class GravityWellGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.onCollect = opts.onCollect || (() => {});
      this.onHit = opts.onHit || (() => {});
      this.onGameOver = opts.onGameOver || (() => {});
      this.lanes = 3;
      this.radii = [72, 108, 144];
      this.reset();
    }
    reset() {
      this.lane = 1;
      this.angle = -Math.PI / 2;
      this.totalAngle = 0;
      this.lap = 0;
      this.score = 0;
      this.best = loadBest("gravity");
      this.lives = 3;
      this.invuln = 0;
      this.over = false;
      this.newRecord = false;
      this.objects = [];
      this.spawnIn = 0.35;
      this.time = 0;
      this.collected = 0;
      this.hits = 0;
    }
    switchLane() {
      if (this.over) return this.lane;
      this.lane = (this.lane + 1) % this.lanes;
      return this.lane;
    }
    _pace() {
      const ramp = Math.max(0, this.lap - 2);
      return {
        speed: Math.min(2.6, 1.35 + ramp * 0.15),
        debrisChance: this.lap < 2 ? 0 : Math.min(0.58, 0.28 + ramp * 0.05),
        spawnEvery: Math.max(0.62, 1.35 - ramp * 0.1),
      };
    }
    spawn(type, lane, aheadAngle = 2.2) {
      const laneIdx = lane != null ? lane : Math.floor(rand(this.rng) * this.lanes) % this.lanes;
      const obj = { angle: (this.angle + aheadAngle) % (Math.PI * 2), lane: laneIdx, type: type || "light", phase: rand(this.rng) * Math.PI * 2 };
      this.objects.push(obj);
      return obj;
    }
    _wrap(a) {
      while (a > Math.PI) a -= Math.PI * 2;
      while (a < -Math.PI) a += Math.PI * 2;
      return a;
    }
    update(dt) {
      if (this.over) return;
      dt = clamp(dt, 0, 0.05);
      this.time += dt;
      if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
      const pace = this._pace();
      const dAng = pace.speed * dt;
      this.totalAngle += dAng;
      this.angle = (this.angle + dAng) % (Math.PI * 2);
      this.lap = Math.floor(this.totalAngle / (Math.PI * 2));
      this.spawnIn -= dt;
      if (this.spawnIn <= 0) {
        const type = rand(this.rng) < pace.debrisChance ? "debris" : "light";
        this.spawn(type);
        this.spawnIn = pace.spawnEvery * (0.75 + rand(this.rng) * 0.5);
      }
      const remaining = [];
      for (const obj of this.objects) {
        const diff = this._wrap(obj.angle - this.angle);
        if (diff < -0.5) continue;
        if (Math.abs(diff) < 0.13 && obj.lane === this.lane) {
          if (obj.type === "light") {
            this.collected++;
            this.score += 10 + Math.min(10, this.lap * 2);
            this.onCollect(this.score, obj);
            continue;
          }
          if (this.invuln <= 0) {
            this.hits++;
            this.lives--;
            this.invuln = 1.25;
            this.onHit(this.lives);
            if (this.lives <= 0) {
              this.over = true;
              const saved = saveBestHigh("gravity", this.score);
              this.best = saved.best;
              this.newRecord = saved.newRecord;
              this.onGameOver(this.score, this.best, this.newRecord);
              return;
            }
          }
          continue;
        }
        remaining.push(obj);
      }
      this.objects = remaining;
    }
  }

  // ---------- Lights Out ----------
  class LightsOutGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.bestBySize = { 3: loadBestLow("lightsout.3"), 5: loadBestLow("lightsout.5") };
      this.unlocked5 = loadFlag("lightsout.unlocked5");
      this.reset();
    }
    reset() {
      this.size = 3;
      this.moves = 0;
      this.over = false;
      this.won = false;
      this.newRecord = false;
      this.unlockedNow = false;
      this.best = this.bestBySize[3] || 0;
      this.generateBoard();
    }
    startBoard(size) {
      if (size === 5 && !this.unlocked5) size = 3;
      this.size = size === 5 ? 5 : 3;
      this.generateBoard();
      this.moves = 0;
      this.over = false;
      this.won = false;
      this.newRecord = false;
      this.unlockedNow = false;
      this.best = this.bestBySize[this.size] || 0;
      return this.board.map((r) => r.slice());
    }
    generateBoard() {
      const n = this.size;
      const board = Array.from({ length: n }, () => Array(n).fill(0));
      const presses = n === 3 ? 3 + Math.floor(rand(this.rng) * 3) : 7 + Math.floor(rand(this.rng) * 4);
      for (let i = 0; i < presses; i++) {
        const r = Math.floor(rand(this.rng) * n) % n;
        const c = Math.floor(rand(this.rng) * n) % n;
        this._flip(board, r, c);
      }
      if (this._isDark(board)) {
        const r = Math.floor(rand(this.rng) * n) % n;
        const c = Math.floor(rand(this.rng) * n) % n;
        this._flip(board, r, c);
      }
      this.board = board;
    }
    _flip(board, r, c) {
      for (const [dr, dc] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr >= 0 && rr < board.length && cc >= 0 && cc < board.length) board[rr][cc] ^= 1;
      }
    }
    _isDark(board) {
      return board.every((row) => row.every((v) => v === 0));
    }
    allDark() { return this._isDark(this.board); }
    countLit() { return this.board.reduce((s, row) => s + row.reduce((a, v) => a + v, 0), 0); }
    press(r, c) {
      if (this.over) return { result: "ignored" };
      const n = this.size;
      if (r < 0 || c < 0 || r >= n || c >= n) return { result: "ignored" };
      this._flip(this.board, r, c);
      this.moves++;
      if (this._isDark(this.board)) {
        this.over = true;
        this.won = true;
        const saved = saveBestLow("lightsout." + this.size, this.moves);
        this.bestBySize[this.size] = saved.best;
        this.best = saved.best;
        this.newRecord = saved.newRecord;
        if (this.size === 3 && !this.unlocked5) {
          this.unlocked5 = true;
          saveFlag("lightsout.unlocked5", true);
          this.unlockedNow = true;
        }
        return { result: "win", moves: this.moves, best: this.best, newRecord: this.newRecord, unlocked5: this.unlocked5, unlockedNow: this.unlockedNow };
      }
      return { result: "toggle", lit: this.countLit() };
    }
    startChallenge() {
      if (!this.unlocked5) return false;
      this.startBoard(5);
      return true;
    }
  }

  // ---------- Canvas helpers ----------
  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function backdrop(ctx, time) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#071426");
    g.addColorStop(1, "#02050a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "rgba(107,230,221,0.08)";
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 40; y < H; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.restore();
  }
  function drawGlowEyes(ctx, x, y, size, blink = 0, color = "#6be6dd") {
    for (const side of [-1, 1]) {
      const ex = x + side * size * 0.38;
      const open = Math.max(0.12, 1 - blink);
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = size * 0.45;
      ctx.beginPath();
      ctx.ellipse(ex, y, size * 0.25, size * 0.34 * open, side * 0.12, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(ex, y + size * 0.02, size * 0.13, size * 0.22 * open, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#041625";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex - size * 0.055, y - size * 0.08 * open, size * 0.035, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }
  }
  function drawSymbol(ctx, cx, cy, r, idx, opts = {}) {
    const sym = CODE_SYMBOLS[idx % CODE_SYMBOLS.length];
    const color = opts.color || sym.color;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = opts.glow != null ? opts.glow : 8;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.16);
    ctx.beginPath();
    const shape = sym.shape;
    if (shape === "circle") {
      ctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
    } else if (shape === "square") {
      const s = r * 0.75;
      ctx.rect(cx - s, cy - s, s * 2, s * 2);
    } else if (shape === "triangle") {
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.9, cy + r * 0.78);
      ctx.lineTo(cx - r * 0.9, cy + r * 0.78);
      ctx.closePath();
    } else if (shape === "diamond") {
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.82, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * 0.82, cy);
      ctx.closePath();
    } else if (shape === "hexagon") {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? r : r * 0.45;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
    ctx.fill();
    ctx.shadowBlur = 0;
    if (opts.outline) {
      ctx.strokeStyle = opts.outline;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
    if (opts.label) {
      ctx.fillStyle = "rgba(4,22,37,0.75)";
      ctx.font = '700 ' + Math.max(10, Math.round(r * 0.72)) + 'px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(String(opts.label), cx, cy + Math.max(4, Math.round(r * 0.26)));
      ctx.textAlign = "left";
    }
  }
  function codePaletteRect(i) {
    const col = i % CODE_PALETTE.cols;
    const row = Math.floor(i / CODE_PALETTE.cols);
    return {
      x: CODE_PALETTE.x + col * (CODE_PALETTE.w + CODE_PALETTE.gx),
      y: CODE_PALETTE.y + row * (CODE_PALETTE.h + CODE_PALETTE.gy),
      w: CODE_PALETTE.w,
      h: CODE_PALETTE.h,
    };
  }
  function lightsLayout(n) {
    const cell = n === 3 ? 72 : 44;
    const gap = n === 3 ? 12 : 8;
    const total = n * cell + (n - 1) * gap;
    return { cell, gap, total, x0: (W - total) / 2, y0: n === 3 ? 92 : 80 };
  }
  function lightsCellAt(p, n) {
    const L = lightsLayout(n);
    const c = Math.floor((p.x - L.x0) / (L.cell + L.gap));
    const r = Math.floor((p.y - L.y0) / (L.cell + L.gap));
    if (c < 0 || r < 0 || c >= n || r >= n) return null;
    if (p.x - (L.x0 + c * (L.cell + L.gap)) > L.cell) return null;
    if (p.y - (L.y0 + r * (L.cell + L.gap)) > L.cell) return null;
    return { r, c };
  }

  // ---------- Draw functions ----------
  function drawJump(ctx, game) {
    backdrop(ctx, game.runTime);
    ctx.fillStyle = "rgba(107,230,221,0.16)";
    ctx.fillRect(0, game.groundY, W, 3);
    ctx.fillStyle = "rgba(107,230,221,0.05)";
    ctx.fillRect(0, game.groundY + 3, W, H - game.groundY);
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    for (let i = 0; i < 24; i++) {
      const px = (i * 97 + 31 - game.distance * (0.08 + (i % 3) * 0.03)) % W;
      const py = 34 + ((i * 53) % 180);
      ctx.fillRect((px + W) % W, py, 2, 2);
    }
    for (const ob of game.obstacles) {
      ctx.save();
      ctx.shadowColor = "rgba(255,122,154,0.5)";
      ctx.shadowBlur = 16;
      roundRect(ctx, ob.x, ob.y, ob.w, ob.h, 7);
      ctx.fillStyle = "#ff7a9a";
      ctx.fill();
      ctx.restore();
      roundRect(ctx, ob.x + 4, ob.y + 4, Math.max(2, ob.w - 8), 5, 3);
      ctx.fillStyle = "rgba(255,255,255,0.4)";
      ctx.fill();
    }
    const p = game.player;
    const bob = p.grounded ? Math.sin(game.runTime * 12) * 2 : 0;
    ctx.save();
    ctx.translate(p.x + p.w / 2, p.y + p.h / 2 + bob);
    ctx.shadowColor = "rgba(107,230,221,0.7)";
    ctx.shadowBlur = 20;
    roundRect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, 13);
    ctx.fillStyle = "#0d3142";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#6be6dd";
    ctx.lineWidth = 2;
    roundRect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, 13);
    ctx.stroke();
    ctx.restore();
    drawGlowEyes(ctx, p.x + p.w / 2, p.y + p.h / 2 + bob, p.w * 0.78, 0);
    ctx.fillStyle = "#dff8ff";
    ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Score " + game.score, 22, 38);
    ctx.fillStyle = "rgba(223,248,255,0.65)";
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Best " + Math.max(game.best, game.score), 22, 60);
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.62)";
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ff9eb4";
      ctx.font = '700 38px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Bonk!", W / 2, H / 2 - 18);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Score " + game.score, W / 2, H / 2 + 22);
      if (game.newRecord) {
        ctx.fillStyle = "#8dffc0";
        ctx.font = '700 17px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("New best score!", W / 2, H / 2 + 50);
      }
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Tap or press Space to retry", W / 2, H / 2 + (game.newRecord ? 80 : 56));
      ctx.textAlign = "left";
    }
  }
  function drawPong(ctx, game) {
    backdrop(ctx, 0);
    ctx.strokeStyle = "rgba(107,230,221,0.22)";
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 12]);
    ctx.beginPath();
    ctx.moveTo(W / 2, 10);
    ctx.lineTo(W / 2, H - 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.shadowColor = "rgba(255,122,154,0.65)";
    ctx.shadowBlur = 18;
    roundRect(ctx, game.aiX - game.pw / 2, game.aiY, game.pw, game.ph, 6);
    ctx.fillStyle = "#ff7a9a";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = "rgba(107,230,221,0.65)";
    ctx.shadowBlur = 18;
    roundRect(ctx, game.playerX - game.pw / 2, game.playerY, game.pw, game.ph, 6);
    ctx.fillStyle = "#6be6dd";
    ctx.fill();
    ctx.restore();
    const b = game.ball;
    ctx.save();
    ctx.shadowColor = "rgba(255,255,255,0.7)";
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = "#f2fdff";
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#dff8ff";
    ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("You " + game.playerScore, 22, 38);
    ctx.textAlign = "right";
    ctx.fillText("Pocket " + game.aiScore, W - 22, 38);
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(223,248,255,0.5)";
    ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("First to " + game.winScore, W / 2, 64);
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.66)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = game.winner === "player" ? "#6be6dd" : "#ff9eb4";
      ctx.font = '700 36px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.winner === "player" ? "You win!" : "Pocket wins!", W / 2, H / 2 - 10);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.playerScore + " – " + game.aiScore, W / 2, H / 2 + 28);
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Tap or press Space to play again", W / 2, H / 2 + 60);
    }
  }
  function drawEcho(ctx, game, ui) {
    backdrop(ctx, 0);
    const padW = 190;
    const padH = 120;
    const gap = 18;
    const ox = (W - (padW * 2 + gap)) / 2;
    const oy = 72;
    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = ox + col * (padW + gap);
      const y = oy + row * (padH + gap);
      const lit = ui.echoLit === i || ui.echoFlash === i;
      const alpha = lit ? 0.95 : 0.18;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = PALETTE[i];
      ctx.shadowBlur = lit ? 30 : 6;
      roundRect(ctx, x, y, padW, padH, 22);
      ctx.fillStyle = PALETTE[i];
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = lit ? 0.55 : 0.25;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = lit ? 3 : 1.5;
      roundRect(ctx, x + 7, y + 7, padW - 14, padH - 14, 17);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = lit ? "#04131f" : "rgba(223,248,255,0.75)";
      ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1), x + padW / 2, y + padH / 2 + 8);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = "#dff8ff";
    ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Level " + game.level + " · Score " + game.score, 22, 38);
    ctx.fillStyle = "rgba(223,248,255,0.65)";
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    const msg =
      game.phase === "showing" ? "Watch the lights…" :
      game.phase === "input" ? "Your turn — tap pads or press 1–4" :
      game.phase === "between" ? "Nice! Next sequence…" :
      game.phase === "over" ? "Wrong light — tap or press Space to retry" : "";
    ctx.fillText(msg, 22, 60);
    if (game.phase === "over") {
      ctx.fillStyle = "rgba(2,5,10,0.62)";
      ctx.fillRect(0, H - 96, W, 96);
      ctx.textAlign = "center";
      ctx.fillStyle = "#6be6dd";
      ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Score " + game.score + " · Best " + Math.max(game.best, game.score), W / 2, H - 42);
    }
  }
  function drawChamp(ctx, game, state) {
    backdrop(ctx, game.elapsed);
    if (game.over) {
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffc46b";
      let size = 36;
      ctx.font = '800 ' + size + 'px "Segoe UI", system-ui, sans-serif';
      while (ctx.measureText(CHAMP_TITLE).width > W - 60 && size > 20) {
        size -= 2;
        ctx.font = '800 ' + size + 'px "Segoe UI", system-ui, sans-serif';
      }
      ctx.fillText(CHAMP_TITLE, W / 2, H / 2 - 44);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Score " + game.score + " · Best " + game.best, W / 2, H / 2 + 2);
      if (game.newRecord) {
        ctx.fillStyle = "#8dffc0";
        ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("New best score!", W / 2, H / 2 + 34);
      }
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Seated division · Press Rematch or Space for a faster round", W / 2, H / 2 + 70);
      ctx.textAlign = "left";
      return;
    }
    const rg = ctx.createRadialGradient(W / 2, 170, 20, W / 2, 170, 330);
    rg.addColorStop(0, "rgba(107,230,221,0.12)");
    rg.addColorStop(1, "rgba(2,5,10,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
    const isPractice = game.stage === "practice";
    const barW = W - 48;
    roundRect(ctx, 24, 16, barW, 10, 5);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fill();
    const frac = isPractice ? 1 : clamp(game.timeLeft / game.duration, 0, 1);
    roundRect(ctx, 24, 16, Math.max(8, barW * frac), 10, 5);
    ctx.fillStyle = isPractice ? "#ffc46b" : frac > 0.25 ? "#6be6dd" : "#ff7a9a";
    ctx.fill();
    ctx.fillStyle = "#dff8ff";
    ctx.font = '600 17px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.fillText(isPractice ? "Practice" : "Time " + game.timeLeft.toFixed(1) + "s", 24, 48);
    ctx.textAlign = "right";
    ctx.fillText("Score " + game.score, W - 24, 48);
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(223,248,255,0.6)";
    ctx.font = '13px "Segoe UI", system-ui, sans-serif';
    const stageLabel = isPractice ? "Quick practice · no score" : game.stage === "rematch" ? "Rematch · faster pace" : "Round 1 · slower pace";
    ctx.fillText(stageLabel, 24, 66);
    ctx.textAlign = "right";
    ctx.fillText("Best " + Math.max(game.best, game.score), W - 24, 66);
    ctx.textAlign = "left";
    const cue = game.cue;
    const cueInfo = cue ? CHAMP_CUES[cue.pose] : null;
    const eyeColor = cueInfo ? cueInfo.color : "#6be6dd";
    const blink = cue && cue.pose === "duck" ? 0.18 : 0;
    drawGlowEyes(ctx, W / 2, 132, 120, blink, eyeColor);
    if (!cue) {
      ctx.textAlign = "center";
      ctx.fillStyle = "#dff8ff";
      ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(isPractice ? "Practice" : "Get ready…", W / 2, 252);
      ctx.fillStyle = "rgba(223,248,255,0.65)";
      ctx.font = '16px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(isPractice ? "Try one cue before the round starts." : "Watch Pocket’s eyes for the next cue.", W / 2, 282);
    } else {
      ctx.textAlign = "center";
      ctx.save();
      ctx.shadowColor = cueInfo.color;
      ctx.shadowBlur = 22;
      const pop = !cue.resolved && game.cueAge < 0.12 ? 1 + (0.12 - game.cueAge) * 1.6 : 1;
      ctx.font = '800 ' + Math.round(58 * pop) + 'px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = cueInfo.color;
      ctx.fillText(cueInfo.word, W / 2, 250);
      ctx.restore();
      ctx.fillStyle = "rgba(223,248,255,0.82)";
      ctx.font = '600 17px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(cue.practice ? "Quick practice — " + cueInfo.hint : cueInfo.hint, W / 2, 282);
      const remain = cue.resolved ? 0 : clamp(1 - game.cueAge / (cue.practice ? game.practiceLimit : game.window), 0, 1);
      roundRect(ctx, 190, 298, 260, 8, 4);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();
      if (remain > 0) {
        roundRect(ctx, 190, 298, Math.max(4, 260 * remain), 8, 4);
        ctx.fillStyle = cueInfo.color;
        ctx.fill();
      }
      if (cue.resolved) {
        let msg = "";
        let good = true;
        if (cue.result === "practice-hit") msg = "Nice! Starting Round 1…";
        else if (cue.result === "practice-timeout") msg = "Ready? Starting Round 1…";
        else if (cue.result === "practice-wrong") { msg = "Try again!"; good = false; }
        else if (cue.result === "hit") {
          msg = cue.points >= 100 ? "PERFECT +100" : cue.points >= 70 ? "GOOD +70" : "LATE +40";
        } else if (cue.result === "wrong") { msg = "Wrong pose!"; good = false; }
        else if (cue.result === "miss") { msg = "Too slow!"; good = false; }
        if (msg) {
          ctx.fillStyle = good ? "#8dffc0" : "#ff9eb4";
          ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
          ctx.fillText(msg, W / 2, 336);
        }
      }
    }
    if (state.camera && state.camera.video && state.camera.video.readyState >= 2 && state.camera.video.videoWidth) {
      const pw = 104;
      const ph = 78;
      const px = W - pw - 18;
      const py = H - ph - 16;
      ctx.save();
      ctx.translate(px + pw, py);
      ctx.scale(-1, 1);
      ctx.drawImage(state.camera.video, 0, 0, pw, ph);
      ctx.restore();
      roundRect(ctx, px, py, pw, ph, 8);
      ctx.strokeStyle = "rgba(107,230,221,0.65)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "rgba(2,5,10,0.72)";
      roundRect(ctx, px, py, 62, 16, 5);
      ctx.fill();
      ctx.fillStyle = "#9fd6e6";
      ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("ON-DEVICE", px + 5, py + 12);
    }
    ctx.fillStyle = "rgba(223,248,255,0.45)";
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.fillText(state.champCamOn ? "Camera: on-device only" : "Camera: off", 24, H - 18);
  }
  function drawBlink(ctx, game, state) {
    backdrop(ctx, state.time || 0);
    const phase = game.phase;
    let color = "#2d6f8e";
    let title = "Get ready";
    let sub = "Watch Pocket’s eyes";
    if (phase === "wait") { color = "#2d6f8e"; title = "Wait for green…"; sub = "Do not tap yet"; }
    else if (phase === "go") { color = "#6dff9e"; title = "TAP NOW!"; sub = "Tap or press Space"; }
    else if (phase === "early") { color = "#ff6b86"; title = "Too soon!"; sub = "False start — same round will restart"; }
    else if (phase === "miss") { color = "#ff9eb4"; title = "Too slow!"; sub = "Same round will restart"; }
    else if (phase === "result") { color = "#6be6dd"; title = game.lastReaction + " ms"; sub = "Round " + game.times.length + " of " + game.rounds + " done"; }
    else if (phase === "over") {
      ctx.textAlign = "center";
      ctx.fillStyle = game.newRecord ? "#ffc46b" : "#6be6dd";
      ctx.font = '800 50px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.average + " ms", W / 2, H / 2 - 54);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Average reaction time", W / 2, H / 2 - 14);
      ctx.fillStyle = "rgba(223,248,255,0.75)";
      ctx.font = '17px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Best avg: " + game.best + " ms · False starts: " + game.falseStarts + " · Misses: " + game.misses, W / 2, H / 2 + 24);
      if (game.newRecord) {
        ctx.fillStyle = "#8dffc0";
        ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("New best average!", W / 2, H / 2 + 54);
      }
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Tap, press Space, or Restart to play again", W / 2, H / 2 + 88);
      ctx.textAlign = "left";
      return;
    }
    if (phase === "go") {
      ctx.fillStyle = "rgba(60,255,150,0.12)";
      ctx.fillRect(0, 0, W, H);
    }
    drawGlowEyes(ctx, W / 2, 150, 150, phase === "early" ? 0.15 : 0, color);
    ctx.textAlign = "center";
    ctx.fillStyle = phase === "go" ? "#6dff9e" : phase === "early" || phase === "miss" ? "#ff9eb4" : "#dff8ff";
    ctx.font = '800 48px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(title, W / 2, 284);
    ctx.fillStyle = "rgba(223,248,255,0.75)";
    ctx.font = '16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(sub, W / 2, 318);
    ctx.fillStyle = "rgba(223,248,255,0.55)";
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Round " + Math.min(game.round, game.rounds) + " / " + game.rounds + " · False starts: " + game.falseStarts + " · Misses: " + game.misses, W / 2, 366);
    ctx.textAlign = "left";
  }
  function drawCodebreaker(ctx, game, state) {
    backdrop(ctx, 0);
    // Current guess slots
    for (let i = 0; i < game.length; i++) {
      const x = 40 + i * 60;
      roundRect(ctx, x, 24, 52, 58, 10);
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fill();
      ctx.strokeStyle = i === game.current.length && !game.over ? "rgba(107,230,221,0.8)" : "rgba(223,248,255,0.22)";
      ctx.lineWidth = 2;
      roundRect(ctx, x, 24, 52, 58, 10);
      ctx.stroke();
      if (i < game.current.length) drawSymbol(ctx, x + 26, 53, 17, game.current[i]);
    }
    if (game.message) {
      ctx.fillStyle = "#ffc46b";
      ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.message, 322, 53);
    }
    // Palette
    for (let i = 0; i < CODE_SYMBOLS.length; i++) {
      const r = codePaletteRect(i);
      roundRect(ctx, r.x, r.y, r.w, r.h, 10);
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fill();
      ctx.strokeStyle = "rgba(107,230,221,0.25)";
      ctx.lineWidth = 1.5;
      roundRect(ctx, r.x, r.y, r.w, r.h, 10);
      ctx.stroke();
      drawSymbol(ctx, r.x + r.w / 2, r.y + r.h / 2 - 4, 17, i);
      ctx.fillStyle = "rgba(223,248,255,0.6)";
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("Key " + (i + 1), r.x + r.w / 2, r.y + r.h - 7);
      ctx.textAlign = "left";
    }
    for (const a of CODE_ACTIONS) {
      roundRect(ctx, a.x, a.y, a.w, a.h, 8);
      ctx.fillStyle = a.id === "guess" ? "rgba(107,230,221,0.22)" : "rgba(255,255,255,0.07)";
      ctx.fill();
      ctx.strokeStyle = a.id === "guess" ? "rgba(107,230,221,0.7)" : "rgba(223,248,255,0.25)";
      ctx.lineWidth = 1.5;
      roundRect(ctx, a.x, a.y, a.w, a.h, 8);
      ctx.stroke();
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(a.label, a.x + a.w / 2, a.y + a.h / 2 + 5);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = "rgba(223,248,255,0.5)";
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Exact = right symbol, right spot", 388, 286);
    ctx.fillText("Wrong spot = right symbol,", 388, 304);
    ctx.fillText("wrong spot", 388, 320);
    // History
    ctx.fillStyle = "rgba(223,248,255,0.45)";
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("YOUR GUESSES", 24, 100);
    for (let row = 0; row < game.maxGuesses; row++) {
      const y = 108 + row * 33;
      ctx.fillStyle = "rgba(255,255,255,0.035)";
      roundRect(ctx, 20, y, 330, 29, 6);
      ctx.fill();
      const g = game.guesses[row];
      if (!g) continue;
      for (let i = 0; i < g.guess.length; i++) drawSymbol(ctx, 42 + i * 26, y + 15, 9, g.guess[i], { glow: 0 });
      ctx.fillStyle = g.exact === 4 ? "#8dffc0" : "rgba(223,248,255,0.8)";
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(g.exact === 4 ? "Cracked!" : g.exact + " exact · " + g.partial + " wrong spot", 154, y + 19);
    }
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.84)";
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = "center";
      ctx.fillStyle = game.won ? "#8dffc0" : "#ff9eb4";
      ctx.font = '800 38px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.won ? "Cracked in " + game.guesses.length + "!" : "Out of guesses", W / 2, 122);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("The secret was:", W / 2, 160);
      for (let i = 0; i < game.secret.length; i++) drawSymbol(ctx, W / 2 - 90 + i * 60, 202, 21, game.secret[i]);
      ctx.fillStyle = "rgba(223,248,255,0.78)";
      ctx.font = '16px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.won ? "Fewest: " + game.best + " guesses" + (game.newRecord ? " · New record!" : "") : "Fewest: " + (game.best ? game.best + " guesses" : "—"), W / 2, 258);
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Press Space, Enter, or Restart to play again", W / 2, 300);
      ctx.textAlign = "left";
    }
  }
  function drawGravity(ctx, game, state) {
    backdrop(ctx, game.time);
    const cx = W / 2;
    const cy = H / 2;
    ctx.save();
    ctx.strokeStyle = "rgba(107,230,221,0.25)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      if (i === game.lane && !game.over) ctx.strokeStyle = "rgba(107,230,221,0.6)";
      else ctx.strokeStyle = "rgba(107,230,221,0.18)";
      ctx.beginPath();
      ctx.arc(cx, cy, game.radii[i], 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    // Accretion swirl
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(game.time * 0.8);
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = ["rgba(179,157,255,0.5)", "rgba(255,122,154,0.42)", "rgba(107,230,221,0.42)"][i];
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 29 + i * 6, i * 1.5, i * 1.5 + 2.1);
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.fillStyle = "#010205";
    ctx.fill();
    ctx.strokeStyle = "rgba(223,248,255,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const obj of game.objects) {
      const rad = game.radii[obj.lane];
      const x = cx + Math.cos(obj.angle) * rad;
      const y = cy + Math.sin(obj.angle) * rad;
      if (obj.type === "light") {
        const pulse = 1 + Math.sin(game.time * 6 + obj.phase) * 0.14;
        ctx.save();
        ctx.shadowColor = "#ffe28a";
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(x, y, 8 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = "#fff2b8";
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(game.time * 2 + obj.phase);
        ctx.shadowColor = "rgba(255,122,154,0.7)";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        for (let i = 0; i < 7; i++) {
          const a = (Math.PI * 2 / 7) * i;
          const rr = i % 2 ? 8 : 12;
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = "#ff7a9a";
        ctx.fill();
        ctx.restore();
      }
    }
    const pr = game.radii[game.lane];
    const px = cx + Math.cos(game.angle) * pr;
    const py = cy + Math.sin(game.angle) * pr;
    const invulnBlink = game.invuln > 0 && Math.floor(game.time * 12) % 2 === 0;
    if (!invulnBlink) {
      ctx.save();
      ctx.shadowColor = "rgba(107,230,221,0.8)";
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.arc(px, py, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#0d3142";
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#6be6dd";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px - 4, py - 1, 2, 0, Math.PI * 2);
      ctx.arc(px + 4, py - 1, 2, 0, Math.PI * 2);
      ctx.fillStyle = "#dff8ff";
      ctx.fill();
    }
    ctx.fillStyle = "#dff8ff";
    ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Score " + game.score, 22, 38);
    ctx.fillStyle = "rgba(223,248,255,0.65)";
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Lap " + game.lap + " · Lane " + (game.lane + 1) + " / 3", 22, 60);
    ctx.textAlign = "right";
    ctx.fillText("Best " + Math.max(game.best, game.score), W - 22, 38);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(W - 34 - i * 24, 58, 8, 0, Math.PI * 2);
      ctx.fillStyle = i < game.lives ? "#ff7a9a" : "rgba(255,255,255,0.14)";
      ctx.fill();
    }
    ctx.textAlign = "left";
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.74)";
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ff9eb4";
      ctx.font = '800 40px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Lost in the well", W / 2, H / 2 - 36);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Score " + game.score + " · Best " + game.best, W / 2, H / 2 + 6);
      if (game.newRecord) {
        ctx.fillStyle = "#8dffc0";
        ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("New best score!", W / 2, H / 2 + 38);
      }
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Tap or press Space to retry", W / 2, H / 2 + 74);
      ctx.textAlign = "left";
    }
  }
  function drawLightsOut(ctx, game, state) {
    backdrop(ctx, 0);
    const n = game.size;
    const L = lightsLayout(n);
    ctx.fillStyle = "#dff8ff";
    ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Lights Out · " + n + "×" + n, 24, 36);
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(223,248,255,0.7)";
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Moves " + game.moves + " · Fewest " + (game.best ? game.best : "—"), W - 24, 36);
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(223,248,255,0.6)";
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(game.unlocked5 ? "Turn every light off. 5×5 challenge unlocked!" : "Turn every light off to unlock the 5×5 challenge.", W / 2, 64);
    ctx.textAlign = "left";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const x = L.x0 + c * (L.cell + L.gap);
        const y = L.y0 + r * (L.cell + L.gap);
        const on = game.board[r][c] === 1;
        ctx.save();
        if (on) {
          ctx.shadowColor = "rgba(255,196,107,0.65)";
          ctx.shadowBlur = 16;
        }
        roundRect(ctx, x, y, L.cell, L.cell, n === 3 ? 14 : 9);
        ctx.fillStyle = on ? "#ffc46b" : "#0c1c2e";
        ctx.fill();
        ctx.restore();
        roundRect(ctx, x, y, L.cell, L.cell, n === 3 ? 14 : 9);
        ctx.strokeStyle = on ? "rgba(255,255,255,0.5)" : "rgba(107,230,221,0.22)";
        ctx.lineWidth = on ? 2 : 1.5;
        ctx.stroke();
        if (state.loCursor && state.loCursor.r === r && state.loCursor.c === c && !game.over) {
          roundRect(ctx, x - 3, y - 3, L.cell + 6, L.cell + 6, n === 3 ? 16 : 11);
          ctx.strokeStyle = "#6be6dd";
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      }
    }
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.72)";
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = "center";
      ctx.fillStyle = "#8dffc0";
      ctx.font = '800 40px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("All dark!", W / 2, H / 2 - 42);
      ctx.fillStyle = "#dff8ff";
      ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.size + "×" + game.size + " cleared in " + game.moves + " moves", W / 2, H / 2 + 2);
      ctx.fillStyle = "rgba(223,248,255,0.78)";
      ctx.font = '16px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Fewest: " + game.best + " moves" + (game.newRecord ? " · New record!" : ""), W / 2, H / 2 + 32);
      if (game.unlockedNow) {
        ctx.fillStyle = "#ffc46b";
        ctx.font = '700 17px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("5×5 challenge unlocked — tap the challenge button!", W / 2, H / 2 + 62);
      }
      ctx.fillStyle = "rgba(223,248,255,0.7)";
      ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Press Space, Enter, or Restart to play again", W / 2, H / 2 + (game.unlockedNow ? 94 : 66));
      ctx.textAlign = "left";
    }
  }

  // ---------- Memory Cards (room memory game) ----------
  class MemoryGame {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.cols = 4;
      this.rows = 3;
      this.reset();
    }
    reset() {
      const values = [];
      for (let i = 0; i < (this.cols * this.rows) / 2; i++) values.push(i, i);
      for (let i = values.length - 1; i > 0; i--) {
        const j = Math.floor(rand(this.rng) * (i + 1));
        [values[i], values[j]] = [values[j], values[i]];
      }
      this.cards = values.map((value) => ({ value, flipped: false, matched: false }));
      this.selected = [];
      this.pendingHide = 0;
      this.moves = 0;
      this.pairsFound = 0;
      this.over = false;
      this.won = false;
      this.newRecord = false;
      this.best = loadBestLow("memory");
    }
    flip(index) {
      if (this.over || this.pendingHide > 0 || index < 0 || index >= this.cards.length) return { result: "ignored" };
      const c = this.cards[index];
      if (!c || c.flipped || c.matched || this.selected.length >= 2) return { result: "ignored" };
      c.flipped = true;
      this.selected.push(index);
      if (this.selected.length < 2) return { result: "selected", index };
      this.moves++;
      const [a, b] = this.selected;
      if (this.cards[a].value === this.cards[b].value) {
        this.cards[a].matched = true;
        this.cards[b].matched = true;
        this.selected = [];
        this.pairsFound++;
        if (this.pairsFound >= this.cards.length / 2) {
          this.over = true;
          this.won = true;
          const saved = saveBestLow("memory", this.moves);
          this.best = saved.best;
          this.newRecord = saved.newRecord;
        }
        return { result: "matched", moves: this.moves, pairs: this.pairsFound, won: this.over, best: this.best, newRecord: this.newRecord };
      }
      this.pendingHide = 0.72;
      return { result: "mismatch", moves: this.moves, pairs: this.pairsFound };
    }
    update(dt) {
      if (this.pendingHide > 0) {
        this.pendingHide = Math.max(0, this.pendingHide - dt);
        if (this.pendingHide === 0) {
          for (const i of this.selected) this.cards[i].flipped = false;
          this.selected = [];
        }
      }
    }
    snapshot() {
      return { cards: this.cards.map((c) => ({ ...c })), selected: this.selected.slice(), moves: this.moves, pairsFound: this.pairsFound, over: this.over, won: this.won, best: this.best, newRecord: this.newRecord, pendingHide: this.pendingHide };
    }
  }

  // ---------- Beat Keeper (visual rhythm game, audio-free) ----------
  class BeatGame {
    constructor(opts = {}) {
      this.beats = opts.beats || 12;
      this.interval = opts.interval || 0.9;
      this.lead = opts.lead || 0.8;
      this.window = opts.window || 0.16;
      this.reset();
    }
    reset() {
      this.t = 0;
      this.beatIndex = 0;
      this.nextDue = this.lead;
      this.current = null;
      this.phase = "wait";
      this.score = 0;
      this.hits = 0;
      this.misses = 0;
      this.falseStarts = 0;
      this.combo = 0;
      this.bestCombo = 0;
      this.over = false;
      this.won = false;
      this.newRecord = false;
      this.best = loadBest("beat");
      this.lastResult = "";
      this._schedule();
    }
    _schedule() {
      if (this.beatIndex >= this.beats) { this._finish(); return; }
      this.current = { index: this.beatIndex, due: this.nextDue };
      this.phase = "wait";
    }
    _advance() {
      this.beatIndex++;
      this.nextDue += this.interval;
      this.current = null;
      if (this.beatIndex >= this.beats) this._finish();
      else this._schedule();
    }
    _finish() {
      this.over = true;
      this.phase = "over";
      this.won = this.hits >= Math.ceil(this.beats * 0.6);
      const saved = saveBestHigh("beat", this.score);
      this.best = saved.best;
      this.newRecord = saved.newRecord;
    }
    update(dt) {
      if (this.over) return;
      this.t += dt;
      if (this.current) {
        const delta = this.t - this.current.due;
        this.phase = delta >= -this.window ? "go" : "wait";
        if (delta > this.window) {
          this.misses++;
          this.combo = 0;
          this.lastResult = "miss";
          this._advance();
        }
      }
    }
    tap() {
      if (this.over) return { result: "over" };
      if (!this.current) { this.falseStarts++; return { result: "early", falseStart: true }; }
      const delta = this.t - this.current.due;
      if (delta < -this.window) { this.falseStarts++; return { result: "early", falseStart: true }; }
      if (delta > this.window) { this.misses++; this.combo = 0; this._advance(); return { result: "miss" }; }
      const accuracy = 1 - Math.abs(delta) / this.window;
      const points = Math.round(60 + 40 * accuracy);
      this.score += points;
      this.hits++;
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.lastResult = "hit";
      this._advance();
      return { result: "hit", points, accuracy: Number(accuracy.toFixed(2)), score: this.score, combo: this.combo };
    }
    snapshot() {
      return { t: Number(this.t.toFixed(3)), beatIndex: this.beatIndex, beats: this.beats, current: this.current ? { ...this.current } : null, phase: this.phase, score: this.score, hits: this.hits, misses: this.misses, falseStarts: this.falseStarts, combo: this.combo, bestCombo: this.bestCombo, over: this.over, won: this.won, best: this.best, newRecord: this.newRecord, lastResult: this.lastResult };
    }
  }

  function memoryLayout() {
    const cols = 4, rows = 3, gap = 10, cw = 112, ch = 86;
    const gw = cols * cw + (cols - 1) * gap, gh = rows * ch + (rows - 1) * gap;
    return { cols, rows, gap, cw, ch, ox: (W - gw) / 2, oy: (H - gh) / 2 + 14 };
  }
  function memoryCellAt(p) {
    const L = memoryLayout();
    for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
      const x = L.ox + c * (L.cw + L.gap), y = L.oy + r * (L.ch + L.gap);
      if (p.x >= x && p.x <= x + L.cw && p.y >= y && p.y <= y + L.ch) return { r, c, index: r * L.cols + c };
    }
    return null;
  }
  function drawMemory(ctx, game, state) {
    backdrop(ctx, state.time);
    const L = memoryLayout();
    ctx.fillStyle = "#8fa3c4";
    ctx.font = '600 15px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("Match the six pairs — tap / arrows + Space. No network is used.", W / 2, 30);
    const symbols = ["circle", "square", "triangle", "diamond", "star", "cross"];
    for (let i = 0; i < game.cards.length; i++) {
      const card = game.cards[i];
      const r = Math.floor(i / L.cols), c = i % L.cols;
      const x = L.ox + c * (L.cw + L.gap), y = L.oy + r * (L.ch + L.gap);
      const faceUp = card.flipped || card.matched;
      roundRect(ctx, x, y, L.cw, L.ch, 13);
      ctx.fillStyle = card.matched ? "rgba(124,240,195,0.16)" : faceUp ? "#132a48" : "#0b1b30";
      ctx.fill();
      ctx.strokeStyle = card.matched ? "#7cf0c3" : faceUp ? PALETTE[card.value % PALETTE.length] : "rgba(107,230,221,0.32)";
      ctx.lineWidth = card.matched ? 2.5 : 1.8;
      ctx.stroke();
      const cx = x + L.cw / 2, cy = y + L.ch / 2;
      if (faceUp) {
        const color = PALETTE[card.value % PALETTE.length];
        ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.translate(cx, cy);
        const shape = symbols[card.value % symbols.length];
        if (shape === "circle") { ctx.beginPath(); ctx.ellipse(0, 0, 20, 20, 0, 0, Math.PI * 2); ctx.fill(); }
        else if (shape === "square") { ctx.fillRect(-17, -17, 34, 34); }
        else if (shape === "triangle") { ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(20, 16); ctx.lineTo(-20, 16); ctx.closePath(); ctx.fill(); }
        else if (shape === "diamond") { ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(20, 0); ctx.lineTo(0, 20); ctx.lineTo(-20, 0); ctx.closePath(); ctx.fill(); }
        else if (shape === "star") { ctx.beginPath(); for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * Math.PI * 2 / 5; const b = a + Math.PI / 5; ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20); ctx.lineTo(Math.cos(b) * 9, Math.sin(b) * 9); } ctx.closePath(); ctx.fill(); }
        else { ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(18, 0); ctx.moveTo(0, -18); ctx.lineTo(0, 18); ctx.stroke(); }
        ctx.restore();
      } else {
        ctx.beginPath(); ctx.ellipse(cx, cy, 14, 14, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(107,230,221,0.4)"; ctx.lineWidth = 2; ctx.stroke();
      }
      if (state.memoryCursor && state.memoryCursor.r === r && state.memoryCursor.c === c && !game.over) {
        roundRect(ctx, x - 3, y - 3, L.cw + 6, L.ch + 6, 15);
        ctx.strokeStyle = "#ffe7a3"; ctx.lineWidth = 2.5; ctx.stroke();
      }
    }
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.72)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#8dffc0"; ctx.font = '800 38px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = "center";
      ctx.fillText("All matched!", W / 2, H / 2 - 34);
      ctx.fillStyle = "#dff8ff"; ctx.font = '600 21px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Cleared in " + game.moves + " moves · Fewest: " + (game.best || game.moves) + (game.newRecord ? " · New record!" : ""), W / 2, H / 2 + 4);
      ctx.fillStyle = "rgba(223,248,255,0.75)"; ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Press Space, Enter, or Restart to play again", W / 2, H / 2 + 38);
      ctx.textAlign = "left";
    }
  }

  function drawBeat(ctx, game, state) {
    backdrop(ctx, state.time);
    const cx = W / 2, cy = H / 2 + 6, targetR = 74;
    ctx.beginPath(); ctx.arc(cx, cy, targetR, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(107,230,221,0.55)"; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, targetR - 16, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,231,163,0.2)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#8fa3c4"; ctx.font = '600 15px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = "center";
    ctx.fillText("Tap or press Space/Enter when the ring meets the target. Audio-free. No network is used.", W / 2, 30);
    if (game.current && !game.over) {
      const delta = game.current.due - game.t;
      const ringR = targetR + clamp(delta / game.interval, 0, 1.4) * 170;
      const inWindow = Math.abs(delta) <= game.window;
      ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = inWindow ? "#8dffc0" : delta < 0 ? "#ff7a9a" : "#ffc46b";
      ctx.lineWidth = inWindow ? 8 : 5; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 16 + (inWindow ? 8 : 0), 0, Math.PI * 2);
      ctx.fillStyle = inWindow ? "rgba(141,255,192,0.3)" : "rgba(255,196,107,0.16)"; ctx.fill();
    }
    ctx.fillStyle = "#dff8ff"; ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Beat " + Math.min(game.beatIndex + (game.over ? 0 : 1), game.beats) + " / " + game.beats, cx, H - 32);
    if (game.over) {
      ctx.fillStyle = "rgba(2,5,10,0.72)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = game.won ? "#8dffc0" : "#ffc46b"; ctx.font = '800 38px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(game.won ? "In the groove!" : "Good rhythm!", cx, cy - 34);
      ctx.fillStyle = "#dff8ff"; ctx.font = '600 21px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Score " + game.score + " · Hits " + game.hits + "/" + game.beats + " · Best " + Math.max(game.best, game.score), cx, cy + 2);
      ctx.fillStyle = "rgba(223,248,255,0.75)"; ctx.font = '15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText("Press Space, Enter, or Restart to play again", cx, cy + 36);
    }
    ctx.textAlign = "left";
  }

  // ---------- Browser UI controller ----------
  let ui = null;

  function makeOverlay() {
    let overlay = document.getElementById("arcadeOverlay");
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.id = "arcadeOverlay";
    overlay.className = "ultra-game-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="ultra-game-card arcade-card">' +
      '<div class="arcade-head"><strong id="arcadeTitle">Pocket Arcade</strong><span id="arcadeHud" class="arcade-hud"></span></div>' +
      '<canvas id="arcadeCanvas" class="arcade-canvas" width="' + W + '" height="' + H + '" tabindex="0" aria-label="Arcade game"></canvas>' +
      '<div id="arcadePose" class="arcade-pose" hidden>' +
      '<button type="button" data-pose="lean">Whoa! — Lean</button>' +
      '<button type="button" data-pose="duck">Duck! — Duck</button>' +
      '<button type="button" data-pose="big">Comeback! — Big</button>' +
      "</div>" +
      '<p id="arcadeHelp" class="hint"></p>' +
      '<div class="arcade-actions">' +
      '<button type="button" id="arcadeCamera" class="cam" hidden>Use camera (optional, on-device)</button>' +
      '<button type="button" id="arcadeExtra" hidden></button>' +
      '<button type="button" id="arcadeRestart">Restart</button>' +
      '<button type="button" id="arcadeClose" class="danger">Close game</button>' +
      "</div>" +
      "</div>";
    const stage = document.getElementById("stage") || document.body;
    stage.appendChild(overlay);
    const canvas = overlay.querySelector("#arcadeCanvas");
    overlay.querySelector("#arcadeRestart").addEventListener("click", restartCurrent);
    overlay.querySelector("#arcadeClose").addEventListener("click", close);
    overlay.querySelector("#arcadeCamera").addEventListener("click", toggleChampCamera);
    overlay.querySelector("#arcadeExtra").addEventListener("click", extraAction);
    overlay.querySelectorAll("[data-pose]").forEach((b) => {
      b.addEventListener("click", () => {
        if (!ui || ui.id !== "champ") return;
        champPose(b.dataset.pose);
        try { canvas.focus({ preventScroll: true }); } catch {}
      });
    });
    return overlay;
  }

  function react(emotion) {
    try { if (global.KPC && global.KPC.face) global.KPC.face.setEmotion(emotion); } catch {}
  }
  function clearSpeech() {
    try { if (global.KPC && global.KPC.speech && global.KPC.speech.isSpeaking) global.KPC.speech.clear(); } catch {}
  }

  const GAME_META = {
    jump: { title: "Eye Jump", help: "Tap the game or press Space to jump over the glowing blocks. No camera or network is used." },
    pong: { title: "Glow Pong", help: "Move the teal paddle with your pointer, finger, or Left/Right arrows. First to 7 wins. No network is used." },
    echo: { title: "Echo Lights", help: "Watch the four lights, then repeat the sequence by tapping pads or pressing 1–4. No network is used." },
    champ: { title: "Invisible Champ", help: "Practice cue first, then a slower 30-second round, then a faster rematch. Whoa! = lean, Duck! = duck, Comeback! = big pose. Buttons, or J/← lean, K/↓ duck, L/Space/↑ big. Camera is optional, on-device only, and turns off at round end." },
    blink: { title: "Beat the Blink", help: "Wait for Pocket’s eyes to flash green, then tap or press Space. Early taps are false starts. Play 5 rounds; save your best average reaction time. No camera or network is used." },
    codebreaker: { title: "Pocket Codebreaker", help: "Crack the 4-symbol secret in 8 guesses. Tap palette or press 1–6; Delete/Backspace removes; Guess/Enter submits. Exact = right symbol and spot; wrong spot = right symbol elsewhere. No network is used." },
    gravity: { title: "Gravity Well", help: "Tap or press Space/arrows to switch orbit lanes. Collect light and dodge debris. The first two laps are calm; then the pace picks up. Best score saves locally. No network is used." },
    lightsout: { title: "Lights Out", help: "Tap a tile or use arrows + Space/Enter to flip it and its neighbors. Turn the 3×3 board dark to unlock the 5×5 challenge. Fewest moves saves per board. Press C to switch challenge when unlocked. No network is used." },
    memory: { title: "Memory Cards", help: "Match six pairs in the fewest moves. Tap cards or use arrows + Space/Enter. Fewest moves saves locally. No camera, audio, chat, or network is used." },
    beat: { title: "Beat Keeper", help: "Tap or press Space/Enter when the ring reaches the target. Twelve visual beats; hits and combo build score. Audio-free and local-only — no camera, chat, or network is used." },
  };

  function open(id) {
    if (!GAME_META[id]) return false;
    close(true);
    const overlay = makeOverlay();
    const canvas = overlay.querySelector("#arcadeCanvas");
    const title = overlay.querySelector("#arcadeTitle");
    const hud = overlay.querySelector("#arcadeHud");
    const help = overlay.querySelector("#arcadeHelp");
    const poseRow = overlay.querySelector("#arcadePose");
    const camBtn = overlay.querySelector("#arcadeCamera");
    const extraBtn = overlay.querySelector("#arcadeExtra");
    const restartBtn = overlay.querySelector("#arcadeRestart");
    clearSpeech();
    document.body.dataset.arcade = "1";
    try {
      if (global.KPC && typeof global.KPC.setExpressionContext === "function") {
        global.KPC.setExpressionContext("games", { holdSeconds: 3600 });
      }
    } catch {}
    title.textContent = GAME_META[id].title;
    help.textContent = GAME_META[id].help;
    ui = {
      id, overlay, canvas, ctx: canvas.getContext("2d"), title, hud, help, poseRow, camBtn, extraBtn, restartBtn,
      active: true, raf: 0, last: performance.now(), paused: false,
      time: 0, game: null, hudText: "",
      echoLit: -1, echoFlash: -1, echoFlashTimer: 0, echoNextTimer: 0, echoShowTimer: 0, echoStep: 0,
      loCursor: null, memoryCursor: null,
      beatFlash: 0,
      camera: null, champCamOn: false, champCamStarting: false, camToken: 0,
    };
    if (id === "jump") {
      ui.game = new JumpGame({
        onScore: (s) => { if (s % 5 === 0) react("excitement"); },
        onGameOver: (score, best, newRecord) => { react(newRecord ? "excitement" : "sadness"); },
      });
    } else if (id === "pong") {
      ui.game = new PongGame({
        onScore: (ev) => {
          if (ev.kind === "player") react("excitement");
          else if (ev.kind === "ai") react("curiosity");
          else if (ev.kind === "hit") react("happiness");
        },
        onGameOver: (winner, ps, as, newRecord) => react(winner === "player" ? (newRecord ? "excitement" : "happiness") : "sadness"),
      });
    } else if (id === "echo") {
      ui.game = new EchoGame();
      startEchoRound();
    } else if (id === "champ") {
      ui.game = new ChampGame({
        onCue: (pose) => { react(CHAMP_CUES[pose].emotion); },
        onHit: (score, reaction, pose, points) => { react(points >= 100 ? "excitement" : "happiness"); },
        onMiss: () => { react("sadness"); },
        onPractice: (ok) => { react(ok ? "happiness" : "curiosity"); },
        onStage: (stage) => { if (stage === "first") react("wake"); else if (stage === "rematch") react("excitement"); },
        onGameOver: (summary) => {
          stopChampCamera();
          react(summary.newRecord ? "excitement" : "happiness");
        },
      });
      if (ui.game.cue) react(CHAMP_CUES[ui.game.cue.pose].emotion);
    } else if (id === "blink") {
      ui.game = new BlinkGame({
        onGo: () => react("wake"),
        onHit: () => react("happiness"),
        onEarly: () => react("sadness"),
        onMiss: () => react("sadness"),
        onDone: (res) => react(res.newRecord ? "excitement" : "happiness"),
      });
      ui.game.start();
    } else if (id === "codebreaker") {
      ui.game = new CodebreakerGame();
    } else if (id === "gravity") {
      ui.game = new GravityWellGame({
        onCollect: () => react("happiness"),
        onHit: () => react("sadness"),
        onGameOver: (score, best, newRecord) => react(newRecord ? "excitement" : "sadness"),
      });
    } else if (id === "memory") {
      ui.game = new MemoryGame();
      ui.memoryCursor = { r: 0, c: 0 };
    } else if (id === "beat") {
      ui.game = new BeatGame();
    } else {
      ui.game = new LightsOutGame();
      resetLightsCursor();
    }
    overlay.hidden = false;
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibility);
    updateHud();
    ui.last = performance.now();
    ui.raf = requestAnimationFrame(loop);
    try { canvas.focus({ preventScroll: true }); } catch {}
    return true;
  }

  function close(silent) {
    if (!ui) return;
    if (ui.id === "champ") stopChampCamera();
    ui.active = false;
    if (ui.raf) cancelAnimationFrame(ui.raf);
    ui.raf = 0;
    ui.canvas.removeEventListener("pointermove", onPointerMove);
    ui.canvas.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("visibilitychange", onVisibility);
    ui.overlay.hidden = true;
    if (ui.poseRow) ui.poseRow.hidden = true;
    if (ui.camBtn) ui.camBtn.hidden = true;
    if (ui.extraBtn) ui.extraBtn.hidden = true;
    delete document.body.dataset.arcade;
    ui = null;
    try {
      if (global.KPC && typeof global.KPC.setExpressionContext === "function") {
        global.KPC.setExpressionContext("idle");
      }
    } catch {}
    if (!silent) {
      react("neutral");
      try {
        if (global.KPC && global.KPC.face) global.KPC.face.setState(global.KPC.speech && global.KPC.speech.isSpeaking ? "speaking" : "idle");
      } catch {}
    }
  }

  function onVisibility() {
    if (!ui) return;
    if (document.hidden) {
      if (ui.paused) return;
      ui.paused = true;
      if (ui.raf) { cancelAnimationFrame(ui.raf); ui.raf = 0; }
      if (ui.id === "champ" && ui.camera) stopChampCamera();
    } else if (ui.paused) {
      ui.paused = false;
      ui.last = performance.now();
      if (ui.camera) ui.camera.prev = null;
      ui.raf = requestAnimationFrame(loop);
    }
  }

  function updateCameraButton() {
    if (!ui) return;
    const isChamp = ui.id === "champ";
    if (ui.poseRow) ui.poseRow.hidden = !isChamp;
    if (ui.camBtn) {
      ui.camBtn.hidden = !isChamp;
      if (isChamp) {
        ui.camBtn.disabled = !!ui.champCamStarting;
        ui.camBtn.textContent = ui.champCamStarting
          ? "Starting camera…"
          : ui.champCamOn
            ? "Turn camera off"
            : "Use camera (optional, on-device)";
      }
    }
  }

  async function toggleChampCamera() {
    if (!ui || ui.id !== "champ" || ui.champCamStarting) return;
    if (ui.camera) {
      stopChampCamera();
      return;
    }
    const u = ui;
    u.champCamStarting = true;
    updateCameraButton();
    const token = ++u.camToken;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Camera not available");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
        audio: false,
      });
      if (!ui || ui !== u || u.id !== "champ" || u.camToken !== token || u.game.over) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const video = document.createElement("video");
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.style.display = "none";
      video.srcObject = stream;
      u.overlay.appendChild(video);
      try { await video.play(); } catch {}
      if (!ui || ui !== u || u.id !== "champ" || u.camToken !== token || u.game.over) {
        stream.getTracks().forEach((t) => t.stop());
        try { video.pause(); video.srcObject = null; video.remove(); } catch {}
        return;
      }
      u.camera = { stream, video, canvas: null, ctx: null, prev: null, lastSample: 0, lastHint: null, streak: 0, lastTrigger: 0 };
      u.champCamOn = true;
      u.champCamStarting = false;
      updateHud();
    } catch {
      if (ui === u) {
        u.champCamStarting = false;
        u.help.textContent = "Camera unavailable. Use the pose buttons or keyboard. 30-second round: Whoa! = lean, Duck! = duck, Comeback! = big pose.";
        updateCameraButton();
      }
    }
  }

  function stopChampCamera() {
    if (!ui) return;
    ui.camToken = (ui.camToken || 0) + 1;
    const cam = ui.camera;
    if (cam) {
      try { cam.stream.getTracks().forEach((t) => t.stop()); } catch {}
      try { cam.video.pause(); cam.video.srcObject = null; cam.video.remove(); } catch {}
    }
    ui.camera = null;
    ui.champCamOn = false;
    ui.champCamStarting = false;
    updateCameraButton();
  }

  function champPose(pose) {
    if (!ui || ui.id !== "champ") return;
    const res = ui.game.pose(pose);
    if (res.result === "ignored" || res.result === "idle" || res.result === "practice-retry") return;
    updateHud();
  }

  function trackChampCamera(now) {
    const u = ui;
    if (!u || u.id !== "champ" || !u.camera || u.game.over) return;
    const cam = u.camera;
    const video = cam.video;
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    if (!cam.canvas) {
      cam.canvas = document.createElement("canvas");
      cam.canvas.width = 40;
      cam.canvas.height = 30;
      cam.ctx = cam.canvas.getContext("2d", { willReadFrequently: true });
    }
    if (now - cam.lastSample < 85) return;
    cam.lastSample = now;
    try { cam.ctx.drawImage(video, 0, 0, 40, 30); } catch { return; }
    const data = cam.ctx.getImageData(0, 0, 40, 30).data;
    const gray = new Float32Array(40 * 30);
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      gray[j] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    }
    if (!cam.prev) { cam.prev = gray; return; }
    const info = classifyMotion(cam.prev, gray, 40, 30);
    cam.prev = gray;
    if (info.hint) {
      if (cam.lastHint === info.hint) cam.streak += 1;
      else { cam.lastHint = info.hint; cam.streak = 1; }
    } else {
      cam.lastHint = null;
      cam.streak = 0;
    }
    if (u.game.cue && !u.game.cue.resolved && cam.streak >= 2 && now - cam.lastTrigger > 750) {
      cam.lastTrigger = now;
      cam.streak = 0;
      cam.lastHint = null;
      champPose(info.hint);
    }
  }

  function resetLightsCursor() {
    if (!ui || ui.id !== "lightsout") return;
    const n = ui.game.size;
    ui.loCursor = { r: Math.floor(n / 2), c: Math.floor(n / 2) };
  }

  function startEchoRound() {
    if (!ui || ui.id !== "echo") return;
    ui.game.nextRound();
    ui.echoStep = 0;
    ui.echoLit = -1;
    ui.echoShowTimer = 0.42;
    ui.echoFlash = -1;
    ui.echoFlashTimer = 0;
    updateHud();
  }

  function echoPress(pad) {
    if (!ui || ui.id !== "echo") return;
    const res = ui.game.press(pad);
    if (res === "ignored") return;
    ui.echoFlash = pad;
    ui.echoFlashTimer = 0.16;
    if (res === "ok") react("curiosity");
    else if (res === "complete") {
      react("happiness");
      ui.echoNextTimer = 0.72;
    } else if (res === "wrong") react("sadness");
    updateHud();
  }

  function updateEcho(dt) {
    const g = ui.game;
    if (g.phase === "showing") {
      ui.echoShowTimer -= dt;
      if (ui.echoShowTimer <= 0) {
        if (ui.echoLit >= 0) {
          ui.echoLit = -1;
          ui.echoShowTimer = 0.22;
        } else if (ui.echoStep < g.sequence.length) {
          ui.echoLit = g.sequence[ui.echoStep];
          ui.echoStep++;
          ui.echoShowTimer = 0.34;
        } else {
          ui.echoLit = -1;
          g.beginInput();
          updateHud();
        }
      }
    } else if (g.phase === "between") {
      ui.echoNextTimer -= dt;
      if (ui.echoNextTimer <= 0) startEchoRound();
    }
    if (ui.echoFlashTimer > 0) {
      ui.echoFlashTimer -= dt;
      if (ui.echoFlashTimer <= 0) ui.echoFlash = -1;
    }
  }

  function blinkTap() {
    if (!ui || ui.id !== "blink") return;
    const res = ui.game.tap();
    if (res.result === "ignored") return;
    updateHud();
  }

  function codeSubmit() {
    if (!ui || ui.id !== "codebreaker") return;
    const res = ui.game.submit();
    if (res.result === "ignored") return;
    if (res.result === "need") { react("curiosity"); }
    else if (res.result === "win") { react(res.newRecord ? "excitement" : "happiness"); }
    else if (res.result === "lose") { react("sadness"); }
    else { react(res.exact > 0 || res.partial > 0 ? "curiosity" : "sadness"); }
    updateHud();
  }

  function lightsPress(r, c) {
    if (!ui || ui.id !== "lightsout") return;
    const res = ui.game.press(r, c);
    if (res.result === "win") {
      react(res.newRecord || res.unlockedNow ? "excitement" : "happiness");
    }
    updateHud();
  }

  function extraAction() {
    if (!ui || ui.id !== "lightsout") return;
    const g = ui.game;
    if (g.size === 3) {
      if (!g.unlocked5) return;
      g.startBoard(5);
    } else {
      g.startBoard(3);
    }
    resetLightsCursor();
    react("curiosity");
    updateHud();
    ui.last = performance.now();
  }

  function restartCurrent() {
    if (!ui) return;
    react("neutral");
    const g = ui.game;
    if (ui.id === "champ") {
      stopChampCamera();
      if (g.over) g.rematch();
      else {
        g.reset();
        if (g.cue) react(CHAMP_CUES[g.cue.pose].emotion);
      }
    } else if (ui.id === "jump" || ui.id === "pong" || ui.id === "gravity") {
      g.reset();
    } else if (ui.id === "echo") {
      g.reset();
      startEchoRound();
    } else if (ui.id === "blink") {
      g.start();
    } else if (ui.id === "codebreaker") {
      g.reset();
    } else if (ui.id === "lightsout") {
      g.startBoard(g.size);
      resetLightsCursor();
    } else if (ui.id === "memory") {
      g.reset();
      ui.memoryCursor = { r: 0, c: 0 };
    } else if (ui.id === "beat") {
      g.reset();
    }
    updateHud();
    ui.last = performance.now();
  }

  function updateHud() {
    if (!ui) return;
    const g = ui.game;
    let text = "";
    if (ui.id === "jump") text = g.over ? "Score " + g.score + " · Best " + Math.max(g.best, g.score) : "";
    else if (ui.id === "pong") text = g.over ? "Best margin " + Math.max(g.best, g.playerScore - g.aiScore) : "You " + g.playerScore + " – " + g.aiScore + " Pocket";
    else if (ui.id === "echo") text = "Best " + Math.max(g.best, g.score);
    else if (ui.id === "champ") {
      const stage = g.stage === "practice" ? "Practice" : g.stage === "rematch" ? "Rematch · faster" : "Round 1 · slower";
      text = stage + " · Score " + g.score + " · Best " + Math.max(g.best, g.score);
      updateCameraButton();
    } else if (ui.id === "blink") {
      text = "Round " + Math.min(g.round, g.rounds) + "/" + g.rounds + " · Best avg " + (g.best ? g.best + " ms" : "—");
    } else if (ui.id === "codebreaker") {
      text = "Guess " + Math.min(g.guesses.length + 1, g.maxGuesses) + "/" + g.maxGuesses + " · Fewest " + (g.best ? g.best : "—");
    } else if (ui.id === "gravity") {
      text = "Best " + Math.max(g.best, g.score) + " · Lives " + g.lives;
    } else if (ui.id === "lightsout") {
      text = "Moves " + g.moves + " · Fewest " + (g.best ? g.best : "—");
    } else if (ui.id === "memory") {
      text = "Pairs " + g.pairsFound + "/6 · Moves " + g.moves + " · Fewest " + (g.best ? g.best : "—");
    } else if (ui.id === "beat") {
      text = "Beat " + Math.min(g.beatIndex + (g.over ? 0 : 1), g.beats) + "/" + g.beats + " · Score " + g.score + " · Hits " + g.hits;
    }
    if (text !== ui.hudText) {
      ui.hudText = text;
      ui.hud.textContent = text;
    }
    if (ui.extraBtn) {
      const isLo = ui.id === "lightsout";
      ui.extraBtn.hidden = !isLo;
      if (isLo) {
        const gg = ui.game;
        if (gg.size === 3) {
          ui.extraBtn.disabled = !gg.unlocked5;
          ui.extraBtn.textContent = gg.unlocked5 ? "5×5 Challenge" : "5×5 locked — clear 3×3";
        } else {
          ui.extraBtn.disabled = false;
          ui.extraBtn.textContent = "Play 3×3";
        }
      }
    }
    if (ui.restartBtn) {
      if (ui.id === "champ" && g.over) ui.restartBtn.textContent = "Rematch (faster)";
      else if (ui.id === "champ") ui.restartBtn.textContent = "Restart";
      else ui.restartBtn.textContent = "Restart";
    }
  }

  function pointerPos(ev) {
    const c = ui.canvas;
    const rect = c.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * W,
      y: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * H,
    };
  }

  function onPointerMove(ev) {
    if (!ui) return;
    if (ui.id === "pong" && !ui.game.over) {
      const p = pointerPos(ev);
      ui.game.setPaddle(p.x / W);
    }
  }

  function onPointerDown(ev) {
    if (!ui) return;
    ev.preventDefault();
    try { ui.canvas.focus({ preventScroll: true }); } catch {}
    const g = ui.game;
    if (ui.id === "jump") {
      if (g.over) restartCurrent();
      else if (g.jump()) react("excitement");
    } else if (ui.id === "pong") {
      if (g.over) restartCurrent();
      else { const p = pointerPos(ev); g.setPaddle(p.x / W); }
    } else if (ui.id === "echo") {
      if (g.phase === "over") { restartCurrent(); return; }
      const p = pointerPos(ev);
      echoPress((p.y < H / 2 ? 0 : 2) + (p.x < W / 2 ? 0 : 1));
    } else if (ui.id === "champ") {
      if (g.over) restartCurrent();
    } else if (ui.id === "blink") {
      if (g.over) restartCurrent();
      else blinkTap();
    } else if (ui.id === "codebreaker") {
      if (g.over) return;
      const p = pointerPos(ev);
      for (let i = 0; i < CODE_SYMBOLS.length; i++) {
        const r = codePaletteRect(i);
        if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
          if (g.addSymbol(i)) react("curiosity");
          updateHud();
          return;
        }
      }
      for (const a of CODE_ACTIONS) {
        if (p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h) {
          if (a.id === "delete") g.removeSymbol();
          else if (a.id === "clear") g.clearGuess();
          else codeSubmit();
          updateHud();
          return;
        }
      }
    } else if (ui.id === "gravity") {
      if (g.over) restartCurrent();
      else { g.switchLane(); react("curiosity"); }
    } else if (ui.id === "lightsout") {
      if (g.over) return;
      const cell = lightsCellAt(pointerPos(ev), g.size);
      if (cell) {
        ui.loCursor = cell;
        lightsPress(cell.r, cell.c);
      }
    } else if (ui.id === "memory") {
      if (g.over) { restartCurrent(); return; }
      const cell = memoryCellAt(pointerPos(ev));
      if (cell) { ui.memoryCursor = { r: cell.r, c: cell.c }; memoryFlip(cell.r, cell.c); }
    } else if (ui.id === "beat") {
      if (g.over) restartCurrent();
      else beatTap();
    }
  }

  function memoryFlip(r, c) {
    if (!ui || ui.id !== "memory") return;
    const g = ui.game;
    const idx = r * g.cols + c;
    const res = g.flip(idx);
    if (res.result === "matched") react(res.won ? (res.newRecord ? "excitement" : "happiness") : "happiness");
    else if (res.result === "mismatch") react("curiosity");
    updateHud();
  }

  function beatTap() {
    if (!ui || ui.id !== "beat") return;
    const g = ui.game;
    const res = g.tap();
    if (res.result === "hit") react("excitement");
    else if (res.result === "early" || res.result === "miss") react("sadness");
    if (g.over) react(g.newRecord ? "excitement" : g.won ? "happiness" : "sadness");
    updateHud();
  }

  function onKeyDown(ev) {
    if (!ui) return;
    const g = ui.game;
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
      return;
    }
    const isSpace = ev.key === " " || ev.key === "Spacebar";
    const isEnter = ev.key === "Enter";
    if (ui.id === "champ") {
      const keys = [" ", "Spacebar", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "j", "J", "k", "K", "l", "L", "1", "2", "3"];
      if (keys.includes(ev.key)) {
        ev.preventDefault();
        if (ev.repeat) return;
        if (g.over) {
          if (isSpace || isEnter) restartCurrent();
          return;
        }
        let pose = null;
        if (ev.key === "j" || ev.key === "J" || ev.key === "ArrowLeft" || ev.key === "1") pose = "lean";
        else if (ev.key === "k" || ev.key === "K" || ev.key === "ArrowDown" || ev.key === "2") pose = "duck";
        else if (ev.key === "l" || ev.key === "L" || isSpace || isEnter || ev.key === "ArrowUp" || ev.key === "3") pose = "big";
        if (pose) champPose(pose);
      }
      return;
    }
    if (ui.id === "blink") {
      if (isSpace || isEnter) {
        ev.preventDefault();
        if (ev.repeat) return;
        if (g.over) restartCurrent();
        else blinkTap();
      }
      return;
    }
    if (ui.id === "codebreaker") {
      if (ev.repeat) return;
      if (isEnter) {
        ev.preventDefault();
        codeSubmit();
        return;
      }
      if (ev.key === "Backspace" || ev.key === "Delete") {
        ev.preventDefault();
        g.removeSymbol();
        updateHud();
        return;
      }
      if (/^[1-6]$/.test(ev.key)) {
        ev.preventDefault();
        if (g.addSymbol(Number(ev.key) - 1)) react("curiosity");
        updateHud();
        return;
      }
      if (g.over && isSpace) {
        ev.preventDefault();
        restartCurrent();
      }
      return;
    }
    if (ui.id === "gravity") {
      if (isSpace || isEnter || ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key)) {
        ev.preventDefault();
        if (ev.repeat) return;
        if (g.over) restartCurrent();
        else { g.switchLane(); react("curiosity"); updateHud(); }
      }
      return;
    }
    if (ui.id === "memory") {
      if (ev.repeat) return;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key)) {
        ev.preventDefault();
        if (g.over) return;
        const cur = ui.memoryCursor || { r: 0, c: 0 };
        if (ev.key === "ArrowUp") cur.r = clamp(cur.r - 1, 0, g.rows - 1);
        if (ev.key === "ArrowDown") cur.r = clamp(cur.r + 1, 0, g.rows - 1);
        if (ev.key === "ArrowLeft") cur.c = clamp(cur.c - 1, 0, g.cols - 1);
        if (ev.key === "ArrowRight") cur.c = clamp(cur.c + 1, 0, g.cols - 1);
        ui.memoryCursor = cur;
        return;
      }
      if (isSpace || isEnter) {
        ev.preventDefault();
        if (g.over) restartCurrent();
        else {
          const cur = ui.memoryCursor || { r: 0, c: 0 };
          memoryFlip(cur.r, cur.c);
        }
      }
      return;
    }
    if (ui.id === "beat") {
      if (isSpace || isEnter) {
        ev.preventDefault();
        if (ev.repeat) return;
        if (g.over) restartCurrent();
        else beatTap();
      }
      return;
    }
    if (ui.id === "lightsout") {
      if (ev.repeat) return;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key)) {
        ev.preventDefault();
        if (g.over) return;
        const n = g.size;
        const cur = ui.loCursor || { r: Math.floor(n / 2), c: Math.floor(n / 2) };
        if (ev.key === "ArrowUp") cur.r = clamp(cur.r - 1, 0, n - 1);
        if (ev.key === "ArrowDown") cur.r = clamp(cur.r + 1, 0, n - 1);
        if (ev.key === "ArrowLeft") cur.c = clamp(cur.c - 1, 0, n - 1);
        if (ev.key === "ArrowRight") cur.c = clamp(cur.c + 1, 0, n - 1);
        ui.loCursor = cur;
        return;
      }
      if (isSpace || isEnter) {
        ev.preventDefault();
        if (g.over) restartCurrent();
        else if (ui.loCursor) lightsPress(ui.loCursor.r, ui.loCursor.c);
        return;
      }
      if (ev.key === "c" || ev.key === "C") {
        ev.preventDefault();
        if (g.unlocked5) extraAction();
        return;
      }
      if (/^[1-9]$/.test(ev.key)) {
        ev.preventDefault();
        if (g.over) return;
        const n = g.size;
        const idx = Number(ev.key) - 1;
        if (n === 3) {
          const r = Math.floor(idx / 3);
          const c = idx % 3;
          ui.loCursor = { r, c };
          lightsPress(r, c);
        } else if (idx < n) {
          ui.loCursor = { r: ui.loCursor ? ui.loCursor.r : 0, c: Math.min(idx, n - 1) };
        }
      }
      return;
    }
    if (isSpace || ev.key === "ArrowUp" || isEnter) {
      if (ui.id === "jump") {
        ev.preventDefault();
        if (ev.repeat) return;
        if (g.over) restartCurrent();
        else if (g.jump()) react("excitement");
      } else if (ui.id === "pong" && g.over) {
        ev.preventDefault();
        if (!ev.repeat) restartCurrent();
      } else if (ui.id === "echo" && g.phase === "over") {
        ev.preventDefault();
        if (!ev.repeat) restartCurrent();
      }
      return;
    }
    if (ui.id === "pong" && !g.over) {
      if (ev.key === "ArrowLeft" || ev.key === "a" || ev.key === "A") { ev.preventDefault(); g.movePaddle(-38); }
      else if (ev.key === "ArrowRight" || ev.key === "d" || ev.key === "D") { ev.preventDefault(); g.movePaddle(38); }
    } else if (ui.id === "echo") {
      if (["1", "2", "3", "4"].includes(ev.key)) {
        ev.preventDefault();
        if (g.phase === "over") restartCurrent();
        else echoPress(Number(ev.key) - 1);
      }
    }
  }

  function updateGame(dt, now) {
    const g = ui.game;
    if (ui.id === "jump" || ui.id === "pong") {
      g.update(dt);
      updateHud();
    } else if (ui.id === "echo") {
      updateEcho(dt);
    } else if (ui.id === "champ") {
      g.update(dt);
      if (ui.camera && !g.over) trackChampCamera(now);
      updateHud();
    } else if (ui.id === "blink") {
      g.update(dt);
      updateHud();
    } else if (ui.id === "gravity") {
      g.update(dt);
      updateHud();
    } else if (ui.id === "memory" || ui.id === "beat") {
      g.update(dt);
      if (ui.id === "beat") {
        if (g.over && !ui.beatEnded) { ui.beatEnded = true; react(g.newRecord ? "excitement" : g.won ? "happiness" : "sadness"); }
        if (!g.over) ui.beatEnded = false;
      }
      updateHud();
    }
  }

  function drawGame() {
    const ctx = ui.ctx;
    const g = ui.game;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (ui.id === "jump") drawJump(ctx, g);
    else if (ui.id === "pong") drawPong(ctx, g);
    else if (ui.id === "echo") drawEcho(ctx, g, ui);
    else if (ui.id === "champ") drawChamp(ctx, g, ui);
    else if (ui.id === "blink") drawBlink(ctx, g, ui);
    else if (ui.id === "codebreaker") drawCodebreaker(ctx, g, ui);
    else if (ui.id === "gravity") drawGravity(ctx, g, ui);
    else if (ui.id === "memory") drawMemory(ctx, g, ui);
    else if (ui.id === "beat") drawBeat(ctx, g, ui);
    else drawLightsOut(ctx, g, ui);
  }

  function loop(now) {
    if (!ui || !ui.active || ui.paused) return;
    if (document.hidden) { onVisibility(); return; }
    const dt = Math.min(0.05, Math.max(0, (now - ui.last) / 1000));
    ui.last = now;
    ui.time += dt;
    updateGame(dt, now);
    drawGame();
    ui.raf = requestAnimationFrame(loop);
  }

  global.KPCArcade = {
    open,
    close,
    get active() { return ui ? ui.id : null; },
    get cameraOn() { return !!(ui && ui.camera); },
    get snapshot() {
      if (!ui) return null;
      const g = ui.game;
      const base = { id: ui.id, paused: ui.paused, over: g.over, best: g.best };
      if (ui.id === "jump") return { ...base, score: g.score, newRecord: g.newRecord };
      if (ui.id === "pong") return { ...base, playerScore: g.playerScore, aiScore: g.aiScore, winner: g.winner, newRecord: g.newRecord, ball: { x: g.ball.x, y: g.ball.y }, playerX: g.playerX };
      if (ui.id === "echo") return { ...base, phase: g.phase, score: g.score, level: g.level, sequence: g.sequence.slice(), inputIndex: g.inputIndex, newRecord: g.newRecord };
      if (ui.id === "champ") {
        return {
          ...base,
          stage: g.stage,
          timeLeft: Number(g.timeLeft.toFixed(2)),
          score: g.score,
          newRecord: g.newRecord,
          title: g.title,
          cue: g.cue ? { pose: g.cue.pose, resolved: g.cue.resolved, result: g.cue.result, points: g.cue.points, practice: !!g.cue.practice } : null,
          stats: { ...g.stats },
          cueCount: g.cueCount,
          window: g.window,
          cameraOn: !!ui.camera,
          camStarting: !!ui.champCamStarting,
          roundsPlayed: g.roundsPlayed,
        };
      }
      if (ui.id === "blink") {
        return { ...base, phase: g.phase, round: g.round, rounds: g.rounds, times: g.times.slice(), lastReaction: g.lastReaction, average: g.average, falseStarts: g.falseStarts, misses: g.misses, newRecord: g.newRecord };
      }
      if (ui.id === "codebreaker") {
        return { ...base, won: g.won, current: g.current.slice(), guesses: g.guesses.map((x) => ({ guess: x.guess.slice(), exact: x.exact, partial: x.partial })), secret: g.over ? g.secret.slice() : null, newRecord: g.newRecord, message: g.message, maxGuesses: g.maxGuesses, symbols: g.symbols, length: g.length };
      }
      if (ui.id === "gravity") {
        return { ...base, lane: g.lane, angle: g.angle, lap: g.lap, score: g.score, lives: g.lives, newRecord: g.newRecord, objects: g.objects.map((o) => ({ ...o })), collected: g.collected, hits: g.hits };
      }
      if (ui.id === "memory") return { ...base, pairsFound: g.pairsFound, moves: g.moves, matched: g.cards.filter((c) => c.matched).length, cards: g.cards.map((c) => ({ ...c })), won: g.won, newRecord: g.newRecord, cursor: ui.memoryCursor ? { ...ui.memoryCursor } : null };
      if (ui.id === "beat") return { ...base, ...g.snapshot() };
      return { ...base, size: g.size, board: g.board.map((r) => r.slice()), moves: g.moves, won: g.won, unlocked5: g.unlocked5, unlockedNow: g.unlockedNow, newRecord: g.newRecord, cursor: ui.loCursor ? { ...ui.loCursor } : null };
    },
    JumpGame,
    PongGame,
    EchoGame,
    ChampGame,
    BlinkGame,
    CodebreakerGame,
    GravityWellGame,
    LightsOutGame,
    MemoryGame,
    BeatGame,
    classifyMotion,
    CHAMP_TITLE,
    W,
    H,
  };
})(window);
