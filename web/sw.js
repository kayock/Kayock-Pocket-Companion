/* Kayock Pocket Companion — offline application shell */
const CACHE = "kpc-shell-v2.0.0-gestures4";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(["/", "/settings", "/manifest.webmanifest", "/icons/icon-192.png"]).catch(() => {})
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

  // App shell assets: network-first
  if (
    url.pathname.startsWith("/js/") ||
    url.pathname.startsWith("/css/") ||
    url.pathname === "/" ||
    url.pathname === "/settings" ||
    url.pathname === "/sw.js"
  ) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request).then((c) => c || fetch(event.request)))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const net = fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
          return res;
        })
        .catch(() => cached);
      return cached || net;
    })
  );
});
