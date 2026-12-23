/* Kayock Pocket Companion — offline application shell */
const CACHE = "kpc-shell-v2.3.0-rc4"; // stable name kept for legacy compatibility tests

// Required app-shell assets. Cache each independently so one missing icon cannot
// break offline use of the core UI.
const SHELL_ASSETS = [
  "/",
  "/settings",
  "/setup",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/icons/favicon.ico",
  "/icons/apple-touch-icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/css/app.css",
  "/css/setup.css",
  "/css/life-tools.css",
  "/css/life-modes.css",
  "/css/silk.css",
  "/js/kayock-vocab.js",
  "/js/kayock-voice-providers.js",
  "/js/face-sdk.js",
  "/js/face-themes.js",
  "/js/face-props.js",
  "/js/expression-engine.js",
  "/js/emotion-engine.js",
  "/js/gesture-engine.js",
  "/js/gesture-landmark.js",
  "/js/face.js",
  "/js/voice.js",
  "/js/voice-enhance.js",
  "/js/sound-library.js",
  "/js/quiet-mode.js",
  "/js/silk.js",
  "/js/presence.js",
  "/js/awareness-core.js",
  "/js/awareness.js",
  "/js/latency.js",
  "/js/app.js",
  "/js/arcade.js",
  "/js/ultra.js",
  "/js/samwise.js",
  "/js/life-tools.js",
  "/js/setup.js",
  "/js/mode-engine.js",
  "/js/modes/bedtime.js",
  "/js/modes/desk.js",
  "/js/modes/thinking.js",
  "/js/modes/kitchen.js",
  "/js/modes/dining.js",
  "/js/modes/party.js",
  "/js/modes/movie.js",
  "/js/modes/study.js",
  "/js/modes/stargazer.js",
  "/js/modes/adventure.js",
  "/js/modes/pet.js",
  "/js/modes/date.js",
  "/css/modes/bedtime.css",
  "/css/modes/desk.css",
  "/css/modes/thinking.css",
  "/css/modes/kitchen.css",
  "/css/modes/dining.css",
  "/css/modes/party.css",
  "/css/modes/movie.css",
  "/css/modes/study.css",
  "/css/modes/stargazer.css",
  "/css/modes/adventure.css",
  "/css/modes/pet.css",
  "/css/modes/date.css",
  "/assets/astronomy/bright_stars.json",
  "/icons/icon-192.png",
  "/assets/sounds/giggle_soft.mp3",
  "/assets/sounds/giggle_cute.mp3",
  "/assets/sounds/giggle_chuckle.mp3",
  "/assets/sounds/robot_curious.mp3",
  "/assets/sounds/robot_happy.mp3",
  "/assets/sounds/robot_think.mp3",
  "/assets/sounds/startup_chirp.mp3",
  "/assets/sounds/startup_chirp_long.mp3",
  "/assets/sounds/disappointment.mp3",
  "/assets/sounds/mode_eat_crunch.mp3",
  "/assets/sounds/mode_sip.mp3",
  "/assets/sounds/mode_cheers_clink.mp3",
  "/assets/sounds/mode_sleepy_yawn.mp3",
  "/assets/sounds/mode_focus_pulse.mp3",
  "/assets/sounds/mode_appreciate_hum.mp3",
  "/assets/sounds/mode_excited_pop.mp3",
  "/assets/sounds/mode_dice_roll.mp3",
  "/assets/sounds/mode_bell_chime.mp3",
  "/assets/sounds/mode_timer_done.mp3",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.allSettled(
          SHELL_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => {})
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const method = event.request.method || "GET";

  // CRITICAL: never intercept API mutations (Safari/iOS fails multipart POST via SW
  // and previously fell through to a fake {error:"offline"} JSON — Local STT "offline").
  if (url.pathname.startsWith("/api/") && method !== "GET" && method !== "HEAD") {
    return;
  }

  // API GETs: network-only; do not invent "offline" success-shaped JSON for STT health.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(event.request).catch(
        () =>
          new Response(
            JSON.stringify({
              error: "network_unreachable",
              detail:
                "Could not reach Pocket Companion API. Check Wi-Fi / https://station:7475 and that services are running.",
              offline: true,
            }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          )
      )
    );
    return;
  }

  // App shell / static assets: network-first with cache update, offline fallback.
  if (method === "GET" || method === "HEAD") {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async (err) => {
          // Only use the offline shell when the browser is actually offline.
          // Do not mask TLS/HTTP/proxy failures with a stale cached "Starting…"
          // page while the browser believes it has a network connection.
          const offline = self.navigator && self.navigator.onLine === false;
          if (!offline) throw err;
          const cached = await caches.match(event.request, { ignoreSearch: true });
          if (cached) return cached;
          if (event.request.mode === "navigate" || url.pathname === "/") {
            const shell = await caches.match("/");
            if (shell) return shell;
          }
          return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
        })
    );
  }
});
