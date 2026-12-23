/**
 * Pocket Companion 2.3 — Stargazer Life Mode.
 *
 * Night-friendly red display, offline star map and honest sky predictions.
 * Star positions come from the local bright-star catalog; planet positions
 * use standard low-precision orbital elements. Everything is computed on this
 * device: location is never sent to the Pocket server.
 *
 * Predicted sky positions are always labeled as predictions. Optional photo
 * analysis does simple local bright-point detection and never claims that a
 * photo was star-matched or plate-solved.
 */
(function (global) {
  "use strict";

  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  const CATALOG_URL = "/assets/astronomy/bright_stars.json";

  function norm360(x) {
    const v = x % 360;
    return v < 0 ? v + 360 : v;
  }
  function norm180(x) {
    const v = norm360(x);
    return v > 180 ? v - 360 : v;
  }
  function julianDate(date) {
    const d = date instanceof Date ? date : new Date(date);
    return d.getTime() / 86400000 + 2440587.5;
  }
  function gmstDegrees(jd) {
    const t = jd - 2451545.0;
    return norm360(280.46061837 + 360.98564736629 * t + 0.000387933 * (t / 36525) ** 2);
  }

  // ---------- low-precision planet positions (standard orbital elements) ----------
  const PLANET_ELEMENTS = [
    { id: "mercury", name: "Mercury", mag: -0.4, N: [48.3313, 3.24587e-5], i: [7.0047, 5.0e-8], w: [29.1241, 1.01444e-5], a: 0.387098, e: [0.205635, 5.59e-10], M: [168.6562, 4.0923344368] },
    { id: "venus", name: "Venus", mag: -4.2, N: [76.6799, 2.4659e-5], i: [3.3946, 2.75e-8], w: [54.891, 1.38374e-5], a: 0.72333, e: [0.006773, -1.302e-9], M: [48.0052, 1.6021302244] },
    { id: "mars", name: "Mars", mag: 0.7, N: [49.5574, 2.11081e-5], i: [1.8497, -1.78e-8], w: [286.5016, 2.92961e-5], a: 1.523688, e: [0.093405, 2.516e-9], M: [18.6021, 0.5240207766] },
    { id: "jupiter", name: "Jupiter", mag: -2.2, N: [100.4542, 2.76854e-5], i: [1.303, -1.557e-7], w: [273.8777, 1.64505e-5], a: 5.20256, e: [0.048498, 4.469e-9], M: [19.895, 0.0830853001] },
    { id: "saturn", name: "Saturn", mag: 0.6, N: [113.6634, 2.3898e-5], i: [2.4886, -1.081e-7], w: [339.3939, 2.97661e-5], a: 9.55475, e: [0.055546, -9.499e-9], M: [316.967, 0.0334442282] },
  ];

  function heliocentric(el, d) {
    const N = el.N[0] + el.N[1] * d;
    const inc = el.i[0] + el.i[1] * d;
    const w = el.w[0] + el.w[1] * d;
    const a = el.a;
    const e = el.e[0] + el.e[1] * d;
    const M = norm360(el.M[0] + el.M[1] * d);
    let E = M + R2D * e * Math.sin(M * D2R) * (1 + e * Math.cos(M * D2R));
    for (let k = 0; k < 5; k++) {
      E = E - (E - R2D * e * Math.sin(E * D2R) - M) / (1 - e * Math.cos(E * D2R));
    }
    const xv = a * (Math.cos(E * D2R) - e);
    const yv = a * Math.sqrt(1 - e * e) * Math.sin(E * D2R);
    const v = Math.atan2(yv, xv);
    const r = Math.sqrt(xv * xv + yv * yv);
    const vw = v + w * D2R;
    const Nd = N * D2R;
    const id = inc * D2R;
    const xh = r * (Math.cos(Nd) * Math.cos(vw) - Math.sin(Nd) * Math.sin(vw) * Math.cos(id));
    const yh = r * (Math.sin(Nd) * Math.cos(vw) + Math.cos(Nd) * Math.sin(vw) * Math.cos(id));
    const zh = r * Math.sin(vw) * Math.sin(id);
    return { x: xh, y: yh, z: zh, r };
  }

  function sunGeocentric(d) {
    const w = 282.9404 + 4.70935e-5 * d;
    const e = 0.016709 - 1.151e-9 * d;
    const M = norm360(356.047 + 0.9856002585 * d);
    let E = M + R2D * e * Math.sin(M * D2R) * (1 + e * Math.cos(M * D2R));
    for (let k = 0; k < 4; k++) {
      E = E - (E - R2D * e * Math.sin(E * D2R) - M) / (1 - e * Math.cos(E * D2R));
    }
    const xv = Math.cos(E * D2R) - e;
    const yv = Math.sqrt(1 - e * e) * Math.sin(E * D2R);
    const v = Math.atan2(yv, xv);
    const r = Math.sqrt(xv * xv + yv * yv);
    const lon = v + w * D2R;
    return { x: r * Math.cos(lon), y: r * Math.sin(lon), z: 0, r, lonDeg: norm360(lon * R2D) };
  }

  function eclipticToEquatorial(x, y, z, d) {
    const ecl = (23.4393 - 3.563e-7 * d) * D2R;
    const xe = x;
    const ye = y * Math.cos(ecl) - z * Math.sin(ecl);
    const ze = y * Math.sin(ecl) + z * Math.cos(ecl);
    const ra = norm360(Math.atan2(ye, xe) * R2D) / 15;
    const dec = Math.atan2(ze, Math.sqrt(xe * xe + ye * ye)) * R2D;
    const dist = Math.sqrt(xe * xe + ye * ye + ze * ze);
    return { ra, dec, dist };
  }

  function planetPositions(date) {
    const jd = julianDate(date);
    const d = jd - 2451543.5;
    const sun = sunGeocentric(d);
    const out = [];
    // Sun (geocentric)
    const se = eclipticToEquatorial(sun.x, sun.y, 0, d);
    out.push({ id: "sun", name: "Sun", type: "sun", ra: se.ra, dec: se.dec, mag: -26.7, distanceAu: se.dist });
    for (const el of PLANET_ELEMENTS) {
      const p = heliocentric(el, d);
      // Geocentric planet = heliocentric planet - heliocentric Earth; Earth = -sunGeo
      const xg = p.x + sun.x;
      const yg = p.y + sun.y;
      const zg = p.z + sun.z;
      const eq = eclipticToEquatorial(xg, yg, zg, d);
      const sunLon = sun.lonDeg * D2R;
      const plon = Math.atan2(yg, xg);
      let elong = Math.abs(norm180((plon - sunLon) * R2D));
      out.push({
        id: el.id,
        name: el.name,
        type: "planet",
        ra: eq.ra,
        dec: eq.dec,
        mag: el.mag,
        distanceAu: Math.round(eq.dist * 1000) / 1000,
        elongationDeg: Math.round(elong * 10) / 10,
      });
    }
    return out;
  }

  function eqToHorizon(raHours, decDeg, latDeg, lonDeg, date) {
    const jd = julianDate(date);
    const lst = norm360(gmstDegrees(jd) + lonDeg);
    const ha = norm180(lst - raHours * 15) * D2R;
    const dec = Math.max(-89.999, Math.min(89.999, decDeg)) * D2R;
    const lat = Math.max(-89.999, Math.min(89.999, latDeg)) * D2R;
    const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * R2D;
    const cosAlt = Math.cos(alt * D2R);
    let az;
    if (Math.abs(cosAlt) < 1e-6) {
      az = 0;
    } else {
      const sinAz = (-Math.cos(dec) * Math.sin(ha)) / cosAlt;
      const cosAz = (Math.sin(dec) - Math.sin(lat) * sinAlt) / (Math.cos(lat) * cosAlt);
      az = norm360(Math.atan2(sinAz, cosAz) * R2D);
    }
    return { alt, az };
  }

  function visibilityNote(decDeg, latDeg, alt) {
    const maxDec = 90 - Math.abs(latDeg);
    if (latDeg >= 0 && decDeg > maxDec) return "Circumpolar — stays above the horizon all night";
    if (latDeg < 0 && decDeg < -maxDec) return "Circumpolar — stays above the horizon all night";
    if (decDeg < -(90 - Math.abs(latDeg)) || decDeg > 90 - Math.abs(latDeg)) {
      // more precise never-rises check for opposite hemisphere
      if (latDeg > 0 && decDeg < -(90 - latDeg)) return "Never rises at this latitude";
      if (latDeg < 0 && decDeg > 90 + latDeg) return "Never rises at this latitude";
    }
    if (alt > 20) return "Well placed above the horizon now";
    if (alt > 0) return "Low above the horizon — buildings or haze may block it";
    return "Below the horizon now";
  }

  function visibilityConfidence(alt) {
    if (alt >= 30) return { level: "high", label: "High in sky", evidence: "altitude " + alt.toFixed(1) + "°" };
    if (alt >= 10) return { level: "medium", label: "Visible low", evidence: "altitude " + alt.toFixed(1) + "°" };
    if (alt > 0) return { level: "low", label: "Near horizon", evidence: "altitude " + alt.toFixed(1) + "° — may be blocked" };
    return { level: "none", label: "Below horizon", evidence: "altitude " + alt.toFixed(1) + "°" };
  }

  const Astro = {
    D2R,
    R2D,
    julianDate,
    gmstDegrees,
    planetPositions,
    eqToHorizon,
    visibilityNote,
    visibilityConfidence,
    detectBrightPoints,
  };
  global.KPCStargazerAstro = Astro;
  if (typeof module !== "undefined" && module.exports) module.exports = Astro;

  // ---------- local photo helper (pure pixel analysis) ----------
  function detectBrightPoints(lum, width, height, opts) {
    const o = opts || {};
    const n = width * height;
    if (!lum || n <= 0) return { points: [], mean: 0, std: 0, threshold: 0 };
    let sum = 0;
    for (let i = 0; i < n; i++) sum += lum[i];
    const mean = sum / n;
    let varSum = 0;
    for (let i = 0; i < n; i++) {
      const d = lum[i] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / n);
    const threshold = Math.max(o.minThreshold != null ? o.minThreshold : 110, mean + (o.sigma != null ? o.sigma : 1.8) * std);
    const visited = new Uint8Array(n);
    const points = [];
    const stack = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        if (visited[idx] || lum[idx] < threshold) continue;
        let sx = 0, sy = 0, count = 0, peak = 0;
        stack.length = 0;
        stack.push(idx);
        visited[idx] = 1;
        while (stack.length) {
          const cur = stack.pop();
          const cx = cur % width;
          const cy = (cur - cx) / width;
          const v = lum[cur];
          sx += cx;
          sy += cy;
          count += 1;
          if (v > peak) peak = v;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
              const ni = ny * width + nx;
              if (!visited[ni] && lum[ni] >= threshold) {
                visited[ni] = 1;
                stack.push(ni);
              }
            }
          }
        }
        if (count >= 1 && count <= Math.max(30, n * 0.05)) {
          points.push({
            x: Math.round((sx / count) * 10) / 10,
            y: Math.round((sy / count) * 10) / 10,
            size: count,
            peak: Math.round(peak),
          });
        }
      }
    }
    points.sort((a, b) => b.peak - a.peak);
    return { points: points.slice(0, 24), mean: Math.round(mean * 10) / 10, std: Math.round(std * 10) / 10, threshold: Math.round(threshold * 10) / 10 };
  }

  if (typeof document === "undefined") return;
  const MODES = global.KPCModes;
  if (!MODES || typeof MODES.register !== "function") return;

  const FALLBACK_CATALOG = {
    meta: { attribution: "Embedded fallback subset of the Pocket bright-star catalog (public-domain data)." },
    stars: [
      { id: "sirius", name: "Sirius", ra: 6.7525, dec: -16.716, mag: -1.46, con: "CMa" },
      { id: "vega", name: "Vega", ra: 18.6156, dec: 38.784, mag: 0.03, con: "Lyr" },
      { id: "betelgeuse", name: "Betelgeuse", ra: 5.9195, dec: 7.407, mag: 0.5, con: "Ori" },
      { id: "rigel", name: "Rigel", ra: 5.2423, dec: -8.202, mag: 0.13, con: "Ori" },
      { id: "polaris", name: "Polaris", ra: 2.5303, dec: 89.264, mag: 1.98, con: "UMi" },
      { id: "arcturus", name: "Arcturus", ra: 14.261, dec: 19.182, mag: -0.05, con: "Boo" },
      { id: "altair", name: "Altair", ra: 19.8464, dec: 8.868, mag: 0.77, con: "Aql" },
      { id: "deneb", name: "Deneb", ra: 20.6905, dec: 45.28, mag: 1.25, con: "Cyg" },
      { id: "capella", name: "Capella", ra: 5.2782, dec: 45.998, mag: 0.08, con: "Aur" },
      { id: "aldebaran", name: "Aldebaran", ra: 4.5987, dec: 16.509, mag: 0.85, con: "Tau" },
    ],
    constellations: {
      Ori: { name: "Orion", lines: [["betelgeuse", "rigel"]] },
      Lyr: { name: "Lyra", lines: [] },
      UMi: { name: "Ursa Minor", lines: [] },
      Cyg: { name: "Cygnus", lines: [["deneb", "altair"]] },
    },
  };

  let currentState = null;

  async function activate(ctx) {
    await ctx.stateReady();
    const st = ctx.getState("settings", {});
    currentState = {
      lat: Number.isFinite(st.lat) ? st.lat : 40.0,
      lon: Number.isFinite(st.lon) ? st.lon : -105.0,
      useNow: st.useNow !== false,
      customTime: st.customTime || "",
      showLines: st.showLines !== false,
      hiddenCons: Array.isArray(st.hiddenCons) ? st.hiddenCons : [],
    };
    let catalog = null;
    try {
      const res = await fetch(CATALOG_URL, { cache: "force-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      catalog = await res.json();
      if (!catalog || !Array.isArray(catalog.stars) || !catalog.stars.length) throw new Error("empty catalog");
    } catch {
      catalog = FALLBACK_CATALOG;
    }

    const el = ctx.el;
    ctx.root.textContent = "";
    const page = el("div", { class: "sg-page lm-page" });

    page.appendChild(el("section", { class: "sg-hero lm-hero" }, [
      el("h3", { text: "Stargazer" }),
      el("p", { class: "lm-muted", text: "A dark, red-lit sky guide. Everything is calculated offline on this device from your time and location. Positions are predictions, not photo matches." }),
      el("div", { class: "sg-status", id: "sgStatus", "aria-live": "polite", text: "Loading sky…" }),
    ]));

    // Location + time controls
    const latIn = el("input", { type: "number", id: "sgLat", step: "0.0001", min: "-90", max: "90", value: String(currentState.lat), "aria-label": "Latitude in degrees" });
    const lonIn = el("input", { type: "number", id: "sgLon", step: "0.0001", min: "-180", max: "180", value: String(currentState.lon), "aria-label": "Longitude in degrees" });
    const timeIn = el("input", { type: "datetime-local", id: "sgTime", "aria-label": "Sky date and time" });
    const geoNote = el("span", { class: "lm-muted", id: "sgGeoNote", text: "Location is stored on this device only." });
    const nowBtn = el("button", { type: "button", id: "sgNowBtn", class: "primary", text: "Use now" });
    const applyBtn = el("button", { type: "button", id: "sgApplyBtn", text: "Apply" });
    const geoBtn = el("button", { type: "button", id: "sgGeoBtn", text: "Use my location" });
    page.appendChild(el("section", { class: "lm-card sg-controls" }, [
      el("h4", { text: "Time and place" }),
      el("div", { class: "sg-form" }, [
        el("label", {}, ["Latitude", latIn]),
        el("label", {}, ["Longitude", lonIn]),
        el("label", { class: "sg-time-label" }, ["Date and time (local)", timeIn]),
      ]),
      el("div", { class: "lm-row" }, [nowBtn, applyBtn, geoBtn, geoNote]),
    ]));

    // Map + details
    const canvas = el("canvas", { id: "sgMap", class: "sg-map", width: "640", height: "640", role: "img", "aria-label": "Predicted sky map showing stars, planets and constellations above the horizon" });
    const details = el("div", { id: "sgDetails", class: "sg-details", "aria-live": "polite" }, [
      el("p", { class: "lm-muted", text: "Tap a star or planet on the map, or pick one from the visible list." }),
    ]);
    const legend = el("div", { class: "sg-legend" }, [
      el("span", { class: "sg-key star", text: "★ Star" }),
      el("span", { class: "sg-key planet", text: "● Planet" }),
      el("span", { class: "sg-key line", text: "— Constellation" }),
    ]);
    const mapCard = el("section", { class: "lm-card sg-map-card" }, [
      el("div", { class: "sg-map-wrap" }, [canvas, legend]),
      details,
    ]);

    const visibleList = el("div", { id: "sgVisible", class: "sg-visible lm-list" });
    const conList = el("div", { id: "sgConstellations", class: "sg-chips lm-chips" });
    const linesChk = el("input", { type: "checkbox", id: "sgLinesChk" });
    linesChk.checked = currentState.showLines;
    const sideCard = el("section", { class: "lm-card sg-side" }, [
      el("h4", { text: "Above the horizon now" }),
      visibleList,
      el("div", { class: "lm-row sg-lines-toggle" }, [el("label", {}, [linesChk, " Show constellation lines"])]),
      el("h4", { text: "Constellations" }),
      el("p", { class: "lm-muted", text: "Tap a constellation to show or hide its lines." }),
      conList,
    ]);

    page.appendChild(el("div", { class: "sg-main" }, [mapCard, sideCard]));

    // Photo analysis
    const photoInput = el("input", { type: "file", id: "sgPhoto", accept: "image/*", "aria-label": "Choose a sky photo for local analysis" });
    const photoCanvas = el("canvas", { id: "sgPhotoCanvas", width: "320", height: "180", class: "sg-photo-canvas", hidden: true, "aria-label": "Photo preview with detected bright points" });
    const photoOut = el("div", { id: "sgPhotoOut", class: "sg-photo-out", "aria-live": "polite" });
    const visionBtn = el("button", { type: "button", id: "sgVisionBtn", text: "Ask vision worker for a neutral description", disabled: true });
    const photoCard = el("section", { class: "lm-card sg-photo" }, [
      el("h4", { text: "Optional photo analysis" }),
      el("p", { class: "lm-muted", text: "Pick a photo to count bright points locally in this browser. The photo is not uploaded unless you press the vision-worker button. One uncalibrated photo is never matched to named stars here." }),
      el("div", { class: "lm-row" }, [photoInput]),
      photoCanvas,
      photoOut,
      el("div", { class: "lm-row" }, [visionBtn]),
    ]);
    page.appendChild(photoCard);
    page.appendChild(el("section", { class: "lm-card sg-about" }, [
      el("h4", { text: "What is certain, and what is predicted" }),
      el("p", { class: "lm-muted", text: "Star positions and constellation lines come from the offline bright-star catalog (J2000 data). Planet positions use standard low-precision orbital elements: expect a small offset of a degree or less for outer planets, and more for Mercury. Atmosphere, horizon obstacles and camera calibration are not modeled. This is a guide for the eye, not a telescope mount." }),
      el("p", { class: "lm-muted", id: "sgCatalogNote", text: catalog.meta ? "Catalog: " + (catalog.meta.attribution || "local bright-star catalog") : "Catalog: local bright-star catalog" }),
    ]));
    ctx.root.appendChild(page);

    // ---------- helpers ----------
    function saveState() {
      currentState.lat = Number(latIn.value);
      currentState.lon = Number(lonIn.value);
      currentState.showLines = !!linesChk.checked;
      if (!currentState.useNow && timeIn.value) currentState.customTime = timeIn.value;
      ctx.setState("settings", currentState);
    }
    function activeDate() {
      if (currentState.useNow) return new Date();
      const t = timeIn.value ? new Date(timeIn.value) : null;
      if (t && !isNaN(t.getTime())) return t;
      return new Date();
    }
    function toLocalInput(d) {
      const pad = (x) => String(x).padStart(2, "0");
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
    }
    if (!currentState.customTime) currentState.customTime = toLocalInput(new Date());
    timeIn.value = currentState.customTime;
    if (currentState.useNow) timeIn.value = toLocalInput(new Date());

    const starById = {};
    catalog.stars.forEach((s) => { starById[s.id] = s; });
    const conMeta = catalog.constellations || {};
    let projected = [];
    let selected = null;
    let skyStars = [];
    let skyPlanets = [];
    let hiddenSet = new Set(currentState.hiddenCons);

    function setSelected(kind, obj) {
      selected = { kind, obj };
      renderDetails();
    }

    function renderDetails() {
      details.textContent = "";
      if (!selected) {
        details.appendChild(el("p", { class: "lm-muted", text: "Tap a star or planet on the map, or pick one from the visible list." }));
        return;
      }
      const o = selected.obj;
      const d = activeDate();
      const h = o.horizon || eqToHorizon(o.ra, o.dec, currentState.lat, currentState.lon, d);
      const conf = visibilityConfidence(h.alt);
      const title = selected.kind === "star" ? o.name + " · " + (conMeta[o.con] ? conMeta[o.con].name : o.con) : o.name;
      details.appendChild(el("h4", { text: title }));
      details.appendChild(el("div", { class: "sg-meta" }, [
        el("span", { class: "lm-pill " + (conf.level === "high" ? "ok" : conf.level === "medium" ? "" : "warn"), text: conf.label + " · " + conf.evidence }),
        el("span", { class: "lm-pill", text: "Azimuth " + h.az.toFixed(1) + "° " + compass(h.az) }),
        el("span", { class: "lm-pill", text: "Magnitude " + (o.mag != null ? o.mag : "—") }),
        selected.kind === "planet" ? el("span", { class: "lm-pill", text: "Distance ~" + (o.distanceAu != null ? o.distanceAu : "?") + " AU" }) : null,
      ]));
      if (selected.kind === "star") {
        details.appendChild(el("p", { class: "lm-muted", text: visibilityNote(o.dec, currentState.lat, h.alt) + ". RA " + o.ra.toFixed(2) + "h · Dec " + o.dec.toFixed(2) + "° (J2000)." }));
      } else if (selected.kind === "planet") {
        details.appendChild(el("p", { class: "lm-muted", text: visibilityNote(o.dec, currentState.lat, h.alt) + ". Elongation from the Sun ~" + (o.elongationDeg != null ? o.elongationDeg : "?") + "°. Brightness is a typical approximate value." }));
      }
      details.appendChild(el("p", { class: "sg-evidence", text: "Evidence: predicted position from orbital elements and your time/location. Not an actual photo match." }));
    }

    function compass(az) {
      const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
      return dirs[Math.round(norm360(az) / 45) % 8];
    }

    function project(alt, az, cx, cy, R) {
      const r = R * Math.max(0, 1 - alt / 90);
      const a = az * D2R;
      return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
    }

    function drawMap() {
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const W = 640;
      const H = 640;
      if (canvas.width !== W * dpr) {
        canvas.width = W * dpr;
        canvas.height = H * dpr;
      }
      const g = canvas.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const cx = W / 2;
      const cy = H / 2;
      const R = 288;
      const now = activeDate();

      // background dome
      g.fillStyle = "#0d0303";
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(255, 120, 90, 0.28)";
      g.lineWidth = 1;
      for (const altRing of [30, 60]) {
        g.beginPath();
        g.arc(cx, cy, R * (1 - altRing / 90), 0, Math.PI * 2);
        g.stroke();
      }
      g.strokeStyle = "rgba(255, 140, 100, 0.75)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.stroke();
      // cross lines
      g.strokeStyle = "rgba(255, 120, 90, 0.14)";
      g.lineWidth = 1;
      for (const az of [45, 135, 225, 315]) {
        const a = az * D2R;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + R * Math.sin(a), cy - R * Math.cos(a));
        g.stroke();
      }
      // cardinal labels
      g.font = "700 20px 'Segoe UI', sans-serif";
      g.fillStyle = "#ffb38a";
      g.textAlign = "center";
      g.textBaseline = "middle";
      const card = [["N", 0], ["E", 90], ["S", 180], ["W", 270]];
      for (const [label, az] of card) {
        const p = project(-1.5, az, cx, cy, R);
        g.fillText(label, cx + (p.x - cx) * 1.07, cy + (p.y - cy) * 1.07);
      }

      // compute visible objects
      skyStars = [];
      for (const s of catalog.stars) {
        const h = eqToHorizon(s.ra, s.dec, currentState.lat, currentState.lon, now);
        if (h.alt > 0) skyStars.push({ ...s, kind: "star", horizon: h });
      }
      skyPlanets = [];
      const planets = planetPositions(now);
      for (const p of planets) {
        const h = eqToHorizon(p.ra, p.dec, currentState.lat, currentState.lon, now);
        if (h.alt > 0) skyPlanets.push({ ...p, kind: "planet", horizon: h });
      }
      projected = [];

      // constellation lines
      if (currentState.showLines) {
        g.strokeStyle = "rgba(255, 105, 75, 0.5)";
        g.lineWidth = 1.4;
        for (const [con, info] of Object.entries(conMeta)) {
          if (hiddenSet.has(con)) continue;
          for (const [aId, bId] of info.lines || []) {
            const a = starById[aId];
            const b = starById[bId];
            if (!a || !b) continue;
            const ha = eqToHorizon(a.ra, a.dec, currentState.lat, currentState.lon, now);
            const hb = eqToHorizon(b.ra, b.dec, currentState.lat, currentState.lon, now);
            if (ha.alt <= 0 || hb.alt <= 0) continue;
            const pa = project(ha.alt, ha.az, cx, cy, R);
            const pb = project(hb.alt, hb.az, cx, cy, R);
            g.beginPath();
            g.moveTo(pa.x, pa.y);
            g.lineTo(pb.x, pb.y);
            g.stroke();
          }
        }
      }

      // stars
      for (const s of skyStars) {
        const p = project(s.horizon.alt, s.horizon.az, cx, cy, R);
        const radius = Math.max(1.4, Math.min(6.5, 5.6 - s.mag * 0.75));
        g.fillStyle = s.mag < 0.5 ? "#ffd9c4" : "#ff9d7a";
        g.globalAlpha = s.horizon.alt < 5 ? 0.55 : 0.95;
        g.beginPath();
        g.arc(p.x, p.y, radius, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
        if (s.mag < 1.6 || (selected && selected.obj.id === s.id)) {
          g.font = "600 11px 'Segoe UI', sans-serif";
          g.fillStyle = "rgba(255, 196, 160, 0.88)";
          g.textAlign = "left";
          g.fillText(s.name, p.x + radius + 3, p.y - radius - 2);
        }
        projected.push({ x: p.x, y: p.y, kind: "star", obj: s });
      }
      // planets
      for (const p of skyPlanets) {
        const pos = project(p.horizon.alt, p.horizon.az, cx, cy, R);
        g.fillStyle = p.id === "sun" ? "#ff7b4a" : "#ffd27a";
        g.strokeStyle = "#ff7b4a";
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(pos.x, pos.y, p.id === "sun" ? 7 : 5.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.font = "700 11px 'Segoe UI', sans-serif";
        g.fillStyle = "#ffd9a0";
        g.textAlign = "left";
        g.fillText(p.name, pos.x + 8, pos.y + 3);
        projected.push({ x: pos.x, y: pos.y, kind: "planet", obj: p });
      }
      // selected ring
      if (selected) {
        const hit = projected.find((q) => q.obj.id === selected.obj.id && q.kind === selected.kind);
        if (hit) {
          g.strokeStyle = "#ffcf8a";
          g.lineWidth = 2;
          g.beginPath();
          g.arc(hit.x, hit.y, 13, 0, Math.PI * 2);
          g.stroke();
        }
      }

      // summary
      const visPlanets = skyPlanets.filter((p) => p.id !== "sun").map((p) => p.name);
      const topStars = skyStars.slice().sort((a, b) => a.mag - b.mag).slice(0, 3).map((s) => s.name);
      document.getElementById("sgStatus").textContent =
        now.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) +
        " · " + Math.abs(currentState.lat).toFixed(2) + "°" + (currentState.lat >= 0 ? "N" : "S") +
        " " + Math.abs(currentState.lon).toFixed(2) + "°" + (currentState.lon >= 0 ? "E" : "W") +
        " · " + skyStars.length + " catalog stars and " + skyPlanets.length + " solar-system objects above the horizon" +
        (topStars.length ? " · Brightest: " + topStars.join(", ") : "") +
        (visPlanets.length ? " · Planets up: " + visPlanets.join(", ") : " · No planets above the horizon");

      // visible list
      visibleList.textContent = "";
      const items = [];
      for (const p of skyPlanets) items.push({ kind: "planet", obj: p, alt: p.horizon.alt });
      for (const s of skyStars) items.push({ kind: "star", obj: s, alt: s.horizon.alt });
      items.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "planet" ? -1 : 1;
        return a.kind === "planet" ? b.alt - a.alt : a.obj.mag - b.obj.mag;
      });
      const shown = items.slice(0, 16);
      if (!shown.length) {
        visibleList.appendChild(el("p", { class: "lm-muted", text: "Nothing from the catalog is above the horizon at this time and place." }));
      }
      for (const it of shown) {
        const b = el("button", {
          type: "button",
          class: "sg-visible-item",
          onclick: () => setSelected(it.kind, it.obj),
        }, [
          el("strong", { text: (it.kind === "planet" ? "● " : "★ ") + it.obj.name }),
          el("span", { class: "lm-muted", text: (it.kind === "star" ? (conMeta[it.obj.con] ? conMeta[it.obj.con].name : it.obj.con) : "Planet") + " · alt " + it.alt.toFixed(0) + "° " + compass(it.obj.horizon.az) }),
        ]);
        visibleList.appendChild(b);
      }

      // constellation chips
      conList.textContent = "";
      const visibleCons = {};
      for (const s of skyStars) {
        if (!visibleCons[s.con]) visibleCons[s.con] = 0;
        visibleCons[s.con] += 1;
      }
      const conIds = Object.keys(visibleCons).sort((a, b) => (conMeta[a] ? conMeta[a].name : a).localeCompare(conMeta[b] ? conMeta[b].name : b));
      for (const con of conIds) {
        const info = conMeta[con] || { name: con, lines: [] };
        const on = !hiddenSet.has(con);
        const btn = el("button", {
          type: "button",
          class: "lm-chip" + (on ? " active" : ""),
          "aria-pressed": on ? "true" : "false",
          text: info.name + (info.lines && info.lines.length ? " (" + visibleCons[con] + ")" : ""),
          onclick: () => toggleCon(con),
        });
        conList.appendChild(btn);
      }
      if (!conIds.length) conList.appendChild(el("span", { class: "lm-muted", text: "No catalog constellations visible right now." }));
    }

    function toggleCon(con) {
      if (hiddenSet.has(con)) hiddenSet.delete(con);
      else hiddenSet.add(con);
      currentState.hiddenCons = Array.from(hiddenSet);
      saveState();
      drawMap();
    }

    // map click / tap
    canvas.addEventListener("click", (ev) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((ev.clientX - rect.left) / rect.width) * 640;
      const y = ((ev.clientY - rect.top) / rect.height) * 640;
      let best = null;
      let bestDist = 22;
      for (const q of projected) {
        const dist = Math.hypot(q.x - x, q.y - y);
        if (dist < bestDist) {
          bestDist = dist;
          best = q;
        }
      }
      if (best) setSelected(best.kind, best.obj);
    });

    // controls
    nowBtn.addEventListener("click", () => {
      currentState.useNow = true;
      timeIn.value = toLocalInput(new Date());
      saveState();
      drawMap();
    });
    applyBtn.addEventListener("click", () => {
      const lat = Number(latIn.value);
      const lon = Number(lonIn.value);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        ctx.toast("Enter a latitude (-90 to 90) and longitude (-180 to 180).");
        return;
      }
      currentState.lat = lat;
      currentState.lon = lon;
      currentState.useNow = false;
      if (timeIn.value) currentState.customTime = timeIn.value;
      saveState();
      drawMap();
    });
    timeIn.addEventListener("change", () => {
      currentState.useNow = false;
      if (timeIn.value) currentState.customTime = timeIn.value;
      saveState();
      drawMap();
    });
    linesChk.addEventListener("change", () => {
      currentState.showLines = !!linesChk.checked;
      saveState();
      drawMap();
    });
    geoBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        geoNote.textContent = "Geolocation is not available here. Enter latitude and longitude by hand.";
        return;
      }
      geoNote.textContent = "Asking this browser for your location…";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Math.round(pos.coords.latitude * 10000) / 10000;
          const lon = Math.round(pos.coords.longitude * 10000) / 10000;
          latIn.value = String(lat);
          lonIn.value = String(lon);
          currentState.lat = lat;
          currentState.lon = lon;
          saveState();
          geoNote.textContent = "Location set on this device only. It is never sent to Pocket.";
          drawMap();
        },
        (err) => {
          geoNote.textContent = "Location not available (" + (err && err.message ? err.message : "permission denied") + "). Enter it by hand.";
        },
        { timeout: 8000, maximumAge: 60000 }
      );
    });

    // ---------- photo analysis ----------
    let lastPhotoFile = null;
    let lastPreviewUrl = null;
    photoInput.addEventListener("change", () => {
      const file = photoInput.files && photoInput.files[0];
      photoOut.textContent = "";
      photoCanvas.hidden = true;
      visionBtn.disabled = true;
      lastPhotoFile = null;
      if (lastPreviewUrl) {
        try { URL.revokeObjectURL(lastPreviewUrl); } catch {}
        lastPreviewUrl = null;
      }
      if (!file) return;
      lastPhotoFile = file;
      visionBtn.disabled = false;
      const url = URL.createObjectURL(file);
      lastPreviewUrl = url;
      const img = new Image();
      img.onload = () => {
        const maxW = 240;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const tmp = document.createElement("canvas");
        tmp.width = w;
        tmp.height = h;
        const tg = tmp.getContext("2d", { willReadFrequently: true });
        tg.drawImage(img, 0, 0, w, h);
        let data;
        try {
          data = tg.getImageData(0, 0, w, h).data;
        } catch {
          photoOut.textContent = "Could not read pixels from this image in the browser.";
          return;
        }
        const lum = new Float32Array(w * h);
        for (let i = 0; i < w * h; i++) {
          lum[i] = data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722;
        }
        const res = detectBrightPoints(lum, w, h);
        // preview with markers
        photoCanvas.hidden = false;
        photoCanvas.width = 320;
        photoCanvas.height = Math.max(120, Math.round((h / w) * 320));
        const pg = photoCanvas.getContext("2d");
        pg.drawImage(img, 0, 0, photoCanvas.width, photoCanvas.height);
        const sx = photoCanvas.width / w;
        const sy = photoCanvas.height / h;
        pg.strokeStyle = "#ffd27a";
        pg.lineWidth = 1.5;
        for (const p of res.points) {
          pg.beginPath();
          pg.arc(p.x * sx, p.y * sy, Math.max(4, Math.sqrt(p.size) * 1.8), 0, Math.PI * 2);
          pg.stroke();
        }
        const brightPct = Math.round((res.points.length / Math.max(1, w * h)) * 10000) / 100;
        photoOut.textContent =
          "Local image analysis: " + res.points.length + " bright point" + (res.points.length === 1 ? "" : "s") + " detected. " +
          "Mean brightness " + res.mean + ", contrast (std) " + res.std + ", threshold " + res.threshold + ". " +
          "This is simple pixel analysis of your photo, not a plate solution: no star names are identified from an uncalibrated photo.";
        ctx.status("Photo analyzed locally — bright points counted, no star identification claimed");
      };
      img.onerror = () => {
        photoOut.textContent = "Could not load that image. Try a JPEG or PNG photo.";
      };
      img.src = url;
    });

    visionBtn.addEventListener("click", async () => {
      if (!lastPhotoFile) return;
      visionBtn.disabled = true;
      photoOut.textContent = "Asking the optional vision worker for a neutral description…";
      try {
        const fd = new FormData();
        fd.append("file", lastPhotoFile, lastPhotoFile.name || "sky-photo.jpg");
        fd.append("question", "Describe what is visible in this photo in one or two neutral sentences. Do not guess or name individual stars, planets, constellations or people. If this is not a sky photo, say what it shows instead.");
        fd.append("mode", "object");
        fd.append("source", "camera");
        fd.append("no_save", "true");
        fd.append("profile_id", ctx.profileId());
        const res = await ctx.api("/api/vision/analyze", { method: "POST", body: fd });
        photoOut.textContent = "Vision description (not an astronomical identification): " + ((res && res.answer) || "No description returned.");
      } catch (e) {
        photoOut.textContent = "Vision worker unavailable right now — local bright-point analysis above still works. (" + (e && e.message ? e.message : "error") + ")";
      } finally {
        visionBtn.disabled = !lastPhotoFile;
      }
    });

    ctx.onCleanup(() => {
      if (lastPreviewUrl) {
        try { URL.revokeObjectURL(lastPreviewUrl); } catch {}
      }
    });

    const resizeHandler = () => { /* canvas has fixed logical resolution and CSS scaling */ };
    global.addEventListener("resize", resizeHandler);
    ctx.onCleanup(() => global.removeEventListener("resize", resizeHandler));

    drawMap();
    setIntervalSafe();
    function setIntervalSafe() {
      ctx.setInterval(() => {
        if (!currentState.useNow) return;
        timeIn.value = toLocalInput(new Date());
        drawMap();
      }, 60000);
    }

    // voice commands
    ctx._sg = {
      redraw: drawMap,
      summary() {
        const now = activeDate();
        const visStars = skyStars.slice().sort((a, b) => a.mag - b.mag);
        const visP = skyPlanets.filter((p) => p.id !== "sun");
        let msg = "Predicted sky for " + now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ". ";
        msg += visStars.length + " stars from the catalog are above the horizon. ";
        if (visStars.length) msg += "Brightest: " + visStars.slice(0, 3).map((s) => s.name).join(", ") + ". ";
        if (visP.length) msg += "Planets above the horizon: " + visP.map((p) => p.name + " altitude " + Math.round(p.horizon.alt) + " degrees").join(", ") + ". ";
        else msg += "No planets from Mercury to Saturn are above the horizon. ";
        msg += "These are predicted positions, not photo matches.";
        return msg;
      },
      setLocation(lat, lon) {
        if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) return "Location out of range";
        currentState.lat = lat;
        currentState.lon = lon;
        latIn.value = String(lat);
        lonIn.value = String(lon);
        saveState();
        drawMap();
        return "Location set to " + lat + ", " + lon;
      },
      toggleConstellation(name) {
        const q = String(name || "").toLowerCase().trim();
        for (const [con, info] of Object.entries(conMeta)) {
          if (con.toLowerCase() === q || (info.name || "").toLowerCase() === q) {
            toggleCon(con);
            return (hiddenSet.has(con) ? "Hid " : "Showing ") + info.name;
          }
        }
        return "Constellation not found: " + name;
      },
      now() {
        currentState.useNow = true;
        timeIn.value = toLocalInput(new Date());
        saveState();
        drawMap();
        return "Showing the sky now";
      },
    };
  }

  function handleVoice(ctx, clean, raw) {
    if (!ctx._sg) return null;
    if (/^(what is visible|what s visible|what s up|whats up|read the sky|sky report|what can i see)$/.test(clean)) return ctx._sg.summary();
    if (/^(use )?now$|^time now$|^sky now$/.test(clean)) return ctx._sg.now();
    const loc = clean.match(/^location\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/);
    if (loc) return ctx._sg.setLocation(Number(loc[1]), Number(loc[2]));
    const con = clean.match(/^(show|hide)\s+(?:constellation\s+)?(.+)$/);
    if (con) {
      if (/^(lines|constellation lines)$/.test(con[2])) return null;
      return ctx._sg.toggleConstellation(con[2]);
    }
    const planets = clean.match(/^(planets?|show planets?)$/);
    if (planets) return ctx._sg.summary();
    return null;
  }

  MODES.register({
    id: "stargazer",
    name: "Stargazer",
    icon: "🔭",
    tagline: "Red-lit offline sky map and honest predictions",
    activate,
    handleVoice,
  });
})(typeof window !== "undefined" ? window : globalThis);
